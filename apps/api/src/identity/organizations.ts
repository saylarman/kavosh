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
import {
  IsString,
  Matches,
  MaxLength,
  IsArray,
  ArrayUnique,
  IsIn,
} from "class-validator";
import type { Request, Response } from "express";
import { Database } from "./database";
import { SessionAccess } from "./session-access";

const manage = "workspace.manage";
const manageMembers = "membership.manage";
const administrator = "Organization administrator";
const builtInRoles = [
  { name: administrator, permissions: [manage, manageMembers] },
  { name: "Team manager", permissions: [] },
  { name: "Reviewer", permissions: [] },
  { name: "Read-only viewer", permissions: [] },
] as const;

export function organizationMembership(
  userId: string,
  permission: string,
): Prisma.MembershipWhereInput {
  return {
    userId,
    user: { disabledAt: null, verifiedAt: { not: null } },
    role: { permissions: { some: { permissionKey: permission } } },
  };
}

class OrganizationName {
  @IsString()
  @MaxLength(100)
  @Matches(/\S/u)
  name!: string;
}

class OrganizationInput extends OrganizationName {
  @IsString()
  @MaxLength(60)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
  slug!: string;
}

class RoleAssignment {
  @IsString()
  @Matches(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu)
  roleId!: string;
}

class CustomRoleInput extends OrganizationName {
  @IsArray()
  @ArrayUnique()
  @IsIn([manage, manageMembers], { each: true })
  permissions!: string[];
}

const organizationView = { id: true, slug: true, name: true } as const;

