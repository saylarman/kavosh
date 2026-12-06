import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import {
  FilesystemStorage,
  isStoredMediaType,
} from "../../../../packages/storage/filesystem";
import { fileProvenance } from "../files/policy";
import { Database } from "../identity/database";
import { authorizedSource } from "../intelligence/ranking";
import { openSecret } from "../security/secrets";
import {
  fetchInstagramMedia,
  fetchTelegramMedia,
  type ProviderMediaMime,
} from "./provider-media";
import {
  listInstagramCarousel,
  registerInstagramChildren,
  resolveInstagramMedia,
} from "./instagram-media";
import { collectInstagramProfile } from "./instagram-profile";
import type { TelegramBotAdapter } from "./providers";

const maximum = 5 * 1024 * 1024;
const organizationQuota = 100 * 1024 * 1024;
const maximumAttempts = 3;
const leaseDuration = 60_000;
const extensions = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "video/mp4": "mp4",
  "application/pdf": "pdf",
};

export function telegramMediaReference(
  value: unknown,
  mime: ProviderMediaMime,
) {
  if (!value || typeof value !== "object") return undefined;
  const { file_id, file_unique_id, file_size } = value as Record<
    string,
    unknown
  >;
  if (
    typeof file_id !== "string" ||
    !/^[A-Za-z0-9_-]{1,512}$/u.test(file_id) ||
    typeof file_unique_id !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/u.test(file_unique_id) ||
    (file_size !== undefined &&
      (typeof file_size !== "number" ||
        !Number.isSafeInteger(file_size) ||
        file_size < 1 ||
        file_size > maximum))
  )
    return undefined;
  return { reference: file_id, providerUniqueId: file_unique_id, mime };
}

export async function registerTelegramProfileMedia(
  tx: Prisma.TransactionClient,
  organizationId: string,
  sourceId: string,
  actorId: string,
  photo: unknown,
) {
  if (photo === null) return null;
  if (!photo || typeof photo !== "object") return undefined;
  const { big_file_id, big_file_unique_id } = photo as Record<string, unknown>;
  const media = telegramMediaReference(
    { file_id: big_file_id, file_unique_id: big_file_unique_id },
    "image/jpeg",
  );
  if (!media) return undefined;
  const result = await tx.telegramMediaCollection.upsert({
    where: {
      organizationId_sourceId_providerUniqueId: {
        organizationId,
        sourceId,
        providerUniqueId: media.providerUniqueId,
      },
    },
    create: { ...media, organizationId, sourceId, actorId },
    update: {},
    select: { id: true },
  });
  return result.id;
}

function available(now: Date) {
  return {
    OR: [{ state: "PENDING" }, { state: "RUNNING", leaseUntil: { lte: now } }],
  } satisfies Prisma.TelegramMediaCollectionWhereInput;
}

