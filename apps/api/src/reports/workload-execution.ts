import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from "@nestjs/common";
import { IsIn, IsUUID } from "class-validator";
import { createHash, randomUUID } from "node:crypto";
import { publishWorkloadCompletionNotice } from "../notifications/events";
import type { Request } from "express";
import type { Prisma } from "@prisma/client";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { queryWorkload } from "../review/cases";
import { renderWorkloadXlsx } from "./workload-xlsx";
import { renderWorkloadPdf } from "./workload-pdf";
import {
  assertWorkloadDelegation,
  visibleWorkloadExecution,
} from "./workload-delegation";

class ExecutionInput {
  @IsUUID()
  requestKey!: string;

  @IsIn(["mine", "team", "all"])
  scope!: "mine" | "team" | "all";

  @IsIn([7, 30, 90])
  days!: number;

  @IsIn(["fa", "en"])
  locale!: "fa" | "en";

  @IsIn(["xlsx", "pdf"])
  format!: "xlsx" | "pdf";
}

const publicFields = {
  id: true,
  scope: true,
  days: true,
  locale: true,
  format: true,
  status: true,
  attempts: true,
  createdAt: true,
  finishedAt: true,
  failureCode: true,
  exportId: true,
  scheduleId: true,
  scheduledFor: true,
} as const;
const leaseDuration = 120_000;
const maxAttempts = 3;

export async function workloadMemberName(
  db: Prisma.TransactionClient,
  organizationId: string,
  ownerId: string,
) {
  const member = await db.membership.findFirst({
    where: {
      organizationId,
      userId: ownerId,
      user: { disabledAt: null, verifiedAt: { not: null } },
    },
    select: { organization: { select: { name: true } } },
  });
  if (!member) throw new ForbiddenException();
  return member.organization.name;
}

export async function auditWorkloadExecution(
  db: Prisma.TransactionClient,
  row: {
    id: string;
    organizationId: string;
    ownerId: string;
    correlationId: string;
  },
  event: string,
) {
  await db.auditEvent.create({
    data: {
      organizationId: row.organizationId,
      actorId: row.ownerId,
      correlationId: row.correlationId,
      action: "reports.execution_" + event,
      objectType: "workloadExecution",
      objectId: row.id,
    },
  });
}

