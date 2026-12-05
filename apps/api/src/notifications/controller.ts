import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { caseScope } from "../review/cases";
import { readableConnection } from "../monitoring/registry";

function inbox(organizationId: string, userId: string) {
  return {
    organizationId,
    recipientId: userId,
    archivedAt: null,
    OR: [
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
    const where = inbox(organizationId, userId);
    if (filter !== undefined && filter !== "unread" && filter !== "all")
      throw new BadRequestException();
    const filtered = filter === "unread" ? { ...where, readAt: null } : where;
    const cursor = after
      ? await this.db.notification.findFirst({
          where: { ...filtered, id: after },
          select: { id: true, createdAt: true },
        })
      : null;
    if (after && !cursor) throw new NotFoundException();
    const [items, unread] = await this.db.$transaction([
      this.db.notification.findMany({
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
          kind: true,
          readAt: true,
          createdAt: true,
        },
      }),
      this.db.notification.count({ where: { ...where, readAt: null } }),
    ]);
    return items.length > 50
      ? { items: items.slice(0, 50), unread, next: items[49].id }
      : { items, unread };
  }

  @Post("read-all")
  async readAll(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.notification.updateMany({
      where: { ...inbox(organizationId, userId), readAt: null },
      data: { readAt: new Date() },
    });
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
    const where = { id, ...inbox(organizationId, userId) };
    const changed = await this.db.notification.updateMany({
      where: action === "read" ? { ...where, readAt: null } : where,
      data:
        action === "read" ? { readAt: new Date() } : { archivedAt: new Date() },
    });
    if (
      !changed.count &&
      (action !== "read" ||
        !(await this.db.notification.findFirst({
          where,
          select: { id: true },
        })))
    )
      throw new NotFoundException();
    return { updated: true };
  }
}
