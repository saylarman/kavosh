import { createHash } from "node:crypto";
import {
  BadRequestException,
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
  Query,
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
import { publishReviewNotification } from "../notifications/events";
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
const omitBoardPosition = { boardPosition: true } as const;
class CaseTitle {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Length(1, 180)
  title!: string;
}

class EditCaseTitle extends CaseTitle {
  @IsInt()
  @Min(1)
  version!: number;
}
class ReorderCase {
  @IsUUID()
  anchorId!: string;

  @IsInt()
  @Min(1)
  version!: number;

  @IsInt()
  @Min(1)
  anchorVersion!: number;
}

class NewCase extends CaseTitle {
  @ValidateIf((_object, value) => value !== undefined)
  @IsUUID()
  observationId?: string;
}
class SavedWorkloadInput {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Length(1, 120)
  name!: string;

  @IsIn(["mine", "team", "all"])
  scope!: string;

  @IsIn([7, 30, 90])
  days!: number;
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
class EditTask extends NewTask {
  @IsInt()
  @Min(1)
  version!: number;
}

class Assignment {
  @ValidateIf((_object, value) => value !== null)
  @IsUUID()
  assigneeId!: string | null;
  @IsInt()
  @Min(1)
  version!: number;
}

class TeamAssignment {
  @ValidateIf((_object, value) => value !== null)
  @IsUUID()
  teamId!: string | null;
  @IsInt()
  @Min(1)
  version!: number;
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Length(1, 1000)
  reason!: string;
}
class EvidenceInput {
  @IsUUID()
  observationId!: string;
}

class Transition {
  @IsIn(Object.keys(transitions))
  status!: string;

  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Length(1, 1000)
  reason?: string;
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

export function caseScope(
  organizationId: string,
  userId: string,
  includeAssigned = false,
): Prisma.ReviewCaseWhereInput {
  return {
    organizationId,
    ...(includeAssigned
      ? {
          AND: [
            {
              OR: [
                { ownerId: userId },
                { assigneeId: userId },
                {
                  assignedTeam: {
                    members: { some: { organizationId, userId } },
                  },
                },
              ],
            },
          ],
        }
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

function boardScope(
  organizationId: string,
  userId: string,
  scope: unknown,
): Prisma.ReviewCaseWhereInput {
  const grant = caseScope(organizationId, userId, true);
  if (scope === undefined || scope === "all") return grant;
  const team: Prisma.ReviewCaseWhereInput = {
    assignedTeam: { members: { some: { organizationId, userId } } },
  };
  if (scope === "team") return { AND: [grant, team] };
  if (scope === "mine")
    return {
      AND: [grant, { OR: [{ ownerId: userId }, { assigneeId: userId }] }],
    };
  throw new BadRequestException("Unknown review scope");
}

function boardFilter(
  organizationId: string,
  userId: string,
  scope: unknown,
  query: unknown,
): Prisma.ReviewCaseWhereInput {
  const where = boardScope(organizationId, userId, scope);
  if (query === undefined) return where;
  if (typeof query !== "string" || query.length > 180)
    throw new BadRequestException("Invalid case search");
  const search = query.trim();
  if (!search) return where;
  return {
    ...where,
    title: {
      contains: search.replace(/[\\%_]/gu, "\\$&"),
      mode: "insensitive",
    },
  };
}

async function verifyMembership(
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

export async function queryWorkload(
  db: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
  scope: unknown,
  requestedDays: unknown,
  options: { now?: Date; includeProvenance?: boolean } = {},
): Promise<{
  days: number;
  active: number;
  completed: number;
  overdue: number;
  provenance?: string;
}> {
  await verifyMembership(db, organizationId, userId);
  if (
    requestedDays !== undefined &&
    requestedDays !== "7" &&
    requestedDays !== "30" &&
    requestedDays !== "90"
  )
    throw new BadRequestException("Unknown workload period");
  const days = Number(requestedDays ?? 30);
  const now = options.now ?? new Date();
  const since = new Date(now.getTime() - days * 86_400_000);
  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const reviewCase = boardScope(organizationId, userId, scope);
  const tasks = {
    organizationId,
    reviewCase,
    createdAt: { gte: since, lte: now },
    OR: [{ reviewCase: { ownerId: userId } }, { assigneeId: userId }],
  };
  if (options.includeProvenance) {
    const rows = await db.reviewTask.findMany({
      where: tasks,
      orderBy: { id: "asc" },
      select: {
        id: true,
        completedAt: true,
        dueAt: true,
        reviewCase: {
          select: {
            observation: {
              select: {
                version: {
                  select: { content: { select: { sourceId: true } } },
                },
              },
            },
          },
        },
      },
    });
    const hash = createHash("sha256");
    let active = 0;
    let completed = 0;
    let overdue = 0;
    for (const row of rows) {
      const sourceId = row.reviewCase.observation?.version.content.sourceId;
      hash.update(row.id + ":" + (sourceId ?? "") + "\n");
      if (row.completedAt) {
        completed += 1;
      } else {
        active += 1;
        if (row.dueAt && row.dueAt < today) overdue += 1;
      }
    }
    return { days, active, completed, overdue, provenance: hash.digest("hex") };
  }
  const counts = [
    db.reviewTask.count({ where: { ...tasks, completedAt: null } }),
    db.reviewTask.count({
      where: { ...tasks, completedAt: { not: null } },
    }),
    db.reviewTask.count({
      where: { ...tasks, completedAt: null, dueAt: { lt: today } },
    }),
  ] as const;
  const [active, completed, overdue] =
    "$transaction" in db && db instanceof Database
      ? await db.$transaction([...counts])
      : await Promise.all(counts);
  return { days, active, completed, overdue };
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
    @Query("scope") scope: unknown,
    @Query("q") query: unknown,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    await verifyMembership(this.db, organizationId, userId);
    const rows = await this.db.reviewCase.findMany({
      where: boardFilter(organizationId, userId, scope, query),
      orderBy: { boardPosition: "desc" },
      omit: omitBoardPosition,
      take: 100,
    });
    return rows.map((row) => ({ ...row, canManage: row.ownerId === userId }));
  }

  @Get("summary")
  @Header("Cache-Control", "no-store")
  async summary(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Query("scope") scope: unknown,
    @Query("q") query: unknown,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    await verifyMembership(this.db, organizationId, userId);
    const groups = await this.db.reviewCase.groupBy({
      by: ["status"],
      where: boardFilter(organizationId, userId, scope, query),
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

  @Get("reports")
  @Header("Cache-Control", "no-store")
  async reportCatalog(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    await verifyMembership(this.db, organizationId, userId);
    return [
      { id: "workload", scopes: ["mine", "team", "all"], days: [7, 30, 90] },
    ];
  }

  @Get("reports/saved")
  @Header("Cache-Control", "no-store")
  async savedReports(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    await verifyMembership(this.db, organizationId, userId);
    return this.db.savedWorkloadReport.findMany({
      where: { organizationId, ownerId: userId },
      select: { id: true, name: true, scope: true, days: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
    });
  }

  @Post("reports/saved")
  async saveReport(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
    @Body() input: SavedWorkloadInput,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(async (tx) => {
      await verifyMembership(tx, organizationId, userId);
      const row = await tx.savedWorkloadReport.create({
        data: {
          organizationId,
          ownerId: userId,
          name: input.name,
          scope: input.scope,
          days: input.days,
        },
        select: { id: true, name: true, scope: true, days: true },
      });
      await this.audit(
        tx,
        request,
        organizationId,
        userId,
        row.id,
        "reports.workload_saved",
        "savedWorkloadReport",
      );
      return row;
    });
  }

  @Get("workload")
  @Header("Cache-Control", "no-store")
  async workload(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Query("scope") scope: unknown,
    @Query("days") requestedDays: unknown,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return queryWorkload(this.db, organizationId, userId, scope, requestedDays);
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
      await verifyMembership(tx, organizationId, userId);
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
        omit: omitBoardPosition,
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

  @Get(":id/teams")
  @Header("Cache-Control", "no-store")
  async teams(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    if (
      !(await this.db.reviewCase.findFirst({
        where: { id, ...caseScope(organizationId, userId) },
        select: { id: true },
      }))
    )
      throw new NotFoundException();
    return this.db.team.findMany({
      where: { organizationId, members: { some: { organizationId, userId } } },
      select: { id: true, name: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 100,
    });
  }

  @Get(":id/team-history")
  @Header("Cache-Control", "no-store")
  async teamHistory(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const row = await this.db.reviewCase.findFirst({
      where: { id, ...caseScope(organizationId, userId) },
      select: { teamAssignments: { orderBy: { version: "desc" }, take: 100 } },
    });
    if (!row) throw new NotFoundException();
    return row.teamAssignments;
  }

  @Patch(":id/team")
  async assignTeam(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
    @Body() input: TeamAssignment,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(async (tx) => {
      const where = { id, ...caseScope(organizationId, userId) };
      if (!(await tx.reviewCase.findFirst({ where, select: { id: true } })))
        throw new NotFoundException();
      if (
        input.teamId &&
        !(await tx.teamMembership.findFirst({
          where: { organizationId, teamId: input.teamId, userId },
          select: { teamId: true },
        }))
      )
        throw new ForbiddenException();
      const [row] = await tx.reviewCase.updateManyAndReturn({
        where: {
          ...where,
          version: input.version,
          status: { not: "ARCHIVED" },
        },
        data: { assignedTeamId: input.teamId, version: { increment: 1 } },
        omit: omitBoardPosition,
      });
      if (!row) throw new ConflictException();
      await tx.reviewTeamAssignment.create({
        data: {
          organizationId,
          caseId: id,
          teamId: input.teamId,
          actorId: userId,
          version: row.version,
          reason: input.reason,
        },
      });
      await this.audit(
        tx,
        request,
        organizationId,
        userId,
        id,
        "review.team_assignment_changed",
      );
      return row;
    });
  }

  @Get(":id/evidence")
  @Header("Cache-Control", "no-store")
  async evidence(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const row = await this.db.reviewCase.findFirst({
      where: { id, ...caseScope(organizationId, userId, true) },
      select: {
        evidence: {
          where: { observation: allowedObservation(organizationId, userId) },
          select: { id: true, observationId: true, createdAt: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 100,
        },
      },
    });
    if (!row) throw new NotFoundException();
    return row.evidence;
  }

  @Post(":id/evidence")
  async attachEvidence(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
    @Body() input: EvidenceInput,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(async (tx) => {
      const review = await tx.reviewCase.findFirst({
        where: {
          id,
          ...caseScope(organizationId, userId),
          status: { notIn: ["ARCHIVED", "CLOSED"] },
        },
        select: { id: true },
      });
      const observation = await tx.contentObservation.findFirst({
        where: {
          id: input.observationId,
          ...allowedObservation(organizationId, userId),
        },
        select: { id: true },
      });
      if (!review || !observation) throw new NotFoundException();
      const scope = {
        organizationId,
        caseId: id,
        observationId: input.observationId,
      };
      const inserted = await tx.reviewObservationEvidence.createMany({
        data: [{ ...scope, actorId: userId }],
        skipDuplicates: true,
      });
      const row = await tx.reviewObservationEvidence.findUniqueOrThrow({
        where: { organizationId_caseId_observationId: scope },
        select: { id: true, observationId: true, createdAt: true },
      });
      if (inserted.count)
        await this.audit(
          tx,
          request,
          organizationId,
          userId,
          row.id,
          "review.observation_attached",
          "reviewEvidence",
        );
      return row;
    });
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
        await verifyMembership(tx, organizationId, input.assigneeId);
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
        omit: omitBoardPosition,
      });
      if (!updated) throw new ConflictException();
      if (updated.assigneeId && updated.assigneeId !== userId) {
        await publishReviewNotification(tx, {
          organizationId,
          caseId: id,
          recipientId: updated.assigneeId,
          kind: "CASE_ASSIGNED",
          version: updated.version,
        });
      }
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

  @Get(":id/decisions")
  @Header("Cache-Control", "no-store")
  async decisions(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const row = await this.db.reviewCase.findFirst({
      where: { id, ...caseScope(organizationId, userId, true) },
      select: { decisions: { orderBy: { caseVersion: "desc" }, take: 100 } },
    });
    if (!row) throw new NotFoundException();
    return row.decisions;
  }

  @Get(":id/report")
  @Header("Cache-Control", "no-store")
  async caseReport(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        const detail = await caseProjection(tx, organizationId, userId, id);
        await this.audit(
          tx,
          request,
          organizationId,
          userId,
          id,
          "report.case_viewed",
        );
        return detail;
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  @Get(":id/activity")
  @Header("Cache-Control", "no-store")
  async activity(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(
      async (tx) => {
        const row = await tx.reviewCase.findFirst({
          where: { id, ...caseScope(organizationId, userId) },
          select: { id: true },
        });
        if (!row) throw new NotFoundException();
        return tx.auditEvent.findMany({
          where: {
            organizationId,
            objectType: "reviewCase",
            objectId: row.id,
            action: { startsWith: "review." },
          },
          select: { id: true, action: true, occurredAt: true },
          orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
          take: 100,
        });
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Patch(":id/title")
  async editTitle(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: EditCaseTitle,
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
        ["CLOSED", "ARCHIVED"].includes(current.status)
      )
        throw new ConflictException();
      const [next] = await tx.reviewCase.updateManyAndReturn({
        where: { ...where, version: input.version },
        data: { title: input.title, version: { increment: 1 } },
        omit: omitBoardPosition,
      });
      if (!next) throw new ConflictException();
      await this.audit(
        tx,
        request,
        organizationId,
        userId,
        id,
        "review.title_updated",
      );
      return next;
    });
  }

  @Patch(":id/position")
  async reorder(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: ReorderCase,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    if (id === input.anchorId) throw new BadRequestException();
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM "ReviewCase"
        WHERE "organizationId" = ${organizationId}::uuid
          AND "ownerId" = ${userId}::uuid
          AND id IN (${id}::uuid, ${input.anchorId}::uuid)
        ORDER BY id FOR UPDATE
      `;
      const where = caseScope(organizationId, userId);
      const cards = await tx.reviewCase.findMany({
        where: { ...where, id: { in: [id, input.anchorId] } },
        select: { id: true, boardPosition: true, status: true, version: true },
      });
      const card = cards.find((row) => row.id === id);
      const anchor = cards.find((row) => row.id === input.anchorId);
      if (!card || !anchor) throw new NotFoundException();
      if (
        card.status !== anchor.status ||
        card.version !== input.version ||
        anchor.version !== input.anchorVersion
      )
        throw new ConflictException();
      // Reserve the card's slot inside this transaction using its unique negative.
      for (const [row, boardPosition, increment] of [
        [card, -card.boardPosition, 0],
        [anchor, card.boardPosition, 1],
        [card, anchor.boardPosition, 1],
      ] as const) {
        const result = await tx.reviewCase.updateMany({
          where: { ...where, id: row.id, version: row.version },
          data: { boardPosition, version: { increment } },
        });
        if (result.count !== 1) throw new ConflictException();
      }
      await this.audit(
        tx,
        request,
        organizationId,
        userId,
        id,
        "review.position_updated",
      );
      return {
        id,
        anchorId: anchor.id,
        version: card.version + 1,
        anchorVersion: anchor.version + 1,
      };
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
      if (
        (["COMPLETED", "CLOSED"].includes(input.status) ||
          (current.status === "CLOSED" && input.status === "IN_REVIEW")) &&
        !input.reason
      )
        throw new BadRequestException("Review decision requires a reason");
      const [next] = await tx.reviewCase.updateManyAndReturn({
        where: { ...where, version: input.version },
        data: { status: input.status, version: { increment: 1 } },
        omit: omitBoardPosition,
      });
      if (!next) throw new ConflictException();
      if (input.reason)
        await tx.reviewDecision.create({
          data: {
            organizationId,
            caseId: id,
            actorId: userId,
            caseVersion: next.version,
            fromStatus: current.status,
            toStatus: next.status,
            reason: input.reason,
          },
        });
      if (input.reason && next.assigneeId && next.assigneeId !== userId) {
        await publishReviewNotification(tx, {
          organizationId,
          caseId: id,
          recipientId: next.assigneeId,
          kind: "REVIEW_DECISION",
          version: next.version,
        });
      }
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
      where: { id, ...caseScope(organizationId, userId, true) },
      select: {
        ownerId: true,
        tasks: {
          where: {
            OR: [{ assigneeId: userId }, { reviewCase: { ownerId: userId } }],
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 100,
        },
      },
    });
    if (!row) throw new NotFoundException();
    const canManage = row.ownerId === userId;
    return row.tasks
      .filter((task) => canManage || task.assigneeId === userId)
      .map((task) => ({
        ...task,
        canComplete: canManage || task.assigneeId === userId,
      }));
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

  @Patch(":id/tasks/:taskId")
  async editTask(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("taskId", ParseUUIDPipe) taskId: string,
    @Body() input: EditTask,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(async (tx) => {
      const where = {
        id: taskId,
        caseId: id,
        organizationId,
        reviewCase: {
          ...caseScope(organizationId, userId),
          status: { notIn: ["CLOSED", "ARCHIVED"] },
        },
      };
      if (!(await tx.reviewTask.findFirst({ where, select: { id: true } })))
        throw new NotFoundException();
      const [updated] = await tx.reviewTask.updateManyAndReturn({
        where: { ...where, version: input.version, completedAt: null },
        data: {
          title: input.title,
          dueAt: input.dueAt ? new Date(input.dueAt) : null,
          version: { increment: 1 },
        },
      });
      if (!updated) throw new ConflictException();
      await this.audit(
        tx,
        request,
        organizationId,
        userId,
        taskId,
        "review.task_updated",
        "reviewTask",
      );
      return updated;
    });
  }

  @Patch(":id/tasks/:taskId/assignee")
  async assignTask(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("taskId", ParseUUIDPipe) taskId: string,
    @Body() input: Assignment,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.db.$transaction(async (tx) => {
      const row = await tx.reviewCase.findFirst({
        where: { id, ...caseScope(organizationId, userId) },
        select: { assigneeId: true, observationId: true, status: true },
      });
      if (!row) throw new NotFoundException();
      if (["ARCHIVED", "CLOSED"].includes(row.status))
        throw new ConflictException();
      if (input.assigneeId) {
        if (input.assigneeId !== userId && input.assigneeId !== row.assigneeId)
          throw new ForbiddenException();
        await verifyMembership(tx, organizationId, input.assigneeId);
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
      const [next] = await tx.reviewTask.updateManyAndReturn({
        where: {
          id: taskId,
          caseId: id,
          organizationId,
          version: input.version,
          completedAt: null,
          reviewCase: {
            ...caseScope(organizationId, userId),
            assigneeId: row.assigneeId,
            status: { notIn: ["ARCHIVED", "CLOSED"] },
          },
        },
        data: { assigneeId: input.assigneeId, version: { increment: 1 } },
      });
      if (!next) throw new ConflictException();
      await this.audit(
        tx,
        request,
        organizationId,
        userId,
        taskId,
        "review.task_assignment_changed",
        "reviewTask",
      );
      return next;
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
        OR: [{ reviewCase: { ownerId: userId } }, { assigneeId: userId }],
        reviewCase: {
          ...caseScope(organizationId, userId, true),
          status: { notIn: ["CLOSED", "ARCHIVED"] },
        },
      };
      const [task] = await tx.reviewTask.updateManyAndReturn({
        where: { ...scope, completedAt: null },
        data: { completedAt: new Date(), version: { increment: 1 } },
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

export async function caseProjection(
  tx: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
  id: string,
) {
  const observation = {
    id: true,
    observedAt: true,
    version: {
      select: {
        content: {
          select: {
            publishedAt: true,
            source: {
              select: { id: true, identifier: true, provider: true },
            },
          },
        },
      },
    },
  } as const;
  const recent = [{ createdAt: "desc" as const }, { id: "desc" as const }];
  const row = await tx.reviewCase.findFirst({
    where: { id, ...caseScope(organizationId, userId) },
    select: {
      id: true,
      title: true,
      status: true,
      version: true,
      createdAt: true,
      assignedTeam: { select: { name: true } },
      assigneeId: true,
      observation: { select: observation },
    },
  });
  if (!row) throw new NotFoundException();
  // Prisma fans sibling relations out concurrently on a single transaction client.
  const where = { id, ...caseScope(organizationId, userId) };
  const { tasks } = await tx.reviewCase.findFirstOrThrow({
    where,
    select: {
      tasks: {
        select: { id: true, title: true, dueAt: true, completedAt: true },
        orderBy: recent,
        take: 100,
      },
    },
  });
  const { decisions } = await tx.reviewCase.findFirstOrThrow({
    where,
    select: {
      decisions: {
        select: {
          caseVersion: true,
          toStatus: true,
          reason: true,
          createdAt: true,
        },
        orderBy: { caseVersion: "desc" },
        take: 100,
      },
    },
  });
  const { evidence } = await tx.reviewCase.findFirstOrThrow({
    where,
    select: {
      evidence: {
        where: {
          observation: allowedObservation(organizationId, userId),
        },
        select: {
          id: true,
          createdAt: true,
          observation: { select: observation },
        },
        orderBy: recent,
        take: 100,
      },
    },
  });
  const { assigneeId, ...report } = row;
  const reviewer =
    assigneeId &&
    (!row.observation ||
      (await tx.contentObservation.findFirst({
        where: {
          id: row.observation.id,
          ...allowedObservation(organizationId, assigneeId),
        },
        select: { id: true },
      })))
      ? await tx.membership.findFirst({
          where: {
            organizationId,
            userId: assigneeId,
            user: { disabledAt: null, verifiedAt: { not: null } },
          },
          select: { user: { select: { email: true } } },
        })
      : null;
  const activity = await tx.auditEvent.findMany({
    where: {
      organizationId,
      objectId: id,
      objectType: "reviewCase",
      action: { startsWith: "review." },
    },
    select: { id: true, action: true, occurredAt: true },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take: 100,
  });
  return {
    ...report,
    tasks,
    decisions,
    evidence,
    reviewer: reviewer?.user.email ?? null,
    activity,
  };
}
