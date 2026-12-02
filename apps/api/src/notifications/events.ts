import type { Prisma } from "@prisma/client";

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
