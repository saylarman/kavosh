import { HttpException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import type { Database } from "../identity/database";
import { openSecret } from "../security/secrets";
import { TelegramBotAdapter } from "./providers";
import { readableConnection, sourceVisibility } from "./registry";
import {
  collectInstagramPage,
  planInstagramPage,
} from "./instagram-collection";
import { ObservationWriter } from "./observation-writer";
import { registerInstagramMedia } from "./instagram-media";
import {
  collectInstagramProfile,
  registerInstagramProfilePhoto,
} from "./instagram-profile";
import { registerTelegramProfileMedia } from "./telegram-media";

const attemptLimit = 5;
const instagramPagesPerSlot = 5;

function nextScheduledPageKey(trigger: string, key: string) {
  if (trigger !== "SCHEDULED") return null;
  const slot = /^(slot-\d+)(?:-page-(\d+))?$/u.exec(key);
  if (!slot) return null;
  const next = Number(slot[2] ?? 1) + 1;
  return next <= instagramPagesPerSlot ? slot[1] + "-page-" + next : null;
}

export function eligibleCollection(
  organizationId: string,
  actorId: string,
  includeExpired = false,
): Prisma.MonitoringSourceWhereInput {
  return {
    organizationId,
    ownerId: actorId,
    state: "ACTIVE",
    AND: [
      sourceVisibility(actorId),
      {
        OR: [
          { provider: "TELEGRAM" },
          {
            provider: "INSTAGRAM",
            accessState: "AUTHORIZED",
            ...(includeExpired
              ? {}
              : { connection: { credentialExpiresAt: { gt: new Date() } } }),
          },
        ],
      },
    ],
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
  provider: Pick<TelegramBotAdapter, "refreshMetadata"> & {
    collectInstagram?: typeof collectInstagramPage;
    collectInstagramProfile?: typeof collectInstagramProfile;
  },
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
      key: true,
      trigger: true,
    },
  });
  if (!lease.length) return;
  const { organizationId, sourceId, actorId, attempts, key, trigger } =
    lease[0];
  const fence = () => ({
    id,
    status: "RUNNING",
    leaseToken,
    leaseUntil: { gt: new Date() },
  });
  const sourceScope = {
    id: sourceId,
    ...eligibleCollection(organizationId, actorId, true),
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
      collectionCursor: true,
      collectionHighWatermark: true,
      collectionPendingWatermark: true,
      connection: {
        select: {
          encryptedCredential: true,
          externalId: true,
          credentialExpiresAt: true,
        },
      },
    },
  });
  if (!source?.connection.encryptedCredential) return failed("ACCESS_REVOKED");
  if (source.provider !== "TELEGRAM" && source.provider !== "INSTAGRAM")
    return failed("UNSUPPORTED_CAPABILITY");
  const encrypted = source.connection.encryptedCredential;
  const unchangedSource = {
    ...sourceScope,
    externalSourceId: source.externalSourceId,
    accessState: source.accessState,
    accessCheckedAt: source.accessCheckedAt,
    collectionCursor: source.collectionCursor,
    connection: {
      ...readableConnection(organizationId, actorId),
      state: "CONNECTED",
      encryptedCredential: encrypted,
    },
  };
  const context = [
    "kavosh",
    "connection",
    organizationId,
    source.provider,
    source.connection.externalId,
  ].join(":");
  if (source.provider === "INSTAGRAM") {
    const instagramFence = {
      ...unchangedSource,
      collectionHighWatermark: source.collectionHighWatermark,
      collectionPendingWatermark: source.collectionPendingWatermark,
    };
    const expiresAt = source.connection.credentialExpiresAt;
    const accountId = source.connection.externalId;
    if (
      source.accessState !== "AUTHORIZED" ||
      source.externalSourceId !== accountId
    )
      return failed("ACCESS_REVOKED");
    if (!expiresAt || expiresAt <= new Date())
      return failed("CREDENTIAL_EXPIRED");
    const fetchProfile =
      provider.collectInstagramProfile ??
      (provider.collectInstagram ? undefined : collectInstagramProfile);
    let credential: string;
    try {
      credential = openSecret(encrypted, context).toString();
    } catch {
      return failed("CREDENTIAL_OR_CONFIGURATION");
    }
    const shouldFetchProfile = source.collectionCursor === null && fetchProfile;
    const profile = shouldFetchProfile
      ? await shouldFetchProfile(credential, accountId).catch(() => undefined)
      : undefined;
    const profileObservedAt = new Date();
    if (profile?.state === "DENIED") return failed("PROVIDER_ACCESS_DENIED");
    if (
      shouldFetchProfile &&
      !(await db.monitoringSource.count({
        where: {
          ...instagramFence,
          connection: {
            ...unchangedSource.connection,
            credentialExpiresAt: { gt: profileObservedAt },
          },
        },
      }))
    )
      return failed("ACCESS_OR_CHECKPOINT_CHANGED");
    let page: Awaited<ReturnType<typeof collectInstagramPage>>;
    try {
      page = await (provider.collectInstagram ?? collectInstagramPage)(
        credential,
        accountId,
        source.collectionCursor,
      );
    } catch (error) {
      const status =
        error instanceof HttpException ? error.getStatus() : undefined;
      if (status === 429) return failed("PROVIDER_RATE_LIMIT", true);
      if (status === 502) return failed("PROVIDER_UNAVAILABLE", true);
      if (status === 403) return failed("PROVIDER_ACCESS_DENIED");
      return failed(
        status === 400 ? "PROVIDER_REJECTED" : "CREDENTIAL_OR_CONFIGURATION",
      );
    }
    const checkpoint = planInstagramPage(
      page,
      source.collectionHighWatermark,
      source.collectionPendingWatermark,
    );
    if (page.nextCursor !== null && page.nextCursor === source.collectionCursor)
      return failed("PROVIDER_CURSOR_STALLED");
    const nextKey = page.nextCursor ? nextScheduledPageKey(trigger, key) : null;
    try {
      await db.$transaction(
        async (tx) => {
          const observedAt = new Date();
          const summary = {
            posts: page.posts.length,
            hasMore: page.nextCursor !== null,
            publicationWatermark: checkpoint.completed?.toISOString() ?? null,
          };
          const completion = await tx.collectionRun.updateMany({
            where: fence(),
            data: {
              status: "COMPLETED",
              finishedAt: observedAt,
              leaseToken: null,
              leaseUntil: null,
              failureCode: null,
              metadata: summary,
            },
          });
          if (!completion.count) return;
          const changed = await tx.monitoringSource.updateMany({
            where: {
              ...instagramFence,
              connection: {
                ...unchangedSource.connection,
                credentialExpiresAt: { gt: observedAt },
              },
            },
            data: {
              collectionCursor: page.nextCursor,
              collectionHighWatermark: checkpoint.completed,
              collectionPendingWatermark: checkpoint.pending,
              accessCheckedAt: observedAt,
            },
          });
          if (!changed.count) {
            await tx.collectionRun.update({
              where: { id },
              data: {
                status: "FAILED",
                failureCode: "ACCESS_OR_CHECKPOINT_CHANGED",
                metadata: Prisma.DbNull,
              },
            });
            return;
          }
          const writer = new ObservationWriter(db);
          for (const post of page.posts) {
            const observationKey = createHash("sha256")
              .update(JSON.stringify([post.text, post.engagement?.toString()]))
              .digest("hex");
            const observation = await writer.write(
              {
                organizationId,
                sourceId,
                actorId,
                verifiedRemoteId: accountId,
                observationKey,
                externalId: post.id,
                observedAt,
                publishedAt: post.publishedAt,
                originalUrl: post.originalUrl,
                text: post.text,
                mediaType: post.mediaType,
                engagement: post.engagement,
              },
              tx,
            );
            if (
              post.mediaType === "IMAGE" ||
              post.mediaType === "VIDEO" ||
              post.mediaType === "CAROUSEL_ALBUM"
            ) {
              await registerInstagramMedia(
                tx,
                organizationId,
                actorId,
                observation.observationId,
                post.id,
                post.mediaType,
              );
            }
          }
          let continuationQueued = false;
          if (
            nextKey &&
            (await tx.collectionSchedule.findFirst({
              where: { organizationId, sourceId, actorId, enabled: true },
              select: { sourceId: true },
            }))
          ) {
            const queued = await tx.collectionRun.createMany({
              data: {
                organizationId,
                sourceId,
                actorId,
                trigger: "SCHEDULED",
                key: nextKey,
                availableAt: new Date(observedAt.getTime() + 15_000),
              },
              skipDuplicates: true,
            });
            continuationQueued = queued.count > 0;
          }
          if (profile?.state === "AVAILABLE" || continuationQueued) {
            const photoId =
              profile?.state === "AVAILABLE"
                ? await registerInstagramProfilePhoto(
                    tx,
                    { organizationId, sourceId, actorId, accountId, runId: id },
                    profile.photo,
                  )
                : undefined;
            await tx.collectionRun.update({
              where: { id },
              data: {
                metadata: {
                  ...summary,
                  ...(continuationQueued ? { continuationQueued: true } : {}),
                  ...(profile?.state === "AVAILABLE"
                    ? {
                        title: profile.title,
                        description: profile.description,
                        followerCount: profile.followerCount,
                        profileObservedAt: profileObservedAt.toISOString(),
                        ...(photoId === undefined
                          ? {}
                          : { profileMediaId: photoId }),
                      }
                    : {}),
                },
              },
            });
          }
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          timeout: 15_000,
        },
      );
    } catch (error) {
      return failed(
        error instanceof HttpException
          ? "ACCESS_REVOKED"
          : "PERSISTENCE_CONFLICT",
        !(error instanceof HttpException),
      );
    }
    return;
  }
  let metadata: Awaited<ReturnType<TelegramBotAdapter["refreshMetadata"]>>;
  try {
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
      const { profilePhoto, ...metadataFields } = metadata;
      const completion = await tx.collectionRun.updateMany({
        where: fence(),
        data: {
          status: "COMPLETED",
          finishedAt,
          leaseToken: null,
          leaseUntil: null,
          failureCode: null,
          metadata: metadataFields,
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
        return;
      }
      const profileMediaId = await registerTelegramProfileMedia(
        tx,
        organizationId,
        sourceId,
        actorId,
        profilePhoto,
      );
      if (profileMediaId !== undefined) {
        await tx.collectionRun.update({
          where: { id },
          data: { metadata: { ...metadataFields, profileMediaId } },
        });
      }
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}
