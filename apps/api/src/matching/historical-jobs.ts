import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  PayloadTooLargeException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import type { Database } from "../identity/database";
import { matchContent, parseRule } from "./rules";
import {
  availableMatchingTopic,
  editableMatchingRule,
  eligibleMatchingSource,
} from "./scope";

const day = 86_400_000;
const observationLimit = 5000;
const batchSize = 100;
const characterLimit = 2_000_000;
const attemptLimit = 4;
const actorQueueLimit = 3;
function configuredLimit(
  value: string | undefined,
  fallback: number,
  maximum: number,
) {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (
    !/^\d+$/u.test(value) ||
    !Number.isSafeInteger(parsed) ||
    parsed < 1 ||
    parsed > maximum
  )
    throw new RangeError("Invalid historical matching quota");
  return parsed;
}

async function lockAdmission(
  tx: Prisma.TransactionClient,
  organizationId: string,
) {
  await tx.$executeRaw`
    INSERT INTO "HistoricalMatchingAdmission" ("organizationId", "revision")
    VALUES (${organizationId}::uuid, 1)
    ON CONFLICT ("organizationId") DO UPDATE
      SET "revision" = "HistoricalMatchingAdmission"."revision" + 1
  `;
}

const configuredQuotaFields = {
  activeLimit: true,
  runningLimit: true,
  configVersion: true,
  selectedPerJobLimit: true,
  selectedActiveLimit: true,
} as const;

export async function historicalMatchingQuota(
  tx: Prisma.TransactionClient,
  organizationId: string,
  now = new Date(),
) {
  const config = await tx.historicalMatchingAdmission.findUnique({
    where: { organizationId },
    select: configuredQuotaFields,
  });
  const activeLimit =
    config?.activeLimit ??
    configuredLimit(process.env.KAVOSH_HISTORICAL_ACTIVE_LIMIT, 12, 1000);
  const runningLimit = Math.min(
    activeLimit,
    config?.runningLimit ??
      configuredLimit(process.env.KAVOSH_HISTORICAL_RUNNING_LIMIT, 2, 100),
  );
  const [usage] = await tx.$queryRaw<
    {
      active: number;
      running: number;
      selectedReserved: bigint;
    }[]
  >`
    SELECT count(*)::int AS active,
      count(*) FILTER (WHERE "status" = 'RUNNING' AND "leaseUntil" > ${now})::int AS running,
      COALESCE(sum(COALESCE("selectedCount", cardinality("observationIds"))), 0) AS "selectedReserved"
    FROM "HistoricalMatchingJob"
    WHERE "organizationId" = ${organizationId}::uuid AND "status" IN ('QUEUED', 'RUNNING')
  `;
  return {
    active: usage.active,
    running: usage.running,
    activeLimit,
    runningLimit,
    selectedPerJobLimit: config?.selectedPerJobLimit ?? observationLimit,
    selectedActiveLimit:
      config?.selectedActiveLimit ?? activeLimit * observationLimit,
    selectedReserved: Number(usage.selectedReserved),
    version: config?.configVersion ?? 0,
  };
}

export async function historicalSelectionHistory(
  tx: Prisma.TransactionClient,
  organizationId: string,
  now = new Date(),
) {
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const from = new Date(today - 29 * day);
  const rows = await tx.$queryRaw<
    {
      date: string;
      jobs: number;
      selected: bigint;
      processed: bigint;
      reserved: bigint;
    }[]
  >`
    SELECT to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date,
      count(*)::int AS jobs,
      sum(COALESCE("selectedCount", cardinality("observationIds"))) AS selected,
      sum(COALESCE("evaluated", "processed")) AS processed,
      COALESCE(sum(COALESCE("selectedCount", cardinality("observationIds")))
        FILTER (WHERE "status" IN ('QUEUED', 'RUNNING')), 0) AS reserved
    FROM "HistoricalMatchingJob"
    WHERE "organizationId" = ${organizationId}::uuid AND "createdAt" >= ${from} AND "createdAt" <= ${now}
    GROUP BY 1
    ORDER BY 1 DESC
  `;
  return rows.map(({ date, jobs, selected, processed, reserved }) => ({
    date,
    jobs,
    selected: Number(selected),
    processed: Number(processed),
    reserved: Number(reserved),
  }));
}

