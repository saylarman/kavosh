import { Body, Post, Patch, ConflictException } from "@nestjs/common";
import { IsIn, IsInt, Min } from "class-validator";
import { clusterPosts, clusterAlgorithm } from "./topic-clusters";
import type { TopicClusterSnapshot } from "@prisma/client";
import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  PayloadTooLargeException,
  Query,
  Req,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { isUUID } from "class-validator";
import type { Request } from "express";
import { createHash } from "node:crypto";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { rankingPolicyFor, rankSources } from "../intelligence/ranking";
import { eligibleMatchingSource } from "./scope";
import { rankingTopicMatch, visibleTopic } from "./topic-access";
import {
  topicFrequency,
  topicFrequencyObservationLimit,
  topicTokens,
} from "./topic-frequency";
import { matchContent, normalizeContent } from "./rules";
import { topicBucketEnd, topicMetricChange, topicTrend } from "./topic-trend";

async function authorizedTopicMatches(
  tx: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
  topicId: string,
  ruleId?: string,
): Promise<Prisma.ContentObservationWhereInput> {
  const membership = await tx.membership.findFirst({
    where: {
      organizationId,
      userId,
      user: { disabledAt: null, verifiedAt: { not: null } },
    },
    select: { userId: true },
  });
  if (!membership) throw new ForbiddenException();
  const topic = await tx.matchingTopic.findFirst({
    where: visibleTopic(organizationId, userId, topicId),
    select: { id: true },
  });
  if (!topic) throw new NotFoundException();
  return {
    organizationId,
    matches: {
      some: rankingTopicMatch(organizationId, userId, topicId, ruleId),
    },
  };
}

function topicSourceScope(
  organizationId: string,
  userId: string,
  network?: string,
  sourceId?: string,
) {
  if (
    network !== undefined &&
    network !== "TELEGRAM" &&
    network !== "INSTAGRAM"
  )
    throw new BadRequestException("Unknown topic analysis network");
  return {
    ...eligibleMatchingSource(organizationId, userId),
    id: sourceId,
    provider: network,
  } satisfies Prisma.MonitoringSourceWhereInput;
}

function frequencyDay(value: string | undefined, exclusive = false) {
  if (value === undefined) return undefined;
  const time = new Date(value + "T00:00:00.000Z");
  if (
    !/^\d{4}-\d{2}-\d{2}$/u.test(value) ||
    !Number.isFinite(+time) ||
    time.toISOString().slice(0, 10) !== value
  )
    throw new BadRequestException("Invalid UTC date");
  return exclusive ? new Date(+time + 86_400_000) : time;
}

