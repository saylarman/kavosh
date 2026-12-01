import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { readableConnection } from "./registry";

@Controller("organizations/:organizationId/content")
export class ContentArchiveController {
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
    const membership = await this.db.membership.findFirst({
      where: {
        userId,
        organizationId,
        user: { disabledAt: null, verifiedAt: { not: null } },
      },
      select: { userId: true },
    });
    if (!membership) throw new ForbiddenException();
    const rows = await this.db.contentObservation.findMany({
      where: {
        organizationId,
        version: {
          content: {
            source: {
              organizationId,
              state: { not: "ARCHIVED" },
              accessState: "AUTHORIZED",
              connection: {
                ...readableConnection(organizationId, userId),
                state: "CONNECTED",
              },
            },
          },
        },
      },
      select: {
        id: true,
        observedAt: true,
        views: true,
        engagement: true,
        version: {
          select: {
            text: true,
            content: {
              select: {
                id: true,
                originalUrl: true,
                publishedAt: true,
                source: {
                  select: {
                    identifier: true,
                    canonicalUrl: true,
                    provider: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: [{ observedAt: "desc" }, { id: "desc" }],
      take: 50,
    });
    return rows.map(({ views, engagement, version, ...row }) => ({
      ...row,
      views: views?.toString() ?? null,
      engagement: engagement?.toString() ?? null,
      text: version.text,
      content: version.content,
    }));
  }
}
