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
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
} from "class-validator";
import { randomUUID } from "node:crypto";
import type { Request } from "express";
import {
  FilesystemStorage,
  isStoredMediaType,
} from "../../../../packages/storage/filesystem";
import { Database } from "../identity/database";
import { organizationMembership } from "../identity/organizations";
import { SessionAccess } from "../identity/session-access";
import {
  confirmStoragePassword,
  confirmStorageSession,
  requireStorageManager,
} from "./administration";
import {
  evidenceResourceScope,
  protectedResourceInspectionScope,
} from "./policy";

class ScanInput {
  @IsUUID()
  requestKey!: string;
}

class VersionInput {
  @IsInt()
  @Min(0)
  generation!: number;
}

class ResolutionInput {
  @IsInt()
  @Min(0)
  version!: number;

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

export const storageScanSummary = {
  id: true,
  status: true,
  generation: true,
  attempts: true,
  createdAt: true,
  finishedAt: true,
  failureCode: true,
} as const;

const findingFields = {
  id: true,
  fileId: true,
  state: true,
  observedAt: true,
  resolution: { select: { actorId: true, reason: true, createdAt: true } },
} as const;

const batchSize = 20;
const leaseDuration = 60_000;

export function ownedStorageScans(organizationId: string, ownerId: string) {
  return {
    organizationId,
    ownerId,
    organization: {
      memberships: {
        some: organizationMembership(ownerId, "workspace.manage"),
      },
    },
  };
}

async function audit(
  tx: Prisma.TransactionClient,
  row: {
    id: string;
    organizationId: string;
    ownerId: string;
  },
  action: string,
  correlationId: string,
  objectId = row.id,
) {
  await tx.auditEvent.create({
    data: {
      organizationId: row.organizationId,
      actorId: row.ownerId,
      action: "storage.reconciliation_" + action,
      objectType: "storageReconciliation",
      objectId,
      correlationId,
    },
  });
}

@Controller("organizations/:organizationId/storage/reconciliation/runs")
export class StorageReconciliationRunsController {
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
    await requireStorageManager(this.db, organizationId, userId);
    return this.db.storageScan.findMany({
      where: ownedStorageScans(organizationId, userId),
      select: storageScanSummary,
      take: 30,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
  }

  @Post()
  async create(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: ScanInput,
    @Req() req: Request,
  ) {
    this.access.requireOrigin(req);
    const { userId: ownerId } = await this.access.authenticate(req);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${organizationId}::uuid FOR UPDATE`;
      await requireStorageManager(tx, organizationId, ownerId);
      const key = { organizationId, ownerId, requestKey: input.requestKey };
      const existing = await tx.storageScan.findUnique({
        where: { organizationId_ownerId_requestKey: key },
        select: storageScanSummary,
      });
      if (existing) return existing;
      const result = await tx.storageScan.create({
        data: key,
        select: storageScanSummary,
      });
      await audit(
        tx,
        { id: result.id, organizationId, ownerId },
        "queued",
        String(req.res?.getHeader("x-correlation-id")),
      );
      return result;
    });
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  async inspect(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("after", new ParseUUIDPipe({ optional: true }))
    after: string | undefined,
    @Req() req: Request,
  ) {
    const { userId } = await this.access.authenticate(req);
    await requireStorageManager(this.db, organizationId, userId);
    const scope = ownedStorageScans(organizationId, userId);
    const file = protectedResourceInspectionScope(organizationId, userId);
    const row = await this.db.storageScan.findFirst({
      where: { id, ...scope },
      select: {
        ...storageScanSummary,
        _count: { select: { findings: { where: { file } } } },
        findings: {
          where: {
            file,
            state: { notIn: ["OK", "DELETED"] },
            ...(after ? { id: { gt: after } } : {}),
          },
          select: findingFields,
          orderBy: { id: "asc" },
          take: batchSize + 1,
        },
      },
    });
    if (!row) throw new NotFoundException();
    const { _count, findings, ...summary } = row;
    return {
      ...summary,
      inspected: _count.findings,
      findings: findings.slice(0, batchSize).map((finding) => ({
        ...finding,
        version: finding.resolution ? 1 : 0,
      })),
      next: findings.length > batchSize ? findings[batchSize - 1].id : null,
    };
  }

  @Post(":id/cancel")
  cancel(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: VersionInput,
    @Req() req: Request,
  ) {
    return this.change(organizationId, id, input.generation, false, req);
  }

  @Post(":id/retry")
  retry(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: VersionInput,
    @Req() req: Request,
  ) {
    return this.change(organizationId, id, input.generation, true, req);
  }

  private async change(
    organizationId: string,
    id: string,
    generation: number,
    retry: boolean,
    req: Request,
  ) {
    this.access.requireOrigin(req);
    const { userId: ownerId } = await this.access.authenticate(req);
    return this.db.$transaction(async (tx) => {
      await requireStorageManager(tx, organizationId, ownerId);
      const scope = ownedStorageScans(organizationId, ownerId);
      const updated = await tx.storageScan.updateMany({
        where: {
          id,
          ...scope,
          generation,
          status: {
            in: retry ? ["FAILED", "CANCELLED"] : ["QUEUED", "RUNNING"],
          },
        },
        data: {
          status: retry ? "QUEUED" : "CANCELLED",
          generation: { increment: 1 },
          leaseId: null,
          leaseUntil: null,
          failureCode: null,
          finishedAt: retry ? null : new Date(),
        },
      });
      if (!updated.count) throw new ConflictException();
      await audit(
        tx,
        { id, organizationId, ownerId },
        retry ? "retried" : "cancelled",
        String(req.res?.getHeader("x-correlation-id")),
      );
      return tx.storageScan.findUniqueOrThrow({
        where: { id },
        select: storageScanSummary,
      });
    });
  }

  @Post(":id/findings/:findingId/acknowledge")
  async acknowledge(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("findingId", ParseUUIDPipe) findingId: string,
    @Body() input: ResolutionInput,
    @Req() req: Request,
  ) {
    this.access.requireOrigin(req);
    const actor = await this.access.authenticate(req);
    await requireStorageManager(this.db, organizationId, actor.userId);
    const passwordHash = await confirmStoragePassword(
      this.db,
      req,
      actor,
      "storage-reconciliation-resolve",
      input.currentPassword,
    );
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "StorageScanFinding" WHERE id = ${findingId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
      await requireStorageManager(tx, organizationId, actor.userId);
      const finding = await tx.storageScanFinding.findFirst({
        where: {
          id: findingId,
          scanId: id,
          scan: ownedStorageScans(organizationId, actor.userId),
          file: evidenceResourceScope(organizationId, actor.userId),
          state: { notIn: ["OK", "DELETED"] },
        },
        select: findingFields,
      });
      if (!finding) throw new NotFoundException();
      if (input.version !== 0 || finding.resolution)
        throw new ConflictException();
      await confirmStorageSession(tx, actor, passwordHash, input.factor);
      const resolution = await tx.storageScanResolution.create({
        data: { findingId, reason: input.reason.trim(), actorId: actor.userId },
        select: findingFields.resolution.select,
      });
      await audit(
        tx,
        { id, organizationId, ownerId: actor.userId },
        "acknowledged",
        String(req.res?.getHeader("x-correlation-id")),
        findingId,
      );
      return { ...finding, resolution, version: 1 };
    });
  }
}

export async function dispatchStorageScans(
  db: Database,
  dispatch: (id: string, generation: number) => Promise<unknown>,
) {
  const rows = await db.storageScan.findMany({
    where: {
      OR: [
        { status: "QUEUED" },
        { status: "RUNNING", leaseUntil: { lte: new Date() } },
      ],
    },
    select: { id: true, generation: true, status: true },
    orderBy: { createdAt: "asc" },
    take: 30,
  });
  for (const row of rows) {
    if (row.status === "RUNNING") {
      const recovered = await db.storageScan.updateMany({
        where: {
          id: row.id,
          generation: row.generation,
          status: "RUNNING",
          leaseUntil: { lte: new Date() },
        },
        data: {
          generation: { increment: 1 },
          status: "QUEUED",
          leaseId: null,
          leaseUntil: null,
        },
      });
      if (!recovered.count) continue;
    }
    await dispatch(row.id, row.generation + (row.status === "RUNNING" ? 1 : 0));
  }
}

export async function runStorageScan(
  db: Database,
  id: string,
  generation: number,
) {
  const leaseId = randomUUID();
  const lease = {
    id,
    generation,
    leaseId,
    status: "RUNNING",
    leaseUntil: { gt: new Date() },
  };
  const row = await db.$transaction(async (tx) => {
    const changed = await tx.storageScan.updateMany({
      where: { id, generation, status: "QUEUED" },
      data: {
        status: "RUNNING",
        leaseId,
        leaseUntil: new Date(Date.now() + leaseDuration),
        attempts: { increment: 1 },
      },
    });
    if (!changed.count) return null;
    const claimed = await tx.storageScan.findUniqueOrThrow({ where: { id } });
    await audit(tx, claimed, "started", id);
    return claimed;
  });
  if (!row) return;
  try {
    const file = protectedResourceInspectionScope(
      row.organizationId,
      row.ownerId,
    );
    await requireStorageManager(db, row.organizationId, row.ownerId);
    const root = process.env.KAVOSH_STORAGE_ROOT;
    if (!root) throw new Error("Unconfigured storage");
    const storage = await FilesystemStorage.inspect(root, 5 * 1024 * 1024);
    const files = await db.protectedFile.findMany({
      where: {
        ...file,
        createdAt: { lte: row.createdAt },
        ...(row.checkpoint ? { id: { gt: row.checkpoint } } : {}),
      },
      orderBy: { id: "asc" },
      take: batchSize + 1,
      select: {
        id: true,
        storageKey: true,
        mime: true,
        bytes: true,
        checksum: true,
        deletion: { select: { state: true } },
      },
    });
    const batch = files.slice(0, batchSize);
    const results: Prisma.StorageScanFindingCreateManyInput[] = [];
    for (const object of batch) {
      let state = "OK";
      try {
        if (!isStoredMediaType(object.mime))
          throw new Error("Unsupported evidence");
        await storage.read(row.organizationId, {
          key: object.storageKey,
          mime: object.mime,
          bytes: object.bytes,
          checksum: object.checksum,
        });
        if (object.deletion?.state === "DELETED") state = "INCONSISTENT";
      } catch (error) {
        state =
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "ENOENT"
            ? object.deletion?.state === "DELETED"
              ? "DELETED"
              : "MISSING"
            : "INCONSISTENT";
      }
      if (object.deletion?.state === "RECONCILIATION_REQUIRED")
        state = "INTERRUPTED";
      results.push({
        organizationId: row.organizationId,
        scanId: id,
        fileId: object.id,
        state,
      });
    }
    const more = files.length > batchSize;
    await db.$transaction(async (tx) => {
      await requireStorageManager(tx, row.organizationId, row.ownerId);
      const changed = await tx.storageScan.updateMany({
        where: { ...lease, leaseUntil: { gt: new Date() } },
        data: {
          status: more ? "QUEUED" : "COMPLETED",
          generation: { increment: 1 },
          checkpoint: batch.at(-1)?.id ?? row.checkpoint,
          leaseId: null,
          leaseUntil: null,
          finishedAt: more ? null : new Date(),
        },
      });
      if (!changed.count) return;
      const allowed = await tx.protectedFile.findMany({
        where: { ...file, id: { in: batch.map(({ id }) => id) } },
        select: { id: true },
      });
      const allowedIds = new Set(allowed.map(({ id }) => id));
      const findings = results.filter(({ fileId }) => allowedIds.has(fileId));
      if (findings.length)
        await tx.storageScanFinding.createMany({
          data: findings,
          skipDuplicates: true,
        });
      await audit(tx, row, more ? "checkpoint" : "completed", id);
    });
  } catch {
    await db.$transaction(async (tx) => {
      const changed = await tx.storageScan.updateMany({
        where: { ...lease, leaseUntil: { gt: new Date() } },
        data: {
          status: "FAILED",
          failureCode: "SCAN_FAILED",
          finishedAt: new Date(),
          leaseId: null,
          leaseUntil: null,
        },
      });
      if (changed.count) await audit(tx, row, "failed", id);
    });
  }
}
