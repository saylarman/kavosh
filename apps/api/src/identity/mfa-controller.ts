import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Header,
  Inject,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { IsString, Matches, MaxLength } from "class-validator";
import type { Request, Response } from "express";
import QRCode from "qrcode";
import { digestToken, verifyPassword } from "./credentials";
import { base32, consumeFactor, encryptFactor, matchingCounter } from "./mfa";
import { accountRateLimit } from "./account-rate-limit";
import { Database } from "./database";
import { SessionAccess } from "./session-access";

class Password {
  @IsString()
  @MaxLength(1024)
  password!: string;
}
class Factor {
  @Matches(/^(?:[0-9]{6}|[A-Za-z0-9_-]{22})$/u)
  factor!: string;
}
class Reauthentication extends Password {
  @Matches(/^(?:[0-9]{6}|[A-Za-z0-9_-]{22})$/u)
  factor!: string;
}

@Controller("mfa")
export class MfaController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async status(@Req() request: Request) {
    const { userId } = await this.access.authenticate(request);
    const record = await this.db.mfaCredential.findUnique({
      where: { userId },
      select: { enabledAt: true },
    });
    return { enabled: !!record?.enabledAt };
  }

  @Post("enrollment")
  @Header("Cache-Control", "no-store")
  async enroll(
    @Body() body: Password,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = await this.authorized(request);
    const user = await this.passwordFor(actor.userId, body.password);
    const secret = randomBytes(20);
    const encryptedSecret = encryptFactor(secret, user.id);
    const pendingUntil = new Date(Date.now() + 300000);
    const provision = base32(secret);
    const uri =
      "otpauth://totp/" +
      encodeURIComponent("Kavosh:" + user.email) +
      "?secret=" +
      provision +
      "&issuer=Kavosh&algorithm=SHA1&digits=6&period=30";
    const qr = await QRCode.toDataURL(uri, { margin: 2, width: 240 });
    await this.transaction(async (tx) => {
      await this.checkSession(tx, actor, user.passwordHash);
      const old = await tx.mfaCredential.findUnique({
        where: { userId: user.id },
        select: { enabledAt: true },
      });
      if (old?.enabledAt) throw new ConflictException("MFA is already active");
      await tx.mfaCredential.upsert({
        where: { userId: user.id },
        create: { userId: user.id, encryptedSecret, pendingUntil },
        update: { encryptedSecret, pendingUntil },
      });
      await this.audit(tx, user.id, "mfa.enrollment_started", response);
    });
    return { secret: provision, qr };
  }

  @Post("confirmation")
  @Header("Cache-Control", "no-store")
  async confirm(
    @Body() body: Factor,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = await this.authorized(request);
    const recoveryCodes = await this.transaction(async (tx) => {
      await this.checkSession(tx, actor);
      const record = await tx.mfaCredential.findUnique({
        where: { userId: actor.userId },
      });
      const now = new Date();
      if (
        !record?.pendingUntil ||
        record.pendingUntil <= now ||
        record.enabledAt
      )
        throw new UnauthorizedException();
      const lastCounter = matchingCounter(
        record.encryptedSecret,
        actor.userId,
        body.factor,
      );
      if (lastCounter === null) throw new UnauthorizedException();
      const result = await tx.mfaCredential.updateMany({
        where: {
          userId: actor.userId,
          encryptedSecret: record.encryptedSecret,
          enabledAt: null,
          pendingUntil: { gt: now },
        },
        data: { enabledAt: now, pendingUntil: null, lastCounter },
      });
      if (result.count !== 1) throw new ConflictException();
      await tx.session.updateMany({
        where: { userId: actor.userId, id: { not: actor.id }, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit(tx, actor.userId, "mfa.enabled", response);
      return this.replaceCodes(tx, actor.userId);
    });
    return { recoveryCodes };
  }

  @Post("recovery-codes")
  @Header("Cache-Control", "no-store")
  async regenerate(
    @Body() body: Reauthentication,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = await this.authorized(request);
    const user = await this.passwordFor(actor.userId, body.password);
    const recoveryCodes = await this.transaction(async (tx) => {
      await this.checkSession(tx, actor, user.passwordHash);
      if (!(await consumeFactor(tx, actor.userId, body.factor)))
        throw new UnauthorizedException();
      await this.audit(
        tx,
        actor.userId,
        "mfa.recovery_codes_replaced",
        response,
      );
      return this.replaceCodes(tx, actor.userId);
    });
    return { recoveryCodes };
  }

  @Delete()
  @Header("Cache-Control", "no-store")
  async disable(
    @Body() body: Reauthentication,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = await this.authorized(request);
    const user = await this.passwordFor(actor.userId, body.password);
    await this.transaction(async (tx) => {
      await this.checkSession(tx, actor, user.passwordHash);
      if (!(await consumeFactor(tx, actor.userId, body.factor)))
        throw new UnauthorizedException();
      await tx.recoveryCode.deleteMany({ where: { userId: actor.userId } });
      await tx.mfaCredential.delete({ where: { userId: actor.userId } });
      await tx.session.updateMany({
        where: { userId: actor.userId, id: { not: actor.id }, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit(tx, actor.userId, "mfa.disabled", response);
    });
    return { enabled: false };
  }

  private async authorized(request: Request) {
    this.access.requireOrigin(request);
    const actor = await this.access.authenticate(request);
    await accountRateLimit(
      this.db,
      request,
      "mfa-administration",
      actor.userId,
    );
    return actor;
  }
  private async passwordFor(userId: string, password: string) {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, passwordHash: true },
    });
    if (
      !user?.passwordHash ||
      !(await verifyPassword(password, user.passwordHash))
    )
      throw new UnauthorizedException();
    return { ...user, passwordHash: user.passwordHash };
  }
  private async checkSession(
    tx: Prisma.TransactionClient,
    actor: { id: string; userId: string },
    passwordHash?: string,
  ) {
    const session = await tx.session.findFirst({
      where: {
        id: actor.id,
        userId: actor.userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { disabledAt: null, verifiedAt: { not: null }, passwordHash },
      },
      select: { id: true },
    });
    if (!session) throw new UnauthorizedException();
  }
  private async replaceCodes(tx: Prisma.TransactionClient, userId: string) {
    const codes = Array.from({ length: 8 }, () =>
      randomBytes(16).toString("base64url"),
    );
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.recoveryCode.createMany({
      data: codes.map((code) => ({ userId, digest: digestToken(code) })),
    });
    return codes;
  }
  private audit(
    tx: Prisma.TransactionClient,
    actorId: string,
    action: string,
    response: Response,
  ) {
    return tx.auditEvent.create({
      data: {
        actorId,
        action,
        objectType: "mfa",
        objectId: actorId,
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
        error.code === "P2034"
      )
        throw new ConflictException();
      throw error;
    }
  }
}
