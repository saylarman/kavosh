import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Database } from "../identity/database";
import { digestToken } from "../identity/credentials";
import { normalizeContent } from "../matching/rules";
import { readableConnection, sourceVisibility } from "./registry";

type Observation = {
  organizationId: string;
  sourceId: string;
  actorId: string;
  verifiedRemoteId: string;
  webhookSecretDigest?: string;
  externalId: string;
  observationKey: string;
  observedAt: Date;
  publishedAt?: Date;
  originalUrl?: string;
  mediaType?: "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM";
  text: string;
  views?: bigint;
  engagement?: bigint;
};

@Injectable()
export class ObservationWriter {
  constructor(@Inject(Database) private readonly db: Database) {}

  async write(input: Observation, transaction?: Prisma.TransactionClient) {
    if (
      !/^[a-zA-Z0-9_-]{1,128}$/u.test(input.externalId) ||
      !/^[a-zA-Z0-9_-]{1,128}$/u.test(input.observationKey) ||
      input.text.length > 100000 ||
      input.text.includes("\u0000") ||
      !Number.isFinite(input.observedAt.getTime()) ||
      input.observedAt.getTime() > Date.now() + 60000 ||
      (input.publishedAt &&
        (!Number.isFinite(input.publishedAt.getTime()) ||
          input.publishedAt > input.observedAt)) ||
      (input.views !== undefined &&
        (input.views < 0n || input.views > 9223372036854775807n)) ||
      (input.engagement !== undefined &&
        (input.engagement < 0n || input.engagement > 9223372036854775807n))
    ) {
      throw new BadRequestException("Invalid provider observation");
    }
    const { organizationId, sourceId } = input;
    const persist = async (tx: Prisma.TransactionClient) => {
      const source = await tx.monitoringSource.findFirst({
        where: {
          id: sourceId,
          ...sourceVisibility(input.actorId),
          organizationId,
          ownerId: input.actorId,
          state: "ACTIVE",
          accessState: "AUTHORIZED",
          externalSourceId: input.verifiedRemoteId,
          accessCheckedAt: { gte: new Date(Date.now() - 15 * 60000) },
          connection: {
            ...readableConnection(organizationId, input.actorId),
            state: "CONNECTED",
            webhookSecretDigest: input.webhookSecretDigest,
          },
        },
        select: { provider: true, canonicalUrl: true },
      });
      if (!source)
        throw new ForbiddenException(
          "The source is no longer eligible for ingestion",
        );
      if (
        input.originalUrl &&
        !(source.provider === "TELEGRAM"
          ? /^\d+$/u.test(input.externalId) &&
            input.originalUrl === source.canonicalUrl + "/" + input.externalId
          : /^https:\/\/www\.instagram\.com\/(?:p|reel|tv)\/[A-Za-z0-9_-]{1,128}\/$/u.test(
              input.originalUrl,
            ))
      ) {
        throw new BadRequestException("Invalid provider observation URL");
      }
      const digest = digestToken(input.text);
      const content = await tx.collectedContent.upsert({
        where: {
          organizationId_sourceId_externalId: {
            organizationId,
            sourceId,
            externalId: input.externalId,
          },
        },
        create: {
          organizationId,
          sourceId,
          externalId: input.externalId,
          originalUrl: input.originalUrl,
          mediaType: input.mediaType,
          publishedAt: input.publishedAt,
          firstObservedAt: input.observedAt,
        },
        update: {},
        select: { id: true },
      });
      const contentId = content.id;
      const key = {
        organizationId,
        contentId,
        observationKey: input.observationKey,
      };
      const previous = await tx.contentObservation.findUnique({
        where: { organizationId_contentId_observationKey: key },
        select: {
          id: true,
          views: true,
          engagement: true,
          observedAt: true,
          version: { select: { digest: true } },
        },
      });
      if (previous) {
        if (
          previous.version.digest !== digest ||
          previous.views !== (input.views ?? null) ||
          previous.engagement !== (input.engagement ?? null)
        ) {
          throw new ConflictException(
            "The provider observation key has different data",
          );
        }
        return { contentId, observationId: previous.id, created: false };
      }
      const version = await tx.contentVersion.upsert({
        where: {
          organizationId_contentId_digest: {
            organizationId,
            contentId,
            digest,
          },
        },
        create: {
          organizationId,
          contentId,
          digest,
          text: input.text,
          normalizedText: normalizeContent(input.text),
        },
        update: {},
        select: { id: true },
      });
      const observation = await tx.contentObservation.create({
        data: {
          ...key,
          versionId: version.id,
          observedAt: input.observedAt,
          views: input.views,
          engagement: input.engagement,
        },
        select: { id: true },
      });
      await tx.monitoringOutbox.create({
        data: { organizationId, observationId: observation.id },
      });
      return { contentId, observationId: observation.id, created: true };
    };
    return transaction
      ? persist(transaction)
      : this.db.$transaction(persist, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
  }
}
