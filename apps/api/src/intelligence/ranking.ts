import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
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
import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import {
  IsInt,
  IsISO8601,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
} from "class-validator";
import type { Request } from "express";
import { organizationMembership } from "../identity/organizations";
import { eligibleMatchingSource, personalRuleOwnedBy } from "../matching/scope";
import { Database } from "../identity/database";
import { rankingTopicMatch, visibleTopic } from "../matching/topic-access";
import { normalizeContent } from "../matching/rules";
import { SessionAccess } from "../identity/session-access";
import { readableConnection, sourceVisibility } from "../monitoring/registry";

const rankingWeights = { posts: 4, rules: 2, recency: 1 };

class RankingPolicyInput {
  @IsOptional()
  @IsUUID()
  topicId?: string;

  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u)
  effectiveAt?: string;

  @IsInt()
  @Min(0)
  @Max(20)
  posts!: number;

  @IsInt()
  @Min(0)
  @Max(20)
  rules!: number;

  @IsInt()
  @Min(0)
  @Max(20)
  recency!: number;
}

const policySelect = {
  topicId: true,
  version: true,
  posts: true,
  rules: true,
  recency: true,
  effectiveAt: true,
  publishedAt: true,
} as const;

export async function rankingPolicyFor(
  tx: Prisma.TransactionClient,
  organizationId: string,
  effectiveAt: Date,
  topicId?: string,
) {
  function find(topicId: string | null) {
    return tx.rankingPolicyVersion.findFirst({
      where: { organizationId, topicId, effectiveAt: { lte: effectiveAt } },
      orderBy: [{ effectiveAt: "desc" }, { version: "desc" }],
      select: policySelect,
    });
  }
  return (topicId ? await find(topicId) : null) ?? find(null);
}

const evidenceMatchSelect = { ruleId: true, version: true } as const;

const evaluationScopeSelect = {
  sourceIds: true,
  topicId: true,
  observationIds: true,
  evidenceHash: true,
} satisfies Prisma.RankingEvaluationSelect;

function topicEvidenceHash(
  rows: readonly {
    id: string;
    matches: readonly { ruleId: string; version: number }[];
  }[],
) {
  const tuples = rows.flatMap(({ id, matches }) =>
    matches.map(({ ruleId, version }) => id + ":" + ruleId + ":" + version),
  );
  return createHash("sha256").update(tuples.sort().join("\n")).digest("hex");
}

function boundedInteger(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
) {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^\d{1,2}$/u.test(value))
    throw new BadRequestException("Invalid ranking parameter");
  const parsed = Number(value);
  if (parsed < min || parsed > max)
    throw new BadRequestException("Invalid ranking parameter");
  return parsed;
}

export function authorizedSource(organizationId: string, userId: string) {
  return {
    organizationId,
    state: { not: "ARCHIVED" as const },
    accessState: "AUTHORIZED" as const,
    ...sourceVisibility(userId),
    connection: {
      ...readableConnection(organizationId, userId),
      state: "CONNECTED" as const,
    },
  };
}

export function rankSources(
  entries: {
    source: { id: string; identifier: string };
    contentId: string;
    observedAt: Date;
    views?: bigint | null;
    engagement?: bigint | null;
    matches: { ruleId: string }[];
  }[],
  now: number,
  weights = rankingWeights,
) {
  const sources = new Map<
    string,
    {
      source: (typeof entries)[number]["source"];
      posts: Map<string, (typeof entries)[number]>;
      rules: Set<string>;
      newest: number;
    }
  >();
  for (const entry of entries) {
    if (!entry.matches.length) continue;
    const row = sources.get(entry.source.id) ?? {
      source: entry.source,
      posts: new Map<string, (typeof entries)[number]>(),
      rules: new Set<string>(),
      newest: 0,
    };
    const previous = row.posts.get(entry.contentId);
    if (!previous || previous.observedAt < entry.observedAt)
      row.posts.set(entry.contentId, entry);
    for (const match of entry.matches) row.rules.add(match.ruleId);
    row.newest = Math.max(row.newest, entry.observedAt.getTime());
    sources.set(entry.source.id, row);
  }
  return [...sources.values()]
    .map(({ source, posts, rules, newest }) => {
      function popularityMetric(key: "views" | "engagement") {
        let count = 0;
        let total = 0n;
        for (const post of posts.values()) {
          const value = post[key];
          if (value == null) continue;
          total += value;
          count++;
        }
        return {
          total: count ? total.toString() : null,
          postsWithMetric: count,
        };
      }
      const factors = {
        posts: posts.size,
        rules: rules.size,
        recency: Math.max(0, 7 - Math.floor((now - newest) / 86400000)),
      };
      const contributions = {
        posts: weights.posts * factors.posts,
        rules: weights.rules * factors.rules,
        recency: weights.recency * factors.recency,
      };
      return {
        source,
        factors,
        contributions,
        popularity: {
          views: popularityMetric("views"),
          engagement: popularityMetric("engagement"),
        },
        score:
          contributions.posts + contributions.rules + contributions.recency,
      };
    })
    .sort(
      (a, b) => b.score - a.score || a.source.id.localeCompare(b.source.id),
    );
}