export async function updateHistoricalMatchingQuota(
  tx: Prisma.TransactionClient,
  organizationId: string,
  input: {
    expectedVersion: number;
    activeLimit: number;
    runningLimit: number;
    selectedPerJobLimit?: number;
    selectedActiveLimit?: number;
  },
) {
  if (input.runningLimit > input.activeLimit)
    throw new BadRequestException("Running limit cannot exceed active limit");
  await lockAdmission(tx, organizationId);
  const existing = await tx.historicalMatchingAdmission.findUniqueOrThrow({
    where: { organizationId },
    select: configuredQuotaFields,
  });
  if (existing.configVersion !== input.expectedVersion)
    throw new ConflictException("Historical matching quota changed");
  const selectedPerJobLimit =
    input.selectedPerJobLimit ?? existing.selectedPerJobLimit;
  const selectedActiveLimit =
    input.selectedActiveLimit ?? existing.selectedActiveLimit;
  if (
    (selectedPerJobLimit ?? observationLimit) >
    (selectedActiveLimit ?? input.activeLimit * observationLimit)
  )
    throw new BadRequestException(
      "Per-job observation limit cannot exceed budget",
    );
  const changed = await tx.historicalMatchingAdmission.updateMany({
    where: { organizationId, configVersion: input.expectedVersion },
    data: {
      activeLimit: input.activeLimit,
      runningLimit: input.runningLimit,
      selectedPerJobLimit,
      selectedActiveLimit,
      configVersion: { increment: 1 },
    },
  });
  if (changed.count !== 1)
    throw new ConflictException("Historical matching quota changed");
  return historicalMatchingQuota(tx, organizationId);
}

function slices<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let offset = 0; offset < items.length; offset += size)
    result.push(items.slice(offset, offset + size));
  return result;
}

async function clearSegments(
  tx: Prisma.TransactionClient,
  organizationId: string,
  jobId: string,
) {
  await tx.historicalMatchingSegment.updateMany({
    where: { organizationId, jobId },
    data: { matches: [] },
  });
}

export const historicalMatchingJobView = {
  id: true,
  retryOfId: true,
  ruleId: true,
  version: true,
  from: true,
  through: true,
  status: true,
  attempts: true,
  processed: true,
  selectedCount: true,
  evaluated: true,
  matched: true,
  inserted: true,
  failureCode: true,
  createdAt: true,
  finishedAt: true,
} satisfies Prisma.HistoricalMatchingJobSelect;

export function historicalMatchingJobRuleScope(
  organizationId: string,
  actorId: string,
  ruleId?: string,
): Prisma.MatchingRuleWhereInput {
  return {
    ...editableMatchingRule(organizationId, actorId),
    ...(ruleId ? { id: ruleId } : {}),
    active: true,
    ...availableMatchingTopic,
    visibility: { in: ["ORGANIZATION", "TEAM"] },
  };
}

function observationScope(
  organizationId: string,
  actorId: string,
  sourceId: string,
) {
  return {
    organizationId,
    version: {
      content: {
        source: {
          ...eligibleMatchingSource(organizationId, actorId),
          id: sourceId,
        },
      },
    },
  } satisfies Prisma.ContentObservationWhereInput;
}

type HistoricalJobInput = {
  organizationId: string;
  actorId: string;
  ruleId: string;
  expectedVersion: number;
  from: Date;
  through: Date;
  key: string;
  correlationId: string;
};

