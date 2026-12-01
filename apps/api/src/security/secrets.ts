import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { ServiceUnavailableException } from "@nestjs/common";

function key() {
  const value = process.env.KAVOSH_CREDENTIAL_KEY ?? "";
  if (!/^[0-9a-f]{64}$/iu.test(value))
    throw new ServiceUnavailableException(
      "Credential encryption key is unavailable",
    );
  return Buffer.from(value, "hex");
}
export function sealSecret(secret: Buffer, context: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(context));
  const content = Buffer.concat([cipher.update(secret), cipher.final()]);
  return [iv, cipher.getAuthTag(), content]
    .map((part) => part.toString("base64url"))
    .join(".");
}
export function openSecret(encrypted: string, context: string) {
  const [iv, tag, body] = encrypted
    .split(".")
    .map((part) => Buffer.from(part, "base64url"));
  const cipher = createDecipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(body), cipher.final()]);
}
