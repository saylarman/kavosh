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
import { Prisma } from "@prisma/client";
import type { Request } from "express";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { authorizedSource } from "../intelligence/ranking";
import { caseScope } from "../review/cases";
import { providerCapabilities } from "./provider-capabilities";

function snapshot(value: Prisma.JsonValue) {
  if (
    !value ||
    Array.isArray(value) ||
    typeof value !== "object" ||
    typeof value.title !== "string"
  )
    return null;
  return {
    title: value.title,
    description:
      typeof value.description === "string" ? value.description : null,
    memberCount:
      typeof value.memberCount === "number" &&
      Number.isSafeInteger(value.memberCount) &&
      value.memberCount >= 0
        ? value.memberCount
        : null,
  };
}

@Controller("organizations/:organizationId/sources/:sourceId/profile")
export class SourceProfileController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async profile(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const source = {
      ...authorizedSource(organizationId, userId),
      id: sourceId,
    };
    return this.db.$transaction(
      async (tx) => {
        const current = await tx.monitoringSource.findFirst({
          where: source,
          select: { provider: true },
        });
        if (!current) throw new ForbiddenException();
        const [runs, cases] = await Promise.all([
          tx.collectionRun.findMany({
            where: {
              organizationId,
              source,
              status: "COMPLETED",
              finishedAt: { not: null },
              metadata: { not: Prisma.DbNull },
            },
            select: { id: true, finishedAt: true, metadata: true },
            orderBy: [{ finishedAt: "desc" }, { id: "desc" }],
            take: 30,
          }),
          tx.reviewCase.findMany({
            where: {
              AND: [
                caseScope(organizationId, userId, true),
                { observation: { version: { content: { source } } } },
              ],
            },
            select: { id: true, title: true, status: true },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 20,
          }),
        ]);
        return {
          capabilities: providerCapabilities(current.provider),
          metadataHistory: runs.flatMap(({ id, finishedAt, metadata }) => {
            const fields = snapshot(metadata);
            return fields && finishedAt
              ? [{ id, observedAt: finishedAt, ...fields }]
              : [];
          }),
          relatedCases: cases,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
}
