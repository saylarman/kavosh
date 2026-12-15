import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import { Prisma } from "@prisma/client";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { caseScope } from "../review/cases";
import { readableConnection } from "../monitoring/registry";
import { visibleWorkloadNoticeIds } from "./workload-notice-access";
import {
  NotificationPreferencesInput,
  readNotificationPreferences,
  saveNotificationPreferences,
} from "./preferences";

async function inbox(
  tx: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
  reportFilter?: Prisma.NotificationWhereInput,
): Promise<Prisma.NotificationWhereInput> {
  return {
    organizationId,
    recipientId: userId,
    archivedAt: null,
    OR: [
      {
        id: {
          in: await visibleWorkloadNoticeIds(
            tx,
            organizationId,
            userId,
            reportFilter,
          ),
        },
      },
      { reviewCase: caseScope(organizationId, userId, true) },
      {
        kind: "INSTAGRAM_CREDENTIAL_EXPIRY",
        connection: {
          ...readableConnection(organizationId, userId),
          ownerId: userId,
          provider: "INSTAGRAM",
          state: "CONNECTED",
        },
      },
    ],
  };
}

@Controller("organizations/:organizationId/notifications")
export class NotificationController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get("preferences")
  @Header("Cache-Control", "no-store")
  async preferences(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return readNotificationPreferences(this.db, organizationId, userId);
  }

  @Patch("preferences")
  @Header("Cache-Control", "no-store")
  async updatePreferences(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: NotificationPreferencesInput,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return saveNotificationPreferences(
      this.db,
      organizationId,
      userId,
      input,
      String(request.res?.getHeader("x-correlation-id")),
    );
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Query("after", new ParseUUIDPipe({ optional: true }))
    after: string | undefined,
    @Query("filter") filter: unknown,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    if (filter !== undefined && filter !== "unread" && filter !== "all")
      throw new BadRequestException();
    return this.db.$transaction(
      async (tx) => {
        const where = await inbox(
          tx,
          organizationId,
          userId,
          filter === "unread" ? { readAt: null } : undefined,
        );
        const filtered =
          filter === "unread" ? { ...where, readAt: null } : where;
        const cursor = after
          ? await tx.notification.findFirst({
              where: { ...filtered, id: after },
              select: { id: true, createdAt: true },
            })
          : null;
        if (after && !cursor) throw new NotFoundException();
        const items = await tx.notification.findMany({
          where: cursor
            ? {
                ...filtered,
                AND: [
                  {
                    OR: [
                      { createdAt: { lt: cursor.createdAt } },
                      { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                    ],
                  },
                ],
              }
            : filtered,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 51,
          select: {
            id: true,
            caseId: true,
            connectionId: true,
            workloadExecutionId: true,
            kind: true,
            readAt: true,
            createdAt: true,
          },
        });
        const unread = await tx.notification.count({
          where: { ...where, readAt: null },
        });
        return items.length > 50
          ? { items: items.slice(0, 50), unread, next: items[49].id }
          : { items, unread };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 15_000,
      },
    );
  }

  @Get("unread-count")
  @Header("Cache-Control", "no-store")
  async unreadCount(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        const where = await inbox(tx, organizationId, userId, { readAt: null });
        const unread = await tx.notification.count({
          where: { ...where, readAt: null },
        });
        return { unread };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 15_000,
      },
    );
  }

  @Post("read-all")
  async readAll(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        const where = await inbox(tx, organizationId, userId, { readAt: null });
        return tx.notification.updateMany({
          where: { ...where, readAt: null },
          data: { readAt: new Date() },
        });
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 15_000,
      },
    );
  }

  @Post(":id/:action")
  async update(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("action") action: string,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    if (action !== "read" && action !== "archive")
      throw new NotFoundException();
    return this.db.$transaction(
      async (tx) => {
        const where = {
          ...(await inbox(tx, organizationId, userId, { id })),
          id,
        };
        const changed = await tx.notification.updateMany({
          where: action === "read" ? { ...where, readAt: null } : where,
          data:
            action === "read"
              ? { readAt: new Date() }
              : { archivedAt: new Date() },
        });
        if (
          !changed.count &&
          (action !== "read" ||
            !(await tx.notification.findFirst({ where, select: { id: true } })))
        )
          throw new NotFoundException();
        return { updated: true };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}
