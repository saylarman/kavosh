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
  ServiceUnavailableException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import {
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";
import { randomUUID } from "node:crypto";
import type { Request } from "express";
import { FilesystemStorage } from "../../../../packages/storage/filesystem";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import {
  confirmStoragePassword,
  confirmStorageSession,
  requireStorageManager,
} from "./administration";
import { lockEvidence } from "./coordination";
import { evidenceResourceScope } from "./policy";

class DeleteEvidenceInput {
  @IsISO8601({ strict: true })
  expectedDetachedAt!: string;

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

const publicFields = {
  id: true,
  state: true,
  attempts: true,
  policyVersion: true,
  eligibleAt: true,
  createdAt: true,
  completedAt: true,
  leaseUntil: true,
  failure: true,
} as const;
const dayMs = 86_400_000;
const terminal = ["DELETED", "MISSING", "RECONCILIATION_REQUIRED"];

function isMissing(error: unknown) {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

@Controller("organizations/:organizationId/storage/evidence/:fileId/deletion")
export class EvidenceDeletionController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async history(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("fileId", ParseUUIDPipe) fileId: string,
    @Req() req: Request,
  ) {
    const actor = await this.access.authenticate(req);
    await requireStorageManager(this.db, organizationId, actor.userId);
    return (
      await this.scopedFile(this.db, organizationId, fileId, actor.userId)
    ).deletion;
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async remove(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("fileId", ParseUUIDPipe) fileId: string,
    @Req() req: Request,
    @Body() input: DeleteEvidenceInput,
  ) {
    this.access.requireOrigin(req);
    const actor = await this.access.authenticate(req);
    await requireStorageManager(this.db, organizationId, actor.userId);
    const candidate = await this.scopedFile(
      this.db,
      organizationId,
      fileId,
      actor.userId,
    );
    if (
      !candidate.detachedAt ||
      +candidate.detachedAt !== Date.parse(input.expectedDetachedAt) ||
      candidate.holds.length
    )
      throw new ConflictException();
    const passwordHash = await confirmStoragePassword(
      this.db,
      req,
      actor,
      "storage-evidence-delete",
      input.currentPassword,
    );
    const root = process.env.KAVOSH_STORAGE_ROOT;
    if (!root) throw new ServiceUnavailableException();
    const storage = await FilesystemStorage.inspect(
      root,
      5 * 1024 * 1024,
    ).catch(() => {
      throw new ServiceUnavailableException();
    });
    const leaseId = randomUUID();
    const correlationId = String(req.res?.getHeader("x-correlation-id"));
    const finished = await this.db.$transaction(async (tx) => {
      await lockEvidence(tx, organizationId, fileId);
      await requireStorageManager(tx, organizationId, actor.userId);
      await confirmStorageSession(tx, actor, passwordHash, input.factor);
      const file = await this.scopedFile(
        tx,
        organizationId,
        fileId,
        actor.userId,
      );
      if (
        !file.detachedAt ||
        +file.detachedAt !== Date.parse(input.expectedDetachedAt)
      )
        throw new ConflictException();
      if (file.deletion && terminal.includes(file.deletion.state))
        return file.deletion;
      if (file.holds.length) throw new ConflictException();
      const policy = await tx.evidenceRetentionPolicy.findFirst({
        where: { organizationId, effectiveAt: { lte: file.detachedAt } },
        orderBy: [{ effectiveAt: "desc" }, { version: "desc" }],
        select: { version: true, detachedRetentionDays: true },
      });
      if (!policy) throw new ConflictException();
      // The one-day safety grace is additional to the historical policy minimum.
      const eligibleAt = new Date(
        +file.detachedAt + (policy.detachedRetentionDays + 1) * dayMs,
      );
      const now = new Date();
      if (eligibleAt > now) throw new ConflictException();
      const key = { organizationId_fileId: { organizationId, fileId } };
      const prior = await tx.evidenceDeletion.findUnique({ where: key });
      if (prior?.leaseUntil && prior.leaseUntil > now)
        throw new ConflictException();
      const claim = {
        state: "DELETING",
        leaseId,
        leaseUntil: new Date(+now + 60_000),
        failure: null,
      };
      const operation = await tx.evidenceDeletion.upsert({
        where: key,
        create: {
          ...claim,
          organizationId,
          fileId,
          detachedAt: file.detachedAt,
          policyVersion: policy.version,
          eligibleAt,
          reason: input.reason.trim(),
          attempts: 1,
        },
        update: { ...claim, attempts: { increment: 1 } },
      });
      await this.audit(
        tx,
        organizationId,
        actor.userId,
        operation.id,
        "claimed",
        correlationId,
      );
      return null;
    });
    if (finished) return finished;

    return this.db.$transaction(
      async (tx) => {
        await lockEvidence(tx, organizationId, fileId);
        await requireStorageManager(tx, organizationId, actor.userId);
        const file = await this.scopedFile(
          tx,
          organizationId,
          fileId,
          actor.userId,
        );
        const operation = await tx.evidenceDeletion.findUniqueOrThrow({
          where: { organizationId_fileId: { organizationId, fileId } },
        });
        if (
          operation.leaseId !== leaseId ||
          !operation.leaseUntil ||
          operation.leaseUntil <= new Date() ||
          !file.detachedAt ||
          +operation.detachedAt !== +file.detachedAt ||
          file.holds.length
        )
          throw new ConflictException();
        let state: string;
        let failure: string | null = null;
        try {
          if (file.mime !== "image/png" && file.mime !== "image/jpeg")
            throw new Error("Unsupported evidence type");
          const outcome = await storage.deleteVerified(organizationId, {
            key: file.storageKey,
            mime: file.mime,
            checksum: file.checksum,
            bytes: file.bytes,
          });
          state = outcome === "deleted" ? "DELETED" : "RECONCILIATION_REQUIRED";
        } catch (error) {
          if (isMissing(error)) {
            state =
              operation.attempts === 1 ? "MISSING" : "RECONCILIATION_REQUIRED";
            failure = "OBJECT_ABSENT";
          } else {
            state = "FAILED";
            failure = "FILESYSTEM_FAILURE";
          }
        }
        const result = await tx.evidenceDeletion.update({
          where: { id: operation.id },
          data: {
            state,
            failure,
            leaseId: null,
            leaseUntil: null,
            completedAt: terminal.includes(state) ? new Date() : null,
          },
          select: publicFields,
        });
        await this.audit(
          tx,
          organizationId,
          actor.userId,
          operation.id,
          state.toLowerCase(),
          correlationId,
        );
        return result;
      },
      { timeout: 15_000 },
    );
  }

  private async scopedFile(
    tx: Prisma.TransactionClient,
    organizationId: string,
    fileId: string,
    userId: string,
  ) {
    const file = await tx.protectedFile.findFirst({
      where: { id: fileId, ...evidenceResourceScope(organizationId, userId) },
      select: {
        detachedAt: true,
        storageKey: true,
        mime: true,
        checksum: true,
        bytes: true,
        holds: {
          where: { release: { is: null } },
          select: { id: true },
          take: 1,
        },
        deletion: { select: publicFields },
      },
    });
    if (!file) throw new NotFoundException();
    return file;
  }

  private async audit(
    tx: Prisma.TransactionClient,
    organizationId: string,
    actorId: string,
    objectId: string,
    suffix: string,
    correlationId: string,
  ) {
    await tx.auditEvent.create({
      data: {
        organizationId,
        actorId,
        objectId,
        objectType: "evidenceDeletion",
        action: "storage.evidence_deletion_" + suffix,
        correlationId,
      },
    });
  }
}