@Controller("organizations")
export class OrganizationsController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get("creation-access")
  @Header("Cache-Control", "no-store")
  async creationAccess(@Req() request: Request) {
    const { userId } = await this.access.authenticate(request);
    const user = await this.db.user.findFirst({
      where: { id: userId, disabledAt: null, verifiedAt: { not: null } },
      select: { platformAdmin: true },
    });
    return { allowed: user?.platformAdmin === true };
  }

  @Post()
  async create(
    @Body() input: OrganizationInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const actor = await this.access.authenticate(request);
    return this.mutate(async (tx) => {
      const current = await tx.user.findFirst({
        where: {
          id: actor.userId,
          platformAdmin: true,
          disabledAt: null,
          verifiedAt: { not: null },
          sessions: {
            some: {
              id: actor.id,
              revokedAt: null,
              expiresAt: { gt: new Date() },
            },
          },
        },
        select: { id: true },
      });
      if (!current) throw new ForbiddenException();
      const organization = await tx.organization.create({
        data: { name: input.name.trim(), slug: input.slug },
        select: organizationView,
      });
      await tx.permission.createMany({
        data: [manage, manageMembers].map((key) => ({ key })),
        skipDuplicates: true,
      });
      for (const template of builtInRoles) {
        const role = await tx.role.create({
          data: { organizationId: organization.id, name: template.name },
          select: { id: true },
        });
        if (template.permissions.length) {
          await tx.rolePermission.createMany({
            data: template.permissions.map((permissionKey) => ({
              organizationId: organization.id,
              roleId: role.id,
              permissionKey,
            })),
          });
        }
        if (template.name === administrator) {
          await tx.membership.create({
            data: {
              organizationId: organization.id,
              roleId: role.id,
              userId: actor.userId,
            },
          });
        }
      }
      await this.audit(
        tx,
        response,
        actor.userId,
        organization.id,
        "organization.created",
        "organization",
        organization.id,
      );
      return organization;
    });
  }

  @Patch(":organizationId")
  async rename(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: OrganizationName,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const actor = await this.access.authenticate(request);
    return this.mutate(async (tx) => {
      const organization = await tx.organization.findFirst({
        where: {
          id: organizationId,
          memberships: { some: organizationMembership(actor.userId, manage) },
        },
        select: { id: true },
      });
      if (!organization) throw new ForbiddenException();
      const updated = await tx.organization.update({
        where: { id: organization.id },
        data: { name: input.name.trim() },
        select: organizationView,
      });
      await this.audit(
        tx,
        response,
        actor.userId,
        organizationId,
        "organization.renamed",
        "organization",
        organizationId,
      );
      return updated;
    });
  }

  @Get(":organizationId/members")
  @Header("Cache-Control", "no-store")
  async members(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const organization = await this.db.organization.findFirst({
      where: {
        id: organizationId,
        memberships: { some: organizationMembership(userId, manageMembers) },
      },
      select: {
        memberships: {
          take: 100,
          orderBy: { userId: "asc" },
          select: {
            user: { select: { id: true, email: true, disabledAt: true } },
            role: { select: { id: true, name: true } },
          },
        },
        roles: {
          take: 100,
          orderBy: { name: "asc" },
          select: {
            id: true,
            name: true,
            permissions: { select: { permissionKey: true } },
          },
        },
      },
    });
    if (!organization) throw new ForbiddenException();
    return { ...organization, actorId: userId };
  }

  @Post(":organizationId/roles")
  async createRole(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: CustomRoleInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.mutate(async (tx) => {
      const actor = await tx.membership.findFirst({
        where: {
          organizationId,
          ...organizationMembership(userId, manageMembers),
        },
        select: {
          role: {
            select: { permissions: { select: { permissionKey: true } } },
          },
        },
      });
      const held = new Set(
        actor?.role.permissions.map(({ permissionKey }) => permissionKey),
      );
      if (!actor || input.permissions.some((key) => !held.has(key)))
        throw new ForbiddenException();
      const role = await tx.role.create({
        data: { organizationId, name: input.name.trim() },
        select: { id: true, name: true },
      });
      if (input.permissions.length) {
        await tx.rolePermission.createMany({
          data: input.permissions.map((permissionKey) => ({
            organizationId,
            roleId: role.id,
            permissionKey,
          })),
        });
      }
      await this.audit(
        tx,
        response,
        userId,
        organizationId,
        "role.created",
        "role",
        role.id,
      );
      return role;
    });
  }

  @Patch(":organizationId/members/:memberId/role")
  async assign(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("memberId", ParseUUIDPipe) memberId: string,
    @Body() input: RoleAssignment,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    if (memberId === userId) throw new ForbiddenException();
    return this.mutate(async (tx) => {
      const actor = await tx.membership.findFirst({
        where: {
          organizationId,
          ...organizationMembership(userId, manageMembers),
        },
        select: {
          role: {
            select: { permissions: { select: { permissionKey: true } } },
          },
        },
      });
      if (!actor) throw new ForbiddenException();
      const target = await tx.membership.findUnique({
        where: { organizationId_userId: { organizationId, userId: memberId } },
        select: {
          role: {
            select: { permissions: { select: { permissionKey: true } } },
          },
        },
      });
      const role = await tx.role.findUnique({
        where: { organizationId_id: { organizationId, id: input.roleId } },
        select: {
          id: true,
          name: true,
          permissions: { select: { permissionKey: true } },
        },
      });
      const allowed = new Set(
        actor.role.permissions.map(({ permissionKey }) => permissionKey),
      );
      if (
        !target ||
        !role ||
        [...target.role.permissions, ...role.permissions].some(
          ({ permissionKey }) => !allowed.has(permissionKey),
        )
      )
        throw new ForbiddenException();
      await tx.membership.update({
        where: { organizationId_userId: { organizationId, userId: memberId } },
        data: { roleId: role.id },
      });
      await this.audit(
        tx,
        response,
        userId,
        organizationId,
        "membership.role_changed",
        "user",
        memberId,
      );
      return { id: role.id, name: role.name };
    });
  }

  private audit(
    tx: Prisma.TransactionClient,
    response: Response,
    actorId: string,
    organizationId: string,
    action: string,
    objectType: string,
    objectId: string,
  ) {
    return tx.auditEvent.create({
      data: {
        actorId,
        organizationId,
        action,
        objectType,
        objectId,
        correlationId: String(response.getHeader("x-correlation-id")),
      },
    });
  }

  private async mutate<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    try {
      return await this.db.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2034"].includes(error.code)
      )
        throw new ConflictException(
          "Duplicate identifier or concurrent change",
        );
      throw error;
    }
  }
}
