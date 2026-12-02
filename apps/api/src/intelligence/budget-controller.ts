import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { Matches } from "class-validator";
import type { Request } from "express";
import { Database } from "../identity/database";
import { organizationMembership } from "../identity/organizations";
import { SessionAccess } from "../identity/session-access";

class BudgetInput {
  @Matches(/^[1-9][0-9]{0,11}$/u)
  dailyTokens!: string;
  @Matches(/^[1-9][0-9]{0,11}$/u)
  monthlyTokens!: string;
}

@Controller("organizations/:organizationId/intelligence/budget")
export class AiBudgetController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async read(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    await this.authorize(this.db, organizationId, userId);
    const policy = await this.db.aiBudgetPolicy.findUnique({
      where: { organizationId },
    });
    const usage = await this.db.aiUsageReservation.findMany({
      where: { organizationId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
      select: {
        id: true,
        state: true,
        reservedTokens: true,
        inputTokens: true,
        outputTokens: true,
        createdAt: true,
      },
    });
    return {
      policy: policy && {
        dailyTokens: String(policy.dailyTokens),
        monthlyTokens: String(policy.monthlyTokens),
      },
      usage: usage.map(
        ({ reservedTokens, inputTokens, outputTokens, ...row }) => ({
          ...row,
          reservedTokens: String(reservedTokens),
          inputTokens: inputTokens?.toString() ?? null,
          outputTokens: outputTokens?.toString() ?? null,
          cost: null,
        }),
      ),
    };
  }

  @Put()
  @Header("Cache-Control", "no-store")
  async update(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: BudgetInput,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const dailyTokens = BigInt(input.dailyTokens),
      monthlyTokens = BigInt(input.monthlyTokens);
    if (monthlyTokens < dailyTokens)
      throw new BadRequestException("Monthly limit must cover daily limit");
    return this.db.$transaction(async (tx) => {
      await this.authorize(tx, organizationId, userId);
      const data = { dailyTokens, monthlyTokens };
      await tx.aiBudgetPolicy.upsert({
        where: { organizationId },
        create: { organizationId, ...data },
        update: data,
      });
      await tx.auditEvent.create({
        data: {
          organizationId,
          actorId: userId,
          objectType: "aiBudgetPolicy",
          objectId: organizationId,
          action: "intelligence.budget_updated",
          correlationId: String(request.res?.getHeader("x-correlation-id")),
        },
      });
      return {
        dailyTokens: String(dailyTokens),
        monthlyTokens: String(monthlyTokens),
      };
    });
  }

  private async authorize(
    db: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
  ) {
    if (
      !(await db.membership.findFirst({
        where: {
          organizationId,
          ...organizationMembership(userId, "workspace.manage"),
        },
        select: { userId: true },
      }))
    )
      throw new ForbiddenException();
  }
}
