import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { randomUUID } from "node:crypto";
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { nextWorkloadSlot } from "./workload-calendar";
import {
  queueScheduleRecipients,
  revokeScheduleRecipients,
} from "./workload-delegation";
import {
  auditWorkloadExecution,
  workloadMemberName,
} from "./workload-execution";

class ScheduleInput {
  @IsString()
  @Matches(/\S/u)
  @MaxLength(100)
  name!: string;

  @IsIn(["mine", "team", "all"])
  scope!: string;

  @IsIn([7, 30, 90])
  days!: number;

  @IsIn(["fa", "en"])
  locale!: string;

  @IsIn(["xlsx", "pdf"])
  format!: string;

  @IsString()
  @Matches(/^[A-Za-z][A-Za-z0-9_+/-]*$/u)
  @MaxLength(80)
  timezone!: string;

  @IsIn(["daily", "weekly"])
  cadence!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  weekday?: number | null;

  @Matches(/^([01][0-9]|2[0-3]):[0-5][0-9]$/u)
  localTime!: string;
}

class EditSchedule extends ScheduleInput {
  @IsInt()
  @Min(1)
  version!: number;
}

class ChangeState {
  @IsInt()
  @Min(1)
  version!: number;

  @IsIn(["ACTIVE", "PAUSED", "DISABLED"])
  state!: string;
}

const view = {
  id: true,
  name: true,
  scope: true,
  days: true,
  locale: true,
  format: true,
  timezone: true,
  cadence: true,
  weekday: true,
  localTime: true,
  state: true,
  version: true,
  nextRunAt: true,
  lastRunAt: true,
} as const;

function configuration(input: ScheduleInput) {
  const { name, scope, days, locale, format, cadence, localTime } = input;
  const weekday = input.weekday ?? null;
  if ((cadence === "daily") !== (weekday === null))
    throw new BadRequestException("Invalid weekday for cadence");
  let timezone: string;
  try {
    timezone = new Intl.DateTimeFormat("en-US", {
      timeZone: input.timezone,
    }).resolvedOptions().timeZone;
  } catch {
    throw new BadRequestException("Unknown timezone");
  }
  return {
    name: name.trim(),
    scope,
    days,
    locale,
    format,
    cadence,
    timezone,
    weekday,
    localTime,
  };
}

type Owner = { organizationId: string; ownerId: string };

function scheduleAudit(
  tx: Prisma.TransactionClient,
  owner: Owner,
  id: string,
  correlationId: string,
  action: string,
) {
  return tx.auditEvent.create({
    data: {
      organizationId: owner.organizationId,
      actorId: owner.ownerId,
      correlationId,
      action: "reports.schedule_" + action,
      objectType: "workloadSchedule",
      objectId: id,
    },
  });
}

