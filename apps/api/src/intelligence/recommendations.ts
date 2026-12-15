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
import {
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
} from "class-validator";
import type { Request } from "express";
import {
  availableMatchingTopic,
  editableMatchingRule,
  personalRuleOwnedBy,
} from "../matching/scope";
import {
  createMatchingRule,
  validatedRuleDefinition,
  versionMatchingRule,
} from "../matching/rule-version";
import { normalizeContent, parseRule, type Rule } from "../matching/rules";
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

class AcceptTermInput {
  @IsUUID()
  ruleId!: string;

  @IsInt()
  @Min(1)
  ruleVersion!: number;

  @IsInt()
  @Min(0)
  revision!: number;
}

class AcceptTopicInput {
  @IsUUID()
  topicId!: string;

  @IsInt()
  @Min(1)
  topicVersion!: number;

  @IsString()
  @Matches(/\S/u)
  @MaxLength(100)
  ruleName!: string;

  @IsInt()
  @Min(0)
  revision!: number;
}

function termClause(row: TermRecommendation) {
  return {
    kind: "term",
    value: row.value,
    hashtag: row.kind === "HASHTAG",
  } satisfies Rule;
}

function requiredTerm(definition: unknown, row: TermRecommendation) {
  const rule = parseRule(definition);
  const term = termClause(row);
  const clauses = rule.kind === "and" ? rule.rules : [rule];
  const comparable = (value: string) => {
    const normalized = normalizeContent(value);
    return term.hashtag ? normalized.replace(/^#/u, "") : normalized;
  };
  const value = comparable(term.value);
  const included = clauses.some(
    (clause) =>
      clause.kind === "term" &&
      !clause.exact &&
      Boolean(clause.hashtag) === term.hashtag &&
      comparable(clause.value) === value,
  );
  if (included)
    throw new ConflictException("The selected rule already requires this term");
  return validatedRuleDefinition({ kind: "and", rules: [...clauses, term] });
}

function termConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === "P2034" || error.code === "P2002")
  )
    throw new ConflictException("The recommendation changed");
  throw error;
}

const termAcceptance = {
  acceptance: { select: { recommendationId: true } },
} as const;
const acceptanceResult = {
  ruleId: true,
  ruleVersion: true,
  createdAt: true,
} as const;
type ProjectedTerm = Prisma.TermRecommendationGetPayload<{
  include: typeof termAcceptance;
}>;

