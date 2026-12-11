import {
  Controller,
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
import { organizationMembership } from "../identity/organizations";
import { matchContent, parseRule } from "./rules";
import { queueAutomaticAnalysis } from "../intelligence/automatic";
import {
  availableMatchingTopic,
  eligibleMatchingSource,
  readableMatchingRule,
  teamRulePublisher,
} from "./scope";

export async function processObservation(db: Database, eventId: string) {
  await db.$transaction(
    async (tx) => {
      const event = await tx.monitoringOutbox.findUnique({
        where: { id: eventId },
        select: {
          organizationId: true,
          observationId: true,
          completedAt: true,
          failedAt: true,
          observation: {
            select: {
              version: {
                select: {
                  text: true,
                  content: {
                    select: {
                      sourceId: true,
                      source: { select: { ownerId: true } },
                    },
                  },
                },
              },
            },
          },
        },
      });
      if (!event || event.completedAt || event.failedAt) return;
      const { organizationId, observationId } = event;
      const { text, content } = event.observation.version;
      const source = await tx.monitoringSource.findFirst({
        where: {
          ...eligibleMatchingSource(organizationId, content.source.ownerId),
          id: content.sourceId,
        },
        select: { id: true },
      });
      if (source) {
        let ownerRuleMatched = false;
        // Only rules whose owner can still see the source are eligible. The cap fails visibly instead of dropping rules.
        const rules = await tx.matchingRule.findMany({
          where: {
            organizationId,
            active: true,
            ...availableMatchingTopic,
            OR: [
              { visibility: "PERSONAL" },
              {
                visibility: { in: ["ORGANIZATION", "TEAM"] },
                sourceId: source.id,
              },
            ],
          },
          select: {
            id: true,
            ownerId: true,
            currentVersion: true,
            visibility: true,
            teamId: true,
          },
          orderBy: { id: "asc" },
          take: 101,
        });
        if (rules.length > 100)
          throw new Error("Matching rule batch limit exceeded");
        for (const rule of rules) {
          if (
            rule.visibility === "ORGANIZATION" &&
            !(await tx.membership.findFirst({
              where: {
                organizationId,
                ...organizationMembership(rule.ownerId, "workspace.manage"),
              },
              select: { userId: true },
            }))
          )
            continue;
          if (
            rule.visibility === "TEAM" &&
            (!rule.teamId ||
              !(await tx.team.findFirst({
                where: {
                  organizationId,
                  id: rule.teamId,
                  ...teamRulePublisher(rule.ownerId),
                },
                select: { id: true },
              })))
          )
            continue;
          const scope = await tx.monitoringSource.findFirst({
            where: {
              ...eligibleMatchingSource(organizationId, rule.ownerId),
              id: source.id,
            },
            select: { id: true },
          });
          if (!scope) continue;
          const version = await tx.matchingRuleVersion.findUniqueOrThrow({
            where: {
              organizationId_ruleId_version: {
                organizationId,
                ruleId: rule.id,
                version: rule.currentVersion,
              },
            },
            select: { definition: true },
          });
          const result = matchContent(text, parseRule(version.definition));
          if (result.matched) {
            if (
              rule.visibility === "PERSONAL" &&
              rule.ownerId === content.source.ownerId
            )
              ownerRuleMatched = true;
            await tx.observationMatch.createMany({
              data: [
                {
                  organizationId,
                  observationId,
                  ruleId: rule.id,
                  version: rule.currentVersion,
                  spans: result.spans,
                },
              ],
              skipDuplicates: true,
            });
          }
        }
        await queueAutomaticAnalysis(
          tx,
          organizationId,
          observationId,
          content.source.ownerId,
          ownerRuleMatched,
        );
      }
      await tx.monitoringOutbox.update({
        where: { id: eventId },
        data: { completedAt: new Date() },
      });
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      timeout: 30000,
    },
  );
}

export async function dispatchObservations(
  db: Database,
  enqueue: (eventId: string) => Promise<unknown>,
) {
  const events = await db.monitoringOutbox.findMany({
    where: { completedAt: null, failedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 50,
    select: { id: true },
  });
  for (const { id } of events) await enqueue(id);
}

@Controller("organizations/:organizationId/matches")
export class ObservationMatchesController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}
  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Query("topicId", new ParseUUIDPipe({ optional: true }))
    topicId: string | undefined,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.observationMatch.findMany({
      where: {
        organizationId,
        ruleVersion: {
          ...(topicId ? { topicId } : {}),
          rule: {
            ...readableMatchingRule(organizationId, userId),
            active: true,
            ...availableMatchingTopic,
            ...(topicId ? { topicId } : {}),
          },
        },
        observation: {
          version: {
            content: { source: eligibleMatchingSource(organizationId, userId) },
          },
        },
      },
      select: {
        observationId: true,
        ruleId: true,
        version: true,
        spans: true,
        ruleVersion: {
          select: { rule: { select: { name: true, visibility: true } } },
        },
        observation: {
          select: { observedAt: true, version: { select: { text: true } } },
        },
      },
      orderBy: [
        { observation: { observedAt: "desc" } },
        { observationId: "desc" },
        { ruleId: "asc" },
        { version: "desc" },
      ],
      take: 50,
    });
  }
}
