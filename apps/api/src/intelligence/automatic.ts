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
import { IsBoolean } from "class-validator";
import type { Request } from "express";
import { randomUUID } from "node:crypto";
import { Database } from "../identity/database";
import { organizationMembership } from "../identity/organizations";
import { SessionAccess } from "../identity/session-access";

class AutomaticPolicyInput {
  @IsBoolean()
  enabled!: boolean;
  @IsBoolean()
  matchedOnly!: boolean;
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
    return policy ?? { enabled: false, matchedOnly: true, version: 0 };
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
      const policy = await tx.automaticAnalysisPolicy.upsert({
        where: { organizationId },
        create: { organizationId, enabled, matchedOnly },
        update: { enabled, matchedOnly, version: { increment: 1 } },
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
