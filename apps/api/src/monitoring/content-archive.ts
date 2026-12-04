import {
  BadRequestException,
  ParseBoolPipe,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { normalizeContent } from "../matching/rules";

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
};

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

@Controller("organizations/:organizationId/content")
export class ContentArchiveController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
    @Query("query") query?: string,
    @Query("paged", new ParseBoolPipe({ optional: true })) paged?: boolean,
    @Query("after") after?: string,
    @Query("source", new ParseUUIDPipe({ optional: true })) source?: string,
    @Query("provider") provider?: string,
    @Query("observedFrom") observedFrom?: string,
    @Query("observedThrough") observedThrough?: string,
    @Query("publishedFrom") publishedFrom?: string,
    @Query("publishedThrough") publishedThrough?: string,
    @Query("hashtag") hashtag?: string,
    @Query("sort") sort?: string,
  ) {
    const { userId } = await this.access.authenticate(request);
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
    if (sort !== undefined && sort !== "relevance" && sort !== "newest")
      throw new BadRequestException("Invalid archive sorting");
    if (
      hashtag !== undefined &&
      (typeof hashtag !== "string" || hashtag.length > 100)
    )
      throw new BadRequestException("Invalid archive hashtag");
    const tag =
      hashtag === undefined
        ? null
        : normalizeContent(hashtag).replace(/^#/u, "");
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
    const filters = Prisma.join(
      [
        Prisma.sql`TRUE`,
        ...(source ? [Prisma.sql`s.id = ${source}::uuid`] : []),
        ...(provider ? [Prisma.sql`s.provider = ${provider}`] : []),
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
          from,
          through,
          publishedStart,
          publishedEnd,
          tag,
          sort ?? "relevance",
        ]),
      )
      .digest("base64url");
    let boundary = Prisma.empty;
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
        boundary = Prisma.sql`WHERE (rank, "observedAt", id) < (${score}::real, ${new Date(timestamp)}, ${id}::uuid)`;
      } catch {
        throw new BadRequestException("Invalid archive cursor");
      }
    }
    const membership = await this.db.membership.findFirst({
      where: {
        userId,
        organizationId,
        user: { disabledAt: null, verifiedAt: { not: null } },
      },
      select: { userId: true },
    });
    if (!membership) throw new ForbiddenException();
    const search = normalized
      ? Prisma.sql`AND to_tsvector('simple', v."normalizedText") @@ websearch_to_tsquery('simple', ${normalized})`
      : Prisma.empty;
    const rank =
      normalized && sort !== "newest"
        ? Prisma.sql`ts_rank_cd(to_tsvector('simple', v."normalizedText"), websearch_to_tsquery('simple', ${normalized}))`
        : Prisma.sql`0::real`;
    const rows = await this.db.$queryRaw<ArchiveEntry[]>`
      WITH entries AS (
      SELECT ${rank} AS rank, o."id", o."observedAt", o."views", o."engagement", v."text",
             c."id" AS "contentId", c."originalUrl", c."publishedAt",
             s."identifier", s."canonicalUrl", s."provider"
      FROM "ContentObservation" o
      JOIN "ContentVersion" v ON v."organizationId" = o."organizationId" AND v."contentId" = o."contentId" AND v."id" = o."versionId"
      JOIN "CollectedContent" c ON c."organizationId" = v."organizationId" AND c."id" = v."contentId"
      JOIN "MonitoringSource" s ON s."organizationId" = c."organizationId" AND s."id" = c."sourceId"
      JOIN "SocialConnection" sc ON sc."organizationId" = s."organizationId" AND sc."id" = s."connectionId"
      JOIN "Membership" m ON m."organizationId" = sc."organizationId" AND m."userId" = ${userId}::uuid
      JOIN "User" u ON u."id" = m."userId" AND u."disabledAt" IS NULL AND u."verifiedAt" IS NOT NULL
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
      LIMIT ${paged ? 51 : 50}`;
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
            source: { identifier, canonicalUrl, provider },
          },
        }),
      );
    if (!paged) return entries;
    const tail = rows[49];
    const next =
      rows.length > 50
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