@Controller("organizations/:organizationId/review-cases/reports/executions")
export class WorkloadExecutionController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() req: Request,
  ) {
    const { userId: ownerId } = await this.access.authenticate(req);
    await workloadMemberName(this.db, organizationId, ownerId);
    return this.db.workloadExecution.findMany({
      where: {
        organizationId,
        ownerId,
        ...visibleWorkloadExecution(organizationId),
      },
      select: publicFields,
      take: 30,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async submit(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() req: Request,
    @Body() input: ExecutionInput,
  ) {
    this.access.requireOrigin(req);
    const { userId: ownerId } = await this.access.authenticate(req);
    return this.db.$transaction(async (tx) => {
      await workloadMemberName(tx, organizationId, ownerId);
      const { requestKey, scope, days, locale, format } = input;
      const ownerRequest = { organizationId, ownerId, requestKey };
      const id = randomUUID();
      const correlationId = String(req.res?.getHeader("x-correlation-id"));
      const inserted = await tx.workloadExecution.createMany({
        data: {
          id,
          ...ownerRequest,
          correlationId,
          scope,
          days,
          locale,
          format,
        },
        skipDuplicates: true,
      });
      const row = await tx.workloadExecution.findUniqueOrThrow({
        where: { organizationId_ownerId_requestKey: ownerRequest },
        select: publicFields,
      });
      if (
        row.scope !== scope ||
        row.days !== days ||
        row.locale !== locale ||
        row.format !== format
      )
        throw new ConflictException();
      if (inserted.count)
        await auditWorkloadExecution(
          tx,
          { id, organizationId, ownerId, correlationId },
          "queued",
        );
      return row;
    });
  }

  @Post(":id/cancel")
  @Header("Cache-Control", "no-store")
  async cancel(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.transition(organizationId, id, req, false);
  }

  @Post(":id/retry")
  @Header("Cache-Control", "no-store")
  async retry(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.transition(organizationId, id, req, true);
  }

  private async transition(
    organizationId: string,
    id: string,
    req: Request,
    retry: boolean,
  ) {
    this.access.requireOrigin(req);
    const { userId: ownerId } = await this.access.authenticate(req);
    return this.db.$transaction(async (tx) => {
      await workloadMemberName(tx, organizationId, ownerId);
      const changed = await tx.workloadExecution.updateMany({
        where: {
          id,
          organizationId,
          ownerId,
          ...visibleWorkloadExecution(organizationId),
          status: { in: retry ? ["FAILED"] : ["QUEUED", "RUNNING"] },
        },
        data: {
          status: retry ? "QUEUED" : "CANCELLED",
          generation: { increment: 1 },
          leaseId: null,
          leaseUntil: null,
          failureCode: null,
          finishedAt: retry ? null : new Date(),
          ...(retry ? { attempts: 0 } : {}),
        },
      });
      if (changed.count !== 1) throw new ConflictException();
      await auditWorkloadExecution(
        tx,
        {
          id,
          organizationId,
          ownerId,
          correlationId: String(req.res?.getHeader("x-correlation-id")),
        },
        retry ? "retried" : "cancelled",
      );
      return tx.workloadExecution.findUniqueOrThrow({
        where: { id },
        select: publicFields,
      });
    });
  }
}

export async function dispatchWorkloadExecutions(
  db: Database,
  enqueue: (id: string, generation: number) => Promise<unknown>,
) {
  const now = new Date();
  const expired = await db.workloadExecution.findMany({
    where: { status: "RUNNING", leaseUntil: { lte: now } },
    orderBy: { leaseUntil: "asc" },
    take: 25,
  });
  for (const row of expired) {
    await db.$transaction(async (tx) => {
      const terminal = row.attempts >= maxAttempts;
      const changed = await tx.workloadExecution.updateMany({
        where: {
          id: row.id,
          generation: row.generation,
          leaseId: row.leaseId,
          status: "RUNNING",
          leaseUntil: { lte: now },
        },
        data: {
          status: terminal ? "FAILED" : "QUEUED",
          generation: { increment: 1 },
          leaseId: null,
          leaseUntil: null,
          failureCode: "LEASE_EXPIRED",
          finishedAt: terminal ? now : null,
        },
      });
      if (changed.count)
        await auditWorkloadExecution(
          tx,
          row,
          terminal ? "failed" : "recovered",
        );
    });
  }
  const queued = await db.workloadExecution.findMany({
    where: { status: "QUEUED" },
    take: 25,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, generation: true },
  });
  for (const row of queued) await enqueue(row.id, row.generation);
}

class LostWorkloadLease extends Error {}

export async function runWorkloadExecution(
  db: Database,
  id: string,
  generation: number,
) {
  const leaseId = randomUUID();
  const lease = { id, generation, leaseId, status: "RUNNING" };
  const row = await db.$transaction(async (tx) => {
    const changed = await tx.workloadExecution.updateMany({
      where: { id, generation, status: "QUEUED" },
      data: {
        leaseId,
        leaseUntil: new Date(Date.now() + leaseDuration),
        status: "RUNNING",
        attempts: { increment: 1 },
        failureCode: null,
      },
    });
    if (!changed.count) return null;
    const claimed = await tx.workloadExecution.findUniqueOrThrow({
      where: { id },
    });
    await auditWorkloadExecution(tx, claimed, "started");
    return claimed;
  });
  if (!row) return;
  try {
    const { organizationId, ownerId } = row;
    const organization = await workloadMemberName(db, organizationId, ownerId);
    await assertWorkloadDelegation(db, row);
    const time = new Date();
    const projection = (db: Prisma.TransactionClient) =>
      queryWorkload(db, organizationId, ownerId, row.scope, String(row.days), {
        now: time,
        includeProvenance: true,
      });
    const data = await projection(db);
    const input = {
      ...data,
      organization,
      createdAt: time,
      scope: row.scope as ExecutionInput["scope"],
      locale: row.locale as ExecutionInput["locale"],
    };
    const artifact =
      row.format === "pdf"
        ? await renderWorkloadPdf(input)
        : renderWorkloadXlsx(input);
    await db.$transaction(
      async (tx) => {
        await assertWorkloadDelegation(tx, row);
        const currentName = await workloadMemberName(
          tx,
          organizationId,
          ownerId,
        );
        const current = await projection(tx);
        if (
          currentName !== organization ||
          current.provenance !== data.provenance ||
          current.active !== data.active ||
          current.completed !== data.completed ||
          current.overdue !== data.overdue
        )
          throw new ForbiddenException();
        const record = await tx.workloadExport.create({
          data: {
            organizationId,
            ownerId,
            scope: row.scope,
            days: row.days,
            snapshot: data,
            format: row.format,
            artifact: Uint8Array.from(artifact),
            checksum: createHash("sha256").update(artifact).digest("hex"),
            createdAt: time,
          },
          select: { id: true },
        });
        const updated = await tx.workloadExecution.updateMany({
          where: { ...lease, leaseUntil: { gt: new Date() } },
          data: {
            status: "COMPLETED",
            leaseId: null,
            leaseUntil: null,
            finishedAt: new Date(),
            exportId: record.id,
          },
        });
        if (!updated.count) throw new LostWorkloadLease();
        await auditWorkloadExecution(tx, row, "completed");
        await publishWorkloadCompletionNotice(tx, {
          organizationId,
          workloadExecutionId: id,
          recipientId: ownerId,
        });
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    if (error instanceof LostWorkloadLease) return;
    await db.$transaction(async (tx) => {
      const denied = error instanceof ForbiddenException;
      const terminal = denied || row.attempts >= maxAttempts;
      const updated = await tx.workloadExecution.updateMany({
        where: { ...lease, leaseUntil: { gt: new Date() } },
        data: {
          status: terminal ? "FAILED" : "QUEUED",
          generation: { increment: 1 },
          leaseId: null,
          leaseUntil: null,
          failureCode: denied ? "ACCESS_REVOKED" : "GENERATION_FAILED",
          finishedAt: terminal ? new Date() : null,
        },
      });
      if (updated.count)
        await auditWorkloadExecution(tx, row, terminal ? "failed" : "requeued");
    });
  }
}
