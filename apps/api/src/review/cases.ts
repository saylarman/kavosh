import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from "@nestjs/common";
import { Transform } from "class-transformer";
import {
  IsISO8601,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Length,
  Min,
  Matches,
  ValidateIf,
} from "class-validator";
import type { Request } from "express";
import type { Prisma } from "@prisma/client";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { authorizedSource } from "../intelligence/ranking";

const transitions: Record<string, string[]> = {
  NEW: ["TRIAGED"],
  TRIAGED: ["IN_REVIEW"],
  IN_REVIEW: ["NEEDS_INFORMATION", "COMPLETED"],
  NEEDS_INFORMATION: ["IN_REVIEW"],
  COMPLETED: ["CLOSED"],
  CLOSED: ["IN_REVIEW", "ARCHIVED"],
  ARCHIVED: [],
};
class NewCase {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Length(1, 180)
  title!: string;
  @ValidateIf((_object, value) => value !== undefined)
  @IsUUID()
  observationId?: string;
}
class NewTask {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Length(1, 180)
  title!: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/u)
  dueAt?: string;
}
class Assignment {
  @ValidateIf((_object, value) => value !== null)
  @IsUUID()
  assigneeId!: string | null;
  @IsInt()
  @Min(1)
  version!: number;
}

class Transition {
  @IsIn(Object.keys(transitions))
  status!: string;
  @IsInt()
  @Min(1)
  version!: number;
}

function allowedObservation(organizationId: string, userId: string) {
  return {
    organizationId,
    version: { content: { source: authorizedSource(organizationId, userId) } },
  };
}

function caseScope(
  organizationId: string,
  userId: string,
  includeAssigned = false,
): Prisma.ReviewCaseWhereInput {
  return {
    organizationId,
    ...(includeAssigned
      ? { AND: [{ OR: [{ ownerId: userId }, { assigneeId: userId }] }] }
      : { ownerId: userId }),
    organization: {
      memberships: {
        some: { userId, user: { disabledAt: null, verifiedAt: { not: null } } },
      },
    },
    OR: [
      { observationId: null },
      { observation: allowedObservation(organizationId, userId) },
    ],
  };
}

