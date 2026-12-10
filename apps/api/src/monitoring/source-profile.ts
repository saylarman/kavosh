import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { authorizedSource } from "../intelligence/ranking";
import { caseScope } from "../review/cases";
import { providerCapabilities } from "./provider-capabilities";
import { sourceProfileFileScope } from "../files/policy";

const imagePageSize = 12;
const metadataPageSize = 30;

function mediaId(value: Prisma.JsonValue) {
  if (!value || Array.isArray(value) || typeof value !== "object")
    return undefined;
  const id = value.profileMediaId;
  return id === null ||
    (typeof id === "string" &&
      /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(id))
    ? id
    : undefined;
}

function observationTime(value: Prisma.JsonValue, fallback: Date) {
  if (
    !value ||
    Array.isArray(value) ||
    typeof value !== "object" ||
    typeof value.profileObservedAt !== "string"
  )
    return fallback;
  const date = new Date(value.profileObservedAt);
  return Number.isFinite(date.getTime()) ? date : fallback;
}

function snapshot(value: Prisma.JsonValue) {
  if (
    !value ||
    Array.isArray(value) ||
    typeof value !== "object" ||
    typeof value.title !== "string"
  )
    return null;
  return {
    title: value.title,
    description:
      typeof value.description === "string" ? value.description : null,
    memberCount:
      typeof value.memberCount === "number" &&
      Number.isSafeInteger(value.memberCount) &&
      value.memberCount >= 0
        ? value.memberCount
        : null,
    ...(Object.hasOwn(value, "followerCount")
      ? {
          followerCount:
            typeof value.followerCount === "number" &&
            Number.isSafeInteger(value.followerCount) &&
            value.followerCount >= 0
              ? value.followerCount
              : null,
        }
      : {}),
  };
}

async function metadataPage(
  tx: Prisma.TransactionClient,
  organizationId: string,
  source: Prisma.MonitoringSourceWhereInput,
  after?: string,
) {
  const scope = {
    organizationId,
    source,
    status: "COMPLETED",
    finishedAt: { not: null },
    metadata: { path: ["title"], string_contains: "" },
  } satisfies Prisma.CollectionRunWhereInput;
  const marker = after
    ? await tx.collectionRun.findFirst({
        where: { ...scope, id: after },
        select: { id: true, finishedAt: true },
      })
    : null;
  if (after && !marker?.finishedAt) throw new NotFoundException();
  const page = await tx.collectionRun.findMany({
    where: {
      ...scope,
      ...(marker?.finishedAt && {
        OR: [
          { finishedAt: { lt: marker.finishedAt } },
          { finishedAt: marker.finishedAt, id: { lt: marker.id } },
        ],
      }),
    },
    select: { id: true, finishedAt: true, metadata: true },
    orderBy: [{ finishedAt: "desc" }, { id: "desc" }],
    take: metadataPageSize + 1,
  });
  return {
    items: page
      .slice(0, metadataPageSize)
      .flatMap(({ id, finishedAt, metadata }) => {
        const fields = snapshot(metadata);
        return fields && finishedAt
          ? [
              {
                id,
                observedAt: observationTime(metadata, finishedAt),
                ...fields,
              },
            ]
          : [];
      }),
    next: page.length > metadataPageSize ? page[metadataPageSize - 1].id : null,
  };
}

