import { createHmac, timingSafeEqual } from "node:crypto";
import { openSecret, sealSecret } from "../security/secrets";
import type { Prisma } from "@prisma/client";
import { digestToken } from "./credentials";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(bytes: Buffer) {
  let bits = 0,
    accumulator = 0,
    result = "";
  for (const byte of bytes) {
    accumulator = (accumulator << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      result += alphabet[(accumulator >> bits) & 31];
    }
  }
  if (bits) result += alphabet[(accumulator << (5 - bits)) & 31];
  return result;
}

export function codeFor(secret: Buffer, counter: bigint) {
  const block = Buffer.alloc(8);
  block.writeBigUInt64BE(counter);
  const mac = createHmac("sha1", secret).update(block).digest();
  const offset = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(
    6,
    "0",
  );
}

export function encryptFactor(secret: Buffer, userId: string) {
  return sealSecret(secret, "kavosh:totp:" + userId);
}
export function matchingCounter(
  encrypted: string,
  userId: string,
  code: string,
  time = Date.now(),
) {
  if (!/^\d{6}$/u.test(code)) return null;
  const secret = openSecret(encrypted, "kavosh:totp:" + userId);
  const counter = BigInt(Math.floor(time / 30000));
  for (const candidate of [counter, counter - 1n, counter + 1n]) {
    if (
      candidate >= 0n &&
      timingSafeEqual(
        Buffer.from(codeFor(secret, candidate)),
        Buffer.from(code),
      )
    )
      return candidate;
  }
  return null;
}
export async function consumeFactor(
  tx: Prisma.TransactionClient,
  userId: string,
  factor: string,
) {
  const credential = await tx.mfaCredential.findUnique({ where: { userId } });
  if (!credential?.enabledAt) return false;
  if (/^[A-Za-z0-9_-]{22}$/u.test(factor)) {
    const used = await tx.recoveryCode.updateMany({
      where: { userId, digest: digestToken(factor), usedAt: null },
      data: { usedAt: new Date() },
    });
    return used.count === 1;
  }
  const counter = matchingCounter(credential.encryptedSecret, userId, factor);
  if (counter === null) return false;
  const updated = await tx.mfaCredential.updateMany({
    where: {
      userId,
      encryptedSecret: credential.encryptedSecret,
      enabledAt: { not: null },
      OR: [{ lastCounter: null }, { lastCounter: { lt: counter } }],
    },
    data: { lastCounter: counter },
  });
  return updated.count === 1;
}
