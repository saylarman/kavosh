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
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { IsInt, Max, Min } from "class-validator";
import type { Request } from "express";
import { organizationMembership } from "../identity/organizations";
import { personalRuleOwnedBy } from "../matching/scope";
import { Database } from "../identity/database";
import { normalizeContent } from "../matching/rules";
import { SessionAccess } from "../identity/session-access";
import { readableConnection, sourceVisibility } from "../monitoring/registry";

const rankingWeights = { posts: 4, rules: 2, recency: 1 };

class RankingPolicyInput {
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
  version: true,
  posts: true,
  rules: true,
  recency: true,
  effectiveAt: true,
  publishedAt: true,
} as const;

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
    matches: { ruleId: string }[];
  }[],
  now: number,
  weights = rankingWeights,
) {
  const sources = new Map<
    string,
    {
      source: (typeof entries)[number]["source"];
      posts: Set<string>;
      rules: Set<string>;
      newest: number;
    }
  >();
  for (const entry of entries) {
    if (!entry.matches.length) continue;
    const row = sources.get(entry.source.id) ?? {
      source: entry.source,
      posts: new Set<string>(),
      rules: new Set<string>(),
      newest: 0,
    };
    row.posts.add(entry.contentId);
    for (const match of entry.matches) row.rules.add(match.ruleId);
    row.newest = Math.max(row.newest, entry.observedAt.getTime());
    sources.set(entry.source.id, row);
  }
  return [...sources.values()]
    .map(({ source, posts, rules, newest }) => {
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
      const policy = await tx.rankingPolicyVersion.create({
        data: { organizationId, ...input, effectiveAt: new Date() },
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
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(async (tx) => {
      const result = await this.calculateRanking(tx, organizationId, userId, {
        source,
        days,
        network,
        postsWeight,
        rulesWeight,
        recencyWeight,
      });
      const sourceIds = [
        ...new Set([
          ...(source ? [source] : []),
          ...result.rankings.map((row) => row.source.id),
        ]),
      ];
      const visible = await tx.monitoringSource.count({
        where: {
          ...authorizedSource(organizationId, userId),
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
    });
  }

  @Get("ranking-evaluations")
  @Header("Cache-Control", "no-store")
  async rankingHistory(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
    @Query("before", new ParseUUIDPipe({ optional: true })) before?: string,
  ) {
    const { userId } = await this.access.authenticate(request);
    await this.requireRankingMembership(this.db, organizationId, userId);
    const scope = { organizationId, actorId: userId };
    const cursor = before
      ? await this.db.rankingEvaluation.findFirst({
          where: { ...scope, id: before },
          select: { id: true },
        })
      : null;
    if (before && !cursor) throw new NotFoundException();
    const rows = await this.db.rankingEvaluation.findMany({
      where: scope,
      cursor: cursor ?? undefined,
      skip: cursor ? 1 : 0,
      take: 11,
      orderBy: [{ calculatedAt: "desc" }, { id: "desc" }],
      select: { id: true, sourceIds: true, calculatedAt: true },
    });
    const page = rows.slice(0, 10);
    const sourceIds = [...new Set(page.flatMap((row) => row.sourceIds))];
    const visible = new Set(
      (
        await this.db.monitoringSource.findMany({
          where: {
            ...authorizedSource(organizationId, userId),
            id: { in: sourceIds },
          },
          select: { id: true },
        })
      ).map((row) => row.id),
    );
    await this.requireRankingMembership(this.db, organizationId, userId);
    return {
      evaluations: page
        .filter((row) => row.sourceIds.every((id) => visible.has(id)))
        .map(({ id, calculatedAt }) => ({ id, calculatedAt })),
      nextCursor: rows.length === 11 ? page.at(-1)?.id : null,
    };
  }

  @Get("ranking-evaluations/:evaluationId")
  @Header("Cache-Control", "no-store")
  async rankingEvaluation(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("evaluationId", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    await this.requireRankingMembership(this.db, organizationId, userId);
    const evaluation = await this.db.rankingEvaluation.findFirst({
      where: { organizationId, actorId: userId, id },
      select: { id: true, sourceIds: true, result: true },
    });
    if (!evaluation) throw new NotFoundException();
    const visible = await this.db.monitoringSource.count({
      where: {
        ...authorizedSource(organizationId, userId),
        id: { in: evaluation.sourceIds },
      },
    });
    if (visible !== evaluation.sourceIds.length) throw new NotFoundException();
    await this.requireRankingMembership(this.db, organizationId, userId);
    return { id, result: evaluation.result };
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
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.calculateRanking(this.db, organizationId, userId, {
      source,
      days: requestedDays,
      network,
      postsWeight,
      rulesWeight,
      recencyWeight,
    });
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

  private async calculateRanking(
    tx: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
    options: {
      source?: string;
      days?: string;
      network?: string;
      postsWeight?: string;
      rulesWeight?: string;
      recencyWeight?: string;
    },
  ) {
    const {
      source,
      days: requestedDays,
      network,
      postsWeight,
      rulesWeight,
      recencyWeight,
    } = options;
    await this.requireRankingMembership(tx, organizationId, userId);
    const days = boundedInteger(requestedDays, 30, 1, 90);
    if (
      network !== undefined &&
      network !== "TELEGRAM" &&
      network !== "INSTAGRAM"
    )
      throw new BadRequestException("Unknown ranking network");
    const now = Date.now();
    const policy = await tx.rankingPolicyVersion.findFirst({
      where: { organizationId, effectiveAt: { lte: new Date(now) } },
      orderBy: [{ effectiveAt: "desc" }, { version: "desc" }],
      select: policySelect,
    });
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
    const matchScope = { ruleVersion: { rule: personalRuleOwnedBy(userId) } };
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
              ...authorizedSource(organizationId, userId),
              id: source,
              ...(network && { provider: network }),
            },
          },
        },
      },
      select: {
        contentId: true,
        observedAt: true,
        matches: { where: matchScope, select: { ruleId: true } },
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
    return {
      method: "DETERMINISTIC",
      algorithmVersion: 1,
      calculatedAt: new Date(now).toISOString(),
      periodStart: new Date(now - days * 86400000).toISOString(),
      sourceId: source ?? null,
      network: network ?? null,
      policyVersion: policy?.version ?? null,
      days,
      weights,
      truncated: rows.length > 1000,
      rankings: rankSources(
        rows.slice(0, 1000).map(({ version, ...row }) => ({
          ...row,
          source: version.content.source,
        })),
        now,
        weights,
      ).map((row, index) => ({ ...row, position: index + 1 })),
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