@Controller("organizations/:organizationId/sources/:sourceId/profile")
export class SourceProfileController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async profile(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const source = {
      ...authorizedSource(organizationId, userId),
      id: sourceId,
    };
    return this.db.$transaction(
      async (tx) => {
        const current = await tx.monitoringSource.findFirst({
          where: source,
          select: { provider: true },
        });
        if (!current) throw new ForbiddenException();
        const [latest, history, cases] = await Promise.all([
          tx.collectionRun.findFirst({
            where: {
              organizationId,
              source,
              status: "COMPLETED",
              finishedAt: { not: null },
              metadata: { path: ["title"], string_contains: "" },
            },
            select: { id: true, finishedAt: true, metadata: true },
            orderBy: [{ finishedAt: "desc" }, { id: "desc" }],
          }),
          metadataPage(tx, organizationId, source),
          tx.reviewCase.findMany({
            where: {
              AND: [
                caseScope(organizationId, userId, true),
                { observation: { version: { content: { source } } } },
              ],
            },
            select: { id: true, title: true, status: true },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 20,
          }),
        ]);
        const latestMedia = latest ? mediaId(latest.metadata) : undefined;
        const image =
          typeof latestMedia === "string"
            ? await tx.telegramMediaCollection.findFirst({
                where: { id: latestMedia, organizationId, sourceId, source },
                select: {
                  state: true,
                  capturedAt: true,
                  file: {
                    select: {
                      id: true,
                      filename: true,
                      mime: true,
                      detachedAt: true,
                      quarantinedAt: true,
                    },
                  },
                },
              })
            : null;
        return {
          provider: current.provider,
          capabilities: providerCapabilities(current.provider),
          currentImage:
            image && latest?.finishedAt
              ? {
                  state: image.file?.quarantinedAt ? "FAILED" : image.state,
                  file:
                    image.state === "READY" &&
                    image.file &&
                    !image.file.detachedAt &&
                    !image.file.quarantinedAt
                      ? {
                          id: image.file.id,
                          filename: image.file.filename,
                          mime: image.file.mime,
                          observedAt: image.capturedAt ?? latest.finishedAt,
                        }
                      : null,
                }
              : null,
          metadataHistory: history.items,
          metadataNext: history.next,
          relatedCases: cases,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Get("metadata")
  @Header("Cache-Control", "no-store")
  async history(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Query("after", new ParseUUIDPipe({ optional: true }))
    after: string | undefined,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const source = {
      ...authorizedSource(organizationId, userId),
      id: sourceId,
    };
    return this.db.$transaction(
      async (tx) => {
        if (
          !(await tx.monitoringSource.findFirst({
            where: source,
            select: { id: true },
          }))
        )
          throw new ForbiddenException();
        return metadataPage(tx, organizationId, source, after);
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Get("images")
  @Header("Cache-Control", "no-store")
  async images(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Query("after", new ParseUUIDPipe({ optional: true }))
    after: string | undefined,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const scope = sourceProfileFileScope(organizationId, userId, sourceId);
    return this.db.$transaction(
      async (tx) => {
        if (
          !(await tx.monitoringSource.findFirst({
            where: {
              ...authorizedSource(organizationId, userId),
              id: sourceId,
            },
            select: { id: true },
          }))
        )
          throw new ForbiddenException();
        const mediaScope = {
          organizationId,
          sourceId,
          state: "READY",
          file: scope,
        };
        const marker = after
          ? await tx.telegramMediaCollection.findFirst({
              where: { ...mediaScope, fileId: after },
              select: { id: true, createdAt: true },
            })
          : null;
        if (after && !marker) throw new NotFoundException();
        const page = await tx.telegramMediaCollection.findMany({
          where: {
            ...mediaScope,
            ...(marker
              ? {
                  OR: [
                    { createdAt: { lt: marker.createdAt } },
                    { createdAt: marker.createdAt, id: { lt: marker.id } },
                  ],
                }
              : {}),
          },
          select: {
            createdAt: true,
            capturedAt: true,
            file: {
              select: {
                id: true,
                filename: true,
                mime: true,
                bytes: true,
                checksum: true,
              },
            },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: imagePageSize + 1,
        });
        return {
          items: page
            .slice(0, imagePageSize)
            .flatMap(({ file, createdAt, capturedAt }) =>
              file ? [{ ...file, observedAt: capturedAt ?? createdAt }] : [],
            ),
          next:
            page.length > imagePageSize
              ? (page[imagePageSize - 1].file?.id ?? null)
              : null,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
}
