import {
  BadRequestException,
  Body,
  Delete,
  NotFoundException,
  Post,
  ParseBoolPipe,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  PayloadTooLargeException,
  Query,
  Req,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { matchContent, normalizeContent } from "../matching/rules";
import {
  topicFrequencyObservationLimit,
  topicTokens,
} from "../matching/topic-frequency";
import { authorizedSource } from "../intelligence/ranking";

type ArchiveEntry = {
  id: string;
  rank: number;
  observedAt: Date;
  views: bigint | null;
  engagement: bigint | null;
  text: string;
  contentId: string;
  originalUrl: string | null;
  publishedAt: Date | null;
  identifier: string;
  canonicalUrl: string;
  provider: string;
  mediaType: MediaType | null;
};

const mediaTypes = [
  "IMAGE",
  "VIDEO",
  "CAROUSEL_ALBUM",
  "DOCUMENT",
  "UNKNOWN",
] as const;
type MediaType = (typeof mediaTypes)[number];
const versionPageSize = 12;

function archiveDate(value: unknown) {
  if (value === undefined) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value))
    throw new BadRequestException("Invalid archive date");
  const date = new Date(value + "T00:00:00.000Z");
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value ||
    value.startsWith("0000")
  )
    throw new BadRequestException("Invalid archive date");
  return date;
}

function archiveInstant(value: unknown) {
  if (value === undefined) return null;
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value)
  )
    throw new BadRequestException("Invalid archive instant");
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== value)
    throw new BadRequestException("Invalid archive instant");
  return date;
}

function exactArchiveTerm(value: string, kind: "keywords" | "hashtags") {
  const term = normalizeContent(value);
  const tokens = topicTokens(term)[kind];
  if (tokens.length !== 1 || tokens[0] !== term)
    throw new BadRequestException("Invalid analytical archive term");
  return term;
}

function rankedArchiveFilter(
  term: unknown,
  kind: unknown,
  expression: unknown,
  expressionKind: unknown,
):
  | {
      canonical: string;
      kind: "keywords" | "hashtags";
      expression?: string;
      expressionKind?: "keyword" | "hashtag" | "phrase";
    }
  | undefined {
  if (
    [term, kind, expression, expressionKind].every(
      (value) => value === undefined,
    )
  )
    return undefined;
  if (
    typeof term !== "string" ||
    term.length > 200 ||
    (kind !== "keywords" && kind !== "hashtags") ||
    (expression === undefined) !== (expressionKind === undefined)
  )
    throw new BadRequestException("Invalid analytical archive term");
  const canonical = exactArchiveTerm(term, kind);
  if (expression === undefined) return { canonical, kind };
  if (
    typeof expression !== "string" ||
    expression.length > 200 ||
    !expression.trim() ||
    expression.includes("\u0000") ||
    (expressionKind !== "phrase" &&
      expressionKind !== "hashtag" &&
      expressionKind !== "keyword")
  )
    throw new BadRequestException("Invalid analytical archive expression");
  return {
    canonical,
    kind,
    expressionKind,
    expression:
      expressionKind === "phrase"
        ? expression.trim()
        : exactArchiveTerm(
            expression,
            expressionKind === "hashtag" ? "hashtags" : "keywords",
          ),
  };
}

const archiveFilterKeys = [
  "query",
  "source",
  "topicId",
  "provider",
  "mediaType",
  "sort",
  "hashtag",
  "observedFrom",
  "observedThrough",
  "publishedFrom",
  "publishedThrough",
] as const;
const rankedSavedFilterKeys = [
  "ruleId",
  "observedStart",
  "observedEnd",
  "rankedTerm",
  "rankedKind",
  "expression",
  "expressionKind",
] as const;
const savedFilterKeys = [
  ...archiveFilterKeys,
  ...rankedSavedFilterKeys,
] as const;
type ArchiveFilters = Partial<
  Record<(typeof savedFilterKeys)[number] | "observation", string>
>;
const archiveIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu;

