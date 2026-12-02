import {
  BadRequestException,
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
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { normalizeContent } from "../matching/rules";

type ArchiveEntry = {
  id: string;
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
    const rank = normalized
      ? Prisma.sql`ts_rank_cd(to_tsvector('simple', v."normalizedText"), websearch_to_tsquery('simple', ${normalized})) DESC,`
      : Prisma.empty;
    const rows = await this.db.$queryRaw<ArchiveEntry[]>`
      SELECT o."id", o."observedAt", o."views", o."engagement", v."text",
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
        ${search}
      ORDER BY ${rank} o."observedAt" DESC, o."id" DESC
      LIMIT 50`;
    return rows.map(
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
  }
}
