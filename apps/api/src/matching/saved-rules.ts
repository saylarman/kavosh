import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Param,
  PayloadTooLargeException,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  ArrayMaxSize,
  IsBoolean,
  IsInt,
  IsIn,
  IsOptional,
  IsUUID,
  IsObject,
  IsString,
  Matches,
  MaxLength,
  Max,
  Min,
} from "class-validator";
import type { Request, Response } from "express";
import { Database } from "../identity/database";
import { organizationMembership } from "../identity/organizations";
import { SessionAccess } from "../identity/session-access";
import {
  availableMatchingTopic,
  editableMatchingRule,
  eligibleMatchingSource,
  readableMatchingRule,
  teamRulePublisher,
} from "./scope";
import { topicAudience } from "./topic-access";
import { matchContent, parseRule } from "./rules";
import {
  controlHistoricalMatchingJob,
  enqueueHistoricalMatchingJob,
  historicalMatchingJobRuleScope,
  historicalMatchingJobView,
  historicalMatchingQuota,
  updateHistoricalMatchingQuota,
} from "./historical-jobs";

class TopicInput {
  @IsString()
  @Matches(/\S/u)
  @MaxLength(100)
  name!: string;
}

class RuleDefinition extends TopicInput {
  @IsObject()
  rule!: Record<string, unknown>;
}
class TopicMetadata {
  @IsOptional()
  @IsString()
  @Matches(/\S/u)
  @MaxLength(100)
  name?: string;
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  category?: string | null;
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  priority?: number;
  @IsOptional()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];
}
class NewTopic extends TopicMetadata {
  @IsOptional()
  @IsIn(["ORGANIZATION", "PERSONAL", "TEAM"])
  visibility?: string;
  @IsOptional()
  @IsUUID()
  teamId?: string;
}
class UpdateTopic extends TopicMetadata {
  @IsInt()
  @Min(1)
  expectedVersion!: number;
  @IsOptional()
  @IsIn(["ACTIVE", "ARCHIVED"])
  status?: string;
}
const topicView = {
  id: true,
  name: true,
  description: true,
  category: true,
  priority: true,
  tags: true,
  status: true,
  version: true,
  visibility: true,
  ownerId: true,
  teamId: true,
  updatedAt: true,
} as const;
function topicMetadata(input: TopicMetadata) {
  return {
    name: input.name?.trim(),
    description:
      input.description === undefined
        ? undefined
        : (input.description?.trim() ?? ""),
    category:
      input.category === undefined ? undefined : (input.category?.trim() ?? ""),
    priority: input.priority ?? undefined,
    tags: input.tags
      ? [...new Set(input.tags.map((tag) => tag.trim()).filter(Boolean))]
      : undefined,
  };
}
class NewRule extends RuleDefinition {
  @IsOptional()
  @IsIn(["PERSONAL", "ORGANIZATION", "TEAM"])
  visibility?: "PERSONAL" | "ORGANIZATION" | "TEAM";

  @IsOptional()
  @IsUUID()
  sourceId?: string;

  @IsOptional()
  @IsUUID()
  teamId?: string;

  @IsOptional()
  @IsUUID()
  topicId?: string;
}
class UpdateRule extends RuleDefinition {
  @IsOptional()
  @IsUUID()
  topicId?: string | null;
  @IsBoolean()
  active!: boolean;
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

class HistoricalInput {
  @IsInt()
  @Min(1)
  expectedVersion!: number;
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/u)
  from!: string;
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/u)
  through!: string;
}

class RetryHistoricalJobInput {
  @IsUUID()
  key!: string;
}

class HistoricalQuotaInput {
  @IsInt()
  @Min(0)
  @Max(2147483646)
  expectedVersion!: number;

  @IsInt()
  @Min(1)
  @Max(1000)
  activeLimit!: number;

  @IsInt()
  @Min(1)
  @Max(100)
  runningLimit!: number;
}

class HistoricalJobInput extends HistoricalInput {
  @IsUUID()
  key!: string;
}

function historicalDay(value: string) {
  const date = new Date(value + "T00:00:00.000Z");
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  )
    throw new BadRequestException("Invalid historical date");
  return date;
}

function historicalRuleScope(
  organizationId: string,
  userId: string,
  id: string,
) {
  return {
    ...editableMatchingRule(organizationId, userId),
    id,
    active: true,
    ...availableMatchingTopic,
    visibility: { in: ["ORGANIZATION", "TEAM"] },
  };
}

