import {
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import { randomUUID } from "node:crypto";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { analyzeObservation, authorizedSource } from "./ranking";

const limit = 3;
const ready = (now: Date) => ({
  OR: [
    { status: "QUEUED", availableAt: { lte: now } },
    { status: "RUNNING", leaseUntil: { lte: now } },
  ],
});
const visible = (organizationId: string, userId: string) => ({
  version: { content: { source: authorizedSource(organizationId, userId) } },
});
const overview = {
  id: true,
  status: true,
  result: true,
  failureCode: true,
  attempts: true,
  createdAt: true,
  finishedAt: true,
} as const;

export async function dispatchAnalysis(
  db: Database,
  send: (id: string, generation: number) => Promise<unknown>,
) {
  const now = new Date();
  await db.analysisRun.updateMany({
    where: { ...ready(now), attempts: { gte: limit } },
    data: {
      status: "FAILED",
      failureCode: "LEASE_EXHAUSTED",
      finishedAt: now,
      leaseToken: null,
      leaseUntil: null,
    },
  });
  const rows = await db.analysisRun.findMany({
    where: { ...ready(now), attempts: { lt: limit } },
    select: { id: true, attempts: true },
    orderBy: [{ availableAt: "asc" }, { id: "asc" }],
    take: 50,
  });
  for (const row of rows) await send(row.id, row.attempts);
}

export async function runAnalysis(
  db: Database,
  id: string,
  generation: number,
) {
  const now = new Date();
  const leaseToken = randomUUID();
  const [run] = await db.analysisRun.updateManyAndReturn({
    where: { id, ...ready(now), attempts: { equals: generation, lt: limit } },
    data: {
      status: "RUNNING",
      attempts: { increment: 1 },
      leaseToken,
      leaseUntil: new Date(now.getTime() + 60_000),
    },
  });
  if (!run) return;
  const { organizationId, observationId, actorId } = run;
  const fence = () => ({
    id,
    leaseToken,
    status: "RUNNING",
    leaseUntil: { gt: new Date() },
  });
  try {
    const { method, versionId, excerpt, keywords, hashtags } =
      await analyzeObservation(db, organizationId, observationId, actorId);
    const changed = await db.analysisRun.updateMany({
      where: { ...fence(), observation: visible(organizationId, actorId) },
      data: {
        status: "SUCCEEDED",
        result: { method, versionId, excerpt, keywords, hashtags },
        finishedAt: new Date(),
        leaseToken: null,
        leaseUntil: null,
        failureCode: null,
      },
    });
    if (!changed.count) throw new NotFoundException();
  } catch (error) {
    const denied = error instanceof NotFoundException;
    const retry = !denied && run.attempts < limit;
    await db.analysisRun.updateMany({
      where: fence(),
      data: {
        status: retry ? "QUEUED" : "FAILED",
        failureCode: denied ? "ACCESS_REVOKED" : "PROCESSING_ERROR",
        availableAt: new Date(Date.now() + 5000 * 2 ** (run.attempts - 1)),
        finishedAt: retry ? null : new Date(),
        leaseToken: null,
        leaseUntil: null,
      },
    });
  }
}

@Controller(
  "organizations/:organizationId/intelligence/observations/:observationId/run",
)
export class AnalysisRunsController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async read(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("observationId", ParseUUIDPipe) observationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const run = await this.db.analysisRun.findFirst({
      where: {
        organizationId,
        observationId,
        actorId: userId,
        observation: visible(organizationId, userId),
      },
      select: overview,
    });
    if (!run) throw new NotFoundException();
    return run;
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async submit(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("observationId", ParseUUIDPipe) observationId: string,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(async (tx) => {
      const current = await tx.contentObservation.findFirst({
        where: {
          id: observationId,
          organizationId,
          ...visible(organizationId, userId),
        },
        select: { id: true },
      });
      if (!current) throw new NotFoundException();
      const scope = { organizationId, observationId, actorId: userId };
      const created = await tx.analysisRun.createMany({
        data: [scope],
        skipDuplicates: true,
      });
      const run = await tx.analysisRun.findUniqueOrThrow({
        where: { organizationId_observationId_actorId: scope },
        select: overview,
      });
      if (created.count) {
        await tx.auditEvent.create({
          data: {
            organizationId,
            actorId: userId,
            action: "analysis.run_queued",
            objectType: "analysisRun",
            objectId: run.id,
            correlationId: String(request.res?.getHeader("x-correlation-id")),
          },
        });
      }
      return run;
    });
  }

  @Post("cancel")
  async cancel(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("observationId", ParseUUIDPipe) observationId: string,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const changed = await this.db.analysisRun.updateMany({
      where: {
        organizationId,
        observationId,
        actorId: userId,
        observation: visible(organizationId, userId),
        status: { in: ["QUEUED", "RUNNING"] },
      },
      data: {
        status: "CANCELLED",
        finishedAt: new Date(),
        leaseToken: null,
        leaseUntil: null,
      },
    });
    if (!changed.count) throw new NotFoundException();
    return { cancelled: true };
  }
}