@Controller("organizations/:organizationId/review-cases")
export class ReviewCasesController {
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
    await this.verifyMembership(this.db, organizationId, userId);
    const rows = await this.db.reviewCase.findMany({
      where: caseScope(organizationId, userId, true),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
    });
    return rows.map((row) => ({ ...row, canManage: row.ownerId === userId }));
  }

  @Get("summary")
  @Header("Cache-Control", "no-store")
  async summary(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    await this.verifyMembership(this.db, organizationId, userId);
    const groups = await this.db.reviewCase.groupBy({
      by: ["status"],
      where: caseScope(organizationId, userId, true),
      _count: { _all: true },
    });
    const byStatus = Object.fromEntries(
      groups.map(({ status, _count }) => [status, _count._all]),
    );
    return {
      byStatus,
      total: groups.reduce((total, row) => total + row._count._all, 0),
    };
  }

  @Post()
  async create(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: NewCase,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(async (tx) => {
      await this.verifyMembership(tx, organizationId, userId);
      if (
        input.observationId &&
        !(await tx.contentObservation.findFirst({
          where: {
            id: input.observationId,
            ...allowedObservation(organizationId, userId),
          },
          select: { id: true },
        }))
      )
        throw new NotFoundException();
      const scope = {
        organizationId,
        ownerId: userId,
        observationId: input.observationId,
      };
      const [row] = await tx.reviewCase.createManyAndReturn({
        data: [{ ...scope, title: input.title }],
        skipDuplicates: true,
      });
      if (!row)
        throw new ConflictException(
          "A case already exists for this observation",
        );
      await this.audit(
        tx,
        request,
        organizationId,
        userId,
        row.id,
        "review.case_created",
      );
      return row;
    });
  }

  @Get(":id/assignees")
  @Header("Cache-Control", "no-store")
  async assignees(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const row = await this.db.reviewCase.findFirst({
      where: { id, ...caseScope(organizationId, userId) },
      select: { observationId: true },
    });
    if (!row) throw new NotFoundException();
    const members = await this.db.membership.findMany({
      where: {
        organizationId,
        userId: { not: userId },
        user: { disabledAt: null, verifiedAt: { not: null } },
      },
      select: { user: { select: { id: true, email: true } } },
      orderBy: { userId: "asc" },
      take: 50,
    });
    const eligible = [];
    for (const { user } of members) {
      if (
        !row.observationId ||
        (await this.db.contentObservation.findFirst({
          where: {
            id: row.observationId,
            ...allowedObservation(organizationId, user.id),
          },
          select: { id: true },
        }))
      )
        eligible.push(user);
    }
    return eligible;
  }

  @Patch(":id/assignee")
  async assign(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: Assignment,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(async (tx) => {
      const where = { id, ...caseScope(organizationId, userId) };
      const row = await tx.reviewCase.findFirst({
        where,
        select: { observationId: true, version: true, status: true },
      });
      if (!row) throw new NotFoundException();
      if (row.version !== input.version || row.status === "ARCHIVED")
        throw new ConflictException();
      if (input.assigneeId) {
        await this.verifyMembership(tx, organizationId, input.assigneeId);
        if (
          row.observationId &&
          !(await tx.contentObservation.findFirst({
            where: {
              id: row.observationId,
              ...allowedObservation(organizationId, input.assigneeId),
            },
            select: { id: true },
          }))
        )
          throw new ForbiddenException();
      }
      const [updated] = await tx.reviewCase.updateManyAndReturn({
        where: { ...where, version: input.version },
        data: { assigneeId: input.assigneeId, version: { increment: 1 } },
      });
      if (!updated) throw new ConflictException();
      await this.audit(
        tx,
        request,
        organizationId,
        userId,
        id,
        "review.case_assignment_changed",
      );
      return updated;
    });
  }

  @Patch(":id/status")
  async transition(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: Transition,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(async (tx) => {
      const where = { id, ...caseScope(organizationId, userId) };
      const current = await tx.reviewCase.findFirst({
        where,
        select: { version: true, status: true },
      });
      if (!current) throw new NotFoundException();
      if (
        current.version !== input.version ||
        !transitions[current.status].includes(input.status)
      )
        throw new ConflictException();
      const [next] = await tx.reviewCase.updateManyAndReturn({
        where: { ...where, version: input.version },
        data: { status: input.status, version: { increment: 1 } },
      });
      if (!next) throw new ConflictException();
      await this.audit(
        tx,
        request,
        organizationId,
        userId,
        id,
        "review.status_" + input.status.toLowerCase(),
      );
      return next;
    });
  }

  @Get(":id/tasks")
  @Header("Cache-Control", "no-store")
  async tasks(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const row = await this.db.reviewCase.findFirst({
      where: { id, ...caseScope(organizationId, userId) },
      select: {
        tasks: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100 },
      },
    });
    if (!row) throw new NotFoundException();
    return row.tasks;
  }

  @Post(":id/tasks")
  async createTask(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: NewTask,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(async (tx) => {
      const row = await tx.reviewCase.findFirst({
        where: { id, ...caseScope(organizationId, userId) },
        select: { status: true },
      });
      if (!row) throw new NotFoundException();
      if (["CLOSED", "ARCHIVED"].includes(row.status))
        throw new ConflictException();
      const task = await tx.reviewTask.create({
        data: {
          organizationId,
          caseId: id,
          title: input.title,
          dueAt: input.dueAt ? new Date(input.dueAt) : undefined,
        },
      });
      await this.audit(
        tx,
        request,
        organizationId,
        userId,
        task.id,
        "review.task_created",
        "reviewTask",
      );
      return task;
    });
  }

  @Patch(":id/tasks/:taskId/complete")
  async completeTask(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("taskId", ParseUUIDPipe) taskId: string,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(async (tx) => {
      const scope = {
        id: taskId,
        organizationId,
        caseId: id,
        reviewCase: {
          ...caseScope(organizationId, userId),
          status: { notIn: ["CLOSED", "ARCHIVED"] },
        },
      };
      const [task] = await tx.reviewTask.updateManyAndReturn({
        where: { ...scope, completedAt: null },
        data: { completedAt: new Date() },
      });
      if (!task) {
        const previous = await tx.reviewTask.findFirst({ where: scope });
        if (!previous) throw new NotFoundException();
        return previous;
      }
      await this.audit(
        tx,
        request,
        organizationId,
        userId,
        taskId,
        "review.task_completed",
        "reviewTask",
      );
      return task;
    });
  }

  private async verifyMembership(
    tx: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
  ) {
    const member = await tx.membership.findFirst({
      where: {
        organizationId,
        userId,
        user: { disabledAt: null, verifiedAt: { not: null } },
      },
      select: { userId: true },
    });
    if (!member) throw new ForbiddenException();
  }

  private audit(
    tx: Prisma.TransactionClient,
    request: Request,
    organizationId: string,
    actorId: string,
    objectId: string,
    action: string,
    objectType = "reviewCase",
  ) {
    return tx.auditEvent.create({
      data: {
        organizationId,
        actorId,
        action,
        objectType,
        objectId,
        correlationId: String(request.res?.getHeader("x-correlation-id")),
      },
    });
  }
}
