import {
  Controller,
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
import { readableConnection, sourceVisibility } from "./registry";

@Controller("organizations/:organizationId/monitoring-jobs")
export class MonitoringJobsController {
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
    const rows = await this.db.monitoringOutbox.findMany({
      where: {
        organizationId,
        observation: {
          version: {
            content: {
              source: {
                organizationId,
                ownerId: userId,
                ...sourceVisibility(userId),
                state: "ACTIVE",
                accessState: "AUTHORIZED",
                connection: {
                  ...readableConnection(organizationId, userId),
                  state: "CONNECTED",
                },
              },
            },
          },
        },
      },
      select: {
        id: true,
        createdAt: true,
        completedAt: true,
        failedAt: true,
        observation: {
          select: {
            version: {
              select: {
                content: {
                  select: { source: { select: { identifier: true } } },
                },
              },
            },
          },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
    });
    return rows.map(
      ({ id, createdAt, completedAt, failedAt, observation }) => ({
        id,
        kind: "MATCH_OBSERVATION",
        source: observation.version.content.source.identifier,
        status: failedAt ? "FAILED" : completedAt ? "COMPLETED" : "PENDING",
        createdAt,
        finishedAt: failedAt ?? completedAt,
      }),
    );
  }
}