function termProjection(row: ProjectedTerm, now: Date) {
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
    applied: row.acceptance !== null,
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
              include: termAcceptance,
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
            saved.push(row);
          }
          const visible = await this.visibleAcceptances(
            tx,
            organizationId,
            userId,
            saved,
          );
          return {
            days: 30,
            truncated,
            suggestions: visible.map((row) => termProjection(row, now)),
          };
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
          include: termAcceptance,
        });
        const allowed = await this.readableTermEvidence(
          tx,
          source,
          organizationId,
          userId,
          rows,
        );
        const visible = await this.visibleAcceptances(
          tx,
          organizationId,
          userId,
          rows.filter((row) => row.evidenceIds.every((id) => allowed.has(id))),
        );
        const now = new Date();
        return {
          suggestions: visible.map((row) => termProjection(row, now)),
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
          if (row.expiresAt <= now || row.acceptance)
            throw new ConflictException("The recommendation is unavailable");
          const decision = input.decision === "CLEAR" ? null : input.decision;
          if (row.decision === decision) return termProjection(row, now);
          if (row.revision !== input.revision)
            throw new ConflictException("The recommendation changed");
          const revision = row.revision + 1;
          const updated = await tx.termRecommendation.update({
            where: { id: row.id, revision: row.revision },
            data: { decision, revision },
            include: termAcceptance,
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

  @Get("terms/rules")
  @Header("Cache-Control", "no-store")
  async termRules(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        await this.termSource(tx, organizationId, sourceId, userId);
        return tx.matchingRule.findMany({
          where: this.termRuleScope(organizationId, userId),
          orderBy: [{ name: "asc" }, { id: "asc" }],
          take: 100,
          select: { id: true, name: true, currentVersion: true },
        });
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Post("terms/:recommendationId/accept")
  @Header("Cache-Control", "no-store")
  async acceptTerm(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Param("recommendationId", ParseUUIDPipe) recommendationId: string,
    @Body() input: AcceptTermInput,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const correlationId = String(request.res?.getHeader("x-correlation-id"));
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
          const target = await tx.matchingRule.findFirst({
            where: {
              ...this.termRuleScope(organizationId, userId),
              id: input.ruleId,
            },
            select: { id: true, currentVersion: true },
          });
          if (!target) throw new ForbiddenException();
          const accepted = await tx.termRecommendationAcceptance.findUnique({
            where: { recommendationId: row.id },
            select: { ...acceptanceResult, action: true },
          });
          if (accepted) {
            const { action, ...result } = accepted;
            if (action !== "REQUIRE_IN_RULE" || result.ruleId !== target.id)
              throw new ConflictException(
                "The recommendation has already been applied",
              );
            return { ...result, revision: row.revision };
          }
          if (row.expiresAt <= new Date() || row.decision === "DISMISSED")
            throw new ConflictException("The recommendation is unavailable");
          if (
            row.revision !== input.revision ||
            target.currentVersion !== input.ruleVersion
          )
            throw new ConflictException("The rule or recommendation changed");
          const currentVersion = await tx.matchingRuleVersion.findUniqueOrThrow(
            {
              where: {
                organizationId_ruleId_version: {
                  organizationId,
                  ruleId: target.id,
                  version: target.currentVersion,
                },
              },
              select: { definition: true },
            },
          );
          const definition = requiredTerm(currentVersion.definition, row);
          const updated = await versionMatchingRule(
            tx,
            { organizationId, userId, id: target.id, correlationId },
            { expectedVersion: target.currentVersion, definition },
          );
          return this.recordTermAcceptance(
            tx,
            row,
            correlationId,
            updated,
            "REQUIRE_IN_RULE",
          );
        },
        { isolationLevel: "Serializable" },
      )
      .catch(termConflict);
  }

  @Get("terms/topics")
  @Header("Cache-Control", "no-store")
  async termTopics(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        await this.termSource(tx, organizationId, sourceId, userId);
        return tx.matchingTopic.findMany({
          where: this.termTopicScope(organizationId, userId),
          orderBy: [{ name: "asc" }, { id: "asc" }],
          take: 100,
          select: { id: true, name: true, version: true },
        });
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Post("terms/:recommendationId/accept-topic")
  @Header("Cache-Control", "no-store")
  async acceptTopic(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Param("recommendationId", ParseUUIDPipe) recommendationId: string,
    @Body() input: AcceptTopicInput,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const correlationId = String(request.res?.getHeader("x-correlation-id"));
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
          const target = await tx.matchingTopic.findFirst({
            where: {
              ...this.termTopicScope(organizationId, userId),
              id: input.topicId,
            },
            select: { id: true, version: true },
          });
          if (!target) throw new ForbiddenException();
          const accepted = await tx.termRecommendationAcceptance.findUnique({
            where: { recommendationId: row.id },
            select: {
              ...acceptanceResult,
              action: true,
              version: { select: { topicId: true } },
            },
          });
          if (accepted) {
            const { action, version, ...result } = accepted;
            if (action !== "CREATE_TOPIC_RULE" || version.topicId !== target.id)
              throw new ConflictException(
                "The recommendation has already been applied",
              );
            return { ...result, revision: row.revision };
          }
          if (row.expiresAt <= new Date() || row.decision === "DISMISSED")
            throw new ConflictException("The recommendation is unavailable");
          if (
            row.revision !== input.revision ||
            target.version !== input.topicVersion
          )
            throw new ConflictException("The topic or recommendation changed");
          const created = await createMatchingRule(
            tx,
            { organizationId, userId, correlationId },
            {
              name: input.ruleName,
              topicId: target.id,
              definition: validatedRuleDefinition(termClause(row)),
            },
          );
          return this.recordTermAcceptance(
            tx,
            row,
            correlationId,
            created,
            "CREATE_TOPIC_RULE",
          );
        },
        { isolationLevel: "Serializable" },
      )
      .catch(termConflict);
  }

  private async recordTermAcceptance(
    tx: Prisma.TransactionClient,
    row: TermRecommendation,
    correlationId: string,
    target: { id: string; currentVersion: number },
    action: "REQUIRE_IN_RULE" | "CREATE_TOPIC_RULE",
  ) {
    const recommendation = await tx.termRecommendation.update({
      where: { id: row.id, revision: row.revision },
      data: { revision: { increment: 1 } },
      select: { revision: true },
    });
    const acceptance = await tx.termRecommendationAcceptance.create({
      data: {
        recommendationId: row.id,
        organizationId: row.organizationId,
        ruleId: target.id,
        ruleVersion: target.currentVersion,
        action,
      },
      select: acceptanceResult,
    });
    await tx.auditEvent.create({
      data: {
        organizationId: row.organizationId,
        actorId: row.actorId,
        action: "recommendations.term_accepted",
        objectType: "termRecommendation",
        objectId: row.id,
        correlationId,
      },
    });
    return { ...acceptance, revision: recommendation.revision };
  }

  private termTopicScope(
    organizationId: string,
    userId: string,
  ): Prisma.MatchingTopicWhereInput {
    return {
      organizationId,
      ownerId: userId,
      visibility: "PERSONAL",
      status: "ACTIVE",
    };
  }

  private termRuleScope(
    organizationId: string,
    userId: string,
  ): Prisma.MatchingRuleWhereInput {
    return {
      ...editableMatchingRule(organizationId, userId),
      ...availableMatchingTopic,
      active: true,
      visibility: "PERSONAL",
    };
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
      include: termAcceptance,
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
    if (
      !(await this.visibleAcceptances(tx, organizationId, userId, [row])).length
    )
      throw new NotFoundException();
    return row;
  }

  private async visibleAcceptances(
    tx: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
    rows: ProjectedTerm[],
  ) {
    const acceptedIds = rows
      .filter(({ acceptance }) => acceptance)
      .map(({ id }) => id);
    if (!acceptedIds.length) return rows;
    const activeTopics = await this.activeTermTopics(
      tx,
      organizationId,
      userId,
    );
    const acceptances = await tx.termRecommendationAcceptance.findMany({
      where: {
        organizationId,
        recommendationId: { in: acceptedIds },
        version: {
          OR: [{ topicId: null }, { topicId: { in: activeTopics } }],
          rule: this.termRuleScope(organizationId, userId),
        },
      },
      select: { recommendationId: true },
    });
    const authorized = new Set(
      acceptances.map(({ recommendationId }) => recommendationId),
    );
    return rows.filter(
      ({ id, acceptance }) => !acceptance || authorized.has(id),
    );
  }

  private async activeTermTopics(
    tx: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
  ) {
    const topics = await tx.matchingTopic.findMany({
      where: this.termTopicScope(organizationId, userId),
      select: { id: true },
    });
    return topics.map(({ id }) => id);
  }

  private async termObservationScope(
    tx: Prisma.TransactionClient,
    source: Prisma.MonitoringSourceWhereInput,
    organizationId: string,
    userId: string,
  ): Promise<Prisma.ContentObservationWhereInput> {
    const activeTopics = await this.activeTermTopics(
      tx,
      organizationId,
      userId,
    );
    return {
      organizationId,
      matches: {
        some: {
          ruleVersion: {
            OR: [{ topicId: null }, { topicId: { in: activeTopics } }],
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
