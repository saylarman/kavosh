import { randomUUID } from "node:crypto";
import { IsBoolean } from "class-validator";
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
  Patch,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  IsInt,
  Min,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";
import type { Request, Response } from "express";
import { accountRateLimit } from "../identity/account-rate-limit";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { openSecret, sealSecret } from "../security/secrets";
import { deliveryOrigin, ProviderRegistry } from "./providers";
import type { ProviderName } from "./providers";
import { canonicalSource } from "./source-url";

import { providerCapabilities } from "./provider-capabilities";
import type { RegistrationProposal } from "@prisma/client";

class ProposalScheduleInput {
  @IsBoolean() enabled!: boolean;
  @IsIn([1, 6, 24]) intervalHours!: number;
  @IsInt() @Min(0) revision!: number;
}
const scheduleView = {
  enabled: true,
  intervalHours: true,
  revision: true,
  nextAt: true,
} as const;
class ProposalAction {
  @IsIn(["ACCEPT", "DISMISS", "USEFUL", "RENEW"]) action!:
    "ACCEPT" | "DISMISS" | "USEFUL" | "RENEW";
  @IsInt() @Min(0) revision!: number;
}

function presentProposal(row: RegistrationProposal, provider: string) {
  const {
    id,
    canonicalUrl,
    observationId,
    status,
    createdAt,
    expiresAt,
    revision,
    history,
    registeredId,
  } = row;
  return {
    id,
    canonicalUrl,
    observationId,
    status,
    createdAt,
    expiresAt,
    revision,
    history,
    registeredId,
    visibility: "PERSONAL",
    basis: "OBSERVED_LINK",
    expired: status === "PENDING" && expiresAt.getTime() <= Date.now(),
    capabilities: providerCapabilities(provider),
  };
}

class Credential {
  @IsString()
  @MaxLength(150)
  credential!: string;
}
class ConnectionInput extends Credential {
  @IsIn(["TELEGRAM", "INSTAGRAM"])
  provider!: ProviderName;
  @IsIn(["PERSONAL", "TEAM", "ORGANIZATION"])
  visibility!: "PERSONAL" | "TEAM" | "ORGANIZATION";
  @IsOptional()
  @IsUUID()
  teamId?: string;
}
class SourceInput {
  @IsUUID()
  connectionId!: string;
  @IsString()
  @MaxLength(300)
  url!: string;
  @IsOptional()
  @IsIn(["PERSONAL", "TEAM", "ORGANIZATION"])
  visibility?: "PERSONAL" | "TEAM" | "ORGANIZATION";
  @IsOptional()
  @IsUUID()
  teamId?: string;
}
class SourcePolicy {
  @IsIn(["PERSONAL", "TEAM", "ORGANIZATION"])
  visibility!: "PERSONAL" | "TEAM" | "ORGANIZATION";
  @IsOptional()
  @IsUUID()
  teamId?: string;
}
class Lifecycle {
  @IsIn(["ACTIVE", "SUSPENDED", "ARCHIVED"])
  state!: "ACTIVE" | "SUSPENDED" | "ARCHIVED";
}

const connectionView = {
  id: true,
  ownerId: true,
  teamId: true,
  provider: true,
  label: true,
  visibility: true,
  state: true,
  checkedAt: true,
  credentialExpiresAt: true,
  credentialIssuedAt: true,
  credentialRefreshNextAt: true,
  credentialRefreshFailure: true,
} as const;
const sourceView = {
  id: true,
  ownerId: true,
  connectionId: true,
  provider: true,
  identifier: true,
  canonicalUrl: true,
  state: true,
  accessState: true,
  visibility: true,
  teamId: true,
  accessCheckedAt: true,
} as const;

function membership(userId: string): Prisma.MembershipWhereInput {
  return { userId, user: { disabledAt: null, verifiedAt: { not: null } } };
}
export function readableConnection(
  organizationId: string,
  userId: string,
): Prisma.SocialConnectionWhereInput {
  return {
    organizationId,
    organization: { memberships: { some: membership(userId) } },
    OR: [
      { ownerId: userId, visibility: "PERSONAL" },
      { visibility: "ORGANIZATION" },
      { visibility: "TEAM", team: { members: { some: { userId } } } },
    ],
  };
}