@Controller("organizations/:organizationId/intelligence")
export class IntelligenceController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get("ranking-policies")
  @Header("Cache-Control", "no-store")
  async rankingPolicies(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
    @Query("before") requestedBefore?: string,
    @Query("topicId", new ParseUUIDPipe({ optional: true })) topicId?: string,
  ) {
    const { userId } = await this.access.authenticate(request);
    await this.requirePolicyPublisher(this.db, organizationId, userId, topicId);
    const before =
      requestedBefore === undefined ? undefined : Number(requestedBefore);
    if (
      before !== undefined &&
      (!/^[1-9]\d{0,9}$/u.test(requestedBefore!) || before > 2147483647)
    )
      throw new BadRequestException("Invalid policy cursor");
    const rows = await this.db.rankingPolicyVersion.findMany({
      where: {
        organizationId,
        topicId: topicId ?? null,
        version: before === undefined ? undefined : { lt: before },
      },
      select: policySelect,
      orderBy: { version: "desc" },
      take: 21,
    });
    const versions = rows.slice(0, 20);
    return {
      versions,
      nextCursor: rows.length === 21 ? versions.at(-1)?.version : null,
    };
  }

  @Post("ranking-policies")
  @Header("Cache-Control", "no-store")
  async publishRankingPolicy(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
    @Body() input: RankingPolicyInput,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    if (!input.posts && !input.rules && !input.recency)
      throw new BadRequestException(
        "At least one ranking weight must be positive",
      );
    return this.db.$transaction(async (tx) => {
      await this.requirePolicyPublisher(
        tx,
        organizationId,
        userId,
        input.topicId,
      );
      const now = new Date();
      const effectiveAt = input.effectiveAt ? new Date(input.effectiveAt) : now;
      if (effectiveAt < now)
        throw new BadRequestException(
          "The policy effective date cannot be in the past",
        );
      const policy = await tx.rankingPolicyVersion.create({
        data: { organizationId, ...input, effectiveAt },
        select: policySelect,
      });
      await tx.auditEvent.create({
        data: {
          organizationId,
          actorId: userId,
          action: "intelligence.ranking_policy_published",
          objectType: "rankingPolicyVersion",
          objectId: String(policy.version),
          correlationId: String(request.res?.getHeader("x-correlation-id")),
        },
      });
      return policy;
    });
  }

  @Post("ranking-evaluations")
  @Header("Cache-Control", "no-store")
  async saveRanking(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
    @Query("source", new ParseUUIDPipe({ optional: true })) source?: string,
    @Query("days") days?: string,
    @Query("network") network?: string,
    @Query("postsWeight") postsWeight?: string,
    @Query("rulesWeight") rulesWeight?: string,
    @Query("recencyWeight") recencyWeight?: string,
    @Query("topicId", new ParseUUIDPipe({ optional: true })) topicId?: string,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        const { result, evidence } = await this.calculateRanking(
          tx,
          organizationId,
          userId,
          {
            topicId,
            source,
            days,
            network,
            postsWeight,
            rulesWeight,
            recencyWeight,
          },
        );
        const sourceIds = [
          ...new Set([
            ...(source ? [source] : []),
            ...result.rankings.map((row) => row.source.id),
          ]),
        ];
        const sourceScope = topicId
          ? eligibleMatchingSource(organizationId, userId)
          : authorizedSource(organizationId, userId);
        const visible = await tx.monitoringSource.count({
          where: {
            ...sourceScope,
            id: { in: sourceIds },
          },
        });
        if (visible !== sourceIds.length) throw new NotFoundException();
        await this.requireRankingMembership(tx, organizationId, userId);
        const id = randomUUID();
        await tx.rankingEvaluation.create({
          data: {
            id,
            organizationId,
            actorId: userId,
            calculatedAt: new Date(result.calculatedAt),
            sourceIds,
            topicId,
            ...evidence,
            result,
          },
        });
        await tx.auditEvent.create({
          data: {
            organizationId,
            actorId: userId,
            action: "intelligence.ranking_evaluation_saved",
            objectType: "rankingEvaluation",
            objectId: id,
            correlationId: String(request.res?.getHeader("x-correlation-id")),
          },
        });
        return { id, result };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  @Get("ranking-evaluations")
  @Header("Cache-Control", "no-store")
  async rankingHistory(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
    @Query("before", new ParseUUIDPipe({ optional: true })) before?: string,
    @Query("topicId", new ParseUUIDPipe({ optional: true })) topicId?: string,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        await this.requireRankingMembership(tx, organizationId, userId);
        if (topicId)
          await this.requireTopic(tx, organizationId, userId, topicId);
        const scope = { organizationId, actorId: userId, topicId };
        let scanCursor = before;
        if (before) {
          const cursor = await tx.rankingEvaluation.findFirst({
            where: { ...scope, id: before },
            select: evaluationScopeSelect,
          });
          if (
            !cursor ||
            !(await this.canReadEvaluation(tx, organizationId, userId, cursor))
          )
            throw new NotFoundException();
        }
        const evaluations: {
          id: string;
          calculatedAt: Date;
          topicId?: string;
        }[] = [];
        while (evaluations.length < 11) {
          const candidates = await tx.rankingEvaluation.findMany({
            where: scope,
            cursor: scanCursor ? { id: scanCursor } : undefined,
            skip: scanCursor ? 1 : 0,
            take: 20,
            orderBy: [{ calculatedAt: "desc" }, { id: "desc" }],
            select: { id: true, calculatedAt: true, ...evaluationScopeSelect },
          });
          for (const candidate of candidates) {
            if (
              !(await this.canReadEvaluation(
                tx,
                organizationId,
                userId,
                candidate,
              ))
            )
              continue;
            evaluations.push({
              id: candidate.id,
              calculatedAt: candidate.calculatedAt,
              ...(candidate.topicId ? { topicId: candidate.topicId } : {}),
            });
            if (evaluations.length === 11) break;
          }
          if (candidates.length < 20) break;
          scanCursor = candidates.at(-1)?.id;
        }
        return {
          evaluations: evaluations.slice(0, 10),
          nextCursor: evaluations.length === 11 ? evaluations[9].id : null,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        timeout: 10_000,
      },
    );
  }

  @Get("ranking-evaluations/:evaluationId")
  @Header("Cache-Control", "no-store")
  async rankingEvaluation(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("evaluationId", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        await this.requireRankingMembership(tx, organizationId, userId);
        const evaluation = await tx.rankingEvaluation.findFirst({
          where: { organizationId, actorId: userId, id },
          select: { id: true, result: true, ...evaluationScopeSelect },
        });
        if (
          !evaluation ||
          !(await this.canReadEvaluation(
            tx,
            organizationId,
            userId,
            evaluation,
          ))
        )
          throw new NotFoundException();
        return { id, result: evaluation.result };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  @Get("rankings")
  @Header("Cache-Control", "no-store")
  async ranking(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
    @Query("source", new ParseUUIDPipe({ optional: true })) source?: string,
    @Query("days") requestedDays?: string,
    @Query("network") network?: string,
    @Query("postsWeight") postsWeight?: string,
    @Query("rulesWeight") rulesWeight?: string,
    @Query("recencyWeight") recencyWeight?: string,
    @Query("topicId", new ParseUUIDPipe({ optional: true })) topicId?: string,
  ) {
    const { userId } = await this.access.authenticate(request);
    const { result } = await this.db.$transaction(
      (tx) =>
        this.calculateRanking(tx, organizationId, userId, {
          source,
          topicId,
          days: requestedDays,
          network,
          postsWeight,
          rulesWeight,
          recencyWeight,
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return result;
  }

  private async requireRankingMembership(
    tx: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
  ) {
    if (
      !(await tx.membership.findFirst({
        where: {
          userId,
          organizationId,
          user: { disabledAt: null, verifiedAt: { not: null } },
        },
        select: { userId: true },
      }))
    )
      throw new ForbiddenException();
  }

  private async requireTopic(
    tx: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
    topicId: string,
    edit = false,
  ) {
    if (
      !(await tx.matchingTopic.findFirst({
        where: visibleTopic(organizationId, userId, topicId, edit),
        select: { id: true },
      }))
    )
      throw new NotFoundException();
  }

  private async requirePolicyPublisher(
    tx: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
    topicId?: string,
  ) {
    if (topicId) {
      await this.requireRankingMembership(tx, organizationId, userId);
      await this.requireTopic(tx, organizationId, userId, topicId, true);
      return;
    }
    if (
      !(await tx.membership.findFirst({
        where: {
          organizationId,
          ...organizationMembership(userId, "workspace.manage"),
        },
        select: { userId: true },
      }))
    )
      throw new ForbiddenException();
  }

  private async canReadEvaluation(
    tx: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
    row: {
      sourceIds: string[];
      topicId: string | null;
      observationIds: string[];
      evidenceHash: string | null;
    },
  ) {
    const sourceScope = row.topicId
      ? eligibleMatchingSource(organizationId, userId)
      : authorizedSource(organizationId, userId);
    if (
      row.sourceIds.length &&
      (await tx.monitoringSource.count({
        where: { ...sourceScope, id: { in: row.sourceIds } },
      })) !== row.sourceIds.length
    )
      return false;
    if (!row.topicId) return true;
    const topic = await tx.matchingTopic.findFirst({
      where: visibleTopic(organizationId, userId, row.topicId),
      select: { id: true },
    });
    if (!topic || !row.evidenceHash) return false;
    const matches = rankingTopicMatch(organizationId, userId, row.topicId);
    const observations = await tx.contentObservation.findMany({
      where: {
        organizationId,
        id: { in: row.observationIds },
        version: {
          content: { source: eligibleMatchingSource(organizationId, userId) },
        },
      },
      select: {
        id: true,
        matches: { where: matches, select: evidenceMatchSelect },
      },
    });
    return (
      observations.length === row.observationIds.length &&
      topicEvidenceHash(observations) === row.evidenceHash
    );
  }

  private async calculateRanking(
    tx: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
    options: {
      topicId?: string;
      source?: string;
      days?: string;
      network?: string;
      postsWeight?: string;
      rulesWeight?: string;
      recencyWeight?: string;
    },
  ) {
    const {
      topicId,
      source,
      days: requestedDays,
      network,
      postsWeight,
      rulesWeight,
      recencyWeight,
    } = options;
    await this.requireRankingMembership(tx, organizationId, userId);
    if (topicId) await this.requireTopic(tx, organizationId, userId, topicId);
    const days = boundedInteger(requestedDays, 30, 1, 90);
    if (
      network !== undefined &&
      network !== "TELEGRAM" &&
      network !== "INSTAGRAM"
    )
      throw new BadRequestException("Unknown ranking network");
    const now = Date.now();
    const policy = await rankingPolicyFor(
      tx,
      organizationId,
      new Date(now),
      topicId,
    );
    const defaults = policy ?? rankingWeights;
    const weights = {
      posts: boundedInteger(postsWeight, defaults.posts, 0, 20),
      rules: boundedInteger(rulesWeight, defaults.rules, 0, 20),
      recency: boundedInteger(recencyWeight, defaults.recency, 0, 20),
    };
    if (!weights.posts && !weights.rules && !weights.recency)
      throw new BadRequestException(
        "At least one ranking weight must be positive",
      );
    const matchScope = topicId
      ? rankingTopicMatch(organizationId, userId, topicId)
      : { ruleVersion: { rule: personalRuleOwnedBy(userId) } };
    const sourceScope = topicId
      ? eligibleMatchingSource(organizationId, userId)
      : authorizedSource(organizationId, userId);
    const rows = await tx.contentObservation.findMany({
      where: {
        organizationId,
        observedAt: {
          gte: new Date(now - days * 86400000),
          lte: new Date(now),
        },
        matches: { some: matchScope },
        version: {
          content: {
            source: {
              ...sourceScope,
              id: source,
              ...(network && { provider: network }),
            },
          },
        },
      },
      select: {
        id: true,
        contentId: true,
        observedAt: true,
        views: true,
        engagement: true,
        matches: { where: matchScope, select: evidenceMatchSelect },
        version: {
          select: {
            content: {
              select: { source: { select: { id: true, identifier: true } } },
            },
          },
        },
      },
      orderBy: [{ observedAt: "desc" }, { id: "desc" }],
      take: 1001,
    });
    const ranked = rows.slice(0, 1000);
    const evidenceBySource = new Map<string, string[]>();
    if (topicId) {
      for (const row of ranked) {
        const source = row.version.content.source.id;
        const ids = evidenceBySource.get(source) ?? [];
        if (ids.length < 5) ids.push(row.id);
        evidenceBySource.set(source, ids);
      }
    }
    const result = {
      topicId: topicId ?? null,
      method: "DETERMINISTIC",
      algorithmVersion: 1,
      calculatedAt: new Date(now).toISOString(),
      periodStart: new Date(now - days * 86400000).toISOString(),
      sourceId: source ?? null,
      network: network ?? null,
      policyVersion: policy?.version ?? null,
      policyScope: policy?.topicId
        ? "TOPIC"
        : policy
          ? "ORGANIZATION"
          : "DEFAULT",
      days,
      weights,
      truncated: rows.length > 1000,
      rankings: rankSources(
        ranked.map(({ version, ...row }) => ({
          ...row,
          source: version.content.source,
        })),
        now,
        weights,
      ).map((row, index) => ({
        ...row,
        position: index + 1,
        ...(topicId
          ? {
              evidenceObservationIds: evidenceBySource.get(row.source.id) ?? [],
            }
          : {}),
      })),
    };
    return {
      result,
      evidence: topicId
        ? {
            observationIds: ranked.map(({ id }) => id),
            evidenceHash: topicEvidenceHash(ranked),
          }
        : undefined,
    };
  }

  @Get("observations/:observationId")
  @Header("Cache-Control", "no-store")
  async analyze(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("observationId", ParseUUIDPipe) observationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return analyzeObservation(this.db, organizationId, observationId, userId);
  }

  @Post("observations/:observationId/snapshot")
  @Header("Cache-Control", "no-store")
  async saveSnapshot(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("observationId", ParseUUIDPipe) observationId: string,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        const current = await analyzeObservation(
          tx,
          organizationId,
          observationId,
          userId,
        );
        const identity = {
          organizationId,
          observationId,
          actorId: userId,
          algorithm: 1,
        };
        const result = {
          method: current.method,
          versionId: current.versionId,
          excerpt: current.excerpt,
          keywords: current.keywords,
          hashtags: current.hashtags,
        };
        const created = await tx.analysisSnapshot.createMany({
          data: [{ ...identity, result }],
          skipDuplicates: true,
        });
        const snapshot = await tx.analysisSnapshot.findUniqueOrThrow({
          where: { organizationId_observationId_actorId_algorithm: identity },
          select: { id: true, createdAt: true, result: true },
        });
        if (created.count) {
          await tx.auditEvent.create({
            data: {
              organizationId,
              actorId: userId,
              action: "analysis.snapshot_created",
              objectType: "analysisSnapshot",
              objectId: snapshot.id,
              correlationId: String(request.res?.getHeader("x-correlation-id")),
            },
          });
        }
        return snapshot;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  @Get("observations/:observationId/snapshot")
  @Header("Cache-Control", "no-store")
  async readSnapshot(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("observationId", ParseUUIDPipe) observationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const snapshot = await this.db.analysisSnapshot.findFirst({
      where: {
        organizationId,
        observationId,
        actorId: userId,
        algorithm: 1,
        observation: {
          version: {
            content: { source: authorizedSource(organizationId, userId) },
          },
        },
      },
      select: { id: true, createdAt: true, result: true },
    });
    if (!snapshot) throw new NotFoundException();
    return snapshot;
  }
}

export async function analyzeObservation(
  db: Prisma.TransactionClient,
  organizationId: string,
  observationId: string,
  userId: string,
) {
  const observation = await db.contentObservation.findFirst({
    where: {
      id: observationId,
      organizationId,
      version: {
        content: { source: authorizedSource(organizationId, userId) },
      },
    },
    select: {
      id: true,
      versionId: true,
      version: { select: { text: true } },
      matches: {
        where: { ruleVersion: { rule: personalRuleOwnedBy(userId) } },
        select: { ruleId: true, version: true, spans: true },
        orderBy: [{ ruleId: "asc" }, { version: "asc" }],
      },
    },
  });
  if (!observation) throw new NotFoundException();
  const text = observation.version.text;
  const counts = new Map<string, number>();
  for (const word of normalizeContent(text).match(/[\p{L}\p{M}]{3,}/gu) ?? [])
    counts.set(word, (counts.get(word) ?? 0) + 1);
  const keywords = [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fa"))
    .slice(0, 10);
  const hashtags = [
    ...new Set(text.match(/#[\p{L}\p{M}\p{N}_\u200c]+/gu) ?? []),
  ].slice(0, 20);
  return {
    method: "DETERMINISTIC",
    observationId: observation.id,
    versionId: observation.versionId,
    excerpt: Array.from(text.trim()).slice(0, 280).join(""),
    keywords,
    hashtags,
    matches: observation.matches,
  };
}
