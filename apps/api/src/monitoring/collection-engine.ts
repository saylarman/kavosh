import { HttpException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import type { Database } from "../identity/database";
import { openSecret } from "../security/secrets";
import { TelegramBotAdapter } from "./providers";
import { readableConnection, sourceVisibility } from "./registry";

const attemptLimit = 5;

export function eligibleCollection(
  organizationId: string,
  actorId: string,
): Prisma.MonitoringSourceWhereInput {
  return {
    organizationId,
    ownerId: actorId,
    state: "ACTIVE",
    ...sourceVisibility(actorId),
    connection: {
      ...readableConnection(organizationId, actorId),
      state: "CONNECTED",
    },
  };
}

export async function scheduleDue(db: Database, now = new Date()) {
  const schedules = await db.collectionSchedule.findMany({
    where: { enabled: true, nextAt: { lte: now } },
    orderBy: { nextAt: "asc" },
    take: 25,
  });
  for (const schedule of schedules) {
    const { organizationId, sourceId, actorId, nextAt, intervalMinutes } =
      schedule;
    await db.$transaction(async (tx) => {
      const updated = await tx.collectionSchedule.updateMany({
        where: {
          organizationId,
          sourceId,
          enabled: true,
          nextAt,
          actorId,
          intervalMinutes,
        },
        data: {
          lastAt: now,
          nextAt: new Date(now.getTime() + intervalMinutes * 60000),
        },
      });
      if (!updated.count) return;
      await tx.collectionRun.createMany({
        data: [
          {
            organizationId,
            sourceId,
            actorId,
            key: "slot-" + nextAt.getTime(),
            trigger: "SCHEDULED",
            availableAt: now,
          },
        ],
        skipDuplicates: true,
      });
    });
  }
}

function runnable(now: Date): Prisma.CollectionRunWhereInput {
  return {
    OR: [
      { status: "QUEUED", availableAt: { lte: now } },
      { status: "RUNNING", leaseUntil: { lte: now } },
    ],
  };
}

export async function dispatchCollection(
  db: Database,
  enqueue: (id: string, generation: number) => Promise<unknown>,
  now = new Date(),
) {
  await db.collectionRun.updateMany({
    where: { ...runnable(now), attempts: { gte: attemptLimit } },
    data: {
      status: "FAILED",
      failureCode: "LEASE_EXHAUSTED",
      finishedAt: now,
      leaseToken: null,
      leaseUntil: null,
    },
  });
  const rows = await db.collectionRun.findMany({
    where: { ...runnable(now), attempts: { lt: attemptLimit } },
    orderBy: [{ availableAt: "asc" }, { id: "asc" }],
    take: 50,
    select: { id: true, attempts: true },
  });
  for (const row of rows) await enqueue(row.id, row.attempts);
}

export async function runCollection(
  db: Database,
  provider: Pick<TelegramBotAdapter, "refreshMetadata">,
  id: string,
  generation: number,
) {
  const now = new Date();
  const leaseToken = randomUUID();
  const lease = await db.collectionRun.updateManyAndReturn({
    where: {
      id,
      ...runnable(now),
      attempts: { equals: generation, lt: attemptLimit },
    },
    data: {
      status: "RUNNING",
      attempts: { increment: 1 },
      leaseToken,
      leaseUntil: new Date(now.getTime() + 90000),
    },
    select: {
      organizationId: true,
      sourceId: true,
      actorId: true,
      attempts: true,
    },
  });
  if (!lease.length) return;
  const { organizationId, sourceId, actorId, attempts } = lease[0];
  const fence = () => ({
    id,
    status: "RUNNING",
    leaseToken,
    leaseUntil: { gt: new Date() },
  });
  const sourceScope = {
    id: sourceId,
    ...eligibleCollection(organizationId, actorId),
  };
  const failed = async (failureCode: string, retry = false) => {
    const delay = Math.min(900000, 15000 * 2 ** (attempts - 1));
    const retrying = retry && attempts < attemptLimit;
    await db.collectionRun.updateMany({
      where: fence(),
      data: {
        status: retrying ? "QUEUED" : "FAILED",
        failureCode,
        finishedAt: retrying ? null : new Date(),
        availableAt: retrying ? new Date(Date.now() + delay) : now,
        leaseToken: null,
        leaseUntil: null,
      },
    });
  };
  const source = await db.monitoringSource.findFirst({
    where: sourceScope,
    select: {
      identifier: true,
      provider: true,
      externalSourceId: true,
      accessState: true,
      accessCheckedAt: true,
      connection: { select: { encryptedCredential: true, externalId: true } },
    },
  });
  if (!source?.connection.encryptedCredential) return failed("ACCESS_REVOKED");
  if (source.provider !== "TELEGRAM") return failed("UNSUPPORTED_CAPABILITY");
  const encrypted = source.connection.encryptedCredential;
  const unchangedSource = {
    ...sourceScope,
    externalSourceId: source.externalSourceId,
    accessState: source.accessState,
    accessCheckedAt: source.accessCheckedAt,
    connection: {
      ...readableConnection(organizationId, actorId),
      state: "CONNECTED",
      encryptedCredential: encrypted,
    },
  };
  let metadata: Awaited<ReturnType<TelegramBotAdapter["refreshMetadata"]>>;
  try {
    const context = [
      "kavosh",
      "connection",
      organizationId,
      source.provider,
      source.connection.externalId,
    ].join(":");
    metadata = await provider.refreshMetadata(
      openSecret(encrypted, context).toString(),
      source.identifier,
      source.connection.externalId,
      source.externalSourceId,
    );
  } catch (error) {
    const status =
      error instanceof HttpException ? error.getStatus() : undefined;
    if (status === 429) return failed("PROVIDER_RATE_LIMIT", true);
    if (status === 502) return failed("PROVIDER_UNAVAILABLE", true);
    return failed(
      status === 400 ? "PROVIDER_REJECTED" : "CREDENTIAL_OR_CONFIGURATION",
    );
  }
  if (
    !metadata ||
    (source.externalSourceId && metadata.remoteId !== source.externalSourceId)
  ) {
    await db.$transaction(async (tx) => {
      const changed = await tx.collectionRun.updateMany({
        where: fence(),
        data: {
          status: "FAILED",
          failureCode: "PROVIDER_ACCESS_DENIED",
          finishedAt: new Date(),
          leaseToken: null,
          leaseUntil: null,
        },
      });
      if (changed.count)
        await tx.monitoringSource.updateMany({
          where: unchangedSource,
          data: { accessState: "ACCESS_DENIED", accessCheckedAt: new Date() },
        });
    });
    return;
  }
  await db.$transaction(
    async (tx) => {
      const finishedAt = new Date();
      const completion = await tx.collectionRun.updateMany({
        where: fence(),
        data: {
          status: "COMPLETED",
          finishedAt,
          leaseToken: null,
          leaseUntil: null,
          failureCode: null,
          metadata,
        },
      });
      if (!completion.count) return;
      const updated = await tx.monitoringSource.updateMany({
        where: unchangedSource,
        data: {
          accessState: "AUTHORIZED",
          externalSourceId: metadata.remoteId,
          accessCheckedAt: finishedAt,
        },
      });
      if (!updated.count) {
        await tx.collectionRun.update({
          where: { id },
          data: {
            status: "FAILED",
            failureCode: "ACCESS_REVOKED",
            metadata: Prisma.DbNull,
          },
        });
      }
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}
