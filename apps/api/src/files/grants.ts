import { createHash, randomBytes } from "node:crypto";

export const grantLifetimeMs = 60_000;
export const grantSecret = () => randomBytes(32).toString("base64url");
export const grantDigest = (secret: string) =>
  createHash("sha256").update(secret).digest("hex");
export const validGrant = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{43}$/u.test(value);
