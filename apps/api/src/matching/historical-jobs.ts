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
const observationLimit = 2000;
const batchSize = 100;
const characterLimit = 2_000_000;
const attemptLimit = 4;
const actorQueueLimit = 3;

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
  ruleId: string,
): Prisma.MatchingRuleWhereInput {
  return {
    ...editableMatchingRule(organizationId, actorId),
    id: ruleId,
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

  const pending = await tx.historicalMatchingJob.count({
    where: { organizationId, actorId, status: { in: ["QUEUED", "RUNNING"] } },
  });
  if (pending >= actorQueueLimit)
    throw new ConflictException(
      "Wait for queued historical matching jobs before submitting more",
    );

  const observations = await tx.contentObservation.findMany({
    where: {
      ...observationScope(organizationId, actorId, rule.sourceId),
      observedAt: { gte: from, lt: new Date(throughTime + day) },
      ...(retry ? { id: { in: retry.observationIds } } : {}),
    },
    select: { id: true },
    orderBy: [{ observedAt: "asc" }, { id: "asc" }],
    take: observationLimit + 1,
  });
  if (retry && observations.length !== retry.observationIds.length)
    throw new ConflictException("The original observations changed");
  if (observations.length > observationLimit)
    throw new PayloadTooLargeException(
      `Choose a historical window with at most ${observationLimit} observations`,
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
      observationIds: observations.map(({ id }) => id),
    },
    select: historicalMatchingJobView,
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
    ruleVersion: {
      rule: historicalMatchingJobRuleScope(organizationId, actorId, ruleId),
    },
  };
  const job = await tx.historicalMatchingJob.findFirst({
    where,
    select: { ...historicalMatchingJobView, observationIds: true },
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
      { id: job.id, observationIds: job.observationIds },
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
  await db.historicalMatchingJob.updateMany({
    where: { ...dispatchable(now), attempts: { gte: attemptLimit } },
    data: {
      status: "FAILED",
      failureCode: "LEASE_EXHAUSTED",
      staged: [],
      finishedAt: now,
      leaseToken: null,
      leaseUntil: null,
    },
  });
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
  const [job] = await db.historicalMatchingJob.updateManyAndReturn({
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
        const batch = job.observationIds.slice(
          job.processed,
          job.processed + batchSize,
        );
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
        const matches = job.staged as {
          observationId: string;
          spans: Prisma.InputJsonValue;
        }[];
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
        if (processed < job.observationIds.length) {
          const next = await tx.historicalMatchingJob.updateMany({
            where: fence(),
            data: {
              processed,
              characters,
              staged: matches,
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
        const currentCount = await tx.contentObservation.count({
          where: {
            ...observationScope(organizationId, actorId, sourceId),
            id: { in: job.observationIds },
          },
        });
        if (currentCount !== processed) {
          await finish({ status: "FAILED", failureCode: "INPUT_CHANGED" });
          return;
        }
        const inserted = matches.length
          ? (
              await tx.observationMatch.createMany({
                data: matches.map((match) => ({
                  ...match,
                  organizationId,
                  ruleId,
                  version,
                })),
                skipDuplicates: true,
              })
            ).count
          : 0;
        const counts = {
          evaluated: processed,
          matched: matches.length,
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
    await db.historicalMatchingJob.updateMany({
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
  }
}
