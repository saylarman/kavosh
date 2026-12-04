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
import { accountRateLimit } from "../identity/account-rate-limit";
import { digestToken, issueToken } from "../identity/credentials";
import { Database } from "../identity/database";
import { SessionAccess } from "../identity/session-access";
import { sealSecret } from "../security/secrets";

const scope = "instagram_business_basic";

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

@Controller()
export class InstagramOAuthController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
    @Inject(InstagramOAuthTransport)
    private readonly provider: InstagramOAuthTransport,
  ) {}

  @Post("organizations/:organizationId/instagram/oauth")
  @Header("Cache-Control", "no-store")
  async start(
    @Param("organizationId", ParseUUIDPipe) organizationId: string,
    @Req() req: Request,
  ) {
    this.access.requireOrigin(req);
    const actor = await this.access.authenticate(req);
    await this.verifyActor(this.db, organizationId, actor);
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
      await this.verifyActor(tx, attempt.organizationId, actor);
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
    const long = object(await this.provider.request(exchange));
    const credential = token(long.access_token);
    if (
      typeof long.expires_in !== "number" ||
      !Number.isSafeInteger(long.expires_in) ||
      long.expires_in < 1 ||
      long.expires_in > 365 * 86_400
    )
      throw new BadGatewayException("Invalid Instagram credential expiry");
    const { externalId, label: username } =
      await this.provider.profile(credential);
    const now = new Date();
    const settings = {
      label: username,
      checkedAt: now,
      state: "CONNECTED",
      credentialExpiresAt: new Date(+now + long.expires_in * 1000),
      encryptedCredential: sealSecret(
        Buffer.from(credential),
        ["kavosh", "connection", organizationId, "INSTAGRAM", externalId].join(
          ":",
        ),
      ),
    };
    await this.db
      .$transaction(async (tx) => {
        await this.verifyActor(tx, organizationId, actor);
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

  private async verifyActor(
    tx: Prisma.TransactionClient,
    organizationId: string,
    actor: { id: string; userId: string },
  ) {
    if (
      !(await tx.membership.findFirst({
        where: {
          organizationId,
          userId: actor.userId,
          user: {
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
        },
        select: { userId: true },
      }))
    )
      throw new ForbiddenException();
  }
}
