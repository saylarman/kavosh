import type { Prisma } from "@prisma/client";

export async function publishWorkloadCompletionNotice(
  tx: Prisma.TransactionClient,
  event: {
    organizationId: string;
    workloadExecutionId: string;
    recipientId: string;
  },
) {
  const kind = "WORKLOAD_REPORT_COMPLETED";
  await tx.notification.createMany({
    data: [
      { ...event, kind, eventKey: [kind, event.workloadExecutionId].join(":") },
    ],
    skipDuplicates: true,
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
  await tx.notification.createMany({
    data: [
      { ...data, eventKey: [event.kind, event.caseId, version].join(":") },
    ],
    skipDuplicates: true,
  });
}
