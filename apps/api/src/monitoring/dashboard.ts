import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
} from "@nestjs/common";
import { IsIn, IsOptional } from "class-validator";
import type { Request } from "express";
import { evidenceResourceScope } from "../files/policy";
import { personalRuleOwnedBy } from "../matching/scope";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { authorizedSource } from "../intelligence/ranking";
import { visibleWorkloadExecution } from "../reports/workload-delegation";
import { caseScope, queryWorkload } from "../review/cases";
import { readableConnection } from "./registry";

class DashboardQuery {
  @IsOptional()
  @IsIn(["mine", "team", "all"])
  scope?: "mine" | "team" | "all";

  @IsOptional()
  @IsIn(["7", "30", "90"])
  days?: "7" | "30" | "90";
}

@Controller()
export class DashboardController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get("organizations/:organizationId/dashboard")
  @Header("Cache-Control", "no-store")
  async workspace(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Query() query: DashboardQuery,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const scope = query.scope ?? "all";
    const days = query.days ?? "30";
    const now = new Date();
    const window = {
      gte: new Date(now.getTime() - Number(days) * 86_400_000),
      lte: now,
    };
    const team = { members: { some: { organizationId, userId } } };
    const resourceScope =
      scope === "team"
        ? { visibility: "TEAM", team }
        : scope === "mine"
          ? { ownerId: userId }
          : {};
    const caseAudience =
      scope === "team"
        ? { assignedTeam: team }
        : scope === "mine"
          ? { OR: [{ ownerId: userId }, { assigneeId: userId }] }
          : {};
    const review = {
      AND: [caseScope(organizationId, userId, true), caseAudience],
    };
    const source = {
      AND: [authorizedSource(organizationId, userId), resourceScope],
    };
    const observation = {
      organizationId,
      version: { content: { source } },
      observedAt: window,
    };
    return this.db.$transaction(
      async (tx) => {
        const workload = await queryWorkload(
          tx,
          organizationId,
          userId,
          scope,
          days,
          { now },
        );
        const [
          connections,
          activeSources,
          observations,
          matchedObservations,
          collectionRuns,
          caseStatuses,
          reports,
          analysis,
          storage,
        ] = await Promise.all([
          tx.socialConnection.groupBy({
            by: ["state"],
            where: {
              AND: [readableConnection(organizationId, userId), resourceScope],
            },
            _count: { _all: true },
          }),
          tx.monitoringSource.count({ where: { ...source, state: "ACTIVE" } }),
          tx.contentObservation.count({ where: observation }),
          tx.contentObservation.count({
            where: {
              ...observation,
              matches: {
                some: {
                  ruleVersion: {
                    rule: { ...personalRuleOwnedBy(userId), active: true },
                  },
                },
              },
            },
          }),
          tx.collectionRun.groupBy({
            by: ["status"],
            where: {
              organizationId,
              createdAt: window,
              source: { ...source, ownerId: userId },
            },
            _count: { _all: true },
          }),
          tx.reviewCase.groupBy({
            by: ["status"],
            where: review,
            _count: { _all: true },
          }),
          scope === "team"
            ? null
            : tx.workloadExecution.count({
                where: {
                  organizationId,
                  ownerId: userId,
                  createdAt: window,
                  ...visibleWorkloadExecution(organizationId),
                },
              }),
          tx.analysisRun.count({
            where: {
              organizationId,
              actorId: userId,
              createdAt: window,
              observation: {
                ...observation,
                observedAt: undefined,
              },
            },
          }),
          tx.protectedFile.aggregate({
            where: {
              AND: [
                evidenceResourceScope(organizationId, userId),
                { reviewCase: review },
              ],
              detachedAt: null,
            },
            _sum: { bytes: true },
          }),
        ]);
        return {
          scope,
          days: Number(days),
          asOf: now,
          connections: Object.fromEntries(
            connections.map(({ state, _count }) => [state, _count._all]),
          ),
          activeSources,
          observations,
          matchedObservations,
          collectionRuns: Object.fromEntries(
            collectionRuns.map(({ status, _count }) => [status, _count._all]),
          ),
          caseStatuses: Object.fromEntries(
            caseStatuses.map(({ status, _count }) => [status, _count._all]),
          ),
          workload,
          reports,
          analysis,
          registeredEvidenceBytes: storage._sum.bytes ?? 0,
          aiCost: null,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  @Get("platform/dashboard")
  @Header("Cache-Control", "no-store")
  async platform(@Req() request: Request) {
    const { userId } = await this.access.authenticate(request);
    if (
      !(await this.db.user.findFirst({
        where: {
          id: userId,
          platformAdmin: true,
          disabledAt: null,
          verifiedAt: { not: null },
        },
        select: { id: true },
      }))
    )
      throw new ForbiddenException();
    const database = await this.db.$queryRaw`SELECT 1`.then(
      () => "healthy",
      () => "unavailable",
    );
    return {
      api: "healthy",
      database,
      redis: null,
      workers: null,
      asOf: new Date(),
    };
  }
}