export async function enqueueHistoricalMatchingJob(
  tx: Prisma.TransactionClient,
  input: HistoricalJobInput,
  retry?: { id: string; observationIds: string[] },
) {
  const {
    organizationId,
    actorId,
    ruleId,
    expectedVersion,
    from,
    through,
    key,
    correlationId,
  } = input;
  const fromTime = from.getTime();
  const throughTime = through.getTime();
  if (
    fromTime % day !== 0 ||
    throughTime % day !== 0 ||
    throughTime < fromTime ||
    throughTime - fromTime >= 90 * day
  )
    throw new BadRequestException(
      "Choose a historical window of at most 90 days",
    );

  const rule = await tx.matchingRule.findFirst({
    where: historicalMatchingJobRuleScope(organizationId, actorId, ruleId),
    select: { sourceId: true, currentVersion: true },
  });
  if (!rule?.sourceId) throw new ForbiddenException();
  if (rule.currentVersion !== expectedVersion)
    throw new ConflictException("The rule changed. Reload before evaluating.");
  await lockAdmission(tx, organizationId);
  const existing = await tx.historicalMatchingJob.findUnique({
    where: { organizationId_actorId_key: { organizationId, actorId, key } },
    select: historicalMatchingJobView,
  });
  if (existing) {
    if (
      existing.ruleId !== ruleId ||
      existing.version !== expectedVersion ||
      existing.from.getTime() !== fromTime ||
      existing.through.getTime() !== throughTime ||
      existing.retryOfId !== (retry?.id ?? null)
    )
      throw new ConflictException("Historical job identity was already used");
    return existing;
  }

  const active = { organizationId, status: { in: ["QUEUED", "RUNNING"] } };
  const pending = await tx.historicalMatchingJob.count({
    where: { ...active, actorId },
  });
  if (pending >= actorQueueLimit)
    throw new ConflictException(
      "Wait for queued historical matching jobs before submitting more",
    );
  const quota = await historicalMatchingQuota(tx, organizationId);
  if (quota.active >= quota.activeLimit)
    throw new ConflictException(
      "The organization's historical matching queue is full",
    );

  const observations = await tx.contentObservation.findMany({
    where: {
      ...observationScope(organizationId, actorId, rule.sourceId),
      observedAt: { gte: from, lt: new Date(throughTime + day) },
      ...(retry ? { id: { in: retry.observationIds } } : {}),
    },
    select: { id: true },
    orderBy: [{ observedAt: "asc" }, { id: "asc" }],
    take: quota.selectedPerJobLimit + 1,
  });
  if (observations.length > quota.selectedPerJobLimit)
    throw new PayloadTooLargeException(
      `Choose a historical window with at most ${quota.selectedPerJobLimit} observations`,
    );
  if (retry && observations.length !== retry.observationIds.length)
    throw new ConflictException("The original observations changed");
  if (
    observations.length &&
    quota.selectedReserved + observations.length > quota.selectedActiveLimit
  )
    throw new ConflictException(
      "The organization's active observation budget is full",
    );

  const job = await tx.historicalMatchingJob.create({
    data: {
      organizationId,
      actorId,
      ruleId,
      version: expectedVersion,
      sourceId: rule.sourceId,
      from,
      through,
      key,
      correlationId,
      retryOfId: retry?.id,
      selectedCount: observations.length,
      observationIds: [],
    },
    select: historicalMatchingJobView,
  });
  if (observations.length)
    await tx.historicalMatchingSegment.createMany({
      data: slices(observations, batchSize).map((batch, index) => ({
        organizationId,
        jobId: job.id,
        offset: index * batchSize,
        observationIds: batch.map(({ id }) => id),
        matches: [],
      })),
    });
  await tx.auditEvent.create({
    data: {
      organizationId,
      actorId,
      correlationId,
      objectType: "historicalMatchingJob",
      objectId: job.id,
      action: "matching.rule_historical_queued",
    },
  });
  return job;
}

export async function controlHistoricalMatchingJob(
  tx: Prisma.TransactionClient,
  input: {
    organizationId: string;
    actorId: string;
    ruleId: string;
    jobId: string;
    correlationId: string;
  },
  operation: { kind: "cancel" } | { kind: "retry"; key: string },
) {
  const { organizationId, actorId, ruleId, jobId, correlationId } = input;
  const where = {
    id: jobId,
    organizationId,
    actorId,
    ruleId,
    source: eligibleMatchingSource(organizationId, actorId),
    ruleVersion: {
      rule: historicalMatchingJobRuleScope(organizationId, actorId, ruleId),
    },
  };
  const job = await tx.historicalMatchingJob.findFirst({
    where,
    select: {
      ...historicalMatchingJobView,
      observationIds: true,
      selectedCount: true,
    },
  });
  if (!job) throw new ForbiddenException();
  if (operation.kind === "retry") {
    if (
      job.status !== "CANCELLED" &&
      !(
        job.status === "FAILED" &&
        ["PROCESSING_ERROR", "LEASE_EXHAUSTED"].includes(job.failureCode ?? "")
      )
    )
      throw new ConflictException("Historical job cannot be retried");
    return enqueueHistoricalMatchingJob(
      tx,
      {
        organizationId,
        actorId,
        ruleId,
        correlationId,
        expectedVersion: job.version,
        from: job.from,
        through: job.through,
        key: operation.key,
      },
      {
        id: job.id,
        observationIds:
          job.selectedCount === null
            ? job.observationIds
            : (
                await tx.historicalMatchingSegment.findMany({
                  where: { organizationId, jobId },
                  select: { observationIds: true },
                  orderBy: { offset: "asc" },
                })
              ).flatMap((segment) => segment.observationIds),
      },
    );
  }
  const [cancelled] = await tx.historicalMatchingJob.updateManyAndReturn({
    where: { ...where, status: { in: ["QUEUED", "RUNNING"] } },
    data: {
      status: "CANCELLED",
      finishedAt: new Date(),
      leaseUntil: null,
      leaseToken: null,
      failureCode: null,
      staged: [],
    },
    select: historicalMatchingJobView,
  });
  if (!cancelled)
    throw new ConflictException("Historical job is already finished");
  await clearSegments(tx, organizationId, jobId);
  await tx.auditEvent.create({
    data: {
      organizationId,
      actorId,
      correlationId,
      objectType: "historicalMatchingJob",
      objectId: jobId,
      action: "matching.rule_historical_cancelled",
    },
  });
  return cancelled;
}

