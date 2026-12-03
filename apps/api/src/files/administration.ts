import { ForbiddenException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { accountRateLimit } from "../identity/account-rate-limit";
import { verifyPassword } from "../identity/credentials";
import type { Database } from "../identity/database";
import { consumeFactor } from "../identity/mfa";
import { organizationMembership } from "../identity/organizations";

type Actor = { id: string; userId: string };

export async function requireStorageManager(
  db: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
) {
  const membership = await db.membership.findFirst({
    where: {
      organizationId,
      ...organizationMembership(userId, "workspace.manage"),
    },
    select: { userId: true },
  });
  if (!membership) throw new ForbiddenException();
}

export async function confirmStoragePassword(
  db: Database,
  request: Request,
  actor: Actor,
  bucket: string,
  password: string,
) {
  await accountRateLimit(db, request, bucket, actor.userId);
  const user = await db.user.findUnique({
    where: { id: actor.userId },
    select: { passwordHash: true },
  });
  if (
    !user?.passwordHash ||
    !(await verifyPassword(password, user.passwordHash))
  )
    throw new ForbiddenException();
  return user.passwordHash;
}

export async function confirmStorageSession(
  tx: Prisma.TransactionClient,
  actor: Actor,
  passwordHash: string,
  factor?: string,
) {
  const session = await tx.session.findFirst({
    where: {
      id: actor.id,
      userId: actor.userId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      user: { disabledAt: null, verifiedAt: { not: null }, passwordHash },
    },
    select: {
      user: { select: { mfaCredential: { select: { enabledAt: true } } } },
    },
  });
  if (
    !session ||
    (session.user.mfaCredential?.enabledAt &&
      (!factor || !(await consumeFactor(tx, actor.userId, factor))))
  )
    throw new ForbiddenException();
}
