import type { Prisma } from "@prisma/client";

// Acquire the object lock before checking holds or changing lifecycle state.
export async function lockEvidence(
  tx: Prisma.TransactionClient,
  organizationId: string,
  fileId: string,
) {
  await tx.$queryRaw`SELECT id FROM "ProtectedFile" WHERE "organizationId" = ${organizationId}::uuid AND id = ${fileId}::uuid FOR UPDATE`;
}
