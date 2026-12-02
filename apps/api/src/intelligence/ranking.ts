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
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Request } from "express";
import { Database } from "../identity/database";
import { normalizeContent } from "../matching/rules";
import { SessionAccess } from "../identity/session-access";
import { readableConnection, sourceVisibility } from "../monitoring/registry";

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
  weights = { posts: 4, rules: 2, recency: 1 },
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
      return {
        source,
        factors,
        score:
          weights.posts * factors.posts +
          weights.rules * factors.rules +
          weights.recency * factors.recency,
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

  @Get("rankings")
  @Header("Cache-Control", "no-store")
  async ranking(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
    @Query("source", new ParseUUIDPipe({ optional: true })) source?: string,
    @Query("days") requestedDays?: string,
  ) {
    const { userId } = await this.access.authenticate(request);
    if (
      !(await this.db.membership.findFirst({
        where: { userId, organizationId },
        select: { userId: true },
      }))
    )
      throw new ForbiddenException();
    const days = requestedDays === undefined ? 30 : Number(requestedDays);
    if (
      !Number.isInteger(days) ||
      days < 1 ||
      days > 90 ||
      (requestedDays !== undefined && typeof requestedDays !== "string")
    )
      throw new BadRequestException("Invalid ranking date range");
    const now = Date.now();
    const matchScope = { ruleVersion: { rule: { ownerId: userId } } };
    const rows = await this.db.contentObservation.findMany({
      where: {
        organizationId,
        observedAt: {
          gte: new Date(now - days * 86400000),
          lte: new Date(now),
        },
        matches: { some: matchScope },
        version: {
          content: {
            source: { ...authorizedSource(organizationId, userId), id: source },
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
      days,
      truncated: rows.length > 1000,
      rankings: rankSources(
        rows.slice(0, 1000).map(({ version, ...row }) => ({
          ...row,
          source: version.content.source,
        })),
        now,
      ),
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
    return this.analysis(this.db, organizationId, observationId, userId);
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
        const current = await this.analysis(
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

  private async analysis(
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
          where: { ruleVersion: { rule: { ownerId: userId } } },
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
}
