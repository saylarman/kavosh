import {
  ForbiddenException,
  GoneException,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { caseDigest } from "./case-projection";
import { caseProjection, queryWorkload } from "../review/cases";
import { assertWorkloadDelegation } from "./workload-delegation";

export const workloadArtifactLifetime = 24 * 60 * 60_000;

export const workloadArtifactAccessFields = {
  id: true,
  scope: true,
  days: true,
  snapshot: true,
  createdAt: true,
  format: true,
  execution: {
    select: {
      organizationId: true,
      ownerId: true,
      recipientGrantId: true,
      recipientGrantVersion: true,
    },
  },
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
    execution: {
      organizationId: string;
      ownerId: string;
      recipientGrantId: string | null;
      recipientGrantVersion: number | null;
    } | null;
  },
  now: Date,
) {
  if (row.execution) {
    if (
      row.execution.organizationId !== organizationId ||
      row.execution.ownerId !== userId
    )
      throw new NotFoundException();
    try {
      await assertWorkloadDelegation(db, row.execution);
    } catch (error) {
      if (error instanceof ForbiddenException) throw new NotFoundException();
      throw error;
    }
  }
  if (workloadArtifactHistory(row, now).expired) throw new GoneException();
  const snapshot = row.snapshot;
  if (
    !snapshot ||
    typeof snapshot !== "object" ||
    Array.isArray(snapshot) ||
    typeof snapshot.provenance !== "string"
  )
    throw new NotFoundException();
  if (typeof snapshot.caseId === "string") {
    if (
      !row.execution ||
      row.execution.recipientGrantId ||
      caseDigest(
        await caseProjection(db, organizationId, userId, snapshot.caseId),
      ) !== snapshot.provenance
    )
      throw new NotFoundException();
    return;
  }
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
