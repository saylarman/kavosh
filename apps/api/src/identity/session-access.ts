import {
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";
import { digestToken } from "./credentials";
import { Database } from "./database";

@Injectable()
export class SessionAccess {
  constructor(@Inject(Database) private readonly db: Database) {}

  requireOrigin(request: Request) {
    if (
      !process.env.PUBLIC_ORIGIN ||
      request.get("origin") !== process.env.PUBLIC_ORIGIN
    ) {
      throw new ForbiddenException();
    }
  }

  async authenticate(request: Request) {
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
}
