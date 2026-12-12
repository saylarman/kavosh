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
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { eligibleMatchingSource, readableMatchingRule } from "./scope";
import {
  topicFrequency,
  topicFrequencyObservationLimit,
} from "./topic-frequency";
import { topicTrend } from "./topic-trend";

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
    where: {
      id: topicId,
      organizationId,
      status: "ACTIVE",
      OR: [
        { visibility: "ORGANIZATION" },
        { visibility: "PERSONAL", ownerId: userId },
        { visibility: "TEAM", team: { members: { some: { userId } } } },
      ],
    },
    select: { id: true },
  });
  if (!topic) throw new NotFoundException();
  return {
    organizationId,
    matches: {
      some: {
        ruleVersion: {
          topicId,
          rule: {
            ...readableMatchingRule(organizationId, userId),
            active: true,
            topicId,
            ...(ruleId ? { id: ruleId } : {}),
          },
        },
      },
    },
  };
}

@Controller("organizations/:organizationId/saved-rules/topics")
export class TopicStatisticsController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get(":topicId/trend")
  @Header("Cache-Control", "no-store")
  async trend(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("topicId", ParseUUIDPipe) topicId: string,
    @Query("days") days: string | undefined,
    @Query("interval") interval: string | undefined,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const grouping = interval ?? "day";
    if (
      (days !== undefined && !["7", "30", "90"].includes(days)) ||
      (grouping !== "day" && grouping !== "week" && grouping !== "month")
    )
      throw new BadRequestException("Invalid topic trend window or interval");
    const through = new Date();
    const from = new Date(through.getTime() - Number(days ?? 30) * 86_400_000);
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
            observedAt: true,
            engagement: true,
            views: true,
            version: { select: { content: { select: { sourceId: true } } } },
          },
          orderBy: [{ observedAt: "asc" }, { id: "asc" }],
          take: 1001,
        });
        if (rows.length > 1000)
          throw new PayloadTooLargeException(
            "Choose a smaller topic trend window",
          );
        return {
          from,
          through,
          buckets: topicTrend(
            rows.map(({ observedAt, engagement, views, version }) => ({
              observedAt,
              engagement,
              views,
              sourceId: version.content.sourceId,
            })),
            grouping,
          ),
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
    @Query("network") network: string | undefined,
    @Query("source", new ParseUUIDPipe({ optional: true }))
    sourceId: string | undefined,
    @Query("rule", new ParseUUIDPipe({ optional: true }))
    ruleId: string | undefined,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    if (
      (days !== undefined && !["7", "30", "90"].includes(days)) ||
      (network !== undefined && !["TELEGRAM", "INSTAGRAM"].includes(network))
    )
      throw new BadRequestException(
        "Invalid topic frequency window or network",
      );
    const through = new Date();
    const from = new Date(through.getTime() - Number(days ?? 30) * 86_400_000);
    return this.db.$transaction(
      async (tx) => {
        const matched = await authorizedTopicMatches(
          tx,
          organizationId,
          userId,
          topicId,
          ruleId,
        );
        const source = {
          ...eligibleMatchingSource(organizationId, userId),
          ...(sourceId ? { id: sourceId } : {}),
          ...(network ? { provider: network } : {}),
        };
        const rows = await tx.contentObservation.findMany({
          where: {
            ...matched,
            observedAt: { gte: from, lt: through },
            version: { content: { source } },
          },
          select: {
            id: true,
            version: {
              select: { text: true, content: { select: { sourceId: true } } },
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
        try {
          return {
            from,
            through,
            ...topicFrequency(
              rows.map(({ id, version }) => ({
                id,
                text: version.text,
                sourceId: version.content.sourceId,
              })),
            ),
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
