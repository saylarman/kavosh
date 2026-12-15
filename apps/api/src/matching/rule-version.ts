import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { matchContent, parseRule } from "./rules";
import { editableMatchingRule } from "./scope";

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
