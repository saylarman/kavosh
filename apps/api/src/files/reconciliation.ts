import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { Request } from "express";
import {
  FilesystemStorage,
  isStoredMediaType,
} from "../../../../packages/storage/filesystem";
import { Database } from "../identity/database";
import { organizationMembership } from "../identity/organizations";
import { protectedResourceInspectionScope } from "./policy";
import { evidenceRetentionWindow } from "./retention-window";
import { SessionAccess } from "../identity/session-access";

@Controller("organizations/:organizationId/storage/reconciliation")
export class StorageReconciliationController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async inspect(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Query("after", new ParseUUIDPipe({ optional: true }))
    after: string | undefined,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    if (
      !(await this.db.membership.findFirst({
        where: {
          organizationId,
          ...organizationMembership(userId, "workspace.manage"),
        },
        select: { userId: true },
      }))
    )
      throw new ForbiddenException();
    const root = process.env.KAVOSH_STORAGE_ROOT;
    const maximum = Number(
      process.env.KAVOSH_STORAGE_MAX_BYTES ?? 5 * 1024 * 1024,
    );
    if (!root || !Number.isSafeInteger(maximum) || maximum < 1)
      throw new ServiceUnavailableException();
    const storage = await FilesystemStorage.inspect(
      root,
      Math.min(maximum, 5 * 1024 * 1024),
    ).catch(() => {
      throw new ServiceUnavailableException();
    });
    const page = await this.db.protectedFile.findMany({
      where: {
        ...protectedResourceInspectionScope(organizationId, userId),
        ...(after ? { id: { gt: after } } : {}),
      },
      orderBy: { id: "asc" },
      take: 21,
      select: {
        id: true,
        storageKey: true,
        mime: true,
        bytes: true,
        checksum: true,
        detachedAt: true,
        caseId: true,
        deletion: { select: { state: true } },
        holds: {
          where: { release: { is: null } },
          select: { id: true },
          take: 1,
        },
      },
    });
    const files = [];
    const now = new Date();
    for (const row of page.slice(0, 20)) {
      let state = "OK";
      try {
        if (!isStoredMediaType(row.mime)) throw new Error("Unsupported type");
        await storage.read(organizationId, {
          key: row.storageKey,
          mime: row.mime,
          bytes: row.bytes,
          checksum: row.checksum,
        });
        if (row.deletion?.state === "DELETED") state = "INCONSISTENT";
      } catch (error) {
        state =
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "ENOENT"
            ? row.deletion?.state === "DELETED"
              ? "DELETED"
              : "MISSING"
            : "INCONSISTENT";
      }
      const historicalPolicy = row.detachedAt
        ? await this.db.evidenceRetentionPolicy.findFirst({
            where: { organizationId, effectiveAt: { lte: row.detachedAt } },
            orderBy: [{ effectiveAt: "desc" }, { version: "desc" }],
            select: { version: true, detachedRetentionDays: true },
          })
        : null;
      files.push({
        id: row.id,
        state,
        detached: row.detachedAt !== null,
        detachedAt: row.detachedAt,
        quarantineEligible: row.caseId === null && row.detachedAt === null,
        retention: evidenceRetentionWindow(
          row.detachedAt,
          row.holds.length > 0,
          historicalPolicy,
          now,
        ),
      });
    }
    let inventory = null;
    if (!after) {
      const { keys, truncated } = await storage.inventory(organizationId, 250);
      const objects = keys.filter((key) => !key.endsWith(".pending"));
      const tracked = await this.db.protectedFile.count({
        where: { organizationId, storageKey: { in: objects } },
      });
      inventory = {
        scannedObjects: objects.length,
        untrackedCandidates: objects.length - tracked,
        stagedCandidates: keys.length - objects.length,
        truncated,
      };
    }
    return { files, inventory, next: page.length > 20 ? page[19].id : null };
  }
}
