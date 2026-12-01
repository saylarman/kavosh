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
  Patch,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { IsString, Matches, MaxLength } from "class-validator";
import type { Request, Response } from "express";
import { Database } from "./database";
import { organizationMembership } from "./organizations";
import { SessionAccess } from "./session-access";

class CreateTeamDto {
  @IsString()
  @MaxLength(100)
  @Matches(/\S/u)
  name!: string;
}

@Controller("organizations/:organizationId/teams")
export class TeamsController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const organization = await this.database.organization.findFirst({
      where: {
        id: organizationId,
        memberships: {
          some: organizationMembership(userId, "workspace.manage"),
        },
      },
      select: {
        teams: {
          select: { id: true, name: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
          take: 100,
        },
      },
    });
    if (!organization) throw new ForbiddenException();
    return organization.teams;
  }

  @Post()
  async create(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: CreateTeamDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.save(organizationId, input, request, response);
  }

  @Patch(":teamId")
  async rename(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("teamId", ParseUUIDPipe) teamId: string,
    @Body() input: CreateTeamDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.save(organizationId, input, request, response, teamId);
  }

  private async save(
    organizationId: string,
    input: CreateTeamDto,
    request: Request,
    response: Response,
    teamId?: string,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    try {
      return await this.database.$transaction(
        async (transaction) => {
          const organization = await transaction.organization.findFirst({
            where: {
              id: organizationId,
              memberships: {
                some: organizationMembership(userId, "workspace.manage"),
              },
            },
            select: { id: true },
          });
          if (!organization) throw new ForbiddenException();
          const name = input.name.trim();
          const projection = { id: true, name: true } as const;
          const team = teamId
            ? await transaction.team.update({
                where: { organizationId_id: { organizationId, id: teamId } },
                data: { name },
                select: projection,
              })
            : await transaction.team.create({
                data: { organizationId, name },
                select: projection,
              });
          await transaction.auditEvent.create({
            data: {
              organizationId: organization.id,
              actorId: userId,
              action: teamId ? "team.renamed" : "team.created",
              objectType: "team",
              objectId: team.id,
              correlationId: String(response.getHeader("x-correlation-id")),
            },
          });
          return team;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("Team name already exists");
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034"
      ) {
        throw new ConflictException("Concurrent change. Reload and retry.");
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2025"
      )
        throw new ForbiddenException();
      throw error;
    }
  }
}
