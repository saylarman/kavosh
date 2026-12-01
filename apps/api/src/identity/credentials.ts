import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const keySize = 64;
const scryptOptions = { N: 2 ** 17, r: 8, p: 1, maxmem: 192 * 1024 * 1024 };

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keySize, scryptOptions, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  if ([...password].length < 15 || Buffer.byteLength(password) > 1024) {
    throw new RangeError(
      "Password must contain at least 15 characters and at most 1024 bytes",
    );
  }
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return ["scrypt-v1", salt.toString("hex"), key.toString("hex")].join("$");
}

export async function verifyPassword(
  password: string,
  record: string,
): Promise<boolean> {
  if (Buffer.byteLength(password) > 1024) return false;
  const parsed = /^scrypt-v1\$([0-9a-f]{32})\$([0-9a-f]{128})$/u.exec(record);
  if (!parsed) return false;
  const key = await derive(password, Buffer.from(parsed[1], "hex"));
  return timingSafeEqual(key, Buffer.from(parsed[2], "hex"));
}

export function digestToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function issueToken() {
  const value = randomBytes(32).toString("base64url");
  return { value, digest: digestToken(value) };
}
