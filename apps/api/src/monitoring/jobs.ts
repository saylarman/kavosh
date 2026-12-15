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
import { Prisma } from "@prisma/client";
import {
  ownedStorageScans,
  storageScanSummary,
} from "../files/reconciliation-runs";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { authorizedSource } from "../intelligence/ranking";
import { historicalMatchingJobRuleScope } from "../matching/historical-jobs";
import { eligibleMatchingSource } from "../matching/scope";
import { visibleWorkloadExecution } from "../reports/workload-delegation";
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
    const orderBy = [{ createdAt: "desc" }, { id: "desc" }] as const;
    const [rows, collection, reports, storage, historical, analysis] =
      await this.db.$transaction(
        [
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
              actorId: true,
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
              organization: {
                memberships: {
                  some: {
                    userId,
                    user: { disabledAt: null, verifiedAt: { not: null } },
                  },
                },
              },
              ...visibleWorkloadExecution(organizationId),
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
          this.db.historicalMatchingJob.findMany({
            where: {
              organizationId,
              actorId: userId,
              ruleVersion: {
                rule: historicalMatchingJobRuleScope(organizationId, userId),
              },
              source: eligibleMatchingSource(organizationId, userId),
            },
            select: {
              id: true,
              ruleId: true,
              status: true,
              attempts: true,
              processed: true,
              selectedCount: true,
              failureCode: true,
              correlationId: true,
              createdAt: true,
              finishedAt: true,
              source: { select: { id: true, identifier: true } },
            },
            orderBy: [...orderBy],
            take: 50,
          }),
          this.db.analysisRun.findMany({
            where: {
              organizationId,
              actorId: userId,
              observation: {
                version: {
                  content: { source: authorizedSource(organizationId, userId) },
                },
              },
            },
            select: {
              id: true,
              observationId: true,
              mode: true,
              status: true,
              attempts: true,
              failureCode: true,
              createdAt: true,
              finishedAt: true,
            },
            orderBy: [...orderBy],
            take: 50,
          }),
        ],
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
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
    const collecting = collection.map(({ source, actorId, ...run }) => ({
      ...run,
      kind: "COLLECT_METADATA",
      source: source.identifier,
      sourceId: source.id,
      canCancel: actorId === userId,
    }));
    return [
      ...matching,
      ...collecting,
      ...reports.map((row) => ({ ...row, kind: "GENERATE_WORKLOAD" })),
      ...storage.map((row) => ({ ...row, kind: "RECONCILE_STORAGE" })),
      ...historical.map(({ source, ...job }) => ({
        ...job,
        kind: "HISTORICAL_MATCHING",
        source: source.identifier,
        sourceId: source.id,
      })),
      ...analysis.map((job) => ({ ...job, kind: "ANALYZE_OBSERVATION" })),
    ]
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() ||
          b.id.localeCompare(a.id),
      )
      .slice(0, 50);
  }
}
