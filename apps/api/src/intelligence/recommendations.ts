import { createHash } from "node:crypto";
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
  Post,
  Put,
  Req,
} from "@nestjs/common";
import { Prisma, type TermRecommendation } from "@prisma/client";
import { IsIn, IsInt, Min } from "class-validator";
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
const termFeedbackActions = ["USEFUL", "DISMISSED", "CLEAR"] as const;
const termAnalysisVersion = "recurring-terms-v1";

class FeedbackInput {
  @IsIn(feedbackActions)
  decision!: (typeof feedbackActions)[number];
}

class TermFeedbackInput {
  @IsIn(termFeedbackActions)
  decision!: (typeof termFeedbackActions)[number];

  @IsInt()
  @Min(0)
  revision!: number;
}

function termConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === "P2034" || error.code === "P2002")
  )
    throw new ConflictException("The recommendation changed");
  throw error;
}

function termProjection(row: TermRecommendation, now: Date) {
  return {
    id: row.id,
    value: row.value,
    kind: row.kind,
    distinctPosts: row.evidenceIds.length,
    evidenceObservationIds: row.evidenceIds.slice(0, 3),
    explanation: "RECURRING_IN_MATCHED_POSTS",
    analysisVersion: row.analysisVersion,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    expired: row.expiresAt <= now,
    decision: row.decision,
    revision: row.revision,
  };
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
        const { suggestions, truncated } = await this.generateTerms(
          tx,
          organizationId,
          sourceId,
          userId,
          new Date(),
        );
        return {
          days: 30,
          truncated,
          suggestions: suggestions.map(
            ({
              value,
              kind,
              distinctPosts,
              explanation,
              evidenceObservationIds,
            }) => ({
              value,
              kind,
              distinctPosts,
              explanation,
              evidenceObservationIds,
            }),
          ),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Post("terms")
  @Header("Cache-Control", "no-store")
  async saveTerms(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db
      .$transaction(
        async (tx) => {
          const now = new Date();
          const { suggestions, truncated } = await this.generateTerms(
            tx,
            organizationId,
            sourceId,
            userId,
            now,
          );
          const saved = [];
          for (const {
            value,
            kind,
            contributingObservationIds,
          } of suggestions) {
            const fingerprint = createHash("sha256")
              .update(
                JSON.stringify([
                  termAnalysisVersion,
                  kind,
                  value,
                  [...contributingObservationIds].sort(),
                ]),
              )
              .digest("hex");
            const identity = {
              organizationId,
              sourceId,
              actorId: userId,
              fingerprint,
            };
            const row = await tx.termRecommendation.upsert({
              where: { organizationId_sourceId_actorId_fingerprint: identity },
              update: {},
              create: {
                ...identity,
                value,
                kind,
                analysisVersion: termAnalysisVersion,
                evidenceIds: contributingObservationIds,
                createdAt: now,
                expiresAt: new Date(+now + lookback),
              },
            });
            saved.push(termProjection(row, now));
          }
          return { days: 30, truncated, suggestions: saved };
        },
        { isolationLevel: "Serializable" },
      )
      .catch(termConflict);
  }

  @Get("terms/history")
  @Header("Cache-Control", "no-store")
  async termHistory(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        const source = await this.termSource(
          tx,
          organizationId,
          sourceId,
          userId,
        );
        const rows = await tx.termRecommendation.findMany({
          where: { organizationId, sourceId, actorId: userId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 60,
        });
        const allowed = await this.readableTermEvidence(
          tx,
          source,
          organizationId,
          userId,
          rows,
        );
        const now = new Date();
        return {
          suggestions: rows
            .filter((row) => row.evidenceIds.every((id) => allowed.has(id)))
            .map((row) => termProjection(row, now)),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Get("terms/:recommendationId/events")
  @Header("Cache-Control", "no-store")
  async termEvents(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Param("recommendationId", ParseUUIDPipe) recommendationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        const row = await this.readableTerm(
          tx,
          organizationId,
          sourceId,
          userId,
          recommendationId,
        );
        const events = await tx.termRecommendationEvent.findMany({
          where: { recommendationId: row.id },
          orderBy: { revision: "desc" },
          take: 50,
          select: { revision: true, decision: true, createdAt: true },
        });
        return { events };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Put("terms/:recommendationId/feedback")
  @Header("Cache-Control", "no-store")
  async termFeedback(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Param("recommendationId", ParseUUIDPipe) recommendationId: string,
    @Body() input: TermFeedbackInput,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db
      .$transaction(
        async (tx) => {
          const row = await this.readableTerm(
            tx,
            organizationId,
            sourceId,
            userId,
            recommendationId,
          );
          const now = new Date();
          if (row.expiresAt <= now)
            throw new ConflictException("The recommendation expired");
          const decision = input.decision === "CLEAR" ? null : input.decision;
          if (row.decision === decision) return termProjection(row, now);
          if (row.revision !== input.revision)
            throw new ConflictException("The recommendation changed");
          const revision = row.revision + 1;
          const updated = await tx.termRecommendation.update({
            where: { id: row.id, revision: row.revision },
            data: { decision, revision },
          });
          await tx.termRecommendationEvent.create({
            data: { recommendationId: row.id, revision, decision },
          });
          await tx.auditEvent.create({
            data: {
              organizationId,
              actorId: userId,
              action: "recommendations.term_feedback_updated",
              objectType: "termRecommendation",
              objectId: row.id,
              correlationId: String(request.res?.getHeader("x-correlation-id")),
            },
          });
          return termProjection(updated, now);
        },
        { isolationLevel: "Serializable" },
      )
      .catch(termConflict);
  }

  private async readableTerm(
    tx: Prisma.TransactionClient,
    organizationId: string,
    sourceId: string,
    userId: string,
    recommendationId: string,
  ) {
    const source = await this.termSource(tx, organizationId, sourceId, userId);
    const row = await tx.termRecommendation.findFirst({
      where: {
        id: recommendationId,
        organizationId,
        sourceId,
        actorId: userId,
      },
    });
    if (!row) throw new NotFoundException();
    const allowed = await this.readableTermEvidence(
      tx,
      source,
      organizationId,
      userId,
      [row],
    );
    if (!row.evidenceIds.every((id) => allowed.has(id)))
      throw new NotFoundException();
    return row;
  }

  private async termObservationScope(
    tx: Prisma.TransactionClient,
    source: Prisma.MonitoringSourceWhereInput,
    organizationId: string,
    userId: string,
  ): Promise<Prisma.ContentObservationWhereInput> {
    const activeTopics = await tx.matchingTopic.findMany({
      where: {
        organizationId,
        ownerId: userId,
        visibility: "PERSONAL",
        status: "ACTIVE",
      },
      select: { id: true },
    });
    return {
      organizationId,
      matches: {
        some: {
          ruleVersion: {
            OR: [
              { topicId: null },
              { topicId: { in: activeTopics.map(({ id }) => id) } },
            ],
            rule: {
              ...personalRuleOwnedBy(userId),
              active: true,
              OR: [
                { topicId: null },
                {
                  topic: {
                    ownerId: userId,
                    visibility: "PERSONAL",
                    status: "ACTIVE",
                  },
                },
              ],
            },
          },
        },
      },
      version: { content: { source } },
    };
  }

  private async readableTermEvidence(
    tx: Prisma.TransactionClient,
    source: Prisma.MonitoringSourceWhereInput,
    organizationId: string,
    userId: string,
    rows: TermRecommendation[],
  ) {
    const ids = [...new Set(rows.flatMap(({ evidenceIds }) => evidenceIds))];
    if (!ids.length) return new Set<string>();
    const observations = await tx.contentObservation.findMany({
      where: {
        ...(await this.termObservationScope(
          tx,
          source,
          organizationId,
          userId,
        )),
        id: { in: ids },
      },
      select: { id: true },
    });
    return new Set(observations.map(({ id }) => id));
  }

  private async termSource(
    tx: Prisma.TransactionClient,
    organizationId: string,
    sourceId: string,
    userId: string,
  ) {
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
    return source;
  }

  private async generateTerms(
    tx: Prisma.TransactionClient,
    organizationId: string,
    sourceId: string,
    userId: string,
    through: Date,
  ) {
    const source = await this.termSource(tx, organizationId, sourceId, userId);
    const rows = await tx.contentObservation.findMany({
      where: {
        ...(await this.termObservationScope(
          tx,
          source,
          organizationId,
          userId,
        )),
        observedAt: { gte: new Date(+through - lookback), lte: through },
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
      truncated:
        excerptsLimited || rows.length > recommendationTermObservationLimit,
      suggestions,
    };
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
