import type { Prisma } from "@prisma/client";
import {
  type InAppNotificationKind,
  notificationPreferenceFields,
  notificationPreferences,
} from "./preferences";

export async function publishInAppNotification(
  tx: Prisma.TransactionClient,
  data: Prisma.NotificationCreateManyInput & { kind: InAppNotificationKind },
) {
  const settings = await notificationPreferences(
    tx,
    data.organizationId,
    data.recipientId,
  );
  if (!settings[notificationPreferenceFields[data.kind]]) return;
  await tx.notification.createMany({ data: [data], skipDuplicates: true });
}

export async function publishWorkloadCompletionNotice(
  tx: Prisma.TransactionClient,
  event: {
    organizationId: string;
    workloadExecutionId: string;
    recipientId: string;
  },
) {
  const kind = "WORKLOAD_REPORT_COMPLETED";
  await publishInAppNotification(tx, {
    ...event,
    kind,
    eventKey: [kind, event.workloadExecutionId].join(":"),
  });
}

export async function publishReviewNotification(
  tx: Prisma.TransactionClient,
  event: {
    organizationId: string;
    caseId: string;
    recipientId: string;
    kind: "CASE_ASSIGNED" | "REVIEW_DECISION";
    version: number;
  },
) {
  const { version, ...data } = event;
  await publishInAppNotification(tx, {
    ...data,
    eventKey: [event.kind, event.caseId, version].join(":"),
  });
}