function analyticalArchiveFilters(fields: ArchiveFilters) {
  const {
    observation,
    ruleId,
    topicId,
    observedStart,
    observedEnd,
    rankedTerm,
    rankedKind,
    expression,
    expressionKind,
  } = fields;
  const start = archiveInstant(observedStart);
  const end = archiveInstant(observedEnd);
  const ranked = rankedArchiveFilter(
    rankedTerm,
    rankedKind,
    expression,
    expressionKind,
  );
  if (
    (observation !== undefined && !archiveIdPattern.test(observation)) ||
    (ruleId !== undefined && (!topicId || !archiveIdPattern.test(ruleId))) ||
    (start && end && start >= end) ||
    (ranked && (!topicId || !start || !end || +end - +start > 90 * 86_400_000))
  )
    throw new BadRequestException("Invalid analytical archive scope");
  return { start, end, ranked };
}

function validateArchiveFilters({
  query,
  source,
  topicId,
  provider,
  mediaType,
  sort,
  hashtag,
  observedFrom,
  observedThrough,
  publishedFrom,
  publishedThrough,
}: ArchiveFilters) {
  if (
    source !== undefined &&
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(source)
  )
    throw new BadRequestException("Invalid archive source");
  if (
    topicId !== undefined &&
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(topicId)
  )
    throw new BadRequestException("Invalid archive topic");
  if (
    query !== undefined &&
    (typeof query !== "string" ||
      query.length > 200 ||
      query.includes("\u0000"))
  ) {
    throw new BadRequestException("Invalid archive search query");
  }
  const normalized = query === undefined ? "" : normalizeContent(query);
  if (
    provider !== undefined &&
    provider !== "TELEGRAM" &&
    provider !== "INSTAGRAM"
  )
    throw new BadRequestException("Invalid archive provider");
  if (mediaType !== undefined && !mediaTypes.some((kind) => kind === mediaType))
    throw new BadRequestException("Invalid archive media type");
  if (sort !== undefined && sort !== "relevance" && sort !== "newest")
    throw new BadRequestException("Invalid archive sorting");
  if (
    hashtag !== undefined &&
    (typeof hashtag !== "string" || hashtag.length > 100)
  )
    throw new BadRequestException("Invalid archive hashtag");
  const tag =
    hashtag === undefined ? null : normalizeContent(hashtag).replace(/^#/u, "");
  if (tag !== null && !/^[\p{L}\p{N}_]+$/u.test(tag))
    throw new BadRequestException("Invalid archive hashtag");
  const from = archiveDate(observedFrom);
  const through = archiveDate(observedThrough);
  const publishedStart = archiveDate(publishedFrom);
  const publishedEnd = archiveDate(publishedThrough);
  if (
    (from && through && from > through) ||
    (publishedStart && publishedEnd && publishedStart > publishedEnd)
  )
    throw new BadRequestException("Invalid archive date range");
  return { normalized, tag, from, through, publishedStart, publishedEnd };
}

function parseSavedSearch(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new BadRequestException("Invalid saved search");
  const { name, filters, ...extra } = input as Record<string, unknown>;
  if (
    Object.keys(extra).length ||
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 120 ||
    name.includes("\u0000") ||
    !filters ||
    typeof filters !== "object" ||
    Array.isArray(filters)
  )
    throw new BadRequestException("Invalid saved search");
  const fields: ArchiveFilters = {};
  for (const [key, value] of Object.entries(filters)) {
    const field = savedFilterKeys.find((candidate) => candidate === key);
    if (!field || typeof value !== "string")
      throw new BadRequestException("Invalid saved search filter");
    fields[field] = value;
  }
  validateArchiveFilters(fields);
  const { ranked } = analyticalArchiveFilters(fields);
  if (!ranked && rankedSavedFilterKeys.some((key) => fields[key] !== undefined))
    throw new BadRequestException("A ranked expression is required");
  if (ranked) {
    fields.rankedTerm = ranked.canonical;
    if (ranked.expression !== undefined) fields.expression = ranked.expression;
  }
  return { name: name.trim(), filters: fields };
}

const savedSearchView = { id: true, name: true, filters: true } as const;

@Controller("organizations/:organizationId/content")
export class ContentArchiveController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get("saved-searches")
  @Header("Cache-Control", "no-store")
  async savedSearches(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    await this.requireMembership(organizationId, userId);
    const saved = await this.db.savedArchiveSearch.findMany({
      where: { organizationId, ownerId: userId },
      select: savedSearchView,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
    });
    const visible: typeof saved = [];
    for (let offset = 0; offset < saved.length; offset += 4) {
      const batch = saved.slice(offset, offset + 4);
      const checks = await Promise.all(
        batch.map(async ({ name, filters }) => {
          const search = parseSavedSearch({ name, filters });
          return this.visibleSavedSearch(
            organizationId,
            userId,
            search.filters,
          );
        }),
      );
      visible.push(...batch.filter((_, index) => checks[index]));
    }
    return visible;
  }

  @Get("saved-searches/:id")
  @Header("Cache-Control", "no-store")
  async savedSearch(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    await this.requireMembership(organizationId, userId);
    const saved = await this.db.savedArchiveSearch.findFirst({
      where: { id, organizationId, ownerId: userId },
      select: savedSearchView,
    });
    if (!saved) throw new NotFoundException();
    const search = parseSavedSearch({
      name: saved.name,
      filters: saved.filters,
    });
    if (
      !(await this.visibleSavedSearch(organizationId, userId, search.filters))
    )
      throw new NotFoundException();
    return saved;
  }

  private async visibleSavedSearch(
    organizationId: string,
    userId: string,
    fields: ArchiveFilters,
    db: Prisma.TransactionClient = this.db,
  ) {
    if (fields.rankedTerm === undefined) return true;
    try {
      const { entries } = await this.listForActor(
        organizationId,
        userId,
        fields,
        true,
        undefined,
        db,
      );
      return entries.length > 0;
    } catch (error) {
      if (error instanceof PayloadTooLargeException) return false;
      throw error;
    }
  }

  @Post("saved-searches")
  @Header("Cache-Control", "no-store")
  async saveSearch(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
    @Body() input: unknown,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const search = parseSavedSearch(input);
    return this.db.$transaction(async (tx) => {
      await this.requireMembership(organizationId, userId, tx);
      if (
        !(await this.visibleSavedSearch(
          organizationId,
          userId,
          search.filters,
          tx,
        ))
      )
        throw new NotFoundException();
      if (
        search.filters.rankedTerm === undefined &&
        search.filters.topicId &&
        !(await tx.matchingTopic.findFirst({
          where: {
            organizationId,
            id: search.filters.topicId,
            visibility: "ORGANIZATION",
            status: "ACTIVE",
          },
          select: { id: true },
        }))
      )
        throw new ForbiddenException();
      if (
        search.filters.rankedTerm === undefined &&
        search.filters.source &&
        !(await tx.monitoringSource.findFirst({
          where: {
            ...authorizedSource(organizationId, userId),
            id: search.filters.source,
          },
          select: { id: true },
        }))
      )
        throw new ForbiddenException();
      if (
        (await tx.savedArchiveSearch.count({
          where: { organizationId, ownerId: userId },
        })) >= 100
      )
        throw new BadRequestException("Saved search limit reached");
      return tx.savedArchiveSearch.create({
        data: { organizationId, ownerId: userId, ...search },
        select: savedSearchView,
      });
    });
  }

  @Get(":contentId/versions")
  @Header("Cache-Control", "no-store")
  async versions(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("contentId", ParseUUIDPipe) contentId: string,
    @Query("after", new ParseUUIDPipe({ optional: true }))
    after: string | undefined,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        await this.requireMembership(organizationId, userId, tx);
        if (
          !(await tx.collectedContent.findFirst({
            where: {
              id: contentId,
              organizationId,
              source: authorizedSource(organizationId, userId),
            },
            select: { id: true },
          }))
        )
          throw new NotFoundException();
        const marker = after
          ? await tx.contentObservation.findFirst({
              where: { organizationId, contentId, versionId: after },
              orderBy: [{ observedAt: "asc" }, { id: "asc" }],
              select: { observedAt: true },
            })
          : null;
        if (after && !marker) throw new NotFoundException();
        const boundary = marker
          ? Prisma.sql`AND (MIN(o."observedAt"), v.id) < (${marker.observedAt}, ${after}::uuid)`
          : Prisma.empty;
        const page = await tx.$queryRaw<
          {
            id: string;
            text: string;
            firstObservedAt: Date;
            lastObservedAt: Date;
            observationCount: bigint;
            observationId: string;
          }[]
        >`
        WITH page AS (
          SELECT v.id, v.text, MIN(o."observedAt") AS "firstObservedAt",
                 MAX(o."observedAt") AS "lastObservedAt", COUNT(*) AS "observationCount"
          FROM "ContentVersion" v
          JOIN "ContentObservation" o ON o."organizationId" = v."organizationId"
            AND o."contentId" = v."contentId" AND o."versionId" = v.id
          WHERE v."organizationId" = ${organizationId}::uuid AND v."contentId" = ${contentId}::uuid
          GROUP BY v.id, v.text
          HAVING COUNT(*) > 0 ${boundary}
          ORDER BY "firstObservedAt" DESC, v.id DESC
          LIMIT ${versionPageSize + 1}
        )
        SELECT page.*, recent.id AS "observationId"
        FROM page
        JOIN LATERAL (
          SELECT o.id FROM "ContentObservation" o
          WHERE o."organizationId" = ${organizationId}::uuid AND o."contentId" = ${contentId}::uuid AND o."versionId" = page.id
          ORDER BY o."observedAt" DESC, o.id DESC
          LIMIT 1
        ) recent ON TRUE
        ORDER BY page."firstObservedAt" DESC, page.id DESC`;
        return {
          versions: page.slice(0, versionPageSize).map((version) => ({
            ...version,
            observationCount: version.observationCount.toString(),
          })),
          next:
            page.length > versionPageSize ? page[versionPageSize - 1].id : null,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Delete("saved-searches/:id")
  @Header("Cache-Control", "no-store")
  async deleteSearch(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    await this.requireMembership(organizationId, userId);
    const deleted = await this.db.savedArchiveSearch.deleteMany({
      where: { id, organizationId, ownerId: userId },
    });
    if (!deleted.count) throw new NotFoundException();
    return { deleted: true };
  }

  private async requireMembership(
    organizationId: string,
    userId: string,
    db: Prisma.TransactionClient = this.db,
  ) {
    const membership = await db.membership.findFirst({
      where: {
        organizationId,
        userId,
        user: { disabledAt: null, verifiedAt: { not: null } },
      },
      select: { userId: true },
    });
    if (!membership) throw new ForbiddenException();
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
    @Query("query") query?: string,
    @Query("paged", new ParseBoolPipe({ optional: true })) paged?: boolean,
    @Query("after") after?: string,
    @Query("source", new ParseUUIDPipe({ optional: true })) source?: string,
    @Query("topicId", new ParseUUIDPipe({ optional: true })) topicId?: string,
    @Query("provider") provider?: string,
    @Query("mediaType") mediaType?: string,
    @Query("observedFrom") observedFrom?: string,
    @Query("observedThrough") observedThrough?: string,
    @Query("publishedFrom") publishedFrom?: string,
    @Query("publishedThrough") publishedThrough?: string,
    @Query("hashtag") hashtag?: string,
    @Query("sort") sort?: string,
    @Query("observation", new ParseUUIDPipe({ optional: true }))
    observation?: string,
    @Query("ruleId", new ParseUUIDPipe({ optional: true })) ruleId?: string,
    @Query("observedStart") observedStart?: string,
    @Query("observedEnd") observedEnd?: string,
    @Query("rankedTerm") rankedTerm?: string,
    @Query("rankedKind") rankedKind?: string,
    @Query("expression") expression?: string,
    @Query("expressionKind") expressionKind?: string,
  ) {
    const { userId } = await this.access.authenticate(request);
    const result = await this.listForActor(
      organizationId,
      userId,
      {
        query,
        source,
        topicId,
        provider,
        mediaType,
        observedFrom,
        observedThrough,
        publishedFrom,
        publishedThrough,
        hashtag,
        sort,
        observation,
        ruleId,
        observedStart,
        observedEnd,
        rankedTerm,
        rankedKind,
        expression,
        expressionKind,
      },
      paged,
      after,
    );
    return paged ? result : result.entries;
  }

  private async listForActor(
    organizationId: string,
    userId: string,
    fields: ArchiveFilters,
    paged = false,
    after?: string,
    db: Prisma.TransactionClient = this.db,
  ) {
    const { source, topicId, provider, mediaType, sort, observation, ruleId } =
      fields;
    const { start, end, ranked } = analyticalArchiveFilters(fields);
    const { normalized, tag, from, through, publishedStart, publishedEnd } =
      validateArchiveFilters(fields);
    const analyticalTopic = Boolean(
      topicId && (observation || ruleId || start || end),
    );
    const ruleAudience = analyticalTopic
      ? Prisma.sql`((mr.visibility = 'PERSONAL' AND mr."ownerId" = m."userId")
          OR (mr."sourceId" = s.id AND (mr.visibility = 'ORGANIZATION'
            OR (mr.visibility = 'TEAM' AND EXISTS (
              SELECT 1 FROM "TeamMembership" rm
              WHERE rm."organizationId" = mr."organizationId"
                AND rm."teamId" = mr."teamId" AND rm."userId" = m."userId"
            )))))`
      : Prisma.sql`(mr.visibility = 'ORGANIZATION' AND mr."sourceId" = s.id)`;
    const topicAudience = analyticalTopic
      ? Prisma.sql`(t.visibility = 'ORGANIZATION'
          OR (t.visibility = 'PERSONAL' AND t."ownerId" = m."userId")
          OR (t.visibility = 'TEAM' AND EXISTS (
            SELECT 1 FROM "TeamMembership" tm
            WHERE tm."organizationId" = t."organizationId"
              AND tm."teamId" = t."teamId" AND tm."userId" = m."userId"
          )))`
      : Prisma.sql`t.visibility = 'ORGANIZATION'`;
    const filters = Prisma.join(
      [
        Prisma.sql`TRUE`,
        ...(observation ? [Prisma.sql`o.id = ${observation}::uuid`] : []),
        ...(start ? [Prisma.sql`o."observedAt" >= ${start}`] : []),
        ...(end ? [Prisma.sql`o."observedAt" < ${end}`] : []),
        ...(ranked?.expressionKind === "phrase"
          ? [Prisma.sql`strpos(v."text", ${ranked.expression}) > 0`]
          : []),
        ...(source ? [Prisma.sql`s.id = ${source}::uuid`] : []),
        ...(topicId
          ? [
              Prisma.sql`s."state" = 'ACTIVE' AND EXISTS (
          SELECT 1 FROM "ObservationMatch" om
          JOIN "MatchingRule" mr ON mr."organizationId" = om."organizationId" AND mr.id = om."ruleId"
          JOIN "MatchingRuleVersion" rv ON rv."organizationId" = om."organizationId" AND rv."ruleId" = om."ruleId" AND rv.version = om.version
          WHERE om."organizationId" = o."organizationId" AND om."observationId" = o.id
            AND mr.active AND ${ruleAudience} AND mr."topicId" = ${topicId}::uuid
            ${ruleId ? Prisma.sql`AND mr.id = ${ruleId}::uuid` : Prisma.empty}
            AND rv."topicId" = mr."topicId"
            AND EXISTS (SELECT 1 FROM "MatchingTopic" t WHERE t.id = mr."topicId"
              AND t."organizationId" = mr."organizationId" AND t.status = 'ACTIVE'
              AND ${topicAudience})
        )`,
            ]
          : []),
        ...(provider ? [Prisma.sql`s.provider = ${provider}`] : []),
        ...(mediaType === "UNKNOWN"
          ? [Prisma.sql`media.kind IS NULL`]
          : mediaType
            ? [Prisma.sql`media.kind = ${mediaType}`]
            : []),
        ...(from ? [Prisma.sql`o."observedAt" >= ${from}`] : []),
        ...(through
          ? [
              Prisma.sql`o."observedAt" < ${new Date(through.getTime() + 86_400_000)}`,
            ]
          : []),
        ...(publishedStart
          ? [Prisma.sql`c."publishedAt" >= ${publishedStart}`]
          : []),
        ...(publishedEnd
          ? [
              Prisma.sql`c."publishedAt" < ${new Date(publishedEnd.getTime() + 86_400_000)}`,
            ]
          : []),
        ...(tag
          ? [
              Prisma.sql`v."normalizedText" ~ ${"(^|[^[:alnum:]_])#" + tag + "($|[^[:alnum:]_])"}`,
            ]
          : []),
      ],
      " AND ",
    );
    const cursorScope = createHash("sha256")
      .update(
        JSON.stringify([
          organizationId,
          userId,
          normalized,
          source,
          provider,
          mediaType,
          from,
          through,
          publishedStart,
          publishedEnd,
          tag,
          sort ?? "relevance",
          ...(topicId ? [topicId] : []),
          ...(observation || ruleId || start || end
            ? [{ observation, ruleId, start, end }]
            : []),
          ...(ranked ? [ranked] : []),
        ]),
      )
      .digest("base64url");
    let boundary = Prisma.empty;
    let rankedCursor:
      { score: number; timestamp: string; id: string } | undefined;
    if (after !== undefined) {
      if (
        !paged ||
        typeof after !== "string" ||
        !/^[A-Za-z0-9_-]{1,250}$/u.test(after)
      )
        throw new BadRequestException("Invalid archive cursor");
      try {
        const [scope, score, timestamp, id] = JSON.parse(
          Buffer.from(after, "base64url").toString("utf8"),
        );
        if (
          scope !== cursorScope ||
          !Number.isFinite(score) ||
          score < 0 ||
          typeof timestamp !== "string" ||
          new Date(timestamp).toISOString() !== timestamp ||
          typeof id !== "string" ||
          !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(id)
        )
          throw new Error();
        if (ranked) rankedCursor = { score, timestamp, id };
        else
          boundary = Prisma.sql`WHERE (rank, "observedAt", id) < (${score}::real, ${new Date(timestamp)}, ${id}::uuid)`;
      } catch {
        throw new BadRequestException("Invalid archive cursor");
      }
    }
    await this.requireMembership(organizationId, userId, db);
    const search = normalized
      ? Prisma.sql`AND to_tsvector('simple', v."normalizedText") @@ websearch_to_tsquery('simple', ${normalized})`
      : Prisma.empty;
    const rank =
      normalized && sort !== "newest"
        ? Prisma.sql`ts_rank_cd(to_tsvector('simple', v."normalizedText"), websearch_to_tsquery('simple', ${normalized}))`
        : Prisma.sql`0::real`;
    const candidates = await db.$queryRaw<ArchiveEntry[]>`
      WITH entries AS (
      SELECT ${rank} AS rank, o."id", o."observedAt", o."views", o."engagement", v."text",
             c."id" AS "contentId", c."originalUrl", c."publishedAt",
             s."identifier", s."canonicalUrl", s."provider", media.kind AS "mediaType"
      FROM "ContentObservation" o
      JOIN "ContentVersion" v ON v."organizationId" = o."organizationId" AND v."contentId" = o."contentId" AND v."id" = o."versionId"
      JOIN "CollectedContent" c ON c."organizationId" = v."organizationId" AND c."id" = v."contentId"
      JOIN "MonitoringSource" s ON s."organizationId" = c."organizationId" AND s."id" = c."sourceId"
      JOIN "SocialConnection" sc ON sc."organizationId" = s."organizationId" AND sc."id" = s."connectionId"
      JOIN "Membership" m ON m."organizationId" = sc."organizationId" AND m."userId" = ${userId}::uuid
      JOIN "User" u ON u."id" = m."userId" AND u."disabledAt" IS NULL AND u."verifiedAt" IS NOT NULL
      LEFT JOIN LATERAL (
        SELECT CASE WHEN s.provider = 'TELEGRAM' THEN (
          SELECT CASE
            WHEN attachment.mime IN ('image/png', 'image/jpeg') THEN 'IMAGE'
            WHEN attachment.mime = 'video/mp4' THEN 'VIDEO'
            WHEN attachment.mime = 'application/pdf' THEN 'DOCUMENT'
            ELSE NULL
          END
          FROM "TelegramMediaCollection" attachment
          WHERE attachment."organizationId" = o."organizationId" AND attachment."observationId" = o.id
          ORDER BY attachment."createdAt" DESC, attachment.id DESC
          LIMIT 1
        ) WHEN c."mediaType" IN ('IMAGE', 'VIDEO', 'CAROUSEL_ALBUM', 'DOCUMENT') THEN c."mediaType"
        ELSE NULL END AS kind
      ) media ON TRUE
      WHERE o."organizationId" = ${organizationId}::uuid AND s."state" <> 'ARCHIVED' AND s."accessState" = 'AUTHORIZED'
        AND sc."state" = 'CONNECTED'
        AND (
          (sc."visibility" = 'PERSONAL' AND sc."ownerId" = m."userId")
          OR sc."visibility" = 'ORGANIZATION'
          OR (sc."visibility" = 'TEAM' AND EXISTS (
            SELECT 1 FROM "TeamMembership" tm
            WHERE tm."organizationId" = sc."organizationId" AND tm."teamId" = sc."teamId" AND tm."userId" = m."userId"
          ))
        )
        AND (
          (s."visibility" = 'PERSONAL' AND s."ownerId" = m."userId")
          OR s."visibility" = 'ORGANIZATION'
          OR (s."visibility" = 'TEAM' AND EXISTS (
            SELECT 1 FROM "TeamMembership" sm
            WHERE sm."organizationId" = s."organizationId" AND sm."teamId" = s."teamId" AND sm."userId" = m."userId"
          ))
        )
        ${search} AND ${filters}
      )
      SELECT * FROM entries
      ${boundary}
      ORDER BY rank DESC, "observedAt" DESC, id DESC
      LIMIT ${ranked ? topicFrequencyObservationLimit + 1 : paged ? 51 : 50}`;
    let rows = candidates;
    if (ranked) {
      if (
        candidates.length > topicFrequencyObservationLimit ||
        candidates.some(({ text }) => text.length > 100_000) ||
        candidates.reduce((size, { text }) => size + text.length, 0) > 2_000_000
      )
        throw new PayloadTooLargeException(
          "Choose a smaller topic frequency window",
        );
      rows = candidates.filter(({ text }) => {
        const terms = topicTokens(text);
        if (!terms[ranked.kind].includes(ranked.canonical)) return false;
        if (!ranked.expression) return true;
        if (ranked.expressionKind === "phrase") {
          return matchContent(text, {
            kind: "term",
            value: ranked.expression,
            exact: true,
          }).matched;
        }
        return terms[
          ranked.expressionKind === "hashtag" ? "hashtags" : "keywords"
        ].includes(ranked.expression);
      });
      if (rankedCursor) {
        const { score, timestamp, id } = rankedCursor;
        const cursorIndex = rows.findIndex(
          (row) =>
            row.id === id &&
            row.rank === score &&
            row.observedAt.toISOString() === timestamp,
        );
        if (cursorIndex < 0)
          throw new NotFoundException("Archive cursor unavailable");
        rows = rows.slice(cursorIndex + 1);
      }
    }
    const entries = rows
      .slice(0, 50)
      .map(
        ({
          id,
          observedAt,
          views,
          engagement,
          text,
          contentId,
          originalUrl,
          publishedAt,
          identifier,
          canonicalUrl,
          provider,
          mediaType,
        }) => ({
          id,
          observedAt,
          views: views?.toString() ?? null,
          engagement: engagement?.toString() ?? null,
          text,
          content: {
            id: contentId,
            originalUrl,
            publishedAt,
            mediaType,
            source: { identifier, canonicalUrl, provider },
          },
        }),
      );
    const tail = rows[49];
    const next =
      paged && rows.length > 50
        ? Buffer.from(
            JSON.stringify([
              cursorScope,
              tail.rank,
              tail.observedAt.toISOString(),
              tail.id,
            ]),
          ).toString("base64url")
        : null;
    return { entries, next };
  }
}
