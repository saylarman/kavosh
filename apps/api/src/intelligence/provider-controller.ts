import {
  BadGatewayException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import {
  IsBoolean,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from "class-validator";
import type { Request } from "express";
import { accountRateLimit } from "../identity/account-rate-limit";
import { verifyPassword } from "../identity/credentials";
import { Database } from "../identity/database";
import { organizationMembership } from "../identity/organizations";
import { SessionAccess } from "../identity/session-access";
import { openSecret, sealSecret } from "../security/secrets";
import { ClaudeIntelligenceProvider, ProviderFailure } from "./provider";

class ProviderSettings {
  @Matches(/^[A-Za-z0-9._-]{1,128}$/u)
  model!: string;
  @IsBoolean()
  enabled!: boolean;
  @ValidateIf((_object, value) => value !== undefined)
  @Matches(/^[\x21-\x7e]{1,512}$/u)
  credential?: string;
  @IsString()
  @MinLength(1)
  @MaxLength(1024)
  password!: string;
}

const view = {
  provider: true,
  model: true,
  enabled: true,
  updatedAt: true,
} as const;

@Controller("organizations/:organizationId/intelligence/provider")
export class AiProviderController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
    @Inject(ClaudeIntelligenceProvider)
    private readonly provider: ClaudeIntelligenceProvider,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async settings(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    await this.administrator(this.db, organizationId, userId);
    return {
      configuration: await this.db.aiProviderSettings.findUnique({
        where: { organizationId },
        select: view,
      }),
    };
  }

  @Put()
  @Header("Cache-Control", "no-store")
  async update(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: ProviderSettings,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const actor = await this.access.authenticate(request);
    await this.administrator(this.db, organizationId, actor.userId);
    await accountRateLimit(
      this.db,
      request,
      "ai-provider-settings",
      actor.userId,
    );
    const user = await this.db.user.findUnique({
      where: { id: actor.userId },
      select: { passwordHash: true },
    });
    if (
      !user?.passwordHash ||
      !(await verifyPassword(input.password, user.passwordHash))
    )
      throw new UnauthorizedException();
    return this.db.$transaction(async (tx) => {
      await this.administrator(tx, organizationId, actor.userId);
      const session = await tx.session.findFirst({
        where: {
          id: actor.id,
          userId: actor.userId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          user: {
            passwordHash: user.passwordHash,
            disabledAt: null,
            verifiedAt: { not: null },
          },
        },
        select: { id: true },
      });
      if (!session) throw new UnauthorizedException();
      const encryptedCredential = input.credential
        ? sealSecret(
            Buffer.from(input.credential),
            this.context(organizationId),
          )
        : undefined;
      const data = { model: input.model, enabled: input.enabled };
      const configuration = encryptedCredential
        ? await tx.aiProviderSettings.upsert({
            where: { organizationId },
            create: {
              ...data,
              organizationId,
              provider: "CLAUDE",
              encryptedCredential,
            },
            update: { ...data, encryptedCredential },
            select: view,
          })
        : (
            await tx.aiProviderSettings.updateManyAndReturn({
              where: { organizationId },
              data,
              select: view,
            })
          )[0];
      if (!configuration)
        throw new NotFoundException("Configure a credential first");
      await tx.auditEvent.create({
        data: {
          organizationId,
          actorId: actor.userId,
          action: encryptedCredential
            ? "intelligence.provider_credential_set"
            : "intelligence.provider_updated",
          objectType: "aiProviderSettings",
          objectId: organizationId,
          correlationId: String(request.res?.getHeader("x-correlation-id")),
        },
      });
      return { configuration };
    });
  }

  @Post("verify")
  @Header("Cache-Control", "no-store")
  async verify(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    await this.administrator(this.db, organizationId, userId);
    await accountRateLimit(this.db, request, "ai-provider-verify", userId);
    const current = await this.db.aiProviderSettings.findFirst({
      where: {
        organizationId,
        organization: {
          memberships: {
            some: organizationMembership(userId, "workspace.manage"),
          },
        },
      },
      select: { encryptedCredential: true, model: true },
    });
    if (!current) throw new NotFoundException();
    try {
      const credential = openSecret(
        current.encryptedCredential,
        this.context(organizationId),
      ).toString();
      const models = await this.provider.discover(credential);
      return {
        models,
        configuredModelFound: models.some(({ id }) => id === current.model),
      };
    } catch (failure) {
      throw new BadGatewayException(
        failure instanceof ProviderFailure
          ? failure.code
          : "Provider verification unavailable",
      );
    }
  }

  private context(organizationId: string) {
    return "kavosh:ai:" + organizationId + ":CLAUDE";
  }

  private async administrator(
    db: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
  ) {
    const member = await db.membership.findFirst({
      where: {
        organizationId,
        ...organizationMembership(userId, "workspace.manage"),
      },
      select: { userId: true },
    });
    if (!member) throw new ForbiddenException();
  }
}
