import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  HttpCode,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  IsEmail,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from "class-validator";
import type { Request, Response } from "express";
import { Database } from "./database";
import { SessionAccess } from "./session-access";
import { AccountMail } from "./account-mail";
import { organizationMembership } from "./organizations";
import { digestToken, hashPassword, issueToken } from "./credentials";
import { accountRateLimit } from "./account-rate-limit";
import { UnauthorizedException } from "@nestjs/common";

class InvitationInput {
  @IsEmail()
  @MaxLength(254)
  email!: string;
  @IsUUID()
  roleId!: string;
  @IsOptional()
  @IsUUID()
  teamId?: string;
}
class AcceptInvitation {
  @Matches(/^[a-zA-Z0-9_-]{43}$/u)
  token!: string;
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  password?: string;
}
const invitationView = {
  id: true,
  email: true,
  roleId: true,
  teamId: true,
  expiresAt: true,
  acceptedAt: true,
  revokedAt: true,
} as const;

@Controller()
export class InvitationsController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
    @Inject(AccountMail) private readonly mail: AccountMail,
  ) {}

  private async authorize(
    tx: Prisma.TransactionClient,
    organizationId: string,
    issuerId: string,
    roleId?: string,
    teamId?: string | null,
  ) {
    const issuer = await tx.membership.findFirst({
      where: {
        organizationId,
        ...organizationMembership(issuerId, "membership.manage"),
      },
      select: {
        role: { select: { permissions: { select: { permissionKey: true } } } },
      },
    });
    if (!issuer) throw new ForbiddenException();
    if (!roleId) return;
    const held = new Set(
      issuer.role.permissions.map(({ permissionKey }) => permissionKey),
    );
    const role = await tx.role.findUnique({
      where: { organizationId_id: { organizationId, id: roleId } },
      select: { permissions: { select: { permissionKey: true } } },
    });
    if (
      !role ||
      role.permissions.some(({ permissionKey }) => !held.has(permissionKey))
    )
      throw new ForbiddenException();
    if (
      teamId &&
      (!held.has("workspace.manage") ||
        !(await tx.team.findUnique({
          where: { organizationId_id: { organizationId, id: teamId } },
          select: { id: true },
        })))
    )
      throw new ForbiddenException();
  }

  @Get("organizations/:organizationId/invitations")
  @Header("Cache-Control", "no-store")
  async list(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const organization = await this.db.organization.findFirst({
      where: {
        id: organizationId,
        memberships: {
          some: organizationMembership(userId, "membership.manage"),
        },
      },
      select: {
        invitations: {
          select: invitationView,
          orderBy: [{ expiresAt: "desc" }, { id: "desc" }],
          take: 100,
        },
      },
    });
    if (!organization) throw new ForbiddenException();
    return organization.invitations;
  }

  @Post("organizations/:organizationId/invitations")
  async issue(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: InvitationInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    await accountRateLimit(this.db, request, "invitation-mail", userId);
    const email = input.email.trim().toLowerCase();
    const token = issueToken();
    const invitation = await this.transaction(async (tx) => {
      await this.authorize(
        tx,
        organizationId,
        userId,
        input.roleId,
        input.teamId,
      );
      await tx.invitation.updateMany({
        where: { organizationId, email, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      const record = await tx.invitation.create({
        data: {
          organizationId,
          roleId: input.roleId,
          teamId: input.teamId,
          issuedById: userId,
          email,
          tokenDigest: token.digest,
          expiresAt: new Date(Date.now() + 86400000),
        },
        select: invitationView,
      });
      await this.audit(
        tx,
        response,
        organizationId,
        userId,
        record.id,
        "invitation.issued",
      );
      return record;
    });
    await this.mail.deliver(email, "invitation", token.value);
    return invitation;
  }

  @Post("organizations/:organizationId/invitations/:id/resend")
  @HttpCode(200)
  async resend(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    await accountRateLimit(this.db, request, "invitation-mail", userId);
    const token = issueToken();
    const invitation = await this.transaction(async (tx) => {
      await this.authorize(tx, organizationId, userId);
      const old = await tx.invitation.findFirst({
        where: { id, organizationId, revokedAt: null, acceptedAt: null },
      });
      if (!old) throw new ForbiddenException();
      await this.authorize(tx, organizationId, userId, old.roleId, old.teamId);
      const record = await tx.invitation.update({
        where: { id },
        data: {
          issuedById: userId,
          tokenDigest: token.digest,
          expiresAt: new Date(Date.now() + 86400000),
        },
        select: invitationView,
      });
      await this.audit(
        tx,
        response,
        organizationId,
        userId,
        id,
        "invitation.resent",
      );
      return record;
    });
    await this.mail.deliver(invitation.email, "invitation", token.value);
    return invitation;
  }

  @Delete("organizations/:organizationId/invitations/:id")
  @HttpCode(204)
  async revoke(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    await this.transaction(async (tx) => {
      await this.authorize(tx, organizationId, userId);
      const result = await tx.invitation.updateMany({
        where: { id, organizationId, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (result.count)
        await this.audit(
          tx,
          response,
          organizationId,
          userId,
          id,
          "invitation.revoked",
        );
    });
  }

  @Post("invitations/accept")
  @HttpCode(204)
  async accept(
    @Body() input: AcceptInvitation,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    await accountRateLimit(this.db, request, "invitation-accept");
    const tokenDigest = digestToken(input.token);
    const active = {
      tokenDigest,
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    };
    const pending = await this.db.invitation.findFirst({
      where: active,
      select: { email: true },
    });
    if (!pending)
      throw new BadRequestException("Invitation is invalid or expired");
    const session = await this.access
      .authenticate(request)
      .catch((error: unknown) => {
        if (error instanceof UnauthorizedException) return undefined;
        throw error;
      });
    const existing = await this.db.user.findUnique({
      where: { email: pending.email },
      select: { id: true, disabledAt: true },
    });
    if (existing && (existing.id !== session?.userId || existing.disabledAt))
      throw new ForbiddenException("Sign in with the invited account");
    if (!existing && session)
      throw new ForbiddenException("Sign out before activating a new account");
    let passwordHash: string | undefined;
    if (!existing) {
      try {
        passwordHash = await hashPassword(input.password ?? "");
      } catch (error) {
        if (error instanceof RangeError)
          throw new BadRequestException("Password does not meet the policy");
        throw error;
      }
    }
    await this.transaction(async (tx) => {
      const invitation = await tx.invitation.findFirst({
        where: { ...active, expiresAt: { gt: new Date() } },
      });
      if (!invitation?.issuedById)
        throw new BadRequestException("Invitation is invalid or expired");
      await this.authorize(
        tx,
        invitation.organizationId,
        invitation.issuedById,
        invitation.roleId,
        invitation.teamId,
      );
      const now = new Date();
      const claimed = await tx.invitation.updateMany({
        where: { ...active, id: invitation.id, expiresAt: { gt: now } },
        data: { acceptedAt: now },
      });
      if (claimed.count !== 1)
        throw new BadRequestException("Invitation is invalid or expired");
      const user = existing
        ? await tx.user.findFirst({
            where: {
              id: existing.id,
              email: invitation.email,
              disabledAt: null,
              sessions: {
                some: {
                  id: session?.id,
                  revokedAt: null,
                  expiresAt: { gt: now },
                },
              },
            },
            select: { id: true },
          })
        : await tx.user.create({
            data: { email: invitation.email, passwordHash, verifiedAt: now },
            select: { id: true },
          });
      if (!user) throw new ForbiddenException();
      await tx.membership.create({
        data: {
          organizationId: invitation.organizationId,
          userId: user.id,
          roleId: invitation.roleId,
        },
      });
      if (invitation.teamId) {
        await tx.teamMembership.create({
          data: {
            organizationId: invitation.organizationId,
            teamId: invitation.teamId,
            userId: user.id,
            roleId: invitation.roleId,
          },
        });
      }
      await this.audit(
        tx,
        response,
        invitation.organizationId,
        user.id,
        invitation.id,
        "invitation.accepted",
      );
    });
  }

  private audit(
    tx: Prisma.TransactionClient,
    response: Response,
    organizationId: string,
    actorId: string,
    id: string,
    action: string,
  ) {
    return tx.auditEvent.create({
      data: {
        organizationId,
        actorId,
        action,
        objectType: "invitation",
        objectId: id,
        correlationId: String(response.getHeader("x-correlation-id")),
      },
    });
  }
  private async transaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    try {
      return await this.db.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2034"].includes(error.code)
      )
        throw new ConflictException(
          "Account or membership already exists, or a concurrent change occurred",
        );
      throw error;
    }
  }
}
