import {
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from "@nestjs/common";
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
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import {
  confirmStoragePassword,
  confirmStorageSession,
  requireStorageManager,
} from "./administration";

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
    await requireStorageManager(this.db, organizationId, userId);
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
    await requireStorageManager(this.db, organizationId, actor.userId);
    const passwordHash = await confirmStoragePassword(
      this.db,
      request,
      actor,
      "storage-retention",
      input.currentPassword,
    );
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${organizationId}::uuid FOR UPDATE`;
      await requireStorageManager(tx, organizationId, actor.userId);
      await confirmStorageSession(tx, actor, passwordHash, input.factor);
      const latest = await tx.evidenceRetentionPolicy.findFirst({
        where: { organizationId },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      const version = latest?.version ?? 0;
      if (version !== input.expectedVersion) throw new ConflictException();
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
}
