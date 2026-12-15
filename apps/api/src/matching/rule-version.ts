import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { organizationMembership } from "../identity/organizations";
import { matchContent, parseRule } from "./rules";
import {
  editableMatchingRule,
  eligibleMatchingSource,
  teamRulePublisher,
} from "./scope";

export const matchingRuleView = {
  id: true,
  name: true,
  active: true,
  currentVersion: true,
  visibility: true,
  sourceId: true,
  teamId: true,
  topicId: true,
} as const;

export function validatedRuleDefinition(input: unknown): Prisma.InputJsonValue {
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

type RuleActor = {
  organizationId: string;
  userId: string;
  correlationId: string;
};

export async function createMatchingRule(
  tx: Prisma.TransactionClient,
  context: RuleActor,
  input: {
    name: string;
    definition: Prisma.InputJsonValue;
    visibility?: "PERSONAL" | "ORGANIZATION" | "TEAM";
    sourceId?: string;
    teamId?: string;
    topicId?: string;
  },
) {
  const { organizationId, userId, correlationId } = context;
  if (
    !(await tx.membership.findFirst({
      where: {
        organizationId,
        userId,
        user: { disabledAt: null, verifiedAt: { not: null } },
      },
      select: { userId: true },
    }))
  )
    throw new ForbiddenException();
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
        status: "ACTIVE",
        ...(visibility === "PERSONAL" ? { ownerId: userId } : {}),
        ...(visibility === "TEAM" ? { teamId: input.teamId } : {}),
      },
      select: { id: true },
    }))
  )
    throw new ForbiddenException();
  const rule = await tx.matchingRule.create({
    data: {
      organizationId,
      ownerId: userId,
      name: input.name.trim(),
      visibility,
      sourceId: input.sourceId ?? null,
      teamId: input.teamId ?? null,
      topicId: input.topicId ?? null,
    },
    select: matchingRuleView,
  });
  await tx.matchingRuleVersion.create({
    data: {
      organizationId,
      ruleId: rule.id,
      version: 1,
      definition: input.definition,
      topicId: rule.topicId,
    },
  });
  await tx.auditEvent.create({
    data: {
      organizationId,
      actorId: userId,
      action: "matching.rule_created",
      objectType: "matchingRule",
      objectId: rule.id,
      correlationId,
    },
  });
  return rule;
}

export async function versionMatchingRule(
  tx: Prisma.TransactionClient,
  context: {
    organizationId: string;
    userId: string;
    id: string;
    correlationId: string;
  },
  input: {
    expectedVersion: number;
    definition: Prisma.InputJsonValue;
    name?: string;
    active?: boolean;
    topicId?: string | null;
  },
) {
  const { organizationId, userId, id, correlationId } = context;
  const scope = { ...editableMatchingRule(organizationId, userId), id };
  const current = await tx.matchingRule.findFirst({
    where: scope,
    select: matchingRuleView,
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
        ...(current.visibility === "TEAM" ? { teamId: current.teamId } : {}),
      },
      select: { id: true },
    }))
  )
    throw new ForbiddenException();
  const next = await tx.matchingRule.updateManyAndReturn({
    where: { ...scope, currentVersion: input.expectedVersion },
    data: {
      name: input.name?.trim(),
      active: input.active,
      topicId: input.topicId,
      currentVersion: { increment: 1 },
    },
    select: matchingRuleView,
  });
  if (!next.length) throw new ConflictException("The rule changed");
  await tx.matchingRuleVersion.create({
    data: {
      organizationId,
      ruleId: id,
      version: next[0].currentVersion,
      definition: input.definition,
      topicId: next[0].topicId,
    },
  });
  await tx.auditEvent.create({
    data: {
      organizationId,
      actorId: userId,
      action: "matching.rule_versioned",
      objectType: "matchingRule",
      objectId: id,
      correlationId,
    },
  });
  return next[0];
}
