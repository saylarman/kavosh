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
import { authorizedSource } from "./ranking";

const lookback = 30 * 86_400_000;
const candidateLimit = 300;

@Controller("organizations/:organizationId/sources/:sourceId/recommendations")
export class SourceRecommendationsController {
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
    const source = authorizedSource(organizationId, userId);
    const rangeEnd = new Date();
    const rangeStart = new Date(rangeEnd.getTime() - lookback);
    const ruleScope = { rule: { ownerId: userId, active: true } };
    const select = {
      observationId: true,
      ruleId: true,
      ruleVersion: { select: { rule: { select: { name: true } } } },
      observation: {
        select: {
          observedAt: true,
          version: {
            select: {
              content: {
                select: {
                  source: { select: { id: true, identifier: true } },
                },
              },
            },
          },
        },
      },
    } as const;
    return this.db.$transaction(
      async (tx) => {
        if (
          !(await tx.monitoringSource.findFirst({
            where: { ...source, id: sourceId },
            select: { id: true },
          }))
        )
          throw new ForbiddenException();
        const anchorRules = await tx.observationMatch.groupBy({
          by: ["ruleId"],
          where: {
            organizationId,
            ruleVersion: ruleScope,
            observation: {
              observedAt: { gte: rangeStart, lte: rangeEnd },
              version: { content: { source: { ...source, id: sourceId } } },
            },
          },
          orderBy: { ruleId: "asc" },
          take: 31,
        });
        if (!anchorRules.length)
          return { days: 30, truncated: false, suggestions: [] };
        const candidates = await tx.observationMatch.findMany({
          where: {
            organizationId,
            ruleId: {
              in: anchorRules.slice(0, 30).map(({ ruleId }) => ruleId),
            },
            ruleVersion: ruleScope,
            observation: {
              observedAt: { gte: rangeStart, lte: rangeEnd },
              version: {
                content: { source: { ...source, id: { not: sourceId } } },
              },
            },
          },
          select,
          orderBy: [
            { observation: { observedAt: "desc" } },
            { observationId: "desc" },
            { ruleId: "asc" },
            { version: "desc" },
          ],
          take: candidateLimit + 1,
        });
        const grouped = new Map<
          string,
          {
            source: { id: string; identifier: string };
            evidence: Map<string, { observationId: string; rule: string }>;
            newest: number;
          }
        >();
        for (const match of candidates.slice(0, candidateLimit)) {
          const candidate = match.observation.version.content.source;
          const row = grouped.get(candidate.id) ?? {
            source: candidate,
            evidence: new Map(),
            newest: match.observation.observedAt.getTime(),
          };
          if (!row.evidence.has(match.ruleId))
            row.evidence.set(match.ruleId, {
              observationId: match.observationId,
              rule: match.ruleVersion.rule.name,
            });
          grouped.set(candidate.id, row);
        }
        const suggestions = [...grouped.values()]
          .sort(
            (a, b) =>
              b.evidence.size - a.evidence.size ||
              b.newest - a.newest ||
              a.source.id.localeCompare(b.source.id),
          )
          .slice(0, 10)
          .map(({ source, evidence }) => ({
            source,
            sharedRuleCount: evidence.size,
            evidence: [...evidence.values()].slice(0, 5),
          }));
        return {
          days: 30,
          truncated:
            anchorRules.length > 30 || candidates.length > candidateLimit,
          suggestions,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
}
