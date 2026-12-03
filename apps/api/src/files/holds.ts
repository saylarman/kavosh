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
  Query,
  Req,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import {
  confirmStoragePassword,
  confirmStorageSession,
  requireStorageManager,
} from "./administration";
import { evidenceResourceScope } from "./policy";
import { lockEvidence } from "./coordination";

class HoldInput {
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

class ReleaseInput extends HoldInput {
  @IsIn([1, 2])
  expectedVersion!: number;
}

const selection = {
  id: true,
  fileId: true,
  actorId: true,
  reason: true,
  createdAt: true,
  release: { select: { actorId: true, reason: true, createdAt: true } },
} as const;

function project(
  hold: Prisma.EvidencePreservationHoldGetPayload<{ select: typeof selection }>,
) {
  return {
    ...hold,
    scope: "evidence-object",
    state: hold.release ? "RELEASED" : "ACTIVE",
    version: hold.release ? 2 : 1,
  };
}

@Controller("organizations/:organizationId/storage/evidence/:fileId/holds")
export class EvidenceHoldsController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("fileId", ParseUUIDPipe) fileId: string,
    @Query("after", new ParseUUIDPipe({ optional: true }))
    after: string | undefined,
    @Req() request: Request,
  ) {
    const actor = await this.access.authenticate(request);
    await requireStorageManager(this.db, organizationId, actor.userId);
    await this.verifyObject(this.db, organizationId, fileId, actor.userId);
    const rows = await this.db.evidencePreservationHold.findMany({
      where: {
        organizationId,
        fileId,
        file: evidenceResourceScope(organizationId, actor.userId),
        ...(after ? { id: { gt: after } } : {}),
      },
      orderBy: { id: "asc" },
      take: 21,
      select: selection,
    });
    return {
      holds: rows.slice(0, 20).map(project),
      next: rows.length > 20 ? rows[19].id : null,
    };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async create(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("fileId", ParseUUIDPipe) fileId: string,
    @Body() input: HoldInput,
    @Req() request: Request,
  ) {
    return this.mutate(
      organizationId,
      fileId,
      input,
      request,
      "create",
      async (tx, actorId) => {
        const hold = await tx.evidencePreservationHold.create({
          data: {
            organizationId,
            fileId,
            actorId,
            reason: input.reason.trim(),
          },
          select: selection,
        });
        return hold;
      },
    );
  }

  @Post(":holdId/release")
  @Header("Cache-Control", "no-store")
  async release(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("fileId", ParseUUIDPipe) fileId: string,
    @Param("holdId", ParseUUIDPipe) holdId: string,
    @Body() input: ReleaseInput,
    @Req() request: Request,
  ) {
    return this.mutate(
      organizationId,
      fileId,
      input,
      request,
      "release",
      async (tx, actorId) => {
        const hold = await tx.evidencePreservationHold.findFirst({
          where: { id: holdId, organizationId, fileId },
          select: selection,
        });
        if (!hold) throw new NotFoundException();
        if (hold.release || input.expectedVersion !== 1)
          throw new ConflictException();
        const release = await tx.evidencePreservationRelease.create({
          data: { holdId, actorId, reason: input.reason.trim() },
          select: selection.release.select,
        });
        return { ...hold, release };
      },
    );
  }

  private async mutate(
    organizationId: string,
    fileId: string,
    input: HoldInput,
    request: Request,
    operation: "create" | "release",
    action: (
      tx: Prisma.TransactionClient,
      actorId: string,
    ) => Promise<
      Prisma.EvidencePreservationHoldGetPayload<{ select: typeof selection }>
    >,
  ) {
    this.access.requireOrigin(request);
    const actor = await this.access.authenticate(request);
    await requireStorageManager(this.db, organizationId, actor.userId);
    await this.verifyObject(this.db, organizationId, fileId, actor.userId);
    const passwordHash = await confirmStoragePassword(
      this.db,
      request,
      actor,
      "storage-hold-" + operation,
      input.currentPassword,
    );
    return this.db.$transaction(async (tx) => {
      await lockEvidence(tx, organizationId, fileId);
      await requireStorageManager(tx, organizationId, actor.userId);
      await this.verifyObject(tx, organizationId, fileId, actor.userId);
      if (
        operation === "create" &&
        (await tx.evidenceDeletion.findUnique({
          where: { organizationId_fileId: { organizationId, fileId } },
          select: { id: true },
        }))
      )
        throw new ConflictException();
      await confirmStorageSession(tx, actor, passwordHash, input.factor);
      const hold = await action(tx, actor.userId);
      await tx.auditEvent.create({
        data: {
          organizationId,
          actorId: actor.userId,
          objectType: "evidencePreservationHold",
          objectId: hold.id,
          action:
            operation === "create"
              ? "storage.evidence_hold_created"
              : "storage.evidence_hold_released",
          correlationId: String(request.res?.getHeader("x-correlation-id")),
        },
      });
      return project(hold);
    });
  }

  private async verifyObject(
    db: Prisma.TransactionClient,
    organizationId: string,
    fileId: string,
    userId: string,
  ) {
    const row = await db.protectedFile.findFirst({
      where: { id: fileId, ...evidenceResourceScope(organizationId, userId) },
      select: { id: true },
    });
    if (!row) throw new NotFoundException();
  }
}
