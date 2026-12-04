import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import {
  ownedStorageScans,
  storageScanSummary,
} from "../files/reconciliation-runs";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { readableConnection, sourceVisibility } from "./registry";

@Controller("organizations/:organizationId/monitoring-jobs")
export class MonitoringJobsController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const [rows, collection, reports, storage] = await Promise.all([
      this.db.monitoringOutbox.findMany({
        where: {
          organizationId,
          observation: {
            version: {
              content: {
                source: {
                  organizationId,
                  ownerId: userId,
                  ...sourceVisibility(userId),
                  state: "ACTIVE",
                  accessState: "AUTHORIZED",
                  connection: {
                    ...readableConnection(organizationId, userId),
                    state: "CONNECTED",
                  },
                },
              },
            },
          },
        },
        select: {
          id: true,
          createdAt: true,
          completedAt: true,
          failedAt: true,
          observation: {
            select: {
              version: {
                select: {
                  content: {
                    select: {
                      source: { select: { id: true, identifier: true } },
                    },
                  },
                },
              },
            },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 50,
      }),
      this.db.collectionRun.findMany({
        where: {
          organizationId,
          source: {
            organizationId,
            ownerId: userId,
            ...sourceVisibility(userId),
            connection: readableConnection(organizationId, userId),
          },
        },
        select: {
          id: true,
          createdAt: true,
          finishedAt: true,
          status: true,
          attempts: true,
          failureCode: true,
          source: { select: { id: true, identifier: true } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 50,
      }),
      this.db.workloadExecution.findMany({
        where: {
          organizationId,
          ownerId: userId,
          organization: { memberships: { some: { userId } } },
        },
        select: {
          id: true,
          createdAt: true,
          finishedAt: true,
          status: true,
          attempts: true,
          failureCode: true,
          format: true,
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 50,
      }),
      this.db.storageScan.findMany({
        where: ownedStorageScans(organizationId, userId),
        select: storageScanSummary,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 50,
      }),
    ]);
    const matching = rows.map(
      ({ id, createdAt, completedAt, failedAt, observation }) => ({
        id,
        kind: "MATCH_OBSERVATION",
        source: observation.version.content.source.identifier,
        sourceId: observation.version.content.source.id,
        status: failedAt ? "FAILED" : completedAt ? "COMPLETED" : "PENDING",
        createdAt,
        finishedAt: failedAt ?? completedAt,
      }),
    );
    const collecting = collection.map(({ source, ...run }) => ({
      ...run,
      kind: "COLLECT_METADATA",
      source: source.identifier,
      sourceId: source.id,
    }));
    return [
      ...matching,
      ...collecting,
      ...reports.map((row) => ({ ...row, kind: "GENERATE_WORKLOAD" })),
      ...storage.map((row) => ({ ...row, kind: "RECONCILE_STORAGE" })),
    ]
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() ||
          b.id.localeCompare(a.id),
      )
      .slice(0, 50);
  }
}
