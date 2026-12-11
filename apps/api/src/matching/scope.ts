import type { Prisma } from "@prisma/client";
import { organizationMembership } from "../identity/organizations";
import { readableConnection, sourceVisibility } from "../monitoring/registry";

export const availableMatchingTopic: Prisma.MatchingRuleWhereInput = {
  AND: [{ OR: [{ topicId: null }, { topic: { status: "ACTIVE" } }] }],
};

export function eligibleMatchingSource(
  organizationId: string,
  userId: string,
): Prisma.MonitoringSourceWhereInput {
  return {
    organizationId,
    ...sourceVisibility(userId),
    state: "ACTIVE",
    accessState: "AUTHORIZED",
    connection: {
      ...readableConnection(organizationId, userId),
      state: "CONNECTED",
    },
  };
}

export function personalRuleOwnedBy(userId: string) {
  return { ownerId: userId, visibility: "PERSONAL" };
}

export function teamRulePublisher(userId: string): Prisma.TeamWhereInput {
  const role = { permissions: { some: { permissionKey: "workspace.manage" } } };
  return {
    members: {
      some: {
        userId,
        membership: { user: { disabledAt: null, verifiedAt: { not: null } } },
        OR: [{ role }, { membership: { role } }],
      },
    },
  };
}

export function readableMatchingRule(
  organizationId: string,
  userId: string,
): Prisma.MatchingRuleWhereInput {
  return {
    organizationId,
    organization: {
      memberships: {
        some: { userId, user: { disabledAt: null, verifiedAt: { not: null } } },
      },
    },
    OR: [
      personalRuleOwnedBy(userId),
      {
        visibility: "ORGANIZATION",
        source: eligibleMatchingSource(organizationId, userId),
      },
      {
        visibility: "TEAM",
        team: { members: { some: { userId } } },
        source: eligibleMatchingSource(organizationId, userId),
      },
    ],
  };
}

export function editableMatchingRule(
  organizationId: string,
  userId: string,
): Prisma.MatchingRuleWhereInput {
  return {
    ...readableMatchingRule(organizationId, userId),
    ownerId: userId,
    OR: [
      personalRuleOwnedBy(userId),
      {
        visibility: "ORGANIZATION",
        organization: {
          memberships: {
            some: organizationMembership(userId, "workspace.manage"),
          },
        },
        source: eligibleMatchingSource(organizationId, userId),
      },
      {
        visibility: "TEAM",
        team: teamRulePublisher(userId),
        source: eligibleMatchingSource(organizationId, userId),
      },
    ],
  };
}
