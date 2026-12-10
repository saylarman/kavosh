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
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  IsBoolean,
  IsInt,
  IsIn,
  IsOptional,
  IsUUID,
  IsObject,
  IsString,
  Matches,
  MaxLength,
  Min,
} from "class-validator";
import type { Request, Response } from "express";
import { Database } from "../identity/database";
import { organizationMembership } from "../identity/organizations";
import { SessionAccess } from "../identity/session-access";
import {
  editableMatchingRule,
  eligibleMatchingSource,
  readableMatchingRule,
  teamRulePublisher,
} from "./scope";
import { matchContent, parseRule } from "./rules";

class RuleDefinition {
  @IsString()
  @Matches(/\S/u)
  @MaxLength(100)
  name!: string;
  @IsObject()
  rule!: Record<string, unknown>;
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
}
class UpdateRule extends RuleDefinition {
  @IsBoolean()
  active!: boolean;
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

const view = {
  id: true,
  name: true,
  active: true,
  currentVersion: true,
  visibility: true,
  sourceId: true,
  teamId: true,
} as const;

@Controller("organizations/:organizationId/saved-rules")
export class SavedRulesController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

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
          select: { version: true, definition: true, createdAt: true },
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
      const record = await tx.matchingRule.create({
        data: {
          organizationId,
          ownerId: userId,
          name: input.name.trim(),
          visibility,
          sourceId: input.sourceId ?? null,
          teamId: input.teamId ?? null,
        },
        select: view,
      });
      await tx.matchingRuleVersion.create({
        data: { organizationId, ruleId: record.id, version: 1, definition },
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
      const next = await tx.matchingRule.updateManyAndReturn({
        where: {
          ...editableMatchingRule(organizationId, userId),
          id,
          currentVersion: input.expectedVersion,
        },
        data: {
          name: input.name.trim(),
          active: input.active,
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
  ) {
    return tx.auditEvent.create({
      data: {
        organizationId,
        actorId,
        action,
        objectType: "matchingRule",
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