function dispatchable(now: Date): Prisma.HistoricalMatchingJobWhereInput {
  return {
    OR: [
      { status: "QUEUED", availableAt: { lte: now } },
      { status: "RUNNING", leaseUntil: { lte: now } },
    ],
  };
}

export async function dispatchHistoricalMatchingJobs(
  db: Database,
  send: (id: string, generation: number) => Promise<unknown>,
) {
  const now = new Date();
  const exhausted = await db.historicalMatchingJob.updateManyAndReturn({
    where: { ...dispatchable(now), attempts: { gte: attemptLimit } },
    data: {
      status: "FAILED",
      failureCode: "LEASE_EXHAUSTED",
      staged: [],
      finishedAt: now,
      leaseToken: null,
      leaseUntil: null,
    },
    select: { id: true, organizationId: true },
  });
  for (const job of exhausted)
    await clearSegments(db, job.organizationId, job.id);
  const queued = await db.historicalMatchingJob.findMany({
    where: { ...dispatchable(now), attempts: { lt: attemptLimit } },
    select: { id: true, generation: true },
    orderBy: [{ availableAt: "asc" }, { id: "asc" }],
    take: 25,
  });
  for (const job of queued) await send(job.id, job.generation);
}

async function lockHistoricalAuthority(
  tx: Prisma.TransactionClient,
  organizationId: string,
  actorId: string,
  ruleId: string,
  sourceId: string,
) {
  // Lock the ACL rows already read by the serializable transaction. A concurrent
  // revocation either precedes this fence and forces a retry, or follows commit.
  const scopes = await tx.$queryRaw<
    {
      ruleTeam: string | null;
      sourceTeam: string | null;
      connectionTeam: string | null;
    }[]
  >`
    SELECT r."teamId" AS "ruleTeam", s."teamId" AS "sourceTeam", c."teamId" AS "connectionTeam"
    FROM "MatchingRule" r
    JOIN "MonitoringSource" s ON s."organizationId" = r."organizationId" AND s."id" = r."sourceId"
    JOIN "SocialConnection" c ON c."organizationId" = s."organizationId" AND c."id" = s."connectionId"
    WHERE r."organizationId" = ${organizationId}::uuid AND r."id" = ${ruleId}::uuid AND s."id" = ${sourceId}::uuid
    FOR SHARE OF r, s, c
  `;
  const [scope] = scopes;
  if (!scope) throw new HistoricalLeaseLost();
  await tx.$queryRaw`
    SELECT t.id FROM "MatchingTopic" t
    JOIN "MatchingRule" r ON r."organizationId" = t."organizationId" AND r."topicId" = t.id
    WHERE r."organizationId" = ${organizationId}::uuid AND r.id = ${ruleId}::uuid
    FOR SHARE OF t
  `;
  const memberships = await tx.$queryRaw<{ roleId: string }[]>`
    SELECT m."roleId" FROM "Membership" m
    JOIN "User" u ON u."id" = m."userId"
    WHERE m."organizationId" = ${organizationId}::uuid AND m."userId" = ${actorId}::uuid
    FOR SHARE OF m, u
  `;
  const teamIds = [
    scope.ruleTeam,
    scope.sourceTeam,
    scope.connectionTeam,
  ].filter((id): id is string => id !== null);
  const teams =
    teamIds.length > 0
      ? await tx.$queryRaw<{ teamId: string; roleId: string }[]>(Prisma.sql`
        SELECT "teamId", "roleId" FROM "TeamMembership"
        WHERE "organizationId" = ${organizationId}::uuid AND "userId" = ${actorId}::uuid
          AND "teamId" IN (${Prisma.join(teamIds.map((id) => Prisma.sql`${id}::uuid`))})
        FOR SHARE
      `)
      : [];
  const roleIds = [
    ...memberships.map(({ roleId }) => roleId),
    ...teams
      .filter(({ teamId }) => teamId === scope.ruleTeam)
      .map(({ roleId }) => roleId),
  ];
  if (!roleIds.length) throw new HistoricalLeaseLost();
  await tx.$queryRaw(Prisma.sql`
    SELECT "roleId" FROM "RolePermission"
    WHERE "organizationId" = ${organizationId}::uuid AND "permissionKey" = 'workspace.manage'
      AND "roleId" IN (${Prisma.join(roleIds.map((id) => Prisma.sql`${id}::uuid`))})
    FOR SHARE
  `);
}

