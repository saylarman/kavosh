import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { accountRateLimit } from "../identity/account-rate-limit";
import { digestToken, issueToken } from "../identity/credentials";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import {
  archiveInstagramExpiryNotifications,
  publishInstagramExpiryNotifications,
} from "../notifications/instagram-expiry";
import { openSecret, sealSecret } from "../security/secrets";

const scope = "instagram_business_basic";
const refreshMinimumAge = 24 * 60 * 60 * 1000;

function config() {
  const {
    KAVOSH_INSTAGRAM_APP_ID: client,
    KAVOSH_INSTAGRAM_APP_SECRET: secret,
    KAVOSH_INSTAGRAM_GRAPH_VERSION: graphVersion,
    PUBLIC_ORIGIN: origin,
  } = process.env;
  if (
    !client ||
    !/^\d+$/u.test(client) ||
    !secret ||
    !graphVersion ||
    !/^v\d+\.0$/u.test(graphVersion) ||
    !origin
  )
    throw new ServiceUnavailableException("Instagram OAuth is not configured");
  const callback = new URL("/api/v1/instagram/oauth/callback", origin);
  if (
    callback.protocol !== "https:" &&
    !(process.env.NODE_ENV === "test" && callback.hostname === "127.0.0.1")
  )
    throw new ServiceUnavailableException("Instagram OAuth requires HTTPS");
  return { client, secret, callback: callback.href, graphVersion };
}

@Injectable()
export class InstagramOAuthTransport {
  async refresh(credential: string) {
    const url = new URL("https://graph.instagram.com/refresh_access_token");
    url.searchParams.set("grant_type", "ig_refresh_token");
    url.searchParams.set("access_token", credential);
    return longCredential(await this.request(url));
  }

  async profile(credential: string) {
    const profile = new URL(
      "https://graph.instagram.com/" + config().graphVersion + "/me",
    );
    profile.searchParams.set("fields", "user_id,username");
    const identity = object(
      await this.request(profile, {
        headers: { authorization: "Bearer " + credential },
      }),
    );
    const externalId = identity.user_id;
    const username = identity.username;
    if (
      typeof externalId !== "string" ||
      !/^\d{1,32}$/u.test(externalId) ||
      typeof username !== "string" ||
      !/^[A-Za-z0-9._]{1,30}$/u.test(username)
    )
      throw new BadGatewayException("Invalid Instagram account identity");
    return { externalId, label: username };
  }

  async request(url: URL, init?: RequestInit): Promise<unknown> {
    try {
      const response = await fetch(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) throw new Error();
      return await response.json();
    } catch {
      throw new BadGatewayException(
        "Instagram authorization could not be verified",
      );
    }
  }
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new BadGatewayException("Invalid Instagram response");
  return value as Record<string, unknown>;
}

function token(value: unknown) {
  if (typeof value !== "string" || value.length < 10 || value.length > 4096)
    throw new BadGatewayException("Invalid Instagram credential");
  return value;
}

function longCredential(value: unknown) {
  const { access_token, expires_in } = object(value);
  if (
    typeof expires_in !== "number" ||
    !Number.isSafeInteger(expires_in) ||
    expires_in < 1 ||
    expires_in > 365 * 86_400
  )
    throw new BadGatewayException("Invalid Instagram credential expiry");
  return { credential: token(access_token), expiresIn: expires_in };
}

const refreshWindow = 7 * 24 * 60 * 60_000;

function refreshDueAt(issuedAt: Date, expiresAt: Date) {
  return new Date(
    Math.max(+issuedAt + refreshMinimumAge, +expiresAt - refreshWindow),
  );
}