export function sourceVisibility(
  userId: string,
): Prisma.MonitoringSourceWhereInput {
  return {
    OR: [
      { ownerId: userId, visibility: "PERSONAL" },
      { visibility: "ORGANIZATION" },
      { visibility: "TEAM", team: { members: { some: { userId } } } },
    ],
  };
}

@Controller("organizations/:organizationId")
export class MonitoringRegistryController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
    @Inject(ProviderRegistry) private readonly providers: ProviderRegistry,
  ) {}

  @Get("connections")
  @Header("Cache-Control", "no-store")
  async connections(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    await this.requireMembership(this.db, organizationId, userId);
    const rows = await this.db.socialConnection.findMany({
      where: readableConnection(organizationId, userId),
      select: connectionView,
      orderBy: [{ label: "asc" }, { id: "asc" }],
      take: 100,
    });
    return rows.map(
      ({
        ownerId,
        credentialRefreshNextAt,
        credentialRefreshFailure,
        ...row
      }) => ({
        ...row,
        ...(ownerId === userId
          ? { credentialRefreshNextAt, credentialRefreshFailure }
          : {}),
        canManage: ownerId === userId,
        canConfigureDelivery:
          ownerId === userId &&
          row.state === "CONNECTED" &&
          row.provider === "TELEGRAM" &&
          !!deliveryOrigin(),
      }),
    );
  }

  @Post("connections")
  async connect(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: ConnectionInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    if ((input.visibility === "TEAM") !== !!input.teamId)
      throw new BadRequestException("Team visibility requires a team");
    await this.requireMembership(this.db, organizationId, userId, input.teamId);
    await accountRateLimit(this.db, request, "connection-verify", userId);
    const bot = await this.providers
      .adapter(input.provider)
      .verifyCredential(input.credential);
    return this.transaction(async (tx) => {
      await this.requireMembership(tx, organizationId, userId, input.teamId);
      const record = await tx.socialConnection.create({
        data: {
          organizationId,
          ownerId: userId,
          provider: input.provider,
          teamId: input.teamId,
          visibility: input.visibility,
          externalId: bot.externalId,
          label: bot.label,
          checkedAt: new Date(),
          encryptedCredential: sealSecret(
            Buffer.from(input.credential),
            this.credentialContext(
              organizationId,
              input.provider,
              bot.externalId,
            ),
          ),
        },
        select: connectionView,
      });
      await this.audit(
        tx,
        response,
        organizationId,
        userId,
        "connection.authorized",
        "connection",
        record.id,
      );
      return record;
    });
  }

  @Patch("connections/:id/credential")
  async reconnect(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: Credential,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const where = {
      ...readableConnection(organizationId, userId),
      id,
      ownerId: userId,
    };
    const current = await this.db.socialConnection.findFirst({
      where,
      select: { provider: true, externalId: true, teamId: true },
    });
    if (!current) throw new ForbiddenException();
    await this.requireMembership(
      this.db,
      organizationId,
      userId,
      current.teamId,
    );
    await accountRateLimit(this.db, request, "connection-verify", userId);
    const bot = await this.providers
      .adapter(current.provider as ProviderName)
      .verifyCredential(input.credential);
    if (bot.externalId !== current.externalId)
      throw new BadRequestException(
        "Credential identifies a different account",
      );
    return this.transaction(async (tx) => {
      await this.requireMembership(tx, organizationId, userId, current.teamId);
      const next = await tx.socialConnection.updateManyAndReturn({
        where,
        data: {
          state: "CONNECTED",
          webhookSecretDigest: null,
          label: bot.label,
          checkedAt: new Date(),
          encryptedCredential: sealSecret(
            Buffer.from(input.credential),
            this.credentialContext(
              organizationId,
              current.provider,
              bot.externalId,
            ),
          ),
        },
        select: connectionView,
      });
      if (next.length !== 1) throw new ForbiddenException();
      await tx.monitoringSource.updateMany({
        where: { organizationId, connectionId: id },
        data: {
          accessState: "UNVERIFIED",
          externalSourceId: null,
          accessCheckedAt: null,
        },
      });
      await this.audit(
        tx,
        response,
        organizationId,
        userId,
        "connection.reauthorized",
        "connection",
        id,
      );
      return next[0];
    });
  }

  @Delete("connections/:id")
  async disconnect(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.transaction(async (tx) => {
      const updated = await tx.socialConnection.updateMany({
        where: {
          ...readableConnection(organizationId, userId),
          id,
          ownerId: userId,
          state: "CONNECTED",
        },
        data: {
          state: "DISCONNECTED",
          encryptedCredential: null,
          credentialIssuedAt: null,
          credentialExpiresAt: null,
          credentialRefreshLeaseUntil: null,
          credentialRefreshNextAt: null,
          credentialRefreshFailure: null,
          credentialExpiryNotifiedAt: null,
          webhookSecretDigest: null,
        },
      });
      if (updated.count !== 1) throw new ForbiddenException();
      await tx.monitoringSource.updateMany({
        where: { organizationId, connectionId: id },
        data: {
          accessState: "UNVERIFIED",
          externalSourceId: null,
          accessCheckedAt: null,
        },
      });
      await this.audit(
        tx,
        response,
        organizationId,
        userId,
        "connection.disconnected",
        "connection",
        id,
      );
      return { disconnected: true };
    });
  }

  @Get("sources")
  @Header("Cache-Control", "no-store")
  async sources(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    await this.requireMembership(this.db, organizationId, userId);
    const rows = await this.db.monitoringSource.findMany({
      where: {
        organizationId,
        ...sourceVisibility(userId),
        connection: readableConnection(organizationId, userId),
      },
      select: sourceView,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
    });
    return rows.map(({ ownerId, ...row }) => ({
      ...row,
      canManage: ownerId === userId,
    }));
  }

  @Get("sources/:id")
  @Header("Cache-Control", "no-store")
  async sourceDetails(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
  ) {
    const { userId } = await this.access.authenticate(request);
    const record = await this.db.monitoringSource.findFirst({
      where: {
        id,
        organizationId,
        ...sourceVisibility(userId),
        connection: readableConnection(organizationId, userId),
      },
      select: {
        ...sourceView,
        createdAt: true,
        connection: { select: { label: true, state: true } },
      },
    });
    if (!record) throw new ForbiddenException();
    const { ownerId, ...details } = record;
    const history = await this.db.contentObservation.findMany({
      where: {
        organizationId,
        version: {
          content: {
            source: {
              id,
              organizationId,
              ...sourceVisibility(userId),
              state: { not: "ARCHIVED" },
              accessState: "AUTHORIZED",
              connection: {
                ...readableConnection(organizationId, userId),
                state: "CONNECTED",
              },
            },
          },
        },
      },
      select: {
        id: true,
        observedAt: true,
        views: true,
        engagement: true,
        version: {
          select: {
            text: true,
            content: { select: { publishedAt: true, originalUrl: true } },
          },
        },
      },
      orderBy: [{ observedAt: "desc" }, { id: "desc" }],
      take: 30,
    });
    return {
      ...details,
      canManage: ownerId === userId,
      history: history.map(({ views, engagement, ...row }) => ({
        ...row,
        views: views?.toString() ?? null,
        engagement: engagement?.toString() ?? null,
      })),
    };
  }

  @Post("sources")
  async register(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Body() input: SourceInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);

    return this.transaction((tx) =>
      this.registerInTransaction(
        tx,
        organizationId,
        userId,
        input,
        response,
        "ACTIVE",
      ),
    );
  }
  private async registerInTransaction(
    tx: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
    input: SourceInput,
    response: Response,
    state: "ACTIVE" | "SUSPENDED",
  ) {
    const visibility = input.visibility ?? "PERSONAL";
    if ((visibility === "TEAM") !== !!input.teamId)
      throw new BadRequestException("Team visibility requires a team");

    await this.requireMembership(tx, organizationId, userId, input.teamId);
    const connection = await tx.socialConnection.findFirst({
      where: {
        ...readableConnection(organizationId, userId),
        id: input.connectionId,
        ownerId: userId,
        state: "CONNECTED",
      },
      select: { id: true, provider: true, teamId: true },
    });
    if (!connection) throw new ForbiddenException();
    await this.requireMembership(tx, organizationId, userId, connection.teamId);
    const canonical = canonicalSource(
      connection.provider as ProviderName,
      input.url,
    );
    const record = await tx.monitoringSource.create({
      data: {
        organizationId,
        ownerId: userId,
        connectionId: connection.id,
        visibility,
        teamId: input.teamId,
        provider: connection.provider,
        ...canonical,
        state,
      },
      select: sourceView,
    });
    await this.audit(
      tx,
      response,
      organizationId,
      userId,
      "source.registered",
      "source",
      record.id,
    );
    return record;
  }

  @Get("sources/:sourceId/proposals")
  @Header("Cache-Control", "no-store")
  async proposals(
    @Param("organizationId", ParseUUIDPipe) org: string,
    @Param("sourceId", ParseUUIDPipe) source: string,
    @Req() req: Request,
  ) {
    return this.readProposals(org, source, req);
  }

  @Post("sources/:sourceId/proposals")
  async generateProposals(
    @Param("organizationId", ParseUUIDPipe) org: string,
    @Param("sourceId", ParseUUIDPipe) source: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.access.requireOrigin(req);
    return this.readProposals(org, source, req, res);
  }

  private async readProposals(
    organizationId: string,
    sourceId: string,
    req: Request,
    res?: Response,
  ) {
    const { userId: actorId } = await this.access.authenticate(req);
    return this.transaction(async (tx) => {
      const anchor = await proposalAnchor(
        tx,
        organizationId,
        actorId,
        sourceId,
      );
      const scope = { organizationId, actorId, sourceId };
      const evidence = { organizationId, version: { content: { sourceId } } };
      if (res) {
        const now = new Date();
        await generateObservedLinks(
          tx,
          scope,
          anchor,
          now,
          String(res.getHeader("x-correlation-id")),
        );
      }
      const rows = await tx.registrationProposal.findMany({
        where: { ...scope, observation: evidence },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 100,
      });
      return rows.map((row) => presentProposal(row, anchor.provider));
    });
  }

  @Get("sources/:sourceId/proposals/schedule")
  @Header("Cache-Control", "no-store")
  async proposalSchedule(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Req() req: Request,
  ) {
    const { userId: actorId } = await this.access.authenticate(req);
    return this.transaction(async (tx) => {
      await proposalAnchor(tx, organizationId, actorId, sourceId);
      return (
        (await tx.registrationProposalSchedule.findFirst({
          where: { organizationId, actorId, sourceId },
          select: scheduleView,
        })) ?? { enabled: false, intervalHours: 24, revision: 0, nextAt: null }
      );
    });
  }

  @Patch("sources/:sourceId/proposals/schedule")
  async saveProposalSchedule(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Body() input: ProposalScheduleInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.access.requireOrigin(req);
    const { userId: actorId } = await this.access.authenticate(req);
    return this.transaction(async (tx) => {
      await proposalAnchor(tx, organizationId, actorId, sourceId);
      const scope = { organizationId, sourceId, actorId };
      const where = { organizationId_sourceId_actorId: scope };
      const current = await tx.registrationProposalSchedule.findUnique({
        where,
      });
      if ((current?.revision ?? 0) !== input.revision)
        throw new ConflictException();
      if (
        current &&
        current.enabled === input.enabled &&
        current.intervalHours === input.intervalHours
      )
        return {
          enabled: current.enabled,
          intervalHours: current.intervalHours,
          revision: current.revision,
          nextAt: current.nextAt,
        };
      const data = {
        enabled: input.enabled,
        intervalHours: input.intervalHours,
        nextAt: input.enabled ? new Date() : null,
        revision: input.revision + 1,
      };
      const saved = current
        ? await tx.registrationProposalSchedule.update({
            where,
            data,
            select: scheduleView,
          })
        : await tx.registrationProposalSchedule.create({
            data: { ...scope, ...data },
            select: scheduleView,
          });
      await this.audit(
        tx,
        res,
        organizationId,
        actorId,
        input.enabled
          ? "proposal.schedule.enabled"
          : "proposal.schedule.disabled",
        "source",
        sourceId,
      );
      return saved;
    });
  }
  @Patch("sources/:sourceId/proposals/:id")
  async decideProposal(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("sourceId", ParseUUIDPipe) sourceId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: ProposalAction,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.access.requireOrigin(req);
    const { userId: actorId } = await this.access.authenticate(req);
    return this.transaction(async (tx) => {
      const anchor = await proposalAnchor(
        tx,
        organizationId,
        actorId,
        sourceId,
      );
      const row = await tx.registrationProposal.findFirst({
        where: {
          organizationId,
          sourceId,
          actorId,
          id,
          observation: { version: { content: { sourceId } } },
        },
      });
      if (!row) throw new ForbiddenException();
      const history = row.history as { action: string; at: string }[];
      if (
        row.revision === input.revision + 1 &&
        history.at(-1)?.action === input.action
      )
        return presentProposal(row, anchor.provider);

      if (input.action === "RENEW") {
        const now = new Date();
        if (
          row.status !== "PENDING" ||
          row.revision !== input.revision ||
          row.expiresAt > now
        )
          throw new ConflictException();
        const fresh = (
          await observedLinks(tx, organizationId, sourceId, anchor, now)
        ).get(row.canonicalUrl);
        if (!fresh || fresh === row.observationId)
          throw new ConflictException();
        const old = await tx.contentObservation.findUniqueOrThrow({
          where: { id: row.observationId },
          select: { observedAt: true },
        });
        if (
          !(await tx.contentObservation.findFirst({
            where: {
              organizationId,
              id: fresh,
              observedAt: { gt: old.observedAt },
            },
          }))
        )
          throw new ConflictException();
        const updated = await tx.registrationProposal.update({
          where: { id },
          data: {
            revision: { increment: 1 },
            observationId: fresh,
            expiresAt: new Date(+now + 30 * 86400000),
            history: [
              ...history,
              {
                action: "RENEW",
                at: now.toISOString(),
                previousObservationId: row.observationId,
              },
            ],
          },
        });
        await this.audit(
          tx,
          res,
          organizationId,
          actorId,
          "proposal.renew",
          "registrationProposal",
          id,
        );
        return presentProposal(updated, anchor.provider);
      }
      if (
        row.status !== "PENDING" ||
        row.revision !== input.revision ||
        row.expiresAt.getTime() <= Date.now() ||
        history.some((h) => h.action === input.action)
      )
        throw new ConflictException();
      const registered =
        input.action === "ACCEPT"
          ? await this.registerInTransaction(
              tx,
              organizationId,
              actorId,
              { connectionId: anchor.connectionId, url: row.canonicalUrl },
              res,
              "SUSPENDED",
            )
          : null;
      const updated = await tx.registrationProposal.update({
        where: { id },
        data: {
          revision: { increment: 1 },
          status: registered
            ? "ACCEPTED"
            : input.action === "DISMISS"
              ? "DISMISSED"
              : "PENDING",
          registeredId: registered?.id,
          history: [
            ...history,
            { action: input.action, at: new Date().toISOString() },
          ],
        },
      });
      await this.audit(
        tx,
        res,
        organizationId,
        actorId,
        "proposal." + input.action.toLowerCase(),
        "registrationProposal",
        id,
      );
      return presentProposal(updated, anchor.provider);
    });
  }
  @Post("sources/:id/check-access")
  async checkAccess(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    const where: Prisma.MonitoringSourceWhereInput = {
      organizationId,
      id,
      ownerId: userId,
      ...sourceVisibility(userId),
      state: { not: "ARCHIVED" },
      connection: {
        ...readableConnection(organizationId, userId),
        state: "CONNECTED",
      },
    };
    const source = await this.db.monitoringSource.findFirst({
      where,
      select: {
        identifier: true,
        provider: true,
        connection: {
          select: {
            encryptedCredential: true,
            externalId: true,
            credentialExpiresAt: true,
          },
        },
      },
    });
    const ciphertext = source?.connection.encryptedCredential;
    if (!source || !ciphertext) throw new ForbiddenException();
    await accountRateLimit(this.db, request, "source-access", userId);
    const secret = openSecret(
      ciphertext,
      this.credentialContext(
        organizationId,
        source.provider,
        source.connection.externalId,
      ),
    );
    const externalSourceId =
      source.connection.credentialExpiresAt &&
      source.connection.credentialExpiresAt <= new Date()
        ? null
        : await this.providers
            .adapter(source.provider as ProviderName)
            .verifySource(
              secret.toString(),
              source.identifier,
              source.connection.externalId,
            );
    return this.transaction(async (tx) => {
      const updated = await tx.monitoringSource.updateManyAndReturn({
        where: {
          ...where,
          connection: {
            ...readableConnection(organizationId, userId),
            state: "CONNECTED",
            encryptedCredential: ciphertext,
          },
        },
        data: {
          externalSourceId,
          accessState: externalSourceId ? "AUTHORIZED" : "ACCESS_DENIED",
          accessCheckedAt: new Date(),
        },
        select: sourceView,
      });
      if (updated.length !== 1)
        throw new ConflictException(
          "Source permission changed during verification",
        );
      await this.audit(
        tx,
        response,
        organizationId,
        userId,
        "source.access_checked",
        "source",
        id,
      );
      return updated[0];
    });
  }

  @Patch("sources/:id/visibility")
  @Header("Cache-Control", "no-store")
  async changeSourcePolicy(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: SourcePolicy,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    if ((input.visibility === "TEAM") !== !!input.teamId)
      throw new BadRequestException("Team visibility requires a team");
    return this.transaction(async (tx) => {
      await this.requireMembership(tx, organizationId, userId, input.teamId);
      const updated = await tx.monitoringSource.updateManyAndReturn({
        where: {
          id,
          organizationId,
          ownerId: userId,
          ...sourceVisibility(userId),
          connection: readableConnection(organizationId, userId),
        },
        data: { visibility: input.visibility, teamId: input.teamId ?? null },
        select: sourceView,
      });
      if (updated.length !== 1) throw new ForbiddenException();
      await this.audit(
        tx,
        response,
        organizationId,
        userId,
        "source.visibility_changed",
        "source",
        id,
      );
      return updated[0];
    });
  }

  @Patch("sources/:id")
  async sourceState(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() input: Lifecycle,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const { userId } = await this.access.authenticate(request);
    return this.transaction(async (tx) => {
      const records = await tx.monitoringSource.updateManyAndReturn({
        where: {
          id,
          organizationId,
          ownerId: userId,
          ...sourceVisibility(userId),
          connection: {
            ...readableConnection(organizationId, userId),
            ...(input.state === "ACTIVE" ? { state: "CONNECTED" } : {}),
          },
        },
        data: { state: input.state },
        select: sourceView,
      });
      if (records.length !== 1) throw new ForbiddenException();
      await this.audit(
        tx,
        response,
        organizationId,
        userId,
        "source.state_changed",
        "source",
        id,
      );
      return records[0];
    });
  }

  private credentialContext(
    organizationId: string,
    provider: string,
    externalId: string,
  ) {
    return ["kavosh", "connection", organizationId, provider, externalId].join(
      ":",
    );
  }
  private async requireMembership(
    tx: Prisma.TransactionClient,
    organizationId: string,
    userId: string,
    teamId?: string | null,
  ) {
    const actor = await tx.membership.findFirst({
      where: {
        organizationId,
        ...membership(userId),
        ...(teamId ? { teams: { some: { teamId } } } : {}),
      },
      select: { userId: true },
    });
    if (!actor) throw new ForbiddenException();
  }
  private audit(
    tx: Prisma.TransactionClient,
    response: Response,
    organizationId: string,
    actorId: string,
    action: string,
    objectType: string,
    objectId: string,
  ) {
    return tx.auditEvent.create({
      data: {
        organizationId,
        actorId,
        action,
        objectType,
        objectId,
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
        throw new ConflictException("Duplicate record or concurrent change");
      throw error;
    }
  }
}
async function proposalAnchor(
  tx: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
  sourceId: string,
) {
  const anchor = await tx.monitoringSource.findFirst({
    where: {
      organizationId,
      id: sourceId,
      ...sourceVisibility(userId),
      state: { not: "ARCHIVED" },
      accessState: "AUTHORIZED",
      connection: {
        ...readableConnection(organizationId, userId),
        ownerId: userId,
        state: "CONNECTED",
        AND: [
          {
            OR: [
              { credentialExpiresAt: null },
              { credentialExpiresAt: { gt: new Date() } },
            ],
          },
        ],
      },
    },
    select: {
      identifier: true,
      connectionId: true,
      provider: true,
      connection: { select: { teamId: true, provider: true } },
    },
  });
  if (
    !anchor ||
    anchor.connection.provider !== anchor.provider ||
    !["TELEGRAM", "INSTAGRAM"].includes(anchor.provider)
  )
    throw new ForbiddenException();

  if (
    anchor.connection.teamId &&
    !(await tx.membership.findFirst({
      where: {
        organizationId,
        ...membership(userId),
        teams: { some: { teamId: anchor.connection.teamId } },
      },
      select: { userId: true },
    }))
  )
    throw new ForbiddenException();
  return anchor;
}

type Anchor = Awaited<ReturnType<typeof proposalAnchor>>;
async function observedLinks(
  tx: Prisma.TransactionClient,
  organizationId: string,
  sourceId: string,
  anchor: Anchor,
  now: Date,
) {
  const evidence = { organizationId, version: { content: { sourceId } } };
  const observations = await tx.contentObservation.findMany({
    where: {
      ...evidence,
      observedAt: { gte: new Date(+now - 30 * 86400000), lte: now },
    },
    orderBy: [{ observedAt: "desc" }, { id: "desc" }],
    take: 100,
    select: { id: true, version: { select: { text: true } } },
  });
  const candidates = new Map<string, string>();
  for (const o of observations) {
    for (const token of o.version.text.slice(0, 16000).split(/\s+/u)) {
      if (!/^https:\/\//iu.test(token) || token.length > 300) continue;
      try {
        const c = canonicalSource(anchor.provider as ProviderName, token);
        if (
          c.identifier !== anchor.identifier &&
          !candidates.has(c.canonicalUrl)
        )
          candidates.set(c.canonicalUrl, o.id);
      } catch (error) {
        if (!(error instanceof BadRequestException)) throw error;
      }
      if (candidates.size >= 25) break;
    }
    if (candidates.size >= 25) break;
  }

  return candidates;
}
async function generateObservedLinks(
  tx: Prisma.TransactionClient,
  scope: { organizationId: string; sourceId: string; actorId: string },
  anchor: Anchor,
  now: Date,
  correlationId: string,
) {
  const candidates = await observedLinks(
    tx,
    scope.organizationId,
    scope.sourceId,
    anchor,
    now,
  );
  for (const [canonicalUrl, observationId] of candidates) {
    if (
      await tx.registrationProposal.findFirst({
        where: { ...scope, canonicalUrl },
      })
    )
      continue;
    const row = await tx.registrationProposal.create({
      data: {
        ...scope,
        canonicalUrl,
        observationId,
        expiresAt: new Date(+now + 30 * 86400000),
        history: [{ action: "GENERATED", at: now.toISOString() }],
      },
    });
    await tx.auditEvent.create({
      data: {
        organizationId: scope.organizationId,
        actorId: scope.actorId,
        action: "proposal.generated",
        objectType: "registrationProposal",
        objectId: row.id,
        correlationId,
      },
    });
  }
}

export async function runDueProposals(db: Database, now = new Date()) {
  const due = await db.registrationProposalSchedule.findMany({
    where: { enabled: true, nextAt: { lte: now } },
    orderBy: [{ nextAt: "asc" }, { sourceId: "asc" }, { actorId: "asc" }],
    take: 10,
  });
  const errors: unknown[] = [];
  for (const {
    organizationId,
    sourceId,
    actorId,
    revision,
    intervalHours,
    nextAt,
  } of due) {
    try {
      await db.$transaction(
        async (tx) => {
          const scope = { organizationId, sourceId, actorId };
          const claimed = await tx.registrationProposalSchedule.updateMany({
            where: { ...scope, revision, enabled: true, nextAt },
            data: { nextAt: new Date(+now + intervalHours * 3600000) },
          });
          if (!claimed.count) return;
          const correlationId = randomUUID();
          let anchor: Anchor;
          try {
            anchor = await proposalAnchor(
              tx,
              organizationId,
              actorId,
              sourceId,
            );
          } catch (error) {
            if (!(error instanceof ForbiddenException)) throw error;
            await tx.registrationProposalSchedule.updateMany({
              where: scope,
              data: {
                enabled: false,
                nextAt: null,
                revision: { increment: 1 },
              },
            });
            await tx.auditEvent.create({
              data: {
                organizationId,
                actorId,
                action: "proposal.schedule.paused",
                objectType: "source",
                objectId: sourceId,
                correlationId,
              },
            });
            return;
          }
          await generateObservedLinks(tx, scope, anchor, now, correlationId);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (!(
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034"
      ))
        errors.push(error);
    }
  }
  if (errors.length)
    throw new AggregateError(errors, "Proposal scheduling failed");
}
