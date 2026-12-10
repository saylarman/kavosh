import { ConflictException, ForbiddenException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { IsBoolean, IsInt, Max, Min } from "class-validator";
import type { Database } from "../identity/database";

export const notificationPreferenceFields = {
  CASE_ASSIGNED: "caseAssigned",
  REVIEW_DECISION: "reviewDecision",
  WORKLOAD_REPORT_COMPLETED: "workloadReportCompleted",
  INSTAGRAM_CREDENTIAL_EXPIRY: "instagramCredentialExpiry",
} as const;

export type InAppNotificationKind = keyof typeof notificationPreferenceFields;

const defaults = {
  version: 0,
  caseAssigned: true,
  reviewDecision: true,
  workloadReportCompleted: true,
  instagramCredentialExpiry: true,
};

const preferenceFields = {
  version: true,
  caseAssigned: true,
  reviewDecision: true,
  workloadReportCompleted: true,
  instagramCredentialExpiry: true,
} as const;

export class NotificationPreferencesInput {
  @IsInt()
  @Min(0)
  @Max(2_147_483_646)
  version!: number;

  @IsBoolean()
  caseAssigned!: boolean;

  @IsBoolean()
  reviewDecision!: boolean;

  @IsBoolean()
  workloadReportCompleted!: boolean;

  @IsBoolean()
  instagramCredentialExpiry!: boolean;
}

export async function notificationPreferences(
  tx: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
) {
  const settings = await tx.notificationPreferenceRevision.findFirst({
    where: { organizationId, userId },
    orderBy: { version: "desc" },
    select: preferenceFields,
  });
  return settings ?? defaults;
}

async function ensurePreferenceMembership(
  tx: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
) {
  const active = await tx.membership.findFirst({
    where: {
      organizationId,
      userId,
      user: { disabledAt: null, verifiedAt: { not: null } },
    },
    select: { userId: true },
  });
  if (!active) throw new ForbiddenException();
}

export async function readNotificationPreferences(
  db: Database,
  organizationId: string,
  userId: string,
) {
  return db.$transaction(
    async (tx) => {
      await ensurePreferenceMembership(tx, organizationId, userId);
      return notificationPreferences(tx, organizationId, userId);
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

export async function saveNotificationPreferences(
  db: Database,
  organizationId: string,
  userId: string,
  input: NotificationPreferencesInput,
  correlationId: string,
) {
  try {
    return await db.$transaction(
      async (tx) => {
        await ensurePreferenceMembership(tx, organizationId, userId);
        const current = await notificationPreferences(
          tx,
          organizationId,
          userId,
        );
        if (current.version !== input.version) throw new ConflictException();
        if (
          Object.values(notificationPreferenceFields).every(
            (field) => input[field] === current[field],
          )
        )
          return current;
        const { version, ...settings } = input;
        const { id, ...preferences } =
          await tx.notificationPreferenceRevision.create({
            data: { organizationId, userId, ...settings, version: version + 1 },
            select: { id: true, ...preferenceFields },
          });
        await tx.auditEvent.create({
          data: {
            organizationId,
            actorId: userId,
            action: "notification.preferences_updated",
            objectType: "notificationPreferenceRevision",
            objectId: id,
            correlationId,
          },
        });
        return preferences;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2002", "P2034"].includes(error.code)
    )
      throw new ConflictException();
    throw error;
  }
}
