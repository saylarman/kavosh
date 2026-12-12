import type { Prisma } from "@prisma/client";
import { organizationMembership } from "../identity/organizations";
import { readableMatchingRule, teamRulePublisher } from "./scope";

export function topicAudience(
  actor: string,
  edit: boolean,
): Prisma.MatchingTopicWhereInput[] {
  return [
    {
      visibility: "ORGANIZATION",
      ...(edit
        ? {
            organization: {
              memberships: {
                some: organizationMembership(actor, "workspace.manage"),
              },
            },
          }
        : {}),
    },
    { visibility: "PERSONAL", ownerId: actor },
    {
      visibility: "TEAM",
      team: edit
        ? teamRulePublisher(actor)
        : { members: { some: { userId: actor } } },
    },
  ];
}

export function visibleTopic(
  organizationId: string,
  actor: string,
  topicId: string,
  edit = false,
): Prisma.MatchingTopicWhereInput {
  return {
    id: topicId,
    organizationId,
    status: "ACTIVE",
    OR: topicAudience(actor, edit),
  };
}

export function rankingTopicMatch(
  organizationId: string,
  actor: string,
  topicId: string,
  ruleId?: string,
): Prisma.ObservationMatchWhereInput {
  return {
    organizationId,
    ruleVersion: {
      topicId,
      rule: {
        ...readableMatchingRule(organizationId, actor),
        active: true,
        topicId,
        id: ruleId,
      },
    },
  };
}
