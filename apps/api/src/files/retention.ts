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
  Query,
  Req,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import type { Request } from "express";
import { accountRateLimit } from "../identity/account-rate-limit";
import { verifyPassword } from "../identity/credentials";
import { Database } from "../identity/database";
import { consumeFactor } from "../identity/mfa";
import { organizationMembership } from "../identity/organizations";
import { SessionAccess } from "../identity/session-access";

class RetentionInput {
  @IsInt()
  @Min(0)
  @Max(2147483646)
  expectedVersion!: number;

  @IsInt()
  @Min(30)
  @Max(3650)
  detachedRetentionDays!: number;

  @IsString()
  @Matches(/\S/u)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MaxLength(1024)
  currentPassword!: string;

  @IsOptional()
  @Matches(/^(?:[0-9]{6}|[A-Za-z0-9_-]{22})$/u)
  factor?: string;
}

class HistoryQuery {
  @IsOptional()
  @Matches(/^[1-9][0-9]{0,9}$/u)
  before?: string;
}

const policyFields = {
  id: true,
  version: true,
  detachedRetentionDays: true,
  reason: true,
  effectiveAt: true,
  createdAt: true,
  actorId: true,
} as const;

@Controller("organizations/:organizationId/storage/retention")
export class EvidenceRetentionController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Query() query: HistoryQuery,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    await this.authorize(this.db, organizationId, userId);
    const before = query.before ? Number(query.before) : Infinity;
    const rows = await this.db.evidenceRetentionPolicy.findMany({
      where: {
        organizationId,
        ...(before <= 2147483647 ? { version: { lt: before } } : {}),
      },
      orderBy: { version: "desc" },
      take: 21,
      select: policyFields,
    });
    return {
      policies: rows.slice(0, 20),
      next: rows.length > 20 ? rows[19].version : null,
    };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async publish(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: RetentionInput,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const actor = await this.access.authenticate(request);
    await this.authorize(this.db, organizationId, actor.userId);
    await accountRateLimit(this.db, request, "storage-retention", actor.userId);
    const user = await this.db.user.findUnique({
      where: { id: actor.userId },
      select: { passwordHash: true },
    });
    if (
      !user?.passwordHash ||
      !(await verifyPassword(input.currentPassword, user.passwordHash))
    )
      throw new ForbiddenException();
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${organizationId}::uuid FOR UPDATE`;
      await this.authorize(tx, organizationId, actor.userId);
      const session = await tx.session.findFirst({
        where: {
          id: actor.id,
          userId: actor.userId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          user: {
            disabledAt: null,
            verifiedAt: { not: null },
            passwordHash: user.passwordHash,
          },
        },
        select: {
          user: { select: { mfaCredential: { select: { enabledAt: true } } } },
        },
      });
      if (!session) throw new ForbiddenException();
      const latest = await tx.evidenceRetentionPolicy.findFirst({
        where: { organizationId },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      const version = latest?.version ?? 0;
      if (version !== input.expectedVersion) throw new ConflictException();
      if (
        session.user.mfaCredential?.enabledAt &&
        (!input.factor ||
          !(await consumeFactor(tx, actor.userId, input.factor)))
      )
        throw new ForbiddenException();
      const policy = await tx.evidenceRetentionPolicy.create({
        data: {
          organizationId,
          version: version + 1,
          detachedRetentionDays: input.detachedRetentionDays,
          effectiveAt: new Date(),
          actorId: actor.userId,
          reason: input.reason.trim(),
        },
        select: policyFields,
      });
      await tx.auditEvent.create({
        data: {
          organizationId,
          actorId: actor.userId,
          objectType: "evidenceRetentionPolicy",
          objectId: policy.id,
          action: "storage.retention_policy_published",
          correlationId: String(request.res?.getHeader("x-correlation-id")),
        },
      });
      return policy;
    });
  }

  private async authorize(
    db: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
  ) {
    const membership = await db.membership.findFirst({
      where: {
        organizationId,
        ...organizationMembership(userId, "workspace.manage"),
      },
      select: { userId: true },
    });
    if (!membership) throw new ForbiddenException();
  }
}
