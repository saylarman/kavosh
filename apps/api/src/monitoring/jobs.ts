import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";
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

const jobKinds = [
  "MATCH_OBSERVATION",
  "COLLECT_METADATA",
  "GENERATE_WORKLOAD",
  "RECONCILE_STORAGE",
  "HISTORICAL_MATCHING",
  "ANALYZE_OBSERVATION",
] as const;
type JobKind = (typeof jobKinds)[number];
const jobStatuses = [
  "QUEUED",
  "RUNNING",
  "CANCELLED",
  "PENDING",
  "COMPLETED",
  "SUCCEEDED",
  "FAILED",
] as const;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu;

class JobQuery {
  @IsOptional()
  @IsIn(jobKinds)
  kind?: JobKind;

  @IsOptional()
  @IsIn(jobStatuses)
  status?: (typeof jobStatuses)[number];

  @IsOptional()
  @IsIn(["mine", "others"])
  owner?: "mine" | "others";

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/u)
  date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @IsOptional()
  @Matches(/^(?:[1-9]|[1-4][0-9]|50)$/u)
  limit?: string;

  @IsOptional()
  @MaxLength(200)
  @Matches(/^[A-Za-z0-9_-]+$/u)
  after?: string;
}

function cursorFor(after: string, scope: string) {
  const [stamp, id, ordinal, cursorScope, extra] = Buffer.from(
    after,
    "base64url",
  )
    .toString()
    .split("|");
  const date = new Date(stamp);
  const index = Number(ordinal);
  if (
    extra !== undefined ||
    cursorScope !== scope ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString() !== stamp ||
    !uuid.test(id ?? "") ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= jobKinds.length ||
    String(index) !== ordinal
  )
    throw new BadRequestException("Invalid job cursor");
  return { date, id, index };
}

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
    @Query() query: JobQuery,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const paged = Object.values(query).some((value) => value !== undefined);
    const limit = Number(query.limit ?? 50);
    const day = query.date
      ? new Date(query.date + "T00:00:00.000Z")
      : undefined;
    if (
      day &&
      (!Number.isFinite(day.getTime()) ||
        day.toISOString().slice(0, 10) !== query.date)
    )
      throw new BadRequestException("Invalid creation date");
    const search = query.q?.trim();
    const cursorScope = createHash("sha256")
      .update(
        JSON.stringify([
          organizationId,
          userId,
          query.kind,
          query.status,
          query.owner,
          query.date,
          search || null,
        ]),
      )
      .digest("base64url");
    const cursor = query.after
      ? cursorFor(query.after, cursorScope)
      : undefined;
    const searchId =
      search && uuid.test(search) ? search.toLowerCase() : undefined;
    const sourceSearch = search
      ? {
          identifier: {
            contains: search.replace(/[\\%_]/gu, "\\$&"),
            mode: "insensitive" as const,
          },
        }
      : undefined;
    const readKind = (kind: JobKind, searchableSource = false) =>
      (!query.kind || query.kind === kind) &&
      (query.owner !== "others" || kind === "COLLECT_METADATA") &&
      (!search || searchableSource || Boolean(searchId));
    const searchBy = <T>(related: T[]) =>
      search
        ? [{ OR: [...(searchId ? [{ id: searchId }] : []), ...related] }]
        : [];
    const observationSource = {
      observation: { version: { content: { source: sourceSearch } } },
    };
    const windowFor = (kind: JobKind) => ({
      createdAt: day
        ? { gte: day, lt: new Date(day.getTime() + 86_400_000) }
        : undefined,
      OR: cursor
        ? [
            { createdAt: { lt: cursor.date } },
            {
              createdAt: cursor.date,
              id:
                jobKinds.indexOf(kind) > cursor.index
                  ? { lte: cursor.id }
                  : { lt: cursor.id },
            },
          ]
        : undefined,
    });
    const outboxStatus = {
      PENDING: { completedAt: null, failedAt: null },
      COMPLETED: { completedAt: { not: null }, failedAt: null },
      FAILED: { failedAt: { not: null } },
    } as const;
    const matchingStatus =
      query.status && outboxStatus[query.status as keyof typeof outboxStatus];
    const orderBy = [{ createdAt: "desc" as const }, { id: "desc" as const }];
    const take = limit + Number(paged);
    const [rows, collection, reports, storage, historical, analysis] =
      await this.db.$transaction(
        async (tx) =>
          Promise.all([
            readKind("MATCH_OBSERVATION", true) &&
            (!query.status || matchingStatus)
              ? tx.monitoringOutbox.findMany({
                  where: {
                    AND: [
                      windowFor("MATCH_OBSERVATION"),
                      ...searchBy([observationSource]),
                    ],
                    ...(matchingStatus || {}),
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
                                source: {
                                  select: { id: true, identifier: true },
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                  orderBy,
                  take,
                })
              : [],
            readKind("COLLECT_METADATA", true)
              ? tx.collectionRun.findMany({
                  where: {
                    AND: [
                      windowFor("COLLECT_METADATA"),
                      ...searchBy([{ source: sourceSearch }]),
                    ],
                    status: query.status,
                    organizationId,
                    actorId:
                      query.owner === "mine"
                        ? userId
                        : query.owner === "others"
                          ? { not: userId }
                          : undefined,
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
                  orderBy,
                  take,
                })
              : [],
            readKind("GENERATE_WORKLOAD")
              ? tx.workloadExecution.findMany({
                  where: {
                    AND: [windowFor("GENERATE_WORKLOAD"), { id: searchId }],
                    status: query.status,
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
                  orderBy,
                  take,
                })
              : [],
            readKind("RECONCILE_STORAGE")
              ? tx.storageScan.findMany({
                  where: {
                    ...ownedStorageScans(organizationId, userId),
                    AND: [windowFor("RECONCILE_STORAGE"), { id: searchId }],
                    status: query.status,
                  },
                  select: storageScanSummary,
                  orderBy,
                  take,
                })
              : [],
            readKind("HISTORICAL_MATCHING", true)
              ? tx.historicalMatchingJob.findMany({
                  where: {
                    AND: [
                      windowFor("HISTORICAL_MATCHING"),
                      ...searchBy([
                        { source: sourceSearch },
                        ...(searchId ? [{ correlationId: searchId }] : []),
                      ]),
                    ],
                    status: query.status,
                    organizationId,
                    actorId: userId,
                    ruleVersion: {
                      rule: historicalMatchingJobRuleScope(
                        organizationId,
                        userId,
                      ),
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
                  orderBy,
                  take,
                })
              : [],
            readKind("ANALYZE_OBSERVATION", true)
              ? tx.analysisRun.findMany({
                  where: {
                    AND: [
                      windowFor("ANALYZE_OBSERVATION"),
                      ...searchBy([observationSource]),
                    ],
                    status: query.status,
                    organizationId,
                    actorId: userId,
                    observation: {
                      version: {
                        content: {
                          source: authorizedSource(organizationId, userId),
                        },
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
                  orderBy,
                  take,
                })
              : [],
          ]),
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    const matching = rows.map(
      ({ id, createdAt, completedAt, failedAt, observation }) => ({
        id,
        kind: "MATCH_OBSERVATION" as const,
        source: observation.version.content.source.identifier,
        sourceId: observation.version.content.source.id,
        status: failedAt ? "FAILED" : completedAt ? "COMPLETED" : "PENDING",
        createdAt,
        finishedAt: failedAt ?? completedAt,
      }),
    );
    const collecting = collection.map(({ source, actorId, ...run }) => ({
      ...run,
      kind: "COLLECT_METADATA" as const,
      source: source.identifier,
      sourceId: source.id,
      canCancel: actorId === userId,
    }));
    const jobs = [
      ...matching,
      ...collecting,
      ...reports.map((row) => ({ ...row, kind: "GENERATE_WORKLOAD" as const })),
      ...storage.map((row) => ({ ...row, kind: "RECONCILE_STORAGE" as const })),
      ...historical.map(({ source, ...job }) => ({
        ...job,
        kind: "HISTORICAL_MATCHING" as const,
        source: source.identifier,
        sourceId: source.id,
      })),
      ...analysis.map((job) => ({
        ...job,
        kind: "ANALYZE_OBSERVATION" as const,
      })),
    ].sort(
      (a, b) =>
        b.createdAt.getTime() - a.createdAt.getTime() ||
        b.id.localeCompare(a.id) ||
        jobKinds.indexOf(a.kind) - jobKinds.indexOf(b.kind),
    );
    const items = jobs.slice(0, limit);
    if (!paged) return items;
    const tail = items.at(-1);
    const next =
      tail && jobs.length > limit
        ? Buffer.from(
            [
              tail.createdAt.toISOString(),
              tail.id,
              jobKinds.indexOf(tail.kind),
              cursorScope,
            ].join("|"),
          ).toString("base64url")
        : null;
    return { items, next };
  }
}