async function rotateInstagramCredential(
  db: Database,
  provider: Pick<InstagramOAuthTransport, "refresh">,
  organizationId: string,
  connectionId: string,
  actor: { id?: string; userId: string },
  correlationId: string,
  scheduled = false,
) {
  const now = new Date();
  const lease = new Date(+now + 30_000);
  const eligible = {
    id: connectionId,
    organizationId,
    ownerId: actor.userId,
    provider: "INSTAGRAM",
    state: "CONNECTED",
    credentialIssuedAt: { lte: new Date(+now - refreshMinimumAge) },
    encryptedCredential: { not: null },
  };
  const [claimed] = await db.socialConnection.updateManyAndReturn({
    where: {
      ...eligible,
      credentialExpiresAt: {
        gt: now,
        ...(scheduled ? { lte: new Date(+now + refreshWindow) } : {}),
      },
      ...(scheduled
        ? {
            AND: [
              {
                OR: [
                  { credentialRefreshNextAt: null },
                  { credentialRefreshNextAt: { lte: now } },
                ],
              },
            ],
          }
        : {}),
      OR: [
        { credentialRefreshLeaseUntil: null },
        { credentialRefreshLeaseUntil: { lte: now } },
      ],
    },
    data: { credentialRefreshLeaseUntil: lease },
    select: {
      externalId: true,
      encryptedCredential: true,
      credentialExpiresAt: true,
    },
  });
  if (!claimed?.encryptedCredential || !claimed.credentialExpiresAt)
    throw new ConflictException("Instagram credential is not refreshable");
  const fence = {
    ...eligible,
    credentialRefreshLeaseUntil: lease,
    encryptedCredential: claimed.encryptedCredential,
  };
  try {
    await verifyActor(db, organizationId, actor);
    if (
      !(await db.socialConnection.count({
        where: { ...fence, credentialExpiresAt: { gt: new Date() } },
      }))
    )
      throw new ConflictException("Instagram connection changed");
    const context = [
      "kavosh",
      "connection",
      organizationId,
      "INSTAGRAM",
      claimed.externalId,
    ].join(":");
    const result = await provider.refresh(
      openSecret(claimed.encryptedCredential, context).toString(),
    );
    const issuedAt = new Date();
    const expiresAt = new Date(+issuedAt + result.expiresIn * 1000);
    if (expiresAt <= claimed.credentialExpiresAt)
      throw new BadGatewayException(
        "Instagram credential expiry did not advance",
      );
    await db.$transaction(
      async (tx) => {
        await verifyActor(tx, organizationId, actor);
        const rotated = await tx.socialConnection.updateMany({
          where: {
            ...fence,
            credentialRefreshLeaseUntil: { equals: lease, gt: new Date() },
            credentialExpiresAt: { gt: new Date() },
          },
          data: {
            credentialIssuedAt: issuedAt,
            credentialExpiresAt: expiresAt,
            credentialRefreshLeaseUntil: null,
            credentialRefreshNextAt: refreshDueAt(issuedAt, expiresAt),
            credentialRefreshFailure: null,
            credentialExpiryNotifiedAt: null,
            encryptedCredential: sealSecret(
              Buffer.from(result.credential),
              context,
            ),
            checkedAt: issuedAt,
          },
        });
        if (!rotated.count)
          throw new ConflictException("Instagram connection changed");
        await archiveInstagramExpiryNotifications(
          tx,
          organizationId,
          connectionId,
          issuedAt,
        );
        await tx.auditEvent.create({
          data: {
            organizationId,
            actorId: actor.userId,
            action: scheduled
              ? "connection.instagram_refreshed_scheduled"
              : "connection.instagram_refreshed",
            objectType: "socialConnection",
            objectId: connectionId,
            correlationId,
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return { credentialIssuedAt: issuedAt, credentialExpiresAt: expiresAt };
  } catch (error) {
    await db.socialConnection
      .updateMany({
        where: fence,
        data: {
          credentialRefreshLeaseUntil: null,
          credentialRefreshNextAt: new Date(Date.now() + 60 * 60_000),
          credentialRefreshFailure:
            error instanceof BadGatewayException
              ? "PROVIDER_UNAVAILABLE_OR_REJECTED"
              : error instanceof ForbiddenException
                ? "AUTHORIZATION_CHANGED"
                : "ROTATION_INCOMPLETE",
        },
      })
      .catch(() => undefined);
    throw error;
  }
}

export async function maintainInstagramCredentials(
  db: Database,
  provider: Pick<InstagramOAuthTransport, "refresh">,
) {
  const now = new Date();
  const candidates = await db.socialConnection.findMany({
    where: {
      provider: "INSTAGRAM",
      state: "CONNECTED",
      credentialIssuedAt: { lte: new Date(+now - refreshMinimumAge) },
      credentialExpiresAt: { gt: now, lte: new Date(+now + refreshWindow) },
      encryptedCredential: { not: null },
      AND: [
        {
          OR: [
            { credentialRefreshNextAt: null },
            { credentialRefreshNextAt: { lte: now } },
          ],
        },
        {
          OR: [
            { credentialRefreshLeaseUntil: null },
            { credentialRefreshLeaseUntil: { lte: now } },
          ],
        },
      ],
    },
    orderBy: [{ credentialExpiresAt: "asc" }, { id: "asc" }],
    take: 2,
    select: { id: true, ownerId: true, organizationId: true },
  });
  const results = await Promise.allSettled(
    candidates.map((candidate) =>
      rotateInstagramCredential(
        db,
        provider,
        candidate.organizationId,
        candidate.id,
        { userId: candidate.ownerId },
        randomUUID(),
        true,
      ),
    ),
  );
  await publishInstagramExpiryNotifications(db, now);
  return results;
}

@Controller()
export class InstagramOAuthController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
    @Inject(InstagramOAuthTransport)
    private readonly provider: InstagramOAuthTransport,
  ) {}

  @Post(
    "organizations/:organizationId/instagram/connections/:connectionId/refresh",
  )
  @Header("Cache-Control", "no-store")
  async refresh(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Param("connectionId", ParseUUIDPipe) connectionId: string,
    @Req() req: Request,
  ) {
    this.access.requireOrigin(req);
    const actor = await this.access.authenticate(req);
    await verifyActor(this.db, organizationId, actor);
    return rotateInstagramCredential(
      this.db,
      this.provider,
      organizationId,
      connectionId,
      actor,
      String(req.res?.getHeader("x-correlation-id")),
    );
  }

  @Post("organizations/:organizationId/instagram/oauth")
  @Header("Cache-Control", "no-store")
  async start(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() req: Request,
  ) {
    this.access.requireOrigin(req);
    const actor = await this.access.authenticate(req);
    await verifyActor(this.db, organizationId, actor);
    const { client, callback } = config();
    await accountRateLimit(this.db, req, "instagram-oauth", actor.userId);
    const state = issueToken();
    await this.db.$transaction([
      this.db.instagramOAuthAttempt.deleteMany({
        where: { sessionId: actor.id, expiresAt: { lte: new Date() } },
      }),
      this.db.instagramOAuthAttempt.create({
        data: {
          digest: state.digest,
          sessionId: actor.id,
          organizationId,
          expiresAt: new Date(Date.now() + 10 * 60_000),
        },
      }),
    ]);
    const authorize = new URL("https://www.instagram.com/oauth/authorize");
    authorize.search = new URLSearchParams({
      client_id: client,
      redirect_uri: callback,
      response_type: "code",
      scope,
      state: state.value,
      enable_fb_login: "false",
      force_reauth: "true",
    }).toString();
    return { authorizationUrl: authorize.href };
  }

  @Get("instagram/oauth/callback")
  @Header("Cache-Control", "no-store")
  @Header("Referrer-Policy", "no-referrer")
  async finish(
    @Query("state") state: unknown,
    @Query("code") code: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const actor = await this.access.authenticate(req);
    if (
      typeof state !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/u.test(state) ||
      typeof code !== "string" ||
      !code ||
      code.length > 2048
    )
      throw new BadRequestException("Invalid Instagram callback");
    const where = {
      digest: digestToken(state),
      sessionId: actor.id,
      expiresAt: { gt: new Date() },
    };
    const organizationId = await this.db.$transaction(async (tx) => {
      const attempt = await tx.instagramOAuthAttempt.findFirst({
        where,
        select: { organizationId: true },
      });
      if (
        !attempt ||
        !(await tx.instagramOAuthAttempt.deleteMany({ where })).count
      )
        throw new ForbiddenException();
      await verifyActor(tx, attempt.organizationId, actor);
      return attempt.organizationId;
    });
    const { client, secret, callback } = config();
    const form = new FormData();
    for (const [key, value] of Object.entries({
      client_id: client,
      client_secret: secret,
      redirect_uri: callback,
      grant_type: "authorization_code",
      code,
    }))
      form.append(key, value);
    const exchangeResult = object(
      await this.provider.request(
        new URL("https://api.instagram.com/oauth/access_token"),
        {
          method: "POST",
          body: form,
        },
      ),
    );
    if (!Array.isArray(exchangeResult.data) || exchangeResult.data.length !== 1)
      throw new BadGatewayException("Invalid Instagram authorization response");
    const short = object(exchangeResult.data[0]);
    if (
      typeof short.permissions !== "string" ||
      !short.permissions
        .split(",")
        .map((permission) => permission.trim())
        .includes(scope)
    )
      throw new ForbiddenException(
        "Required Instagram permission was not granted",
      );
    const exchange = new URL("https://graph.instagram.com/access_token");
    exchange.search = new URLSearchParams({
      grant_type: "ig_exchange_token",
      client_secret: secret,
      access_token: token(short.access_token),
    }).toString();
    const { credential, expiresIn } = longCredential(
      await this.provider.request(exchange),
    );
    const { externalId, label: username } =
      await this.provider.profile(credential);
    const now = new Date();
    const expiresAt = new Date(+now + expiresIn * 1000);
    const settings = {
      label: username,
      checkedAt: now,
      state: "CONNECTED",
      credentialIssuedAt: now,
      credentialRefreshLeaseUntil: null,
      credentialRefreshNextAt: refreshDueAt(now, expiresAt),
      credentialRefreshFailure: null,
      credentialExpiryNotifiedAt: null,
      credentialExpiresAt: expiresAt,
      encryptedCredential: sealSecret(
        Buffer.from(credential),
        ["kavosh", "connection", organizationId, "INSTAGRAM", externalId].join(
          ":",
        ),
      ),
    };
    await this.db
      .$transaction(async (tx) => {
        await verifyActor(tx, organizationId, actor);
        const existing = await tx.socialConnection.findUnique({
          where: {
            organizationId_provider_externalId: {
              organizationId,
              provider: "INSTAGRAM",
              externalId,
            },
          },
          select: { id: true, ownerId: true },
        });
        if (existing && existing.ownerId !== actor.userId)
          throw new ConflictException();
        const connection = existing
          ? await tx.socialConnection.update({
              where: { id: existing.id },
              data: settings,
              select: { id: true },
            })
          : await tx.socialConnection.create({
              data: {
                ...settings,
                organizationId,
                ownerId: actor.userId,
                provider: "INSTAGRAM",
                externalId,
                visibility: "PERSONAL",
              },
              select: { id: true },
            });
        if (existing)
          await archiveInstagramExpiryNotifications(
            tx,
            organizationId,
            connection.id,
            now,
          );
        await tx.auditEvent.create({
          data: {
            organizationId,
            actorId: actor.userId,
            action: existing
              ? "connection.instagram_reauthorized"
              : "connection.instagram_authorized",
            objectType: "socialConnection",
            objectId: connection.id,
            correlationId: String(res.getHeader("x-correlation-id")),
          },
        });
      })
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        )
          throw new ConflictException();
        throw error;
      });
    res.redirect(303, "/management");
  }
}

async function verifyActor(
  tx: Prisma.TransactionClient,
  organizationId: string,
  actor: { id?: string; userId: string },
) {
  if (
    !(await tx.membership.findFirst({
      where: {
        organizationId,
        userId: actor.userId,
        user: {
          disabledAt: null,
          verifiedAt: { not: null },
          ...(actor.id
            ? {
                sessions: {
                  some: {
                    id: actor.id,
                    revokedAt: null,
                    expiresAt: { gt: new Date() },
                  },
                },
              }
            : {}),
        },
      },
      select: { userId: true },
    }))
  )
    throw new ForbiddenException();
}
