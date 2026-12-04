import type { Prisma } from "@prisma/client";
import { IsString, Length, Matches } from "class-validator";
import {
  executeClaude,
  claudeModel,
  claudeObservationScope,
  promptVersion,
  canRunClaude,
} from "./claude-run";
import {
  BadRequestException,
  ForbiddenException,
  Body,
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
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
class CorrectionInput {
  @IsString()
  @Length(1, 2000)
  @Matches(/\S/u)
  summary!: string;
  @IsString()
  @Length(1, 1000)
  @Matches(/\S/u)
  reason!: string;
}

const correctionView = {
  id: true,
  actorId: true,
  summary: true,
  reason: true,
  createdAt: true,
} as const;

const overview = {
  corrections: {
    select: correctionView,
    orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
    take: 20,
  },
  id: true,
  status: true,
  result: true,
  mode: true,
  model: true,
  promptVersion: true,
  automaticPolicyVersion: true,
  failureCode: true,
  attempts: true,
  createdAt: true,
  finishedAt: true,
} satisfies Prisma.AnalysisRunSelect;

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
  provider?: Parameters<typeof executeClaude>[3],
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
  if (run.mode === "CLAUDE") {
    let result = await executeClaude(db, run, leaseToken, provider);
    if (result && !(await canRunClaude(db, organizationId, actorId)))
      result = null;
    const stored = await db.analysisRun.updateMany({
      where: result
        ? { ...fence(), observation: claudeObservationScope(run) }
        : fence(),
      data: {
        status: result ? "SUCCEEDED" : "FAILED",
        result: result ?? undefined,
        failureCode: result ? null : "CLAUDE_UNAVAILABLE",
        finishedAt: new Date(),
        leaseToken: null,
        leaseUntil: null,
      },
    });
    if (!stored.count) {
      await db.analysisRun.updateMany({
        where: fence(),
        data: {
          status: "FAILED",
          failureCode: "ACCESS_REVOKED",
          finishedAt: new Date(),
          leaseToken: null,
          leaseUntil: null,
        },
      });
    }
    return;
  }
  try {
    const policyVersion = run.automaticPolicyVersion;
    const automatic =
      policyVersion === null
        ? {}
        : {
            state: "ACTIVE" as const,
            ownerId: actorId,
            organization: {
              automaticAnalysisPolicy: {
                enabled: true,
                version: policyVersion,
              },
            },
          };
    const observation = {
      version: {
        content: {
          source: {
            ...authorizedSource(organizationId, actorId),
            ...automatic,
          },
        },
      },
    };
    if (
      policyVersion !== null &&
      !(await db.contentObservation.findFirst({
        where: { id: observationId, ...observation },
        select: { id: true },
      }))
    )
      throw new NotFoundException();
    const { method, versionId, excerpt, keywords, hashtags } =
      await analyzeObservation(db, organizationId, observationId, actorId);
    const changed = await db.analysisRun.updateMany({
      where: { ...fence(), observation },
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
    @Query("mode") requestedMode: unknown,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const mode = readMode(requestedMode);
    const run = await this.db.analysisRun.findFirst({
      where: {
        organizationId,
        observationId,
        actorId: userId,
        mode,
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
    @Query("mode") requestedMode: unknown,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const mode = readMode(requestedMode);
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
      const scope = { organizationId, observationId, actorId: userId, mode };
      if (
        mode === "CLAUDE" &&
        !(await canRunClaude(tx, organizationId, userId))
      )
        throw new ForbiddenException();
      const created = await tx.analysisRun.createMany({
        data: [
          mode === "CLAUDE"
            ? { ...scope, model: claudeModel, promptVersion }
            : scope,
        ],
        skipDuplicates: true,
      });
      if (!created.count && mode === "DETERMINISTIC")
        await tx.analysisRun.updateMany({
          where: {
            ...scope,
            status: "FAILED",
            failureCode: "ACCESS_REVOKED",
            automaticPolicyVersion: { not: null },
          },
          data: {
            automaticPolicyVersion: null,
            status: "QUEUED",
            failureCode: null,
            finishedAt: null,
            availableAt: new Date(),
            attempts: 0,
          },
        });
      const run = await tx.analysisRun.findUniqueOrThrow({
        where: { organizationId_observationId_actorId_mode: scope },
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

  @Post("corrections")
  async correct(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("observationId", ParseUUIDPipe) observationId: string,
    @Req() request: Request,
    @Body() input: CorrectionInput,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(async (tx) => {
      const run = await tx.analysisRun.findFirst({
        where: {
          organizationId,
          observationId,
          actorId: userId,
          mode: "CLAUDE",
          status: "SUCCEEDED",
          observation: visible(organizationId, userId),
        },
        select: { id: true },
      });
      if (!run) throw new NotFoundException();
      const correction = await tx.analysisCorrection.create({
        data: {
          organizationId,
          runId: run.id,
          actorId: userId,
          summary: input.summary.trim(),
          reason: input.reason.trim(),
        },
        select: correctionView,
      });
      await tx.auditEvent.create({
        data: {
          organizationId,
          actorId: userId,
          action: "analysis.human_corrected",
          objectType: "analysisCorrection",
          objectId: correction.id,
          correlationId: String(request.res?.getHeader("x-correlation-id")),
        },
      });
      return correction;
    });
  }

  @Post("cancel")
  async cancel(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("observationId", ParseUUIDPipe) observationId: string,
    @Query("mode") requestedMode: unknown,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const mode = readMode(requestedMode);
    const changed = await this.db.analysisRun.updateMany({
      where: {
        organizationId,
        observationId,
        actorId: userId,
        mode,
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

function readMode(value: unknown) {
  if (value === undefined || value === "DETERMINISTIC") return "DETERMINISTIC";
  if (value === "CLAUDE") return "CLAUDE";
  throw new BadRequestException("Unknown analysis mode");
}
