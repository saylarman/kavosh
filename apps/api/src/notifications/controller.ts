import {
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { caseScope } from "../review/cases";

function inbox(organizationId: string, userId: string) {
  return {
    organizationId,
    recipientId: userId,
    archivedAt: null,
    reviewCase: caseScope(organizationId, userId, true),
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
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const where = inbox(organizationId, userId);
    const [items, unread] = await this.db.$transaction([
      this.db.notification.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 50,
        select: {
          id: true,
          caseId: true,
          kind: true,
          readAt: true,
          createdAt: true,
        },
      }),
      this.db.notification.count({ where: { ...where, readAt: null } }),
    ]);
    return { items, unread };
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
