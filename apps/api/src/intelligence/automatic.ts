import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { IsBoolean, IsOptional, IsUUID } from "class-validator";
import type { Request } from "express";
import { randomUUID } from "node:crypto";
import { canRunClaude, claudeModel, promptVersion } from "./claude-run";
import { authorizedSource } from "./ranking";
import { Database } from "../identity/database";
import { organizationMembership } from "../identity/organizations";
import { SessionAccess } from "../identity/session-access";

class AutomaticPolicyInput {
  @IsBoolean()
  enabled!: boolean;
  @IsBoolean()
  matchedOnly!: boolean;
  @IsOptional()
  @IsUUID()
  claudeSourceId?: string | null;
}

@Controller("organizations/:organizationId/intelligence/automatic")
export class AutomaticAnalysisController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async read(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() req: Request,
  ) {
    const { userId } = await this.access.authenticate(req);
    await requireManager(this.db, organizationId, userId);
    const policy = await this.db.automaticAnalysisPolicy.findUnique({
      where: { organizationId },
    });
    return (
      policy ?? {
        enabled: false,
        matchedOnly: true,
        claudeSourceId: null,
        version: 0,
      }
    );
  }

  @Get("activity")
  @Header("Cache-Control", "no-store")
  async activity(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() req: Request,
  ) {
    const { userId } = await this.access.authenticate(req);
    return this.db.$transaction(
      async (tx) => {
        await requireManager(tx, organizationId, userId);
        const to = new Date();
        const from = new Date(to.getTime() - 30 * 86_400_000);
        const where: Prisma.AnalysisRunWhereInput = {
          organizationId,
          actorId: userId,
          automaticPolicyVersion: { not: null },
          createdAt: { gte: from, lte: to },
          observation: {
            version: {
              content: { source: authorizedSource(organizationId, userId) },
            },
          },
        };
        const counts = await tx.analysisRun.groupBy({
          by: ["mode", "status"],
          where,
          _count: { _all: true },
          orderBy: [{ mode: "asc" }, { status: "asc" }],
        });
        const recent = await tx.analysisRun.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 10,
          select: {
            id: true,
            observationId: true,
            mode: true,
            status: true,
            attempts: true,
            createdAt: true,
            finishedAt: true,
            automaticPolicyVersion: true,
          },
        });
        return {
          from,
          to,
          counts: counts.map(({ mode, status, _count }) => ({
            mode,
            status,
            count: _count._all,
          })),
          recent,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Put()
  @Header("Cache-Control", "no-store")
  async update(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: AutomaticPolicyInput,
    @Req() req: Request,
  ) {
    this.access.requireOrigin(req);
    const { userId } = await this.access.authenticate(req);
    return this.db.$transaction(async (tx) => {
      await requireManager(tx, organizationId, userId);
      const { enabled, matchedOnly } = input;
      const claudeSourceId = input.claudeSourceId ?? null;
      if (
        claudeSourceId &&
        (!(await canRunClaude(tx, organizationId, userId)) ||
          !(await tx.monitoringSource.findFirst({
            where: {
              ...authorizedSource(organizationId, userId),
              id: claudeSourceId,
              provider: "INSTAGRAM",
              ownerId: userId,
              state: "ACTIVE",
            },
            select: { id: true },
          })))
      )
        throw new ForbiddenException();
      const policy = await tx.automaticAnalysisPolicy.upsert({
        where: { organizationId },
        create: { organizationId, enabled, matchedOnly, claudeSourceId },
        update: {
          enabled,
          matchedOnly,
          claudeSourceId,
          version: { increment: 1 },
        },
      });
      await tx.auditEvent.create({
        data: {
          organizationId,
          actorId: userId,
          action: "intelligence.automatic_policy_changed",
          objectType: "automaticAnalysisPolicy",
          objectId: organizationId,
          correlationId: String(req.res?.getHeader("x-correlation-id")),
        },
      });
      return policy;
    });
  }
}

async function requireManager(
  tx: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
) {
  if (
    !(await tx.membership.findFirst({
      where: {
        organizationId,
        ...organizationMembership(userId, "workspace.manage"),
      },
      select: { userId: true },
    }))
  )
    throw new ForbiddenException();
}

export async function queueAutomaticAnalysis(
  tx: Prisma.TransactionClient,
  organizationId: string,
  observationId: string,
  actorId: string,
  ownerRuleMatched: boolean,
) {
  const policy = await tx.automaticAnalysisPolicy.findUnique({
    where: { organizationId },
  });
  if (!policy?.enabled || (policy.matchedOnly && !ownerRuleMatched)) return;
  const id = randomUUID();
  const result = await tx.analysisRun.createMany({
    data: [
      {
        id,
        organizationId,
        observationId,
        actorId,
        mode: "DETERMINISTIC",
        automaticPolicyVersion: policy.version,
      },
    ],
    skipDuplicates: true,
  });
  if (
    policy.claudeSourceId &&
    (await canRunClaude(tx, organizationId, actorId)) &&
    (await tx.contentObservation.findFirst({
      where: {
        id: observationId,
        organizationId,
        version: {
          content: {
            source: {
              ...authorizedSource(organizationId, actorId),
              id: policy.claudeSourceId,
              provider: "INSTAGRAM",
              ownerId: actorId,
              state: "ACTIVE",
            },
          },
        },
      },
      select: { id: true },
    }))
  ) {
    const externalId = randomUUID();
    const external = await tx.analysisRun.createMany({
      data: [
        {
          organizationId,
          observationId,
          actorId,
          mode: "CLAUDE",
          model: claudeModel,
          promptVersion,
          automaticPolicyVersion: policy.version,
          id: externalId,
        },
      ],
      skipDuplicates: true,
    });
    if (external.count) {
      await tx.auditEvent.create({
        data: {
          organizationId,
          actorId,
          action: "analysis.automatic_run_queued",
          objectType: "analysisRun",
          objectId: externalId,
          correlationId: randomUUID(),
        },
      });
    }
  }
  if (result.count)
    await tx.auditEvent.create({
      data: {
        organizationId,
        actorId,
        action: "analysis.automatic_run_queued",
        objectType: "analysisRun",
        objectId: id,
        correlationId: randomUUID(),
      },
    });
}
