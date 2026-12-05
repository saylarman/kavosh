import { Prisma } from "@prisma/client";
import type { Database } from "../identity/database";
import { readableConnection } from "../monitoring/registry";

const warningWindow = 3 * 24 * 60 * 60_000;
const kind = "INSTAGRAM_CREDENTIAL_EXPIRY";

export async function archiveInstagramExpiryNotifications(
  tx: Prisma.TransactionClient,
  organizationId: string,
  connectionId: string,
  now: Date,
) {
  await tx.notification.updateMany({
    where: { organizationId, connectionId, kind, archivedAt: null },
    data: { archivedAt: now },
  });
}

export async function publishInstagramExpiryNotifications(
  db: Database,
  now = new Date(),
) {
  const eligible = {
    provider: "INSTAGRAM",
    state: "CONNECTED",
    credentialExpiryNotifiedAt: null,
    credentialExpiresAt: { lte: new Date(+now + warningWindow) },
    owner: { disabledAt: null, verifiedAt: { not: null } },
  };
  const due = await db.$queryRaw<
    {
      id: string;
      organizationId: string;
      ownerId: string;
      credentialExpiresAt: Date;
    }[]
  >`
    SELECT c."id", c."organizationId", c."ownerId", c."credentialExpiresAt"
    FROM "SocialConnection" c
    JOIN "Membership" m ON m."organizationId" = c."organizationId" AND m."userId" = c."ownerId"
    JOIN "User" u ON u."id" = c."ownerId"
    WHERE c."provider" = 'INSTAGRAM'
      AND c."state" = 'CONNECTED'
      AND c."credentialExpiryNotifiedAt" IS NULL
      AND c."credentialExpiresAt" <= ${eligible.credentialExpiresAt.lte}
      AND u."disabledAt" IS NULL
      AND u."verifiedAt" IS NOT NULL
    ORDER BY c."credentialExpiresAt", c."id"
    LIMIT 25
  `;
  for (const { id, organizationId, ownerId, credentialExpiresAt } of due) {
    await db.$transaction(
      async (tx) => {
        const marked = await tx.socialConnection.updateMany({
          where: {
            ...readableConnection(organizationId, ownerId),
            ...eligible,
            id,
            ownerId,
            credentialExpiresAt,
          },
          data: { credentialExpiryNotifiedAt: now },
        });
        if (!marked.count) return;
        await tx.notification.createMany({
          data: [
            {
              organizationId,
              connectionId: id,
              kind,
              recipientId: ownerId,
              eventKey: [kind, id, credentialExpiresAt.toISOString()].join(":"),
            },
          ],
          skipDuplicates: true,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}
