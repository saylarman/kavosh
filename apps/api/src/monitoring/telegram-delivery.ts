import {
  Body,
  Controller,
  ForbiddenException,
  Header,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  ServiceUnavailableException,
} from "@nestjs/common";
import { timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { digestToken, issueToken } from "../identity/credentials";
import { openSecret } from "../security/secrets";
import { ObservationWriter } from "./observation-writer";
import { telegramMediaReference } from "./telegram-media";
import { Prisma } from "@prisma/client";
import { TelegramBotAdapter, deliveryOrigin } from "./providers";
import { readableConnection, sourceVisibility } from "./registry";

type PostData = {
  message_id?: unknown;
  date?: unknown;
  text?: unknown;
  caption?: unknown;
  photo?: unknown;
  video?: unknown;
  document?: unknown;
  chat?: { id?: unknown; type?: unknown };
};
type Update = {
  update_id?: unknown;
  channel_post?: PostData;
  edited_channel_post?: PostData;
};
function positiveId(input: unknown): input is number {
  return typeof input === "number" && Number.isSafeInteger(input) && input > 0;
}

@Controller()
export class TelegramDeliveryController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
    @Inject(TelegramBotAdapter) private readonly telegram: TelegramBotAdapter,
    @Inject(ObservationWriter) private readonly writer: ObservationWriter,
  ) {}

  @Post("organizations/:organizationId/connections/:connectionId/delivery")
  @Header("Cache-Control", "no-store")
  async rotate(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("connectionId", ParseUUIDPipe) connectionId: string,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const secret = issueToken();
    const origin = deliveryOrigin();
    if (!origin)
      throw new ServiceUnavailableException(
        "Telegram webhook ingress is not configured",
      );
    const receiverPath = "/api/v1/webhooks/telegram/" + connectionId;
    await this.db.$transaction(
      async (tx) => {
        const updated = await tx.socialConnection.updateManyAndReturn({
          where: {
            ...readableConnection(organizationId, userId),
            id: connectionId,
            ownerId: userId,
            state: "CONNECTED",
            provider: "TELEGRAM",
          },
          data: { webhookSecretDigest: secret.digest },
          select: { externalId: true, encryptedCredential: true },
        });
        if (updated.length !== 1 || !updated[0].encryptedCredential)
          throw new ForbiddenException();
        const context = [
          "kavosh",
          "connection",
          organizationId,
          "TELEGRAM",
          updated[0].externalId,
        ].join(":");
        await this.telegram.configureDelivery(
          openSecret(updated[0].encryptedCredential, context).toString(),
          origin + receiverPath,
          secret.value,
        );
        await tx.auditEvent.create({
          data: {
            organizationId,
            actorId: userId,
            action: "connection.delivery_secret_rotated",
            objectType: "connection",
            objectId: connectionId,
            correlationId: String(request.res?.getHeader("x-correlation-id")),
          },
        });
      },
      { timeout: 12000 },
    );
    return { configured: true };
  }

  @Post("webhooks/telegram/:connectionId")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async receive(
    @Param("connectionId", ParseUUIDPipe) connectionId: string,
    @Req() request: Request,
    @Body() update: Update,
  ) {
    const header = request.get("x-telegram-bot-api-secret-token");
    if (!header || !/^[A-Za-z0-9_-]{43}$/u.test(header))
      throw new ForbiddenException();
    const connection = await this.db.socialConnection.findUnique({
      where: { id: connectionId },
      select: {
        webhookSecretDigest: true,
        organizationId: true,
        ownerId: true,
        provider: true,
        state: true,
        externalId: true,
        encryptedCredential: true,
      },
    });
    if (
      connection?.provider !== "TELEGRAM" ||
      connection.state !== "CONNECTED" ||
      !connection.encryptedCredential ||
      !connection.webhookSecretDigest ||
      !/^[a-f0-9]{64}$/u.test(connection.webhookSecretDigest) ||
      !timingSafeEqual(
        Buffer.from(connection.webhookSecretDigest, "hex"),
        Buffer.from(digestToken(header), "hex"),
      )
    )
      throw new ForbiddenException();

    const post = update?.channel_post ?? update?.edited_channel_post;
    const text = post?.text ?? post?.caption ?? "";
    const documentMime =
      post?.document &&
      typeof post.document === "object" &&
      "mime_type" in post.document
        ? post.document.mime_type
        : undefined;
    const media = Array.isArray(post?.photo)
      ? post.photo
          .slice(0, 20)
          .reverse()
          .map((photo) => telegramMediaReference(photo, "image/jpeg"))
          .find(Boolean)
      : (telegramMediaReference(post?.video, "video/mp4") ??
        (documentMime === "application/pdf" ||
        documentMime === "image/png" ||
        documentMime === "image/jpeg"
          ? telegramMediaReference(post?.document, documentMime)
          : undefined));
    if (
      !positiveId(update?.update_id) ||
      !positiveId(post?.message_id) ||
      !positiveId(post.date) ||
      post.chat?.type !== "channel" ||
      typeof post.chat.id !== "number" ||
      !Number.isSafeInteger(post.chat.id) ||
      post.chat.id >= 0 ||
      typeof text !== "string" ||
      (!text.trim() && !media) ||
      text.length > 20000 ||
      text.includes("\u0000")
    )
      return { accepted: false };

    const { organizationId, ownerId } = connection;
    const webhookSecretDigest = connection.webhookSecretDigest;
    const remoteId = String(post.chat.id);
    const sourceFilter = {
      ...sourceVisibility(ownerId),
      organizationId,
      connectionId,
      ownerId,
      externalSourceId: remoteId,
      state: "ACTIVE",
      connection: {
        ...readableConnection(organizationId, ownerId),
        state: "CONNECTED",
        webhookSecretDigest: connection.webhookSecretDigest,
      },
    };
    const sources = await this.db.monitoringSource.findMany({
      where: sourceFilter,
      select: { id: true, identifier: true, canonicalUrl: true },
      take: 2,
    });
    if (sources.length !== 1) return { accepted: false };
    const [source] = sources;
    const externalId = String(post.message_id);
    const observationKey = "telegram-" + update.update_id;
    const existing = await this.db.contentObservation.findFirst({
      where: {
        organizationId,
        observationKey,
        version: { content: { sourceId: source.id, externalId } },
      },
      select: { id: true },
    });
    if (existing) return { accepted: true };
    const context = [
      "kavosh",
      "connection",
      organizationId,
      "TELEGRAM",
      connection.externalId,
    ].join(":");
    const remote = await this.telegram.verifySource(
      openSecret(connection.encryptedCredential, context).toString(),
      source.identifier,
      connection.externalId,
    );
    const refreshed = await this.db.monitoringSource.updateMany({
      where: { id: source.id, ...sourceFilter },
      data: {
        accessState: remote === remoteId ? "AUTHORIZED" : "ACCESS_DENIED",
        accessCheckedAt: new Date(),
      },
    });
    if (refreshed.count !== 1 || remote !== remoteId)
      return { accepted: false };
    const observedAt = new Date();
    const publishedAt = new Date(post.date * 1000);
    if (!Number.isFinite(publishedAt.getTime()) || publishedAt > observedAt)
      return { accepted: false };
    await this.db.$transaction(
      async (tx) => {
        const observation = await this.writer.write(
          {
            organizationId,
            sourceId: source.id,
            actorId: ownerId,
            verifiedRemoteId: remoteId,
            webhookSecretDigest,
            externalId,
            observationKey,
            observedAt,
            publishedAt,
            originalUrl: source.canonicalUrl + "/" + externalId,
            mediaType:
              media?.mime === "video/mp4"
                ? "VIDEO"
                : media?.mime.startsWith("image/")
                  ? "IMAGE"
                  : undefined,
            text,
          },
          tx,
        );
        if (media && observation.created) {
          await tx.telegramMediaCollection.create({
            data: {
              ...media,
              organizationId,
              actorId: ownerId,
              observationId: observation.observationId,
              webhookSecretDigest,
            },
          });
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return { accepted: true };
  }
}
