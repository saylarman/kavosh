import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UnprocessableEntityException,
} from "@nestjs/common";
import { IsBoolean, IsIn, IsInt, IsUUID, Max, Min } from "class-validator";
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { eligibleCollection } from "./collection-engine";
import { readableConnection, sourceVisibility } from "./registry";

class ScheduleInput {
  @IsInt()
  @Min(5)
  @Max(10080)
  intervalMinutes!: number;
  @IsBoolean()
  enabled!: boolean;
}
class RunInput {
  @IsUUID()
  key!: string;
  @IsIn(["METADATA", "HISTORY"])
  operation!: "METADATA" | "HISTORY";
}
const runView = {
  id: true,
  trigger: true,
  status: true,
  attempts: true,
  availableAt: true,
  createdAt: true,
  finishedAt: true,
  failureCode: true,
  metadata: true,
} as const;

@Controller("organizations/:organizationId/sources/:sourceId/collection")
export class CollectionController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const source = await this.db.monitoringSource.findFirst({
      where: {
        id: sourceId,
        organizationId,
        ...sourceVisibility(userId),
        connection: readableConnection(organizationId, userId),
      },
      select: {
        provider: true,
        ownerId: true,
        state: true,
        accessState: true,
        connection: { select: { state: true } },
        collectionSchedule: {
          select: {
            intervalMinutes: true,
            enabled: true,
            nextAt: true,
            lastAt: true,
          },
        },
        collectionRuns: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 30,
          select: runView,
        },
      },
    });
    if (!source) throw new ForbiddenException();
    return {
      canManage:
        source.ownerId === userId &&
        source.provider === "TELEGRAM" &&
        source.state === "ACTIVE" &&
        source.connection.state === "CONNECTED",
      capabilities: {
        metadata: source.provider === "TELEGRAM",
        history: false,
      },
      schedule: source.collectionSchedule,
      runs:
        source.accessState === "AUTHORIZED" &&
        source.connection.state === "CONNECTED" &&
        source.state !== "ARCHIVED"
          ? source.collectionRuns
          : source.collectionRuns.map(
              (row) => ({
                ...row,
                metadata: null,
              }),
            ),
    };
  }

  @Put("schedule")
  async schedule(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Body() input: ScheduleInput,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const data = {
      ...input,
      actorId: userId,
      nextAt: new Date(Date.now() + input.intervalMinutes * 60000),
    };
    return this.db.$transaction(async (tx) => {
      const current = await tx.monitoringSource.findFirst({
        where: { id: sourceId, ...eligibleCollection(organizationId, userId) },
        select: { provider: true },
      });
      if (!current) throw new ForbiddenException();
      if (current.provider !== "TELEGRAM")
        throw new UnprocessableEntityException(
          "Metadata refresh is unavailable for this provider",
        );
      const schedule = await tx.collectionSchedule.upsert({
        where: { organizationId_sourceId: { organizationId, sourceId } },
        create: { organizationId, sourceId, ...data },
        update: data,
        select: {
          intervalMinutes: true,
          enabled: true,
          nextAt: true,
          lastAt: true,
        },
      });
      if (!input.enabled)
        await tx.collectionRun.updateMany({
          where: {
            organizationId,
            sourceId,
            trigger: "SCHEDULED",
            status: { in: ["QUEUED", "RUNNING"] },
          },
          data: {
            status: "CANCELLED",
            finishedAt: new Date(),
            leaseUntil: null,
            leaseToken: null,
          },
        });
      await tx.auditEvent.create({
        data: {
          organizationId,
          actorId: userId,
          action: "collection.schedule_changed",
          objectType: "monitoringSource",
          objectId: sourceId,
          correlationId: String(request.res?.getHeader("x-correlation-id")),
        },
      });
      return schedule;
    });
  }

  @Post("runs")
  async requestRun(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Body() input: RunInput,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(async (tx) => {
      const source = await tx.monitoringSource.findFirst({
        where: { id: sourceId, ...eligibleCollection(organizationId, userId) },
        select: { provider: true },
      });
      if (!source) throw new ForbiddenException();
      const key = "manual-" + input.key;
      const composite = { organizationId, sourceId, key };
      const previous = await tx.collectionRun.findUnique({
        where: { organizationId_sourceId_key: composite },
        select: { ...runView, actorId: true },
      });
      if (previous) {
        const { actorId, ...prior } = previous;
        if (actorId !== userId || input.operation !== "METADATA")
          throw new ConflictException("The request key was already used");
        if (source.provider === "TELEGRAM") return prior;
      }
      if (input.operation !== "METADATA" || source.provider !== "TELEGRAM")
        throw new UnprocessableEntityException(
          "The provider does not offer this collection operation",
        );
      const accepted = await tx.collectionRun.createMany({
        data: [
          {
            ...composite,
            actorId: userId,
            trigger: "MANUAL",
            availableAt: new Date(),
          },
        ],
        skipDuplicates: true,
      });
      const run = await tx.collectionRun.findUnique({
        where: { organizationId_sourceId_key: composite },
        select: runView,
      });
      if (!run)
        throw new ConflictException(
          "A collection request is already in progress",
        );
      if (accepted.count)
        await tx.auditEvent.create({
          data: {
            organizationId,
            actorId: userId,
            action: "collection.requested",
            objectType: "collectionRun",
            objectId: run.id,
            correlationId: String(request.res?.getHeader("x-correlation-id")),
          },
        });
      return run;
    });
  }

  @Post("runs/:id/cancel")
  async cancel(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    await this.db.$transaction(async (tx) => {
      const count = await tx.collectionRun.updateMany({
        where: {
          id,
          organizationId,
          sourceId,
          actorId: userId,
          status: { in: ["QUEUED", "RUNNING"] },
          source: {
            ownerId: userId,
            ...sourceVisibility(userId),
            connection: readableConnection(organizationId, userId),
          },
        },
        data: {
          status: "CANCELLED",
          finishedAt: new Date(),
          leaseUntil: null,
          leaseToken: null,
        },
      });
      if (!count.count) throw new ForbiddenException();
      await tx.auditEvent.create({
        data: {
          organizationId,
          actorId: userId,
          action: "collection.cancelled",
          objectType: "collectionRun",
          objectId: id,
          correlationId: String(request.res?.getHeader("x-correlation-id")),
        },
      });
    });
    return { cancelled: true };
  }

  @Post("runs/:id/retry")
  async retry(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(async (tx) => {
      const failed = await tx.collectionRun.findFirst({
        where: {
          id,
          organizationId,
          sourceId,
          status: "FAILED",
          source: {
            ...eligibleCollection(organizationId, userId),
            provider: "TELEGRAM",
          },
        },
        select: { id: true },
      });
      if (!failed) throw new ForbiddenException();
      const scope = { organizationId, sourceId, key: "retry-" + id };
      const created = await tx.collectionRun.createMany({
        data: [
          {
            ...scope,
            actorId: userId,
            trigger: "MANUAL",
            availableAt: new Date(),
          },
        ],
        skipDuplicates: true,
      });
      const run = await tx.collectionRun.findUnique({
        where: { organizationId_sourceId_key: scope },
        select: runView,
      });
      if (!run)
        throw new ConflictException(
          "A collection request is already in progress",
        );
      if (created.count) {
        await tx.auditEvent.create({
          data: {
            organizationId,
            actorId: userId,
            action: "collection.retried",
            objectType: "collectionRun",
            objectId: id,
            correlationId: String(request.res?.getHeader("x-correlation-id")),
          },
        });
      }
      return run;
    });
  }
}
