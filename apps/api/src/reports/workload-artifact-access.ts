import { GoneException, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { queryWorkload } from "../review/cases";

export const workloadArtifactLifetime = 24 * 60 * 60_000;

export const workloadArtifactAccessFields = {
  id: true,
  scope: true,
  days: true,
  snapshot: true,
  createdAt: true,
  format: true,
} as const;

export function workloadArtifactHistory<T extends { createdAt: Date }>(
  row: T,
  now: Date,
) {
  const expiresAt = new Date(
    row.createdAt.getTime() + workloadArtifactLifetime,
  );
  return { ...row, expiresAt, expired: expiresAt <= now };
}

export async function assertWorkloadArtifactScope(
  db: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
  row: {
    scope: string;
    days: number;
    snapshot: Prisma.JsonValue;
    createdAt: Date;
  },
  now: Date,
) {
  if (workloadArtifactHistory(row, now).expired) throw new GoneException();
  const snapshot = row.snapshot;
  if (
    !snapshot ||
    typeof snapshot !== "object" ||
    Array.isArray(snapshot) ||
    typeof snapshot.provenance !== "string"
  )
    throw new NotFoundException();
  const current = await queryWorkload(
    db,
    organizationId,
    userId,
    row.scope,
    String(row.days),
    { now: row.createdAt, includeProvenance: true },
  );
  if (
    current.provenance !== snapshot.provenance ||
    current.active !== snapshot.active ||
    current.completed !== snapshot.completed ||
    current.overdue !== snapshot.overdue
  )
    throw new NotFoundException();
}
