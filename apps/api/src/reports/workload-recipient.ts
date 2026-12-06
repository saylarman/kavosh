import {
  Body,
  ConflictException,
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
import { Prisma } from "@prisma/client";
import { IsEmail, IsIn, IsInt, IsUUID, MaxLength, Min } from "class-validator";
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { maxScheduleRecipients } from "./workload-delegation";
import { workloadMemberName } from "./workload-execution";

class Offer {
  @IsUUID()
  scheduleId!: string;

  @IsInt()
  @Min(1)
  scheduleVersion!: number;

  @IsEmail()
  @MaxLength(254)
  recipientEmail!: string;
}

class Decide {
  @IsInt()
  @Min(1)
  version!: number;

  @IsIn(["ACCEPTED", "REVOKED"])
  state!: "ACCEPTED" | "REVOKED";
}

const view = {
  id: true,
  ownerId: true,
  recipientId: true,
  recipient: { select: { email: true } },
  state: true,
  version: true,
  scheduleVersion: true,
  schedule: {
    select: {
      id: true,
      state: true,
      version: true,
      scope: true,
      days: true,
      format: true,
      locale: true,
      cadence: true,
    },
  },
} as const;

type Grant = Prisma.WorkloadRecipientGrantGetPayload<{ select: typeof view }>;

function safeGrant(row: Grant, actorId: string) {
  const { schedule, ...grant } = row;
  const outgoing = grant.ownerId === actorId;
  const live =
    schedule.version === grant.scheduleVersion &&
    schedule.state === "ACTIVE" &&
    grant.state !== "REVOKED";
  const { scope, days, format, locale, cadence } = schedule;
  return {
    id: grant.id,
    direction: outgoing ? "OUTGOING" : "INCOMING",
    ...(outgoing
      ? {
          scheduleId: schedule.id,
          recipientId: grant.recipientId,
          recipientEmail: grant.recipient.email,
        }
      : {}),
    state: live ? grant.state : "REVOKED",
    version: grant.version,
    ...(live ? { scope, days, format, locale, cadence } : {}),
  };
}

function auditGrant(
  tx: Prisma.TransactionClient,
  organizationId: string,
  actorId: string,
  grantId: string,
  action: string,
  req: Request,
) {
  return tx.auditEvent.create({
    data: {
      organizationId,
      actorId,
      correlationId: String(req.res?.getHeader("x-correlation-id")),
      action: "reports.workload_delegation_" + action,
      objectType: "workloadRecipientGrant",
      objectId: grantId,
    },
  });
}

@Controller(
  "organizations/:organizationId/review-cases/reports/recipient-grants",
)
export class WorkloadRecipientController {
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
    const { userId } = await this.access.authenticate(req);
    await workloadMemberName(this.db, organizationId, userId);
    const rows = await this.db.workloadRecipientGrant.findMany({
      where: {
        organizationId,
        OR: [
          { ownerId: userId },
          {
            recipientId: userId,
            owner: {
              disabledAt: null,
              verifiedAt: { not: null },
              memberships: { some: { organizationId } },
            },
          },
        ],
      },
      select: view,
      orderBy: [{ state: "asc" }, { createdAt: "desc" }, { id: "desc" }],
      take: 100,
    });
    return rows.map((row) => safeGrant(row, userId));
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async offer(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: Offer,
    @Req() req: Request,
  ) {
    this.access.requireOrigin(req);
    const { userId: ownerId } = await this.access.authenticate(req);
    try {
      return await this.db.$transaction(
        async (tx) => {
          await workloadMemberName(tx, organizationId, ownerId);
          const schedule = await tx.workloadSchedule.findFirst({
            where: {
              id: input.scheduleId,
              organizationId,
              ownerId,
              version: input.scheduleVersion,
              state: "ACTIVE",
            },
            select: { id: true },
          });
          if (!schedule) throw new NotFoundException();
          const recipient = await tx.user.findFirst({
            where: {
              email: input.recipientEmail.trim().toLowerCase(),
              id: { not: ownerId },
              disabledAt: null,
              verifiedAt: { not: null },
              memberships: { some: { organizationId } },
            },
            select: { id: true },
          });
          if (!recipient) throw new NotFoundException();
          const scope = {
            organizationId,
            ownerId,
            scheduleId: schedule.id,
            scheduleVersion: input.scheduleVersion,
          };
          if (
            (await tx.workloadRecipientGrant.count({
              where: { ...scope, state: { in: ["OFFERED", "ACCEPTED"] } },
            })) >= maxScheduleRecipients
          )
            throw new ConflictException();
          const grant = await tx.workloadRecipientGrant.create({
            data: { ...scope, recipientId: recipient.id },
            select: view,
          });
          await auditGrant(
            tx,
            organizationId,
            ownerId,
            grant.id,
            "offered",
            req,
          );
          return safeGrant(grant, ownerId);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2034"].includes(error.code)
      )
        throw new ConflictException();
      throw error;
    }
  }

  @Post(":id/decision")
  @Header("Cache-Control", "no-store")
  async decide(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: Decide,
    @Req() req: Request,
  ) {
    this.access.requireOrigin(req);
    const { userId } = await this.access.authenticate(req);
    return this.db.$transaction(
      async (tx) => {
        await workloadMemberName(tx, organizationId, userId);
        const where = {
          id,
          organizationId,
          OR: [{ ownerId: userId }, { recipientId: userId }],
        };
        const row = await tx.workloadRecipientGrant.findFirst({
          where,
          select: view,
        });
        if (!row) throw new NotFoundException();
        if (
          row.version !== input.version ||
          row.state === "REVOKED" ||
          (input.state === "ACCEPTED" &&
            (row.state !== "OFFERED" ||
              row.recipientId !== userId ||
              row.schedule.state !== "ACTIVE" ||
              row.scheduleVersion !== row.schedule.version))
        )
          throw new ConflictException();
        if (input.state === "ACCEPTED")
          await workloadMemberName(tx, organizationId, row.ownerId);
        const changed = await tx.workloadRecipientGrant.updateMany({
          where: { ...where, version: input.version },
          data: {
            state: input.state,
            version: { increment: 1 },
            ...(input.state === "ACCEPTED"
              ? { acceptedAt: new Date() }
              : { revokedAt: new Date() }),
          },
        });
        if (!changed.count) throw new ConflictException();
        await auditGrant(
          tx,
          organizationId,
          userId,
          id,
          input.state.toLowerCase(),
          req,
        );
        return safeGrant(
          await tx.workloadRecipientGrant.findUniqueOrThrow({
            where: { id },
            select: view,
          }),
          userId,
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}