const view = {
  id: true,
  name: true,
  active: true,
  currentVersion: true,
  visibility: true,
  sourceId: true,
  teamId: true,
  topicId: true,
} as const;

@Controller("organizations/:organizationId/saved-rules")
export class SavedRulesController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get("topics")
  @Header("Cache-Control", "no-store")
  async topics(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    await this.requireMember(this.db, organizationId, userId);
    const topics = await this.db.matchingTopic.findMany({
      where: {
        organizationId,
        OR: topicAudience(userId, false),
        organization: {
          memberships: {
            some: {
              userId,
              user: { disabledAt: null, verifiedAt: { not: null } },
            },
          },
        },
      },
      select: topicView,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 100,
    });
    const editable = await this.db.matchingTopic.findMany({
      where: {
        organizationId,
        id: { in: topics.map(({ id }) => id) },
        OR: topicAudience(userId, true),
      },
      select: { id: true },
    });
    const managed = new Set(editable.map(({ id }) => id));
    return topics.map((topic) => ({
      ...topic,
      canManage: managed.has(topic.id),
    }));
  }

  @Post("topics")
  async createTopic(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: NewTopic,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.mutate(async (tx) => {
      await this.requireMember(tx, organizationId, userId);
      const visibility = input.visibility ?? "ORGANIZATION";
      if (!input.name || (visibility === "TEAM") !== Boolean(input.teamId))
        throw new BadRequestException("Topic name and scope are required");
      const membership =
        visibility !== "ORGANIZATION" ||
        (await tx.membership.findFirst({
          where: {
            organizationId,
            ...organizationMembership(userId, "workspace.manage"),
          },
          select: { userId: true },
        }));
      if (!membership) throw new ForbiddenException();
      if (
        visibility === "TEAM" &&
        !(await tx.team.findFirst({
          where: {
            organizationId,
            id: input.teamId,
            ...teamRulePublisher(userId),
          },
          select: { id: true },
        }))
      )
        throw new ForbiddenException();
      const topic = await tx.matchingTopic.create({
        data: {
          ...topicMetadata(input),
          organizationId,
          name: input.name.trim(),
          visibility,
          ownerId: visibility === "PERSONAL" ? userId : null,
          teamId: input.teamId ?? null,
        },
        select: topicView,
      });
      await this.audit(
        tx,
        response,
        organizationId,
        userId,
        topic.id,
        "matching.topic_created",
        "matchingTopic",
      );
      return { ...topic, canManage: true };
    });
  }

  @Get("topics/:topicId/history")
  @Header("Cache-Control", "no-store")
  async topicHistory(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("topicId", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        await this.requireMember(tx, organizationId, userId);
        if (
          !(await tx.matchingTopic.findFirst({
            where: { organizationId, id, OR: topicAudience(userId, true) },
            select: { id: true },
          }))
        )
          throw new ForbiddenException();
        return tx.auditEvent.findMany({
          where: { organizationId, objectType: "matchingTopic", objectId: id },
          select: { id: true, action: true, occurredAt: true },
          orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
          take: 50,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  @Patch("topics/:topicId")
  async updateTopic(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("topicId", ParseUUIDPipe) id: string,
    @Body() input: UpdateTopic,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.mutate(async (tx) => {
      await this.requireMember(tx, organizationId, userId);
      const scope = { organizationId, id, OR: topicAudience(userId, true) };
      if (
        !(await tx.matchingTopic.findFirst({
          where: scope,
          select: { id: true },
        }))
      )
        throw new ForbiddenException();
      const [topic] = await tx.matchingTopic.updateManyAndReturn({
        where: { ...scope, version: input.expectedVersion },
        data: {
          ...topicMetadata(input),
          status: input.status ?? undefined,
          version: { increment: 1 },
        },
        select: topicView,
      });
      if (!topic) throw new ConflictException("The topic changed");
      await this.audit(
        tx,
        response,
        organizationId,
        userId,
        id,
        "matching.topic_versioned",
        "matchingTopic",
      );
      return { ...topic, canManage: true };
    });
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    await this.requireMember(this.db, organizationId, userId);
    return this.db.matchingRule.findMany({
      where: readableMatchingRule(organizationId, userId),
      select: view,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 100,
    });
  }

  @Get(":id/versions")
  @Header("Cache-Control", "no-store")
  async history(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const rule = await this.db.matchingRule.findFirst({
      where: { ...readableMatchingRule(organizationId, userId), id },
      select: {
        ...view,
        versions: {
          select: {
            version: true,
            definition: true,
            createdAt: true,
            topicId: true,
          },
          orderBy: { version: "desc" },
          take: 50,
        },
      },
    });
    if (!rule) throw new ForbiddenException();
    const editable = await this.db.matchingRule.findFirst({
      where: { ...editableMatchingRule(organizationId, userId), id },
      select: { id: true },
    });
    return { ...rule, editable: Boolean(editable) };
  }

  @Post()
  async create(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: NewRule,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const definition = this.definition(input.rule);
    return this.mutate(async (tx) => {
      await this.requireMember(tx, organizationId, userId);
      const visibility = input.visibility ?? "PERSONAL";
      if (
        (visibility !== "PERSONAL") !== Boolean(input.sourceId) ||
        (visibility === "TEAM") !== Boolean(input.teamId)
      )
        throw new BadRequestException(
          "The selected visibility requires a matching source and team scope",
        );
      if (visibility !== "PERSONAL") {
        const [publisher, source] = await Promise.all([
          visibility === "TEAM"
            ? tx.team.findFirst({
                where: {
                  organizationId,
                  id: input.teamId,
                  ...teamRulePublisher(userId),
                },
                select: { id: true },
              })
            : tx.membership.findFirst({
                where: {
                  organizationId,
                  ...organizationMembership(userId, "workspace.manage"),
                },
                select: { userId: true },
              }),
          tx.monitoringSource.findFirst({
            where: {
              ...eligibleMatchingSource(organizationId, userId),
              id: input.sourceId,
            },
            select: { id: true },
          }),
        ]);
        if (!publisher || !source) throw new ForbiddenException();
      }
      if (
        input.topicId &&
        !(await tx.matchingTopic.findFirst({
          where: {
            organizationId,
            id: input.topicId,
            visibility,
            ...(visibility === "PERSONAL" ? { ownerId: userId } : {}),
            ...(visibility === "TEAM" ? { teamId: input.teamId } : {}),
            status: "ACTIVE",
          },
          select: { id: true },
        }))
      )
        throw new ForbiddenException();
      const record = await tx.matchingRule.create({
        data: {
          organizationId,
          ownerId: userId,
          name: input.name.trim(),
          visibility,
          sourceId: input.sourceId ?? null,
          teamId: input.teamId ?? null,
          topicId: input.topicId ?? null,
        },
        select: view,
      });
      await tx.matchingRuleVersion.create({
        data: {
          organizationId,
          ruleId: record.id,
          version: 1,
          definition,
          topicId: record.topicId,
        },
      });
      await this.audit(
        tx,
        response,
        organizationId,
        userId,
        record.id,
        "matching.rule_created",
      );
      return record;
    });
  }

  @Get("historical-quota")
  @Header("Cache-Control", "no-store")
  async historicalQuota(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        await this.requireHistoricalQuotaManager(tx, organizationId, userId);
        return historicalMatchingQuota(tx, organizationId);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  @Patch("historical-quota")
  @Header("Cache-Control", "no-store")
  async configureHistoricalQuota(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() input: HistoricalQuotaInput,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.mutate(async (tx) => {
      await this.requireHistoricalQuotaManager(tx, organizationId, userId);
      const quota = await updateHistoricalMatchingQuota(
        tx,
        organizationId,
        input,
      );
      await this.audit(
        tx,
        response,
        organizationId,
        userId,
        organizationId,
        "matching.historical_quota_updated",
        "historicalMatchingAdmission",
      );
      return quota;
    });
  }

  @Patch(":id")
  async update(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: UpdateRule,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const definition = this.definition(input.rule);
    return this.mutate(async (tx) => {
      const current = await tx.matchingRule.findFirst({
        where: { ...editableMatchingRule(organizationId, userId), id },
        select: view,
      });
      if (!current) throw new ForbiddenException();
      if (current.currentVersion !== input.expectedVersion)
        throw new ConflictException("The rule changed. Reload before editing.");
      if (
        input.topicId &&
        !(await tx.matchingTopic.findFirst({
          where: {
            id: input.topicId,
            organizationId,
            status: "ACTIVE",
            visibility: current.visibility,
            ...(current.visibility === "PERSONAL" ? { ownerId: userId } : {}),
            ...(current.visibility === "TEAM"
              ? { teamId: current.teamId }
              : {}),
          },
          select: { id: true },
        }))
      )
        throw new ForbiddenException();
      const next = await tx.matchingRule.updateManyAndReturn({
        where: {
          ...editableMatchingRule(organizationId, userId),
          id,
          currentVersion: input.expectedVersion,
        },
        data: {
          name: input.name.trim(),
          active: input.active,
          topicId: input.topicId,
          currentVersion: { increment: 1 },
        },
        select: view,
      });
      if (!next.length) throw new ConflictException("The rule changed");
      await tx.matchingRuleVersion.create({
        data: {
          organizationId,
          ruleId: id,
          version: next[0].currentVersion,
          definition,
          topicId: next[0].topicId,
        },
      });
      await this.audit(
        tx,
        response,
        organizationId,
        userId,
        id,
        "matching.rule_versioned",
      );
      return next[0];
    });
  }

  @Get(":id/historical-jobs")
  @Header("Cache-Control", "no-store")
  async historicalJobs(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    const { userId: actorId } = await this.access.authenticate(request);
    const scope = historicalMatchingJobRuleScope(organizationId, actorId, id);
    return this.db.$transaction(
      async (tx) => {
        if (
          !(await tx.matchingRule.findFirst({
            where: scope,
            select: { id: true },
          }))
        )
          throw new ForbiddenException();
        return tx.historicalMatchingJob.findMany({
          where: {
            organizationId,
            actorId,
            ruleId: id,
            ruleVersion: { rule: scope },
            source: eligibleMatchingSource(organizationId, actorId),
          },
          select: historicalMatchingJobView,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 20,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  @Post(":id/historical-jobs")
  @Header("Cache-Control", "no-store")
  async enqueueHistorical(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) ruleId: string,
    @Body() input: HistoricalJobInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId: actorId } = await this.access.authenticate(request);
    const from = historicalDay(input.from);
    const through = historicalDay(input.through);
    return this.mutate((tx) =>
      enqueueHistoricalMatchingJob(tx, {
        organizationId,
        actorId,
        ruleId,
        from,
        through,
        expectedVersion: input.expectedVersion,
        key: input.key,
        correlationId: String(response.getHeader("x-correlation-id")),
      }),
    );
  }

  @Post(":id/historical-jobs/:jobId/cancel")
  @Header("Cache-Control", "no-store")
  async cancelHistorical(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) ruleId: string,
    @Param("jobId", ParseUUIDPipe) jobId: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId: actorId } = await this.access.authenticate(request);
    return this.mutate((tx) =>
      controlHistoricalMatchingJob(
        tx,
        {
          organizationId,
          actorId,
          ruleId,
          jobId,
          correlationId: String(response.getHeader("x-correlation-id")),
        },
        { kind: "cancel" },
      ),
    );
  }

  @Post(":id/historical-jobs/:jobId/retry")
  @Header("Cache-Control", "no-store")
  async retryHistorical(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) ruleId: string,
    @Param("jobId", ParseUUIDPipe) jobId: string,
    @Body() input: RetryHistoricalJobInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId: actorId } = await this.access.authenticate(request);
    return this.mutate((tx) =>
      controlHistoricalMatchingJob(
        tx,
        {
          organizationId,
          actorId,
          ruleId,
          jobId,
          correlationId: String(response.getHeader("x-correlation-id")),
        },
        { kind: "retry", key: input.key },
      ),
    );
  }

  @Get(":id/historical")
  @Header("Cache-Control", "no-store")
  async historicalRuns(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("before", new ParseUUIDPipe({ optional: true }))
    before: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { userId } = await this.access.authenticate(request);
    const scope = historicalRuleScope(organizationId, userId, id);
    const page = await this.db.$transaction(
      async (tx) => {
        if (
          !(await tx.matchingRule.findFirst({
            where: scope,
            select: { id: true },
          }))
        )
          throw new ForbiddenException();
        const where = {
          organizationId,
          ruleId: id,
          ruleVersion: { rule: scope },
        };
        if (
          before &&
          !(await tx.historicalMatchingRun.findFirst({
            where: { ...where, id: before },
            select: { id: true },
          }))
        )
          throw new BadRequestException("Invalid historical run cursor");
        return tx.historicalMatchingRun.findMany({
          where,
          ...(before ? { cursor: { id: before }, skip: 1 } : {}),
          select: {
            id: true,
            version: true,
            from: true,
            through: true,
            evaluated: true,
            matched: true,
            inserted: true,
            createdAt: true,
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 21,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    if (page.length > 20)
      response.setHeader("x-next-history-cursor", page[19].id);
    return page.slice(0, 20).map(({ from, through, ...run }) => ({
      ...run,
      from: from.toISOString().slice(0, 10),
      through: through.toISOString().slice(0, 10),
    }));
  }

  @Post(":id/historical")
  @Header("Cache-Control", "no-store")
  async historical(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: HistoricalInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const from = historicalDay(input.from);
    const lastDay = historicalDay(input.through);
    const through = new Date(lastDay.getTime() + 86_400_000);
    const duration = through.getTime() - from.getTime();
    if (duration <= 0 || duration > 31 * 86_400_000)
      throw new BadRequestException(
        "Choose a historical window of at most 31 days",
      );

    return this.mutate(async (tx) => {
      const current = await tx.matchingRule.findFirst({
        where: historicalRuleScope(organizationId, userId, id),
        select: { sourceId: true, currentVersion: true },
      });
      if (!current?.sourceId) throw new ForbiddenException();
      if (current.currentVersion !== input.expectedVersion)
        throw new ConflictException(
          "The rule changed. Reload before evaluating.",
        );
      const version = await tx.matchingRuleVersion.findUniqueOrThrow({
        where: {
          organizationId_ruleId_version: {
            organizationId,
            ruleId: id,
            version: current.currentVersion,
          },
        },
        select: { definition: true },
      });
      const observations = await tx.contentObservation.findMany({
        where: {
          organizationId,
          observedAt: { gte: from, lt: through },
          version: {
            content: {
              source: {
                ...eligibleMatchingSource(organizationId, userId),
                id: current.sourceId,
              },
            },
          },
        },
        select: { id: true, version: { select: { text: true } } },
        orderBy: [{ observedAt: "asc" }, { id: "asc" }],
        take: 101,
      });
      if (observations.length > 100)
        throw new PayloadTooLargeException(
          "Choose a smaller window with at most 100 observations",
        );
      const rule = parseRule(version.definition);
      const matches = [];
      for (const observation of observations) {
        const result = matchContent(observation.version.text, rule);
        if (result.matched)
          matches.push({
            organizationId,
            observationId: observation.id,
            ruleId: id,
            version: current.currentVersion,
            spans: result.spans,
          });
      }
      const inserted = matches.length
        ? (
            await tx.observationMatch.createMany({
              data: matches,
              skipDuplicates: true,
            })
          ).count
        : 0;
      await this.audit(
        tx,
        response,
        organizationId,
        userId,
        id,
        "matching.rule_historical_evaluated",
      );
      const counts = {
        evaluated: observations.length,
        matched: matches.length,
        inserted,
      };
      await tx.historicalMatchingRun.create({
        data: {
          organizationId,
          ruleId: id,
          version: current.currentVersion,
          from,
          through: lastDay,
          ...counts,
        },
      });
      return counts;
    });
  }

  private async requireHistoricalQuotaManager(
    tx: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
  ) {
    if (
      !(await tx.membership.findFirst({
        where: {
          organizationId,
          ...organizationMembership(userId, "workspace.manage"),
        },
        select: { userId: true },
      }))
    )
      throw new ForbiddenException();
  }

  private async requireMember(
    tx: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
  ) {
    const member = await tx.membership.findFirst({
      where: {
        organizationId,
        userId,
        user: { disabledAt: null, verifiedAt: { not: null } },
      },
      select: { userId: true },
    });
    if (!member) throw new ForbiddenException();
  }
  private definition(input: unknown): Prisma.InputJsonValue {
    try {
      const rule = parseRule(input);
      matchContent("", rule);
      return JSON.parse(JSON.stringify(rule));
    } catch (error) {
      if (error instanceof RangeError)
        throw new BadRequestException("Invalid matching rule");
      throw error;
    }
  }
  private audit(
    tx: Prisma.TransactionClient,
    response: Response,
    organizationId: string,
    actorId: string,
    id: string,
    action: string,
    objectType = "matchingRule",
  ) {
    return tx.auditEvent.create({
      data: {
        organizationId,
        actorId,
        action,
        objectType,
        objectId: id,
        correlationId: String(response.getHeader("x-correlation-id")),
      },
    });
  }
  private async mutate<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
    try {
      return await this.db.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2034"].includes(error.code)
      )
        throw new ConflictException("Duplicate rule or concurrent change");
      throw error;
    }
  }
}