class ClusterInput {
  @IsIn([7, 30, 90]) days!: number;
}
class ClusterReview {
  @IsIn(["CONFIRMED", "DISMISSED"]) review!: string;
  @IsInt() @Min(0) revision!: number;
}
type ClusterScope = {
  organizationId: string;
  actorId: string;
  topicId: string;
};
function clusterView(row: TopicClusterSnapshot) {
  const { id, createdAt, algorithm, days, revision, review } = row;
  return {
    id,
    createdAt,
    algorithm,
    days,
    revision,
    review,
    ...(row.result as Prisma.JsonObject),
  };
}
async function clusterEvidence(
  tx: Prisma.TransactionClient,
  scope: ClusterScope,
  matched: Prisma.ContentObservationWhereInput,
  window: { days: number; now: Date } | { ids: string[] },
) {
  const rows = await tx.contentObservation.findMany({
    where: {
      ...matched,
      version: {
        content: {
          source: eligibleMatchingSource(scope.organizationId, scope.actorId),
        },
      },
      ...("ids" in window
        ? { id: { in: window.ids } }
        : {
            observedAt: {
              gte: new Date(+window.now - window.days * 86400000),
              lte: window.now,
            },
          }),
    },
    orderBy: [{ observedAt: "desc" }, { id: "desc" }],
    take: 251,
    select: {
      id: true,
      contentId: true,
      versionId: true,
      version: {
        select: {
          normalizedText: true,
          content: { select: { sourceId: true } },
        },
      },
      matches: {
        where: matched.matches?.some,
        select: { ruleId: true, version: true },
        orderBy: [{ ruleId: "asc" }, { version: "asc" }],
      },
    },
  });
  if (rows.length > 250)
    throw new PayloadTooLargeException("Use a shorter window");
  const seen = new Set<string>();
  const latest = rows.filter((row) => {
    if (seen.has(row.contentId)) return false;
    seen.add(row.contentId);
    return true;
  });
  const digest = createHash("sha256")
    .update(
      JSON.stringify(
        latest.map((r) => [
          r.id,
          r.versionId,
          r.version.content.sourceId,
          r.matches,
        ]),
      ),
    )
    .digest("hex");
  return {
    digest,
    posts: latest.map((r) => ({
      id: r.id,
      text: r.version.normalizedText,
      sourceId: r.version.content.sourceId,
    })),
  };
}
@Controller("organizations/:organizationId/saved-rules/topics")
export class TopicStatisticsController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get(":topicId/clusters")
  @Header("Cache-Control", "no-store")
  async clusters(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("topicId", ParseUUIDPipe) topicId: string,
    @Req() req: Request,
  ) {
    const { userId: actorId } = await this.access.authenticate(req);
    return this.db.$transaction(
      async (tx) => {
        const scope = { organizationId, actorId, topicId };
        const matched = await authorizedTopicMatches(
          tx,
          organizationId,
          actorId,
          topicId,
        );
        const rows = await tx.topicClusterSnapshot.findMany({
          where: scope,
          take: 10,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        });
        const visible = [];
        for (const row of rows) {
          if (
            (await clusterEvidence(tx, scope, matched, { ids: row.evidence }))
              .digest === row.digest
          )
            visible.push(clusterView(row));
        }
        return visible;
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Post(":topicId/clusters")
  @Header("Cache-Control", "no-store")
  async calculateClusters(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("topicId", ParseUUIDPipe) topicId: string,
    @Body() input: ClusterInput,
    @Req() req: Request,
  ) {
    this.access.requireOrigin(req);
    const { userId: actorId } = await this.access.authenticate(req);
    return this.db.$transaction(
      async (tx) => {
        const scope = { organizationId, actorId, topicId };
        const matched = await authorizedTopicMatches(
          tx,
          organizationId,
          actorId,
          topicId,
        );
        const createdAt = new Date();
        const { digest, posts } = await clusterEvidence(tx, scope, matched, {
          days: input.days,
          now: createdAt,
        });
        const row = await tx.topicClusterSnapshot.create({
          data: {
            ...scope,
            days: input.days,
            createdAt,
            algorithm: clusterAlgorithm,
            digest,
            evidence: posts.map((p) => p.id),
            result: clusterPosts(posts),
          },
        });
        await tx.auditEvent.create({
          data: {
            organizationId,
            actorId,
            action: "topic.cluster_calculated",
            objectType: "topicCluster",
            objectId: row.id,
            correlationId: String(req.res?.getHeader("x-correlation-id")),
          },
        });
        return clusterView(row);
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Patch(":topicId/clusters/:id")
  @Header("Cache-Control", "no-store")
  async reviewCluster(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("topicId", ParseUUIDPipe) topicId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: ClusterReview,
    @Req() req: Request,
  ) {
    this.access.requireOrigin(req);
    const { userId: actorId } = await this.access.authenticate(req);
    return this.db
      .$transaction(
        async (tx) => {
          const scope = { organizationId, actorId, topicId };
          const matched = await authorizedTopicMatches(
            tx,
            organizationId,
            actorId,
            topicId,
          );
          const row = await tx.topicClusterSnapshot.findFirst({
            where: { ...scope, id },
          });
          if (
            !row ||
            (await clusterEvidence(tx, scope, matched, { ids: row.evidence }))
              .digest !== row.digest
          )
            throw new NotFoundException();
          const changed = await tx.topicClusterSnapshot.updateMany({
            where: { ...scope, id, revision: input.revision },
            data: { revision: { increment: 1 }, review: input.review },
          });
          if (!changed.count) throw new ConflictException();
          await tx.auditEvent.create({
            data: {
              organizationId,
              actorId,
              action: "topic.cluster_" + input.review.toLowerCase(),
              objectType: "topicCluster",
              objectId: id,
              correlationId: String(req.res?.getHeader("x-correlation-id")),
            },
          });
          return clusterView({
            ...row,
            review: input.review,
            revision: row.revision + 1,
          });
        },
        { isolationLevel: "RepeatableRead" },
      )
      .catch((error) => {
        if (error?.code === "P2034") throw new ConflictException();
        throw error;
      });
  }
  @Get(":topicId/ranking")
  @Header("Cache-Control", "no-store")
  async ranking(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("topicId", ParseUUIDPipe) topicId: string,
    @Query("days") days: string | undefined,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    if (days !== undefined && !["7", "30", "90"].includes(days))
      throw new BadRequestException("Invalid topic ranking window");
    const through = new Date();
    const from = new Date(+through - Number(days ?? 30) * 86_400_000);
    return this.db.$transaction(
      async (tx) => {
        const matched = await authorizedTopicMatches(
          tx,
          organizationId,
          userId,
          topicId,
        );
        const source = eligibleMatchingSource(organizationId, userId);
        const rows = await tx.contentObservation.findMany({
          where: {
            ...matched,
            observedAt: { gte: from, lt: through },
            version: { content: { source } },
          },
          select: {
            contentId: true,
            observedAt: true,
            views: true,
            engagement: true,
            matches: { where: matched.matches?.some, select: { ruleId: true } },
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
          take: 1001,
        });
        if (rows.length > 1000)
          throw new PayloadTooLargeException("Choose a smaller ranking window");
        const policy = await rankingPolicyFor(
          tx,
          organizationId,
          through,
          topicId,
        );
        return {
          from,
          through,
          policyVersion: policy?.version ?? null,
          rankings: rankSources(
            rows.map(({ version, ...row }) => ({
              ...row,
              source: version.content.source,
            })),
            +through,
            policy ?? undefined,
          ),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Get(":topicId/trend")
  @Header("Cache-Control", "no-store")
  async trend(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("topicId", ParseUUIDPipe) topicId: string,
    @Query("days") days: string | undefined,
    @Query("interval") interval: string | undefined,
    @Query("network") network: string | undefined,
    @Query("source", new ParseUUIDPipe({ optional: true }))
    sourceId: string | undefined,
    @Query("rule", new ParseUUIDPipe({ optional: true }))
    ruleId: string | undefined,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const grouping = interval ?? "day";
    const source = topicSourceScope(organizationId, userId, network, sourceId);
    if (
      (days !== undefined && !["7", "30", "90"].includes(days)) ||
      (grouping !== "day" && grouping !== "week" && grouping !== "month")
    )
      throw new BadRequestException("Invalid topic trend window or interval");
    const through = new Date();
    const from = new Date(through.getTime() - Number(days ?? 30) * 86_400_000);
    const previousFrom = new Date(2 * from.getTime() - through.getTime());
    return this.db.$transaction(
      async (tx) => {
        const matched = await authorizedTopicMatches(
          tx,
          organizationId,
          userId,
          topicId,
          ruleId,
        );
        const read = (start: Date, end: Date) =>
          tx.contentObservation.findMany({
            where: {
              ...matched,
              observedAt: { gte: start, lt: end },
              version: { content: { source } },
            },
            select: {
              observedAt: true,
              engagement: true,
              views: true,
              version: { select: { content: { select: { sourceId: true } } } },
            },
            orderBy: [{ observedAt: "asc" }, { id: "asc" }],
            take: 1001,
          });
        const [rows, previousRows] = await Promise.all([
          read(from, through),
          read(previousFrom, from),
        ]);
        if (rows.length > 1000 || previousRows.length > 1000)
          throw new PayloadTooLargeException(
            "Choose a smaller topic trend window",
          );
        const project = (data: typeof rows) =>
          data.map(({ observedAt, engagement, views, version }) => ({
            observedAt,
            engagement,
            views,
            sourceId: version.content.sourceId,
          }));
        const summarize = (data: typeof rows) => {
          if (!data.length) return null;
          function total(field: "views" | "engagement") {
            const available = data.flatMap((row) =>
              row[field] === null ? [] : [row[field]],
            );
            return {
              value: available.length
                ? available.reduce((sum, value) => sum + value, 0n).toString()
                : null,
              observations: available.length,
            };
          }
          return {
            observations: data.length,
            sources: new Set(data.map((row) => row.version.content.sourceId))
              .size,
            views: total("views"),
            engagement: total("engagement"),
          };
        };
        const current = summarize(rows);
        const previous = summarize(previousRows);
        const change =
          current && previous
            ? {
                observations: topicMetricChange(
                  BigInt(current.observations),
                  BigInt(previous.observations),
                ),
                sources: topicMetricChange(
                  BigInt(current.sources),
                  BigInt(previous.sources),
                ),
                views: topicMetricChange(
                  current.views.value === null
                    ? null
                    : BigInt(current.views.value),
                  previous.views.value === null
                    ? null
                    : BigInt(previous.views.value),
                ),
                engagement: topicMetricChange(
                  current.engagement.value === null
                    ? null
                    : BigInt(current.engagement.value),
                  previous.engagement.value === null
                    ? null
                    : BigInt(previous.engagement.value),
                ),
              }
            : null;
        const buckets = (data: typeof rows, start: Date, end: Date) =>
          topicTrend(project(data), grouping).map((bucket) => ({
            ...bucket,
            evidenceFrom: new Date(
              Math.max(start.getTime(), Date.parse(bucket.from)),
            ).toISOString(),
            evidenceThrough: new Date(
              Math.min(
                end.getTime(),
                Date.parse(topicBucketEnd(bucket.from, grouping)),
              ),
            ).toISOString(),
          }));
        return {
          from,
          through,
          buckets: buckets(rows, from, through),
          previous: {
            from: previousFrom,
            through: from,
            buckets: buckets(previousRows, previousFrom, from),
          },
          comparison: { current, previous, change },
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Get(":topicId/trend/evidence")
  @Header("Cache-Control", "no-store")
  async trendEvidence(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("topicId", ParseUUIDPipe) topicId: string,
    @Query("from") from: string,
    @Query("through") through: string,
    @Query("network") network: string | undefined,
    @Query("source", new ParseUUIDPipe({ optional: true }))
    sourceId: string | undefined,
    @Query("rule", new ParseUUIDPipe({ optional: true }))
    ruleId: string | undefined,
    @Query("after") after: string | undefined,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const source = topicSourceScope(organizationId, userId, network, sourceId);
    const start = new Date(from);
    const end = new Date(through);
    if (
      !Number.isFinite(+start) ||
      !Number.isFinite(+end) ||
      start.toISOString() !== from ||
      end.toISOString() !== through ||
      +end <= +start ||
      +end - +start > 31 * 86_400_000
    )
      throw new BadRequestException("Invalid evidence interval");
    const cursorScope = createHash("sha256")
      .update(
        JSON.stringify([
          organizationId,
          userId,
          topicId,
          from,
          through,
          network,
          sourceId,
          ruleId,
        ]),
      )
      .digest("hex");
    let cursor: string | undefined;
    if (after !== undefined) {
      const [id, scope, extra] =
        typeof after === "string" && after.length === 101
          ? after.split(".")
          : [];
      if (!id || !isUUID(id) || scope !== cursorScope || extra !== undefined)
        throw new BadRequestException("Invalid evidence cursor");
      cursor = id;
    }
    return this.db.$transaction(
      async (tx) => {
        const matched = await authorizedTopicMatches(
          tx,
          organizationId,
          userId,
          topicId,
          ruleId,
        );
        const where = {
          ...matched,
          observedAt: { gte: start, lt: end },
          version: { content: { source } },
        };
        if (
          cursor &&
          !(await tx.contentObservation.findFirst({
            where: { ...where, id: cursor },
            select: { id: true },
          }))
        )
          throw new NotFoundException();
        const rows = await tx.contentObservation.findMany({
          where,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          orderBy: [{ observedAt: "desc" }, { id: "desc" }],
          take: 21,
          select: {
            id: true,
            observedAt: true,
            version: {
              select: {
                text: true,
                content: {
                  select: {
                    source: { select: { identifier: true, provider: true } },
                  },
                },
              },
            },
          },
        });
        return {
          next: rows[20] ? rows[19].id + "." + cursorScope : null,
          entries: rows.slice(0, 20).map(({ id, observedAt, version }) => ({
            id,
            observedAt,
            excerpt: version.text.slice(0, 280),
            source: version.content.source,
          })),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Get(":topicId/frequency")
  @Header("Cache-Control", "no-store")
  async frequency(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("topicId", ParseUUIDPipe) topicId: string,
    @Query("days") days: string | undefined,
    @Query("compare") compare: string | undefined,
    @Query("network") network: string | undefined,
    @Query("source", new ParseUUIDPipe({ optional: true }))
    sourceId: string | undefined,
    @Query("rule", new ParseUUIDPipe({ optional: true }))
    ruleId: string | undefined,
    @Query("publishedFrom") publishedFrom: string | undefined,
    @Query("publishedThrough") publishedThrough: string | undefined,
    @Query("observedFrom") observedFrom: string | undefined,
    @Query("observedThrough") observedThrough: string | undefined,
    @Query("asOf") asOf: string | undefined,
    @Query("expression") expression: string | undefined,
    @Query("expressionKind") expressionKind: string | undefined,
    @Query("term") term: string | undefined,
    @Query("kind") kind: string | undefined,
    @Query("period") period: string | undefined,
    @Query("after") after: string | undefined,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    if (
      (days !== undefined && !["7", "30", "90"].includes(days)) ||
      (compare !== undefined && compare !== "previous") ||
      (network !== undefined && !["TELEGRAM", "INSTAGRAM"].includes(network))
    )
      throw new BadRequestException(
        "Invalid topic frequency window or network",
      );
    if (
      (expression === undefined) !== (expressionKind === undefined) ||
      (expression !== undefined &&
        (typeof expression !== "string" ||
          expression.length > 200 ||
          !expression.trim() ||
          !["keyword", "hashtag", "phrase"].includes(expressionKind ?? "")))
    )
      throw new BadRequestException("Invalid expression filter");
    const expressionFilter =
      expression === undefined
        ? undefined
        : expressionKind === "phrase"
          ? expression.trim()
          : normalizeContent(expression);
    if (expressionFilter !== undefined && expressionKind !== "phrase") {
      const partition = expressionKind === "hashtag" ? "hashtags" : "keywords";
      const tokens = topicTokens(expressionFilter)[partition];
      if (tokens.length !== 1 || tokens[0] !== expressionFilter)
        throw new BadRequestException("Enter one exact keyword or hashtag");
    }
    const first = frequencyDay(observedFrom);
    const last = frequencyDay(observedThrough, true);
    const publishedStart = frequencyDay(publishedFrom);
    const publishedEnd = frequencyDay(publishedThrough, true);
    const anchor = asOf === undefined ? new Date() : new Date(asOf);
    if (
      !Number.isFinite(+anchor) ||
      (asOf !== undefined && anchor.toISOString() !== asOf) ||
      (publishedStart && publishedEnd && publishedStart >= publishedEnd) ||
      Boolean(first) !== Boolean(last) ||
      (first && last && (+last <= +first || +last - +first > 90 * 86_400_000))
    )
      throw new BadRequestException("Invalid topic frequency dates");
    if (
      term !== undefined &&
      (typeof term !== "string" ||
        term.length > 200 ||
        (kind !== "keywords" && kind !== "hashtags") ||
        (period !== "current" && period !== "previous"))
    )
      throw new BadRequestException("Invalid expression evidence query");
    const through = last ?? anchor;
    const from = first ?? new Date(+through - Number(days ?? 30) * 86_400_000);
    const previousFrom = new Date(2 * +from - +through);
    return this.db.$transaction(
      async (tx) => {
        const matched = await authorizedTopicMatches(
          tx,
          organizationId,
          userId,
          topicId,
          ruleId,
        );
        const source = topicSourceScope(
          organizationId,
          userId,
          network,
          sourceId,
        );
        const read = async (start: Date, end: Date) => {
          const rows = await tx.contentObservation.findMany({
            where: {
              ...matched,
              observedAt: { gte: start, lt: end },
              version: {
                ...(expressionFilter && expressionKind === "phrase"
                  ? { text: { contains: expressionFilter } }
                  : {}),
                content: {
                  source,
                  ...(publishedStart || publishedEnd
                    ? {
                        publishedAt: { gte: publishedStart, lt: publishedEnd },
                      }
                    : {}),
                },
              },
            },
            select: {
              id: true,
              observedAt: true,
              version: {
                select: {
                  text: true,
                  content: {
                    select: {
                      sourceId: true,
                      publishedAt: true,
                      source: { select: { identifier: true } },
                    },
                  },
                },
              },
            },
            orderBy: [{ observedAt: "desc" }, { id: "desc" }],
            take: topicFrequencyObservationLimit + 1,
          });
          if (
            rows.length > topicFrequencyObservationLimit ||
            rows.reduce((total, row) => total + row.version.text.length, 0) >
              2_000_000
          )
            throw new PayloadTooLargeException(
              "Choose a smaller topic frequency window",
            );
          const matching =
            expressionFilter === undefined
              ? rows
              : rows.filter(({ version }) => {
                  if (expressionKind === "phrase") {
                    if (version.text.length > 100_000)
                      throw new PayloadTooLargeException(
                        "Choose a smaller topic frequency window",
                      );
                    return matchContent(version.text, {
                      kind: "term",
                      value: expressionFilter,
                      exact: true,
                    }).matched;
                  }
                  return topicTokens(version.text)[
                    expressionKind === "hashtag" ? "hashtags" : "keywords"
                  ].includes(expressionFilter);
                });
          return matching.map(({ id, observedAt, version }) => ({
            observedAt,
            publishedAt: version.content.publishedAt,
            source: version.content.source.identifier,
            id,
            text: version.text,
            sourceId: version.content.sourceId,
          }));
        };
        if (
          term !== undefined &&
          (kind === "keywords" || kind === "hashtags")
        ) {
          const scope = createHash("sha256")
            .update(
              JSON.stringify([
                organizationId,
                userId,
                topicId,
                from,
                through,
                network,
                sourceId,
                ruleId,
                publishedFrom,
                publishedThrough,
                expressionKind,
                expressionFilter,
                term,
                kind,
                period,
              ]),
            )
            .digest("hex");
          const rows =
            period === "previous"
              ? await read(previousFrom, from)
              : await read(from, through);
          const matching = rows.filter(({ text }) =>
            topicTokens(text)[kind].includes(term),
          );
          const index =
            after === undefined
              ? -1
              : matching.findIndex(({ id }) => after === id + "." + scope);
          if (after !== undefined && index < 0)
            throw new NotFoundException("Evidence cursor unavailable");
          const page = matching.slice(index + 1, index + 21);
          return {
            entries: page.map(
              ({ id, observedAt, publishedAt, source, text }) => ({
                id,
                observedAt,
                publishedAt,
                source,
                excerpt: text.slice(0, 280),
              }),
            ),
            next:
              matching.length > index + 21
                ? page.at(-1)?.id + "." + scope
                : null,
          };
        }
        const rows = await read(from, through);
        const previous = compare ? await read(previousFrom, from) : undefined;
        try {
          return {
            from,
            through,
            ...topicFrequency(rows, previous),
            ...(previous && { previousFrom }),
          };
        } catch (error) {
          if (error instanceof RangeError)
            throw new PayloadTooLargeException(
              "Topic frequency exceeded the text limit",
            );
          throw error;
        }
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Get(":topicId/statistics")
  @Header("Cache-Control", "no-store")
  async statistics(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("topicId", ParseUUIDPipe) topicId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        const matched = await authorizedTopicMatches(
          tx,
          organizationId,
          userId,
          topicId,
        );
        const source = eligibleMatchingSource(organizationId, userId);
        const matchedObservations = await tx.contentObservation.count({
          where: { ...matched, version: { content: { source } } },
        });
        const matchedSources = await tx.monitoringSource.count({
          where: {
            ...source,
            contents: {
              some: { versions: { some: { observations: { some: matched } } } },
            },
          },
        });
        return { matchedObservations, matchedSources };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
}
