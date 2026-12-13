import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { IsIn } from "class-validator";
import type { Request } from "express";
import { personalRuleOwnedBy } from "../matching/scope";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { authorizedSource } from "./ranking";

import {
  recommendTerms,
  recommendationTermObservationLimit,
} from "./recommendation-terms";

const lookback = 30 * 86_400_000;
const candidateLimit = 300;
const feedbackActions = ["ACCEPTED", "DISMISSED", "CLEAR"] as const;

class FeedbackInput {
  @IsIn(feedbackActions)
  decision!: (typeof feedbackActions)[number];
}

@Controller("organizations/:organizationId/sources/:sourceId/recommendations")
export class SourceRecommendationsController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        const { suggestions, ...details } = await this.recommendations(
          tx,
          organizationId,
          sourceId,
          userId,
        );
        if (!suggestions.length) return { ...details, suggestions: [] };
        const votes = await tx.sourceRecommendationFeedback.findMany({
          where: {
            organizationId,
            anchorSourceId: sourceId,
            actorId: userId,
            suggestedSourceId: {
              in: suggestions.map(({ source }) => source.id),
            },
          },
          select: { suggestedSourceId: true, decision: true },
        });
        const feedback = new Map(
          votes.map(({ suggestedSourceId, decision }) => [
            suggestedSourceId,
            decision,
          ]),
        );
        return {
          ...details,
          suggestions: suggestions.map((suggestion) => ({
            ...suggestion,
            feedback: feedback.get(suggestion.source.id) ?? null,
          })),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Get("terms")
  @Header("Cache-Control", "no-store")
  async termSuggestions(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        const source = {
          ...authorizedSource(organizationId, userId),
          id: sourceId,
        };
        if (
          !(await tx.monitoringSource.findFirst({
            where: source,
            select: { id: true },
          }))
        )
          throw new ForbiddenException();
        const through = new Date();
        const rows = await tx.contentObservation.findMany({
          where: {
            organizationId,
            observedAt: { gte: new Date(+through - lookback), lte: through },
            matches: {
              some: {
                ruleVersion: {
                  rule: { ...personalRuleOwnedBy(userId), active: true },
                },
              },
            },
            version: { content: { source } },
          },
          select: {
            id: true,
            contentId: true,
            version: { select: { text: true } },
          },
          orderBy: [{ observedAt: "desc" }, { id: "desc" }],
          take: recommendationTermObservationLimit + 1,
        });
        const { suggestions, excerptsLimited } = recommendTerms(
          rows.slice(0, recommendationTermObservationLimit),
        );
        return {
          days: 30,
          truncated:
            excerptsLimited || rows.length > recommendationTermObservationLimit,
          suggestions,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Put(":candidateId/feedback")
  @Header("Cache-Control", "no-store")
  async feedback(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Param("candidateId", ParseUUIDPipe) candidateId: string,
    @Body() input: FeedbackInput,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db
      .$transaction(
        async (tx) => {
          const { suggestions } = await this.recommendations(
            tx,
            organizationId,
            sourceId,
            userId,
          );
          if (!suggestions.some(({ source }) => source.id === candidateId))
            throw new NotFoundException();
          const identity = {
            organizationId,
            actorId: userId,
            anchorSourceId: sourceId,
            suggestedSourceId: candidateId,
          };
          const where = {
            organizationId_actorId_anchorSourceId_suggestedSourceId: identity,
          };
          const previous = await tx.sourceRecommendationFeedback.findUnique({
            where,
            select: { decision: true },
          });
          const decision = input.decision === "CLEAR" ? null : input.decision;
          if ((previous?.decision ?? null) === decision) return { decision };
          if (decision) {
            await tx.sourceRecommendationFeedback.upsert({
              where,
              create: { ...identity, decision },
              update: { decision },
            });
          } else {
            await tx.sourceRecommendationFeedback.deleteMany({
              where: identity,
            });
          }
          await tx.auditEvent.create({
            data: {
              organizationId,
              actorId: userId,
              action: "recommendations.feedback_updated",
              objectType: "monitoringSource",
              objectId: candidateId,
              correlationId: String(request.res?.getHeader("x-correlation-id")),
            },
          });
          return { decision };
        },
        { isolationLevel: "Serializable" },
      )
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === "P2034" || error.code === "P2002")
        )
          throw new ConflictException("The recommendation feedback changed");
        throw error;
      });
  }

  private async recommendations(
    tx: Prisma.TransactionClient,
    organizationId: string,
    sourceId: string,
    userId: string,
  ) {
    const source = authorizedSource(organizationId, userId);
    const rangeEnd = new Date();
    const rangeStart = new Date(rangeEnd.getTime() - lookback);
    const ruleScope = {
      rule: { ...personalRuleOwnedBy(userId), active: true },
    };
    const select = {
      observationId: true,
      ruleId: true,
      ruleVersion: { select: { rule: { select: { name: true } } } },
      observation: {
        select: {
          observedAt: true,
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
      },
    } as const;
    if (
      !(await tx.monitoringSource.findFirst({
        where: { ...source, id: sourceId },
        select: { id: true },
      }))
    )
      throw new ForbiddenException();
    const anchorRules = await tx.observationMatch.groupBy({
      by: ["ruleId"],
      where: {
        organizationId,
        ruleVersion: ruleScope,
        observation: {
          observedAt: { gte: rangeStart, lte: rangeEnd },
          version: { content: { source: { ...source, id: sourceId } } },
        },
      },
      orderBy: { ruleId: "asc" },
      take: 31,
    });
    if (!anchorRules.length)
      return { days: 30, truncated: false, suggestions: [] };
    const candidates = await tx.observationMatch.findMany({
      where: {
        organizationId,
        ruleId: {
          in: anchorRules.slice(0, 30).map(({ ruleId }) => ruleId),
        },
        ruleVersion: ruleScope,
        observation: {
          observedAt: { gte: rangeStart, lte: rangeEnd },
          version: {
            content: { source: { ...source, id: { not: sourceId } } },
          },
        },
      },
      select,
      orderBy: [
        { observation: { observedAt: "desc" } },
        { observationId: "desc" },
        { ruleId: "asc" },
        { version: "desc" },
      ],
      take: candidateLimit + 1,
    });
    const grouped = new Map<
      string,
      {
        source: { id: string; identifier: string };
        evidence: Map<string, { observationId: string; rule: string }>;
        newest: number;
      }
    >();
    for (const match of candidates.slice(0, candidateLimit)) {
      const candidate = match.observation.version.content.source;
      const row = grouped.get(candidate.id) ?? {
        source: candidate,
        evidence: new Map(),
        newest: match.observation.observedAt.getTime(),
      };
      if (!row.evidence.has(match.ruleId))
        row.evidence.set(match.ruleId, {
          observationId: match.observationId,
          rule: match.ruleVersion.rule.name,
        });
      grouped.set(candidate.id, row);
    }
    const suggestions = [...grouped.values()]
      .sort(
        (a, b) =>
          b.evidence.size - a.evidence.size ||
          b.newest - a.newest ||
          a.source.id.localeCompare(b.source.id),
      )
      .slice(0, 10)
      .map(({ source, evidence }) => ({
        source,
        sharedRuleCount: evidence.size,
        evidence: [...evidence.values()].slice(0, 5),
      }));
    return {
      days: 30,
      truncated: anchorRules.length > 30 || candidates.length > candidateLimit,
      suggestions,
    };
  }
}
