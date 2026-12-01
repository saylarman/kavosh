import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  HttpException,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import { IsEmail, IsString, MaxLength } from "class-validator";
import type { Request, Response } from "express";
import { digestToken, issueToken, verifyPassword } from "./credentials";
import { Database } from "./database";

const cookieName = "__Host-kavosh-session";
const lifetime = 8 * 60 * 60 * 1000;
const cookieOptions = {
  secure: true,
  httpOnly: true,
  sameSite: "lax",
  path: "/",
} as const;
const fallbackHash = "scrypt-v1$" + "0".repeat(32) + "$" + "0".repeat(128);

class LoginDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MaxLength(1024)
  password!: string;
}

@Controller("sessions")
export class SessionsController {
  constructor(@Inject(Database) private readonly db: Database) {}

  private requireOrigin(request: Request) {
    if (
      !process.env.PUBLIC_ORIGIN ||
      request.get("origin") !== process.env.PUBLIC_ORIGIN
    ) {
      throw new ForbiddenException();
    }
  }

  private async authenticate(request: Request) {
    const value = request
      .get("cookie")
      ?.match(
        /(?:^|;\s*)__Host-kavosh-session=([A-Za-z0-9_-]{43})(?:;|$)/u,
      )?.[1];
    if (!value) throw new UnauthorizedException();
    const session = await this.db.session.findFirst({
      where: {
        tokenDigest: digestToken(value),
        expiresAt: { gt: new Date() },
        revokedAt: null,
        user: { disabledAt: null, verifiedAt: { not: null } },
      },
      select: { id: true, userId: true },
    });
    if (!session) throw new UnauthorizedException();
    return session;
  }

  @Post()
  @HttpCode(204)
  async login(
    @Body() body: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.requireOrigin(request);
    const email = body.email.trim().toLowerCase();
    const now = new Date();
    const windowMs = 60_000;
    const windowEnd = new Date(
      Math.floor(now.getTime() / windowMs) * windowMs + windowMs,
    );
    const keys = [
      digestToken("login-ip:" + request.ip),
      digestToken("login-email:" + email),
    ];
    const attempts = await this.db.$transaction(
      keys.map(
        (key) => this.db.$queryRaw<{ attempts: number }[]>`
      INSERT INTO "LoginRateBucket" ("key", "windowEnd", "attempts")
      VALUES (${key}, ${windowEnd}, 1)
      ON CONFLICT ("key") DO UPDATE SET
        "attempts" = CASE WHEN "LoginRateBucket"."windowEnd" < EXCLUDED."windowEnd" THEN 1
          ELSE LEAST("LoginRateBucket"."attempts" + 1, 1000000) END,
        "windowEnd" = GREATEST("LoginRateBucket"."windowEnd", EXCLUDED."windowEnd")
      RETURNING "attempts"
    `,
      ),
    );
    if (attempts[0][0].attempts > 20 || attempts[1][0].attempts > 5) {
      response.setHeader(
        "Retry-After",
        String(Math.ceil((windowEnd.getTime() - now.getTime()) / 1000)),
      );
      throw new HttpException("Too many login attempts", 429);
    }
    const user = await this.db.user.findUnique({
      where: { email },
      select: {
        id: true,
        passwordHash: true,
        verifiedAt: true,
        disabledAt: true,
      },
    });
    const correct = await verifyPassword(
      body.password,
      user?.passwordHash ?? fallbackHash,
    );
    if (
      !correct ||
      !user?.passwordHash ||
      !user.verifiedAt ||
      user.disabledAt
    ) {
      throw new UnauthorizedException();
    }
    const token = issueToken();
    const previous = await this.authenticate(request).catch(
      (error: unknown) => {
        if (!(error instanceof UnauthorizedException)) throw error;
        return undefined;
      },
    );
    await this.db.$transaction(async (transaction) => {
      if (previous?.userId === user.id) {
        await transaction.session.updateMany({
          where: { id: previous.id, userId: user.id },
          data: { revokedAt: now },
        });
      }
      const session = await transaction.session.create({
        data: {
          userId: user.id,
          tokenDigest: token.digest,
          expiresAt: new Date(now.getTime() + lifetime),
        },
        select: { id: true },
      });
      await transaction.auditEvent.create({
        data: {
          actorId: user.id,
          action: "session.created",
          objectType: "session",
          objectId: session.id,
          correlationId: String(response.getHeader("x-correlation-id")),
        },
      });
    });
    response.cookie(cookieName, token.value, {
      ...cookieOptions,
      maxAge: lifetime,
    });
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(@Req() request: Request) {
    const session = await this.authenticate(request);
    return this.db.session.findMany({
      where: {
        userId: session.userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, createdAt: true, expiresAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
    });
  }

  @Get("scopes")
  @Header("Cache-Control", "no-store")
  async scopes(@Req() request: Request) {
    const session = await this.authenticate(request);
    return this.db.membership.findMany({
      where: { userId: session.userId, user: { disabledAt: null } },
      orderBy: { organizationId: "asc" },
      select: {
        organization: { select: { id: true, name: true, slug: true } },
        role: {
          select: {
            name: true,
            permissions: { select: { permissionKey: true } },
          },
        },
        teams: {
          orderBy: { teamId: "asc" },
          select: {
            team: { select: { id: true, name: true } },
            role: {
              select: {
                name: true,
                permissions: { select: { permissionKey: true } },
              },
            },
          },
        },
      },
    });
  }

  @Delete("current")
  @HttpCode(204)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.requireOrigin(request);
    const session = await this.authenticate(request);
    await this.revoke(session.userId, response, session.id);
    response.clearCookie(cookieName, cookieOptions);
  }

  @Delete()
  @HttpCode(204)
  async logoutAll(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.requireOrigin(request);
    const session = await this.authenticate(request);
    await this.revoke(session.userId, response);
    response.clearCookie(cookieName, cookieOptions);
  }

  @Delete(":id")
  @HttpCode(204)
  async revokeOne(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.requireOrigin(request);
    const session = await this.authenticate(request);
    await this.revoke(session.userId, response, id);
    if (session.id === id) response.clearCookie(cookieName, cookieOptions);
  }

  private async revoke(userId: string, response: Response, id?: string) {
    await this.db.$transaction(async (transaction) => {
      const result = await transaction.session.updateMany({
        where: { id, userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (result.count > 0) {
        await transaction.auditEvent.create({
          data: {
            actorId: userId,
            action: id ? "session.revoked" : "session.revoked_all",
            objectType: "session",
            objectId: id,
            correlationId: String(response.getHeader("x-correlation-id")),
          },
        });
      }
    });
  }
}
