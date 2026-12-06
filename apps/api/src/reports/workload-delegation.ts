import { ForbiddenException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

export const maxScheduleRecipients = 10;

export function currentDelegation(
  organizationId: string,
): Prisma.WorkloadRecipientGrantWhereInput {
  const active = {
    disabledAt: null,
    verifiedAt: { not: null },
    memberships: { some: { organizationId } },
  };
  return {
    organizationId,
    state: "ACCEPTED",
    owner: active,
    recipient: active,
    schedule: { state: "ACTIVE" },
  };
}

export function visibleWorkloadExecution(
  organizationId: string,
): Prisma.WorkloadExecutionWhereInput {
  return {
    OR: [
      { recipientGrantId: null },
      { recipientGrant: currentDelegation(organizationId) },
    ],
  };
}

export async function assertWorkloadDelegation(
  tx: Prisma.TransactionClient,
  execution: {
    organizationId: string;
    ownerId: string;
    recipientGrantId: string | null;
    recipientGrantVersion: number | null;
  },
) {
  if (!execution.recipientGrantId) return;
  const grant = await tx.workloadRecipientGrant.findFirst({
    where: {
      ...currentDelegation(execution.organizationId),
      id: execution.recipientGrantId,
      recipientId: execution.ownerId,
      version: execution.recipientGrantVersion ?? 0,
    },
    select: { scheduleVersion: true, schedule: { select: { version: true } } },
  });
  if (!grant || grant.scheduleVersion !== grant.schedule.version)
    throw new ForbiddenException();
}

export async function queueScheduleRecipients(
  tx: Prisma.TransactionClient,
  schedule: {
    id: string;
    organizationId: string;
    ownerId: string;
    version: number;
    scope: string;
    days: number;
    locale: string;
    format: string;
  },
  scheduledFor: Date,
  correlationId: string,
  requestId: () => string,
) {
  const grants = await tx.workloadRecipientGrant.findMany({
    where: {
      ...currentDelegation(schedule.organizationId),
      scheduleId: schedule.id,
      ownerId: schedule.ownerId,
      scheduleVersion: schedule.version,
      acceptedAt: { lte: scheduledFor },
    },
    orderBy: { id: "asc" },
    take: maxScheduleRecipients,
    select: { id: true, recipientId: true, version: true },
  });
  if (!grants.length) return [];
  const queued = await tx.workloadExecution.createManyAndReturn({
    data: grants.map((grant) => ({
      organizationId: schedule.organizationId,
      ownerId: grant.recipientId,
      requestKey: requestId(),
      correlationId,
      scope: schedule.scope,
      days: schedule.days,
      locale: schedule.locale,
      format: schedule.format,
      recipientGrantId: grant.id,
      recipientGrantVersion: grant.version,
      scheduledFor,
    })),
    select: {
      id: true,
      organizationId: true,
      ownerId: true,
      correlationId: true,
    },
    skipDuplicates: true,
  });
  return queued;
}

export async function revokeScheduleRecipients(
  tx: Prisma.TransactionClient,
  scope: { organizationId: string; scheduleId: string; ownerId: string },
) {
  await tx.workloadRecipientGrant.updateMany({
    where: { ...scope, state: { in: ["OFFERED", "ACCEPTED"] } },
    data: {
      state: "REVOKED",
      version: { increment: 1 },
      revokedAt: new Date(),
    },
  });
}
