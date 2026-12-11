import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Req,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { eligibleMatchingSource, readableMatchingRule } from "./scope";

@Controller("organizations/:organizationId/saved-rules/topics")
export class TopicStatisticsController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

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

        const source = eligibleMatchingSource(organizationId, userId);
        const matched: Prisma.ContentObservationWhereInput = {
          organizationId,
          matches: {
            some: {
              ruleVersion: {
                topicId,
                rule: {
                  ...readableMatchingRule(organizationId, userId),
                  active: true,
                  topicId,
                },
              },
            },
          },
        };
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
