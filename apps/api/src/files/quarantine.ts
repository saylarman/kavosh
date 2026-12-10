import {
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseIntPipe,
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
import { lockEvidence } from "./coordination";
import { protectedResourceInspectionScope } from "./policy";

class QuarantineInput {
  @IsInt()
  @Min(0)
  @Max(2_147_483_646)
  expectedVersion!: number;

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

function providerFile(organizationId: string, userId: string, fileId: string) {
  return {
    ...protectedResourceInspectionScope(organizationId, userId),
    id: fileId,
    caseId: null,
    detachedAt: null,
  };
}

const stateFields = { quarantinedAt: true, quarantineVersion: true } as const;
const pageSize = 20;

@Controller(
  "organizations/:organizationId/storage/provider-files/:fileId/quarantine",
)
export class ProviderFileQuarantineController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async history(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("fileId", ParseUUIDPipe) fileId: string,
    @Query("before", new ParseIntPipe({ optional: true }))
    before: number | undefined,
    @Req() request: Request,
  ) {
    const actor = await this.access.authenticate(request);
    const scope = providerFile(organizationId, actor.userId, fileId);
    return this.db.$transaction(
      async (tx) => {
        await requireStorageManager(tx, organizationId, actor.userId);
        const file = await tx.protectedFile.findFirst({
          where: scope,
          select: stateFields,
        });
        if (!file) throw new NotFoundException();
        const page = await tx.protectedFileQuarantineEvent.findMany({
          where: {
            organizationId,
            fileId,
            file: scope,
            ...(before !== undefined ? { version: { lt: before } } : {}),
          },
          select: { version: true, state: true, reason: true, createdAt: true },
          orderBy: { version: "desc" },
          take: pageSize + 1,
        });
        return {
          ...file,
          events: page.slice(0, pageSize),
          nextBefore:
            page.length > pageSize ? page[pageSize - 1].version : null,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Post(":operation")
  @Header("Cache-Control", "no-store")
  async change(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("fileId", ParseUUIDPipe) fileId: string,
    @Param("operation") operation: string,
    @Body() input: QuarantineInput,
    @Req() request: Request,
  ) {
    if (operation !== "isolate" && operation !== "release")
      throw new NotFoundException();
    this.access.requireOrigin(request);
    const actor = await this.access.authenticate(request);
    await requireStorageManager(this.db, organizationId, actor.userId);
    const scope = providerFile(organizationId, actor.userId, fileId);
    if (
      !(await this.db.protectedFile.findFirst({
        where: scope,
        select: { id: true },
      }))
    )
      throw new NotFoundException();
    const passwordHash = await confirmStoragePassword(
      this.db,
      request,
      actor,
      "storage-quarantine-" + operation,
      input.currentPassword,
    );
    return this.db.$transaction(async (tx) => {
      await lockEvidence(tx, organizationId, fileId);
      await requireStorageManager(tx, organizationId, actor.userId);
      const file = await tx.protectedFile.findFirst({
        where: scope,
        select: stateFields,
      });
      if (!file) throw new NotFoundException();
      const quarantine = operation === "isolate";
      if (
        file.quarantineVersion !== input.expectedVersion ||
        Boolean(file.quarantinedAt) === quarantine
      )
        throw new ConflictException();
      await confirmStorageSession(tx, actor, passwordHash, input.factor);
      const now = new Date();
      const [updated] = await tx.protectedFile.updateManyAndReturn({
        where: { ...scope, quarantineVersion: file.quarantineVersion },
        data: {
          quarantinedAt: quarantine ? now : null,
          quarantineVersion: { increment: 1 },
        },
        select: stateFields,
      });
      if (!updated) throw new ConflictException();
      if (quarantine) {
        await tx.protectedFileGrant.updateMany({
          where: { organizationId, fileId, usedAt: null },
          data: { usedAt: now },
        });
      }
      const event = await tx.protectedFileQuarantineEvent.create({
        data: {
          organizationId,
          fileId,
          actorId: actor.userId,
          version: updated.quarantineVersion,
          state: quarantine ? "QUARANTINED" : "RELEASED",
          reason: input.reason.trim(),
        },
        select: { id: true },
      });
      await tx.auditEvent.create({
        data: {
          organizationId,
          actorId: actor.userId,
          objectType: "protectedFileQuarantineEvent",
          objectId: event.id,
          action: quarantine
            ? "storage.provider_file_quarantined"
            : "storage.provider_file_released",
          correlationId: String(request.res?.getHeader("x-correlation-id")),
        },
      });
      return updated;
    });
  }
}