export async function dispatchProviderMedia(
  db: Database,
  emit: (id: string, generation: number) => Promise<unknown>,
) {
  const waiting = await db.telegramMediaCollection.findMany({
    where: available(new Date()),
    select: { id: true, attempts: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 20,
  });
  await Promise.all(waiting.map(({ id, attempts }) => emit(id, attempts)));
}

function activeSource(
  organizationId: string,
  actorId: string,
  observationId: string,
  providerName: "TELEGRAM" | "INSTAGRAM",
  reference: string,
  webhookSecretDigest: string | null,
) {
  const provenance = fileProvenance(organizationId, actorId);
  return {
    ...provenance,
    id: observationId,
    version: {
      content: {
        ...(providerName === "INSTAGRAM" ? { externalId: reference } : {}),
        source: {
          ...provenance.version.content.source,
          provider: providerName,
          ownerId: actorId,
          state: "ACTIVE",
          connection: {
            ...provenance.version.content.source.connection,
            ...(providerName === "TELEGRAM"
              ? { webhookSecretDigest }
              : { credentialExpiresAt: { gt: new Date() } }),
          },
        },
      },
    },
  } satisfies Prisma.ContentObservationWhereInput;
}

export async function runProviderMedia(
  db: Database,
  provider: Pick<TelegramBotAdapter, "resolveMedia" | "verifySource">,
  id: string,
  generation: number,
  download: typeof fetchTelegramMedia = fetchTelegramMedia,
  instagram: {
    resolve: typeof resolveInstagramMedia;
    download: typeof fetchInstagramMedia;
    list?: typeof listInstagramCarousel;
    profile?: typeof collectInstagramProfile;
  } = { resolve: resolveInstagramMedia, download: fetchInstagramMedia },
) {
  const leaseId = randomUUID();
  const now = new Date();
  if (generation >= maximumAttempts) {
    await db.telegramMediaCollection.updateMany({
      where: { id, attempts: generation, ...available(now) },
      data: {
        state: "FAILED",
        failure: "ATTEMPTS_EXHAUSTED",
        leaseId: null,
        leaseUntil: null,
      },
    });
    return;
  }
  const [job] = await db.telegramMediaCollection.updateManyAndReturn({
    where: { id, attempts: generation, ...available(now) },
    data: {
      state: "RUNNING",
      attempts: { increment: 1 },
      leaseId,
      leaseUntil: new Date(now.getTime() + leaseDuration),
    },
  });
  if (!job) return;
  const {
    organizationId,
    actorId,
    observationId,
    sourceId,
    webhookSecretDigest,
    mime,
  } = job;
  const providerName = job.provider === "INSTAGRAM" ? "INSTAGRAM" : "TELEGRAM";
  const current = async (tx: Prisma.TransactionClient) => {
    const select = {
      identifier: true,
      externalSourceId: true,
      connection: { select: { externalId: true, encryptedCredential: true } },
    } as const;
    if (sourceId) {
      const source = authorizedSource(organizationId, actorId);
      return tx.monitoringSource.findFirst({
        where: {
          ...source,
          id: sourceId,
          state: "ACTIVE",
          ownerId: actorId,
          provider: providerName,
          ...(providerName === "INSTAGRAM"
            ? {
                externalSourceId: job.reference,
                connection: {
                  ...source.connection,
                  credentialExpiresAt: { gt: new Date() },
                },
              }
            : {}),
        },
        select,
      });
    }
    if (!observationId || (providerName === "TELEGRAM" && !webhookSecretDigest))
      return null;
    const observation = await tx.contentObservation.findFirst({
      where: activeSource(
        organizationId,
        actorId,
        observationId,
        providerName,
        job.parentReference ?? job.reference,
        webhookSecretDigest,
      ),
      select: {
        version: {
          select: {
            content: {
              select: {
                source: {
                  select,
                },
              },
            },
          },
        },
      },
    });
    return observation?.version.content.source;
  };
  const owned = {
    id,
    leaseId,
    state: "RUNNING",
    leaseUntil: { gt: new Date() },
  };
  let failure = "ACCESS_CHANGED";
  let storage: FilesystemStorage | undefined;
  let storageKey: string | undefined;
  try {
    const source = await current(db);
    const connection = source?.connection;
    if (!source?.externalSourceId || !connection?.encryptedCredential)
      throw new Error();
    const credential = openSecret(
      connection.encryptedCredential,
      [
        "kavosh",
        "connection",
        organizationId,
        providerName,
        connection.externalId,
      ].join(":"),
    ).toString();
    const sameCredentials = async () =>
      (await current(db))?.connection.encryptedCredential ===
      connection.encryptedCredential;
    const verifyTelegram = async () =>
      (await provider.verifySource(
        credential,
        source.identifier,
        connection.externalId,
      )) === source.externalSourceId;
    if (
      providerName === "TELEGRAM"
        ? !(await verifyTelegram())
        : connection.externalId !== source.externalSourceId
    )
      throw new Error();
    if (!(await sameCredentials())) throw new Error();
    const listCarousel = (parentReference: string) =>
      (instagram.list ?? listInstagramCarousel)(
        credential,
        connection.externalId,
        parentReference,
      );
    if (
      providerName === "INSTAGRAM" &&
      job.kind === "CAROUSEL" &&
      observationId
    ) {
      failure = "PROVIDER_MEDIA_UNAVAILABLE";
      const carousel = await listCarousel(job.reference);
      if (carousel.state === "DENIED") {
        failure = "ACCESS_CHANGED";
        throw new Error();
      }
      await db.$transaction(
        async (tx) => {
          const live = await current(tx);
          if (
            live?.connection.encryptedCredential !==
              connection.encryptedCredential ||
            live?.externalSourceId !== source.externalSourceId
          ) {
            failure = "ACCESS_CHANGED";
            throw new Error();
          }
          const settled = await tx.telegramMediaCollection.updateMany({
            where: { ...owned, leaseUntil: { gt: new Date() } },
            data: {
              state: "READY",
              failure: carousel.incomplete
                ? "PROVIDER_CHILDREN_INCOMPLETE"
                : null,
              leaseId: null,
              leaseUntil: null,
            },
          });
          if (settled.count !== 1) throw new Error();
          await registerInstagramChildren(
            tx,
            organizationId,
            actorId,
            observationId,
            job.reference,
            carousel.children,
          );
          await tx.auditEvent.create({
            data: {
              organizationId,
              actorId,
              objectType: "telegramMediaCollection",
              objectId: id,
              action: "files.provider_album_enumerated",
              correlationId: leaseId,
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      return;
    }
    const root = process.env.KAVOSH_STORAGE_ROOT;
    const maxBytes = Math.min(
      maximum,
      Number(process.env.KAVOSH_STORAGE_MAX_BYTES ?? maximum),
    );
    failure = "STORAGE_REJECTED";
    if (
      !root ||
      !Number.isSafeInteger(maxBytes) ||
      maxBytes < 1 ||
      !mime ||
      !isStoredMediaType(mime)
    )
      throw new Error();

    failure = "PROVIDER_MEDIA_UNAVAILABLE";
    const instagramMime = mime === "video/mp4" ? "video/mp4" : "image/jpeg";
    const resolveInstagram = () =>
      instagram.resolve(
        credential,
        connection.externalId,
        job.reference,
        instagramMime,
      );
    const resolveProfilePhoto = async () => {
      const profile = await (instagram.profile ?? collectInstagramProfile)(
        credential,
        connection.externalId,
      );
      if (
        profile.state !== "AVAILABLE" ||
        !profile.photo ||
        profile.photo.fingerprint !== job.profileFingerprint
      )
        return null;
      return profile.photo;
    };
    const belongsToCarousel = async () => {
      if (!job.parentReference) return true;
      const album = await listCarousel(job.parentReference);
      return (
        album.state === "AVAILABLE" &&
        album.children.some(
          ({ id, mediaType }) =>
            id === job.reference &&
            mediaType === (instagramMime === "video/mp4" ? "VIDEO" : "IMAGE"),
        )
      );
    };
    const beforeDownload = async () => {
      failure = "ACCESS_CHANGED";
      if (!(await sameCredentials())) throw new Error();
      failure = "PROVIDER_MEDIA_UNAVAILABLE";
    };
    let content: Buffer;
    if (job.kind === "PROFILE") {
      const photo = await resolveProfilePhoto();
      if (!photo) {
        failure = "PROVIDER_REFERENCE_UNAVAILABLE";
        throw new Error();
      }
      await beforeDownload();
      content = await instagram.download(photo.url, maxBytes, "image/jpeg");
    } else if (providerName === "INSTAGRAM") {
      failure = "ACCESS_CHANGED";
      if (!(await belongsToCarousel()) || !(await sameCredentials()))
        throw new Error();
      failure = "PROVIDER_MEDIA_UNAVAILABLE";
      const reference = await resolveInstagram();
      if (reference.state === "DENIED") failure = "ACCESS_CHANGED";
      if (reference.state === "UNAVAILABLE")
        failure = "PROVIDER_REFERENCE_UNAVAILABLE";
      if (reference.state !== "AVAILABLE") throw new Error();
      await beforeDownload();
      content = await instagram.download(
        reference.mediaUrl,
        maxBytes,
        instagramMime,
      );
    } else {
      const reference = await provider.resolveMedia(credential, job.reference);
      if (
        typeof reference?.file_path !== "string" ||
        (reference.file_size !== undefined &&
          (typeof reference.file_size !== "number" ||
            !Number.isSafeInteger(reference.file_size) ||
            reference.file_size < 1 ||
            reference.file_size > maxBytes))
      )
        throw new Error();
      await beforeDownload();
      content = await download(credential, reference.file_path, mime, maxBytes);
      if (
        reference.file_size !== undefined &&
        reference.file_size !== content.length
      )
        throw new Error();
    }

    const capturedAt = job.kind === "PROFILE" ? new Date() : null;
    failure = "ACCESS_CHANGED";
    if (
      !(await sameCredentials()) ||
      (providerName === "TELEGRAM"
        ? !(await verifyTelegram())
        : job.kind === "PROFILE"
          ? !(await resolveProfilePhoto())
          : !(await belongsToCarousel()) ||
            (await resolveInstagram()).state !== "AVAILABLE")
    )
      throw new Error();
    failure = "STORAGE_REJECTED";
    storage = await FilesystemStorage.create(root, maxBytes);
    const stored = await storage.put(organizationId, mime, content);
    storageKey = stored.key;
    const persisted = await db.$transaction(
      async (tx) => {
        const live = await current(tx);
        if (
          live?.connection.encryptedCredential !==
            connection.encryptedCredential ||
          live?.externalSourceId !== source.externalSourceId
        ) {
          failure = "ACCESS_CHANGED";
          throw new Error();
        }
        if (job.kind === "PROFILE" && sourceId) {
          const prior = await tx.telegramMediaCollection.findFirst({
            where: {
              organizationId,
              sourceId,
              provider: "INSTAGRAM",
              kind: "PROFILE",
              state: "READY",
              file: { checksum: stored.checksum, detachedAt: null },
            },
            select: { id: true },
            orderBy: [{ capturedAt: "desc" }, { id: "desc" }],
          });
          if (prior) {
            const snapshot = await tx.collectionRun.findFirst({
              where: {
                id: job.providerUniqueId,
                organizationId,
                sourceId,
                status: "COMPLETED",
                metadata: { path: ["profileMediaId"], equals: job.id },
              },
              select: { id: true, metadata: true },
            });
            if (
              !snapshot?.metadata ||
              typeof snapshot.metadata !== "object" ||
              Array.isArray(snapshot.metadata)
            )
              throw new Error();
            await tx.collectionRun.update({
              where: { id: snapshot.id },
              data: {
                metadata: { ...snapshot.metadata, profileMediaId: prior.id },
              },
            });
            const settled = await tx.telegramMediaCollection.updateMany({
              where: { ...owned, leaseUntil: { gt: new Date() } },
              data: {
                state: "READY",
                failure: null,
                capturedAt,
                leaseId: null,
                leaseUntil: null,
              },
            });
            if (settled.count !== 1) throw new Error();
            return false;
          }
        }
        const quota = await tx.protectedFile.aggregate({
          where: { organizationId, caseId: null },
          _sum: { bytes: true },
        });
        if ((quota._sum.bytes ?? 0) + stored.bytes > organizationQuota)
          throw new Error();
        const file = await tx.protectedFile.create({
          data: {
            organizationId,
            observationId,
            sourceId,
            creatorId: actorId,
            filename:
              (sourceId
                ? providerName.toLowerCase() + "-profile."
                : providerName.toLowerCase() + "-media.") + extensions[mime],
            storageKey: stored.key,
            checksum: stored.checksum,
            bytes: stored.bytes,
            mime,
          },
        });
        const result = await tx.telegramMediaCollection.updateMany({
          where: { ...owned, leaseUntil: { gt: new Date() } },
          data: {
            state: "READY",
            fileId: file.id,
            capturedAt,
            leaseId: null,
            leaseUntil: null,
          },
        });
        if (result.count !== 1) throw new Error();
        await tx.auditEvent.create({
          data: {
            organizationId,
            actorId,
            action: "files.provider_media_collected",
            objectType: "protectedFile",
            objectId: file.id,
            correlationId: id,
          },
        });
        return true;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    if (!persisted)
      await storage.delete(organizationId, storageKey).catch(() => undefined);
  } catch {
    if (storage && storageKey) {
      const tracked = await db.protectedFile.findUnique({
        where: { storageKey },
        select: { id: true },
      });
      if (!tracked)
        await storage.delete(organizationId, storageKey).catch(() => undefined);
      else return;
    }
    await db.$transaction(async (tx) => {
      const changed = await tx.telegramMediaCollection.updateMany({
        where: { ...owned, leaseUntil: { gt: new Date() } },
        data: {
          state:
            generation + 1 >= maximumAttempts ||
            failure === "ACCESS_CHANGED" ||
            failure === "PROVIDER_REFERENCE_UNAVAILABLE"
              ? "FAILED"
              : "PENDING",
          failure,
          leaseId: null,
          leaseUntil: null,
        },
      });
      if (changed.count === 1) {
        await tx.auditEvent.create({
          data: {
            organizationId,
            actorId,
            objectType: "telegramMediaCollection",
            objectId: id,
            correlationId: leaseId,
            action: "files.provider_media_failure." + failure.toLowerCase(),
          },
        });
      }
    });
  }
}

export {
  dispatchProviderMedia as dispatchTelegramMedia,
  runProviderMedia as runTelegramMedia,
};