class HistoricalLeaseLost extends Error {}

export async function runHistoricalMatchingJob(
  db: Database,
  id: string,
  generation: number,
) {
  const now = new Date();
  const leaseToken = randomUUID();
  const job = await db.$transaction(
    async (tx) => {
      const candidate = await tx.historicalMatchingJob.findFirst({
        where: {
          id,
          ...dispatchable(now),
          generation,
          attempts: { lt: attemptLimit },
        },
        select: { organizationId: true },
      });
      if (!candidate) return;
      await lockAdmission(tx, candidate.organizationId);
      const quota = await historicalMatchingQuota(tx, candidate.organizationId);
      if (quota.running >= quota.runningLimit) return;
      const [claimed] = await tx.historicalMatchingJob.updateManyAndReturn({
        where: {
          id,
          ...dispatchable(now),
          generation,
          attempts: { lt: attemptLimit },
        },
        data: {
          status: "RUNNING",
          attempts: { increment: 1 },
          generation: { increment: 1 },
          failureCode: null,
          leaseToken,
          leaseUntil: new Date(now.getTime() + 90_000),
        },
      });
      return claimed;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
  if (!job) return;
  const fence = () => ({
    id,
    leaseToken,
    status: "RUNNING",
    leaseUntil: { gt: new Date() },
  });
  const { organizationId, actorId, ruleId, version, sourceId, correlationId } =
    job;

  try {
    await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`
          SELECT id FROM "HistoricalMatchingJob"
          WHERE id = ${id}::uuid AND "organizationId" = ${organizationId}::uuid
          FOR NO KEY UPDATE
        `;
        async function finish(
          data: Prisma.HistoricalMatchingJobUpdateManyMutationInput,
        ) {
          const updated = await tx.historicalMatchingJob.updateMany({
            where: fence(),
            data: {
              ...data,
              staged: [],
              finishedAt: new Date(),
              leaseToken: null,
              leaseUntil: null,
            },
          });
          if (updated.count !== 1) throw new HistoricalLeaseLost();
          await clearSegments(tx, organizationId, id);
        }
        if (
          !(await tx.historicalMatchingJob.findFirst({
            where: fence(),
            select: { id: true },
          }))
        )
          throw new HistoricalLeaseLost();
        const current = await tx.matchingRule.findFirst({
          where: historicalMatchingJobRuleScope(
            organizationId,
            actorId,
            ruleId,
          ),
          select: { currentVersion: true, sourceId: true },
        });
        if (!current) {
          await finish({ status: "FAILED", failureCode: "ACCESS_REVOKED" });
          return;
        }
        if (
          current.currentVersion !== version ||
          current.sourceId !== sourceId
        ) {
          await finish({ status: "FAILED", failureCode: "RULE_CHANGED" });
          return;
        }
        const historicalVersion =
          await tx.matchingRuleVersion.findUniqueOrThrow({
            where: {
              organizationId_ruleId_version: {
                organizationId,
                ruleId,
                version,
              },
            },
            select: { definition: true },
          });
        const rule = parseRule(historicalVersion.definition);
        const total = job.selectedCount ?? job.observationIds.length;
        const segment =
          job.selectedCount !== null && job.processed < total
            ? await tx.historicalMatchingSegment.findUniqueOrThrow({
                where: {
                  organizationId_jobId_offset: {
                    organizationId,
                    jobId: id,
                    offset: job.processed,
                  },
                },
              })
            : null;
        const batch =
          segment?.observationIds ??
          job.observationIds.slice(job.processed, job.processed + batchSize);
        const observations = await tx.contentObservation.findMany({
          where: {
            ...observationScope(organizationId, actorId, sourceId),
            id: { in: batch },
          },
          select: { id: true, version: { select: { text: true } } },
        });
        if (observations.length !== batch.length) {
          await finish({ status: "FAILED", failureCode: "INPUT_CHANGED" });
          return;
        }
        const characters =
          job.characters +
          observations.reduce(
            (total, row) => total + row.version.text.length,
            0,
          );
        if (characters > characterLimit) {
          await finish({ status: "FAILED", failureCode: "INPUT_LIMIT" });
          return;
        }
        type StagedMatch = {
          observationId: string;
          spans: Prisma.InputJsonValue;
        };
        const matches: StagedMatch[] = segment
          ? []
          : (job.staged as StagedMatch[]);
        for (const observation of observations) {
          const result = matchContent(observation.version.text, rule);
          if (result.matched)
            matches.push({
              observationId: observation.id,
              spans: result.spans,
            });
        }
        await lockHistoricalAuthority(
          tx,
          organizationId,
          actorId,
          ruleId,
          sourceId,
        );
        const processed = job.processed + batch.length;
        if (segment)
          await tx.historicalMatchingSegment.update({
            where: {
              organizationId_jobId_offset: {
                organizationId,
                jobId: id,
                offset: segment.offset,
              },
            },
            data: { matches },
          });
        if (processed < total) {
          const next = await tx.historicalMatchingJob.updateMany({
            where: fence(),
            data: {
              processed,
              characters,
              ...(segment ? {} : { staged: matches }),
              status: "QUEUED",
              attempts: 0,
              availableAt: new Date(),
              leaseUntil: null,
              leaseToken: null,
            },
          });
          if (!next.count) throw new HistoricalLeaseLost();
          return;
        }
        const segments =
          job.selectedCount === null
            ? []
            : await tx.historicalMatchingSegment.findMany({
                where: { organizationId, jobId: id },
                select: { observationIds: true, matches: true },
                orderBy: { offset: "asc" },
              });
        const frozen =
          job.selectedCount === null
            ? job.observationIds
            : segments.flatMap((row) => row.observationIds);
        let currentCount = 0;
        for (const ids of slices(frozen, 500))
          currentCount += await tx.contentObservation.count({
            where: {
              ...observationScope(organizationId, actorId, sourceId),
              id: { in: ids },
            },
          });
        if (
          currentCount !== processed ||
          new Set(frozen).size !== processed ||
          processed !== total
        ) {
          await finish({ status: "FAILED", failureCode: "INPUT_CHANGED" });
          return;
        }
        const finalMatches =
          job.selectedCount === null
            ? matches
            : segments.flatMap((row) => row.matches as StagedMatch[]);
        let inserted = 0;
        for (const finalBatch of slices(finalMatches, 500)) {
          inserted += (
            await tx.observationMatch.createMany({
              data: finalBatch.map((match) => ({
                ...match,
                organizationId,
                ruleId,
                version,
              })),
              skipDuplicates: true,
            })
          ).count;
        }
        const counts = {
          evaluated: processed,
          matched: finalMatches.length,
          inserted,
        };
        await tx.historicalMatchingRun.create({
          data: {
            jobId: id,
            organizationId,
            ruleId,
            version,
            from: job.from,
            through: job.through,
            ...counts,
          },
        });
        await tx.auditEvent.create({
          data: {
            organizationId,
            actorId,
            correlationId,
            objectType: "historicalMatchingJob",
            objectId: id,
            action: "matching.rule_historical_completed",
          },
        });
        await finish({ status: "SUCCEEDED", processed, characters, ...counts });
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 45_000,
      },
    );
  } catch (error) {
    if (error instanceof HistoricalLeaseLost) return;
    const retry = job.attempts < attemptLimit;
    const updated = await db.historicalMatchingJob.updateMany({
      where: fence(),
      data: {
        status: retry ? "QUEUED" : "FAILED",
        ...(retry ? {} : { staged: [] }),
        failureCode: "PROCESSING_ERROR",
        availableAt: new Date(Date.now() + 5000 * 2 ** (job.attempts - 1)),
        finishedAt: retry ? null : new Date(),
        leaseToken: null,
        leaseUntil: null,
      },
    });
    if (!retry && updated.count) await clearSegments(db, organizationId, id);
  }
}
