import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  Logger,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";
import type { Request, Response } from "express";
import { consumeFactor } from "./mfa";
import { AccountMail } from "./account-mail";
import { accountRateLimit } from "./account-rate-limit";
import {
  digestToken,
  hashPassword,
  issueToken,
  verifyPassword,
} from "./credentials";
import { Database } from "./database";
import { SessionAccess } from "./session-access";

class EmailRequest {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}
class PublicRequest extends EmailRequest {
  @IsIn(["RESET", "VERIFY"])
  kind!: "RESET" | "VERIFY";
}
class EmailChangeRequest extends EmailRequest {
  @IsString()
  @MaxLength(1024)
  currentPassword!: string;

  @IsOptional()
  @Matches(/^(?:[0-9]{6}|[A-Za-z0-9_-]{22})$/u)
  factor?: string;
}
class ConfirmAction {
  @Matches(/^[a-zA-Z0-9_-]{43}$/u)
  token!: string;
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  password?: string;
}
type Action = "RESET" | "VERIFY" | "CHANGE_EMAIL";

@Controller("account-actions")
export class AccountActionsController {
  private readonly logger = new Logger(AccountActionsController.name);
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SessionAccess) private readonly access: SessionAccess,
    @Inject(AccountMail) private readonly mail: AccountMail,
  ) {}

  @Post("request")
  @HttpCode(202)
  async request(
    @Body() input: PublicRequest,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const email = input.email.trim().toLowerCase();
    await accountRateLimit(this.db, request, "account-" + input.kind, email);
    response.once("finish", () => {
      void this.deliverPublic(email, input.kind, response);
    });
  }

  private async deliverPublic(
    email: string,
    kind: "RESET" | "VERIFY",
    response: Response,
  ) {
    try {
      const user = await this.db.user.findUnique({
        where: { email },
        select: {
          id: true,
          disabledAt: true,
          verifiedAt: true,
          passwordHash: true,
        },
      });
      if (
        !user ||
        user.disabledAt ||
        !user.passwordHash ||
        (kind === "RESET" ? !user.verifiedAt : user.verifiedAt)
      )
        return;
      await this.issue(user.id, email, kind, response);
    } catch {
      // No recipient, token, or provider diagnostics belong in the public response or log.
      this.logger.warn("An account email action could not be dispatched");
    }
  }

  @Post("email-change")
  @HttpCode(202)
  async emailChange(
    @Body() input: EmailChangeRequest,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    const actor = await this.access.authenticate(request);
    const { userId } = actor;
    await accountRateLimit(this.db, request, "account-change-email", userId);
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true, email: true, disabledAt: true },
    });
    if (
      !user?.passwordHash ||
      user.disabledAt ||
      !(await verifyPassword(input.currentPassword, user.passwordHash))
    )
      throw new ForbiddenException();
    const email = input.email.trim().toLowerCase();
    if (email === user.email)
      throw new BadRequestException("Email is already current");
    await this.issue(userId, email, "CHANGE_EMAIL", response, {
      sessionId: actor.id,
      passwordHash: user.passwordHash,
      factor: input.factor,
    });
  }

  private async issue(
    userId: string,
    email: string,
    kind: Action,
    response: Response,
    proof?: { sessionId: string; passwordHash: string; factor?: string },
  ) {
    const token = issueToken();
    await this.mutate(async (tx) => {
      const now = new Date();
      if (proof) {
        const session = await tx.session.findFirst({
          where: {
            id: proof.sessionId,
            userId,
            revokedAt: null,
            expiresAt: { gt: now },
            user: {
              disabledAt: null,
              verifiedAt: { not: null },
              passwordHash: proof.passwordHash,
            },
          },
          select: {
            user: {
              select: { mfaCredential: { select: { enabledAt: true } } },
            },
          },
        });
        if (
          !session ||
          (session.user.mfaCredential?.enabledAt &&
            (!proof.factor || !(await consumeFactor(tx, userId, proof.factor))))
        )
          throw new ForbiddenException();
      }
      await tx.accountAction.updateMany({
        where: { userId, kind, consumedAt: null },
        data: { consumedAt: now },
      });
      const action = await tx.accountAction.create({
        data: {
          userId,
          email,
          kind,
          tokenDigest: token.digest,
          expiresAt: new Date(now.getTime() + 1800000),
        },
        select: { id: true },
      });
      await this.audit(
        tx,
        userId,
        action.id,
        "account." + kind.toLowerCase() + "_requested",
        response,
      );
    });
    await this.mail.deliver(email, "account-action", token.value);
  }

  @Post("confirm")
  async confirm(
    @Body() input: ConfirmAction,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.access.requireOrigin(request);
    await accountRateLimit(this.db, request, "account-confirm");
    const tokenDigest = digestToken(input.token);
    const active = {
      tokenDigest,
      consumedAt: null,
      expiresAt: { gt: new Date() },
    };
    const pending = await this.db.accountAction.findFirst({
      where: active,
      select: { kind: true },
    });
    if (!pending) throw new BadRequestException("Action is invalid or expired");
    let passwordHash: string | undefined;
    if (pending.kind === "RESET") {
      try {
        passwordHash = await hashPassword(input.password ?? "");
      } catch (error) {
        if (error instanceof RangeError)
          throw new BadRequestException("Password does not meet the policy");
        throw error;
      }
    }
    await this.mutate(async (tx) => {
      const now = new Date();
      const action = await tx.accountAction.findFirst({
        where: { ...active, expiresAt: { gt: now } },
      });
      if (!action)
        throw new BadRequestException("Action is invalid or expired");
      const claimed = await tx.accountAction.updateMany({
        where: { ...active, id: action.id, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (claimed.count !== 1)
        throw new BadRequestException("Action is invalid or expired");
      const result = await tx.user.updateMany({
        where: {
          id: action.userId,
          disabledAt: null,
          ...(action.kind === "CHANGE_EMAIL" ? {} : { email: action.email }),
        },
        data:
          action.kind === "RESET"
            ? { passwordHash }
            : {
                verifiedAt: now,
                ...(action.kind === "CHANGE_EMAIL"
                  ? { email: action.email }
                  : {}),
              },
      });
      if (result.count !== 1)
        throw new BadRequestException("Action is invalid or expired");
      if (action.kind !== "VERIFY") {
        await tx.session.updateMany({
          where: { userId: action.userId, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.accountAction.updateMany({
          where: { userId: action.userId, consumedAt: null },
          data: { consumedAt: now },
        });
      }
      await this.audit(
        tx,
        action.userId,
        action.id,
        "account." + action.kind.toLowerCase() + "_confirmed",
        response,
      );
    });
    return { completed: true };
  }

  private audit(
    tx: Prisma.TransactionClient,
    actorId: string,
    id: string,
    action: string,
    response: Response,
  ) {
    return tx.auditEvent.create({
      data: {
        actorId,
        action,
        objectType: "accountAction",
        objectId: id,
        correlationId: String(response.getHeader("x-correlation-id")),
      },
    });
  }
  private async mutate<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
    try {
      return await this.db.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2034"].includes(error.code)
      )
        throw new ConflictException("Account action could not be completed");
      throw error;
    }
  }
}
