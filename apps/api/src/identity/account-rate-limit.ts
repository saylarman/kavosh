import { HttpException } from "@nestjs/common";
import type { Request } from "express";
import type { Database } from "./database";
import { digestToken } from "./credentials";

export async function accountRateLimit(
  db: Database,
  request: Request,
  action: string,
  subject?: string,
) {
  const end = new Date((Math.floor(Date.now() / 900000) + 1) * 900000);
  const scopes = [action + ":ip:" + request.ip];
  if (subject) scopes.push(action + ":subject:" + subject);
  const results = await db.$transaction(
    scopes.map(
      (value) => db.$queryRaw<{ attempts: number }[]>`
    INSERT INTO "LoginRateBucket" ("key","windowEnd","attempts") VALUES (${digestToken(value)}, ${end}, 1)
    ON CONFLICT ("key") DO UPDATE SET "attempts" = CASE WHEN "LoginRateBucket"."windowEnd" < EXCLUDED."windowEnd"
      THEN 1 ELSE LEAST("LoginRateBucket"."attempts" + 1, 1000000) END,
      "windowEnd" = GREATEST("LoginRateBucket"."windowEnd", EXCLUDED."windowEnd")
    RETURNING "attempts"`,
    ),
  );
  if (results[0][0].attempts > 30 || (results[1]?.[0].attempts ?? 0) > 5)
    throw new HttpException("Too many requests", 429);
}
