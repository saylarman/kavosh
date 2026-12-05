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
import { Prisma } from "@prisma/client";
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
  @IsIn(["METADATA", "HISTORY", "INCREMENTAL"])
  operation!: "METADATA" | "HISTORY" | "INCREMENTAL";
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
const traversalFailures = ["PROVIDER_CURSOR_STALLED", "PROVIDER_REJECTED"];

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
        collectionCursor: true,
        connection: { select: { state: true, credentialExpiresAt: true } },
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
        (source.provider === "TELEGRAM" ||
          (source.provider === "INSTAGRAM" &&
            source.accessState === "AUTHORIZED")) &&
        source.state === "ACTIVE" &&
        source.connection.state === "CONNECTED",
      capabilities: {
        metadata: source.provider === "TELEGRAM",
        incremental: source.provider === "INSTAGRAM",
        history: false,
      },
      recoveryRunId:
        source.provider === "INSTAGRAM" &&
        source.ownerId === userId &&
        source.state === "ACTIVE" &&
        source.accessState === "AUTHORIZED" &&
        source.connection.state === "CONNECTED" &&
        source.connection.credentialExpiresAt &&
        source.connection.credentialExpiresAt > new Date() &&
        source.collectionCursor &&
        source.collectionRuns[0]?.status === "FAILED" &&
        traversalFailures.includes(source.collectionRuns[0].failureCode ?? "")
          ? source.collectionRuns[0].id
          : null,
      schedule: source.collectionSchedule,
      runs:
        source.accessState === "AUTHORIZED" &&
        source.connection.state === "CONNECTED" &&
        source.state !== "ARCHIVED"
          ? source.collectionRuns
          : source.collectionRuns.map((row) => ({
              ...row,
              metadata: null,
            })),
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
      const expected =
        source.provider === "INSTAGRAM" ? "INCREMENTAL" : "METADATA";
      if (previous) {
        const { actorId, ...prior } = previous;
        if (actorId !== userId || input.operation !== expected)
          throw new ConflictException("The request key was already used");
        return prior;
      }
      if (input.operation !== expected)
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

  @Post("runs/:id/restart-traversal")
  @Header("Cache-Control", "no-store")
  async restartTraversal(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const sourceScope = {
      ...eligibleCollection(organizationId, userId),
      id: sourceId,
      provider: "INSTAGRAM",
    };
    const runScope = { organizationId, sourceId, key: "restart-" + id };
    const runKey = { organizationId_sourceId_key: runScope };
    try {
      return await this.db.$transaction(
        async (tx) => {
          const source = await tx.monitoringSource.findFirst({
            where: sourceScope,
            select: { collectionCursor: true },
          });
          if (!source) throw new ForbiddenException();
          const replay = await tx.collectionRun.findUnique({
            where: runKey,
            select: runView,
          });
          if (replay) return replay;
          const previous = await tx.collectionRun.findFirst({
            where: { organizationId, sourceId },
            select: { id: true, status: true, failureCode: true },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          });
          if (
            !source.collectionCursor ||
            previous?.id !== id ||
            previous.status !== "FAILED" ||
            !traversalFailures.includes(previous.failureCode ?? "")
          )
            throw new ConflictException(
              "The current Instagram traversal cannot be restarted",
            );
          const created = await tx.collectionRun.createMany({
            data: {
              ...runScope,
              actorId: userId,
              trigger: "MANUAL",
              availableAt: new Date(),
            },
            skipDuplicates: true,
          });
          if (!created.count)
            throw new ConflictException(
              "A collection request is already in progress",
            );
          const reset = await tx.monitoringSource.updateMany({
            where: {
              ...sourceScope,
              collectionCursor: source.collectionCursor,
            },
            data: { collectionCursor: null, collectionPendingWatermark: null },
          });
          if (!reset.count)
            throw new ConflictException("The collection checkpoint changed");
          await tx.auditEvent.create({
            data: {
              organizationId,
              actorId: userId,
              action: "collection.traversal_restarted",
              objectType: "collectionRun",
              objectId: id,
              correlationId: String(request.res?.getHeader("x-correlation-id")),
            },
          });
          return tx.collectionRun.findUniqueOrThrow({
            where: runKey,
            select: runView,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034"
      )
        throw new ConflictException("The collection checkpoint changed");
      throw error;
    }
  }
}