@Controller("organizations/:organizationId/review-cases/reports/schedules")
export class WorkloadScheduleController {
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
    return this.db.workloadSchedule.findMany({
      where: { organizationId, ownerId },
      select: view,
      take: 100,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async create(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() req: Request,
    @Body() input: ScheduleInput,
  ) {
    this.access.requireOrigin(req);
    const { userId: ownerId } = await this.access.authenticate(req);
    const values = configuration(input);
    return this.db.$transaction(async (tx) => {
      await workloadMemberName(tx, organizationId, ownerId);
      const owner = { organizationId, ownerId };
      const row = await tx.workloadSchedule.create({
        data: {
          ...owner,
          ...values,
          nextRunAt: nextWorkloadSlot(values, new Date()),
        },
        select: view,
      });
      await scheduleAudit(
        tx,
        owner,
        row.id,
        String(req.res?.getHeader("x-correlation-id")),
        "created",
      );
      return row;
    });
  }

  @Patch(":id")
  @Header("Cache-Control", "no-store")
  edit(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: Request,
    @Body() input: EditSchedule,
  ) {
    return this.update(
      req,
      organizationId,
      id,
      input.version,
      "edited",
      (row) => {
        const values = configuration(input);
        return {
          ...values,
          nextRunAt:
            row.state === "ACTIVE"
              ? nextWorkloadSlot(values, new Date())
              : null,
        };
      },
    );
  }

  @Post(":id/state")
  @Header("Cache-Control", "no-store")
  state(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: Request,
    @Body() input: ChangeState,
  ) {
    return this.update(
      req,
      organizationId,
      id,
      input.version,
      input.state.toLowerCase(),
      (row) => ({
        state: input.state,
        nextRunAt:
          input.state === "ACTIVE" ? nextWorkloadSlot(row, new Date()) : null,
      }),
    );
  }

  private async update(
    req: Request,
    organizationId: string,
    id: string,
    version: number,
    event: string,
    change: (
      row: Prisma.WorkloadScheduleGetPayload<{ select: typeof view }>,
    ) => Prisma.WorkloadScheduleUpdateManyMutationInput,
  ) {
    this.access.requireOrigin(req);
    const { userId: ownerId } = await this.access.authenticate(req);
    return this.db.$transaction(async (tx) => {
      await workloadMemberName(tx, organizationId, ownerId);
      const owner = { organizationId, ownerId };
      const where = { id, ...owner, version };
      const row = await tx.workloadSchedule.findFirst({ where, select: view });
      if (!row) throw new ConflictException();
      const updated = await tx.workloadSchedule.updateMany({
        where,
        data: { ...change(row), version: { increment: 1 } },
      });
      if (!updated.count) throw new ConflictException();
      await revokeScheduleRecipients(tx, { ...owner, scheduleId: id });
      await scheduleAudit(
        tx,
        owner,
        id,
        String(req.res?.getHeader("x-correlation-id")),
        event,
      );
      return tx.workloadSchedule.findUniqueOrThrow({
        where: { id },
        select: view,
      });
    });
  }
}

/** Advance a due slot and queue one immutable execution in the same transaction. */
export async function scheduleDueWorkloads(db: Database, now = new Date()) {
  const due = await db.workloadSchedule.findMany({
    where: { state: "ACTIVE", nextRunAt: { lte: now } },
    take: 25,
    orderBy: [{ nextRunAt: "asc" }, { id: "asc" }],
  });
  for (const candidate of due) {
    await db.$transaction(async (tx) => {
      const {
        id,
        organizationId,
        ownerId,
        scope,
        days,
        locale,
        format,
        nextRunAt,
        version,
      } = candidate;
      if (!nextRunAt) return;
      const owner = { organizationId, ownerId };
      const where = { id, state: "ACTIVE", nextRunAt, version };
      const correlationId = randomUUID();
      try {
        await workloadMemberName(tx, organizationId, ownerId);
      } catch (error) {
        if (!(error instanceof ForbiddenException)) throw error;
        const stopped = await tx.workloadSchedule.updateMany({
          where,
          data: { state: "PAUSED", nextRunAt: null, version: { increment: 1 } },
        });
        if (stopped.count) {
          await revokeScheduleRecipients(tx, { ...owner, scheduleId: id });
          await scheduleAudit(tx, owner, id, correlationId, "access_paused");
        }
        return;
      }
      const claimed = await tx.workloadSchedule.updateMany({
        where: {
          ...where,
          owner: {
            disabledAt: null,
            verifiedAt: { not: null },
            memberships: { some: { organizationId } },
          },
        },
        data: {
          nextRunAt: nextWorkloadSlot(candidate, now),
          lastRunAt: nextRunAt,
        },
      });
      if (!claimed.count) return;
      const execution = await tx.workloadExecution.create({
        data: {
          ...owner,
          scope,
          days,
          locale,
          format,
          correlationId,
          requestKey: randomUUID(),
          scheduleId: id,
          scheduledFor: nextRunAt,
        },
      });
      await auditWorkloadExecution(tx, execution, "queued");
      for (const recipientExecution of await queueScheduleRecipients(
        tx,
        candidate,
        nextRunAt,
        correlationId,
        randomUUID,
      ))
        await auditWorkloadExecution(tx, recipientExecution, "queued");
    });
  }
}
