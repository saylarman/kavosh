import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";
import { Database } from "../../dist/apps/api/src/identity/database.js";
import {
  digestToken,
  hashPassword,
} from "../../dist/apps/api/src/identity/credentials.js";
import { codeFor } from "../../dist/apps/api/src/identity/mfa.js";

function decodeBase32(value) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0,
    accumulator = 0;
  const bytes = [];
  for (const character of value) {
    accumulator = (accumulator << 5) | alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((accumulator >> bits) & 255);
    }
  }
  return Buffer.from(bytes);
}

test("MFA with disposable identity", { timeout: 45000 }, async (suite) => {
  const database = process.env.KAVOSH_TEST_DATABASE_URL;
  assert.ok(database);
  assert.equal(new URL(database).pathname, "/kavosh_test");
  process.env.DATABASE_URL = database;
  process.env.PUBLIC_ORIGIN = "https://kavosh.example.invalid";
  process.env.KAVOSH_CREDENTIAL_KEY = randomBytes(32).toString("hex");
  const app = await createApp();
  suite.after(() => app.close());
  await app.listen(0, "127.0.0.1");
  const base = (await app.getUrl()) + "/api/v1";
  const db = app.get(Database);
  const email = randomUUID() + "@example.invalid";
  const password = "Synthetic MFA password";
  const user = await db.user.create({
    data: {
      email,
      passwordHash: await hashPassword(password),
      verifiedAt: new Date(),
    },
  });
  function send(path, method = "POST", data, cookie) {
    return fetch(base + path, {
      method,
      headers: {
        origin: process.env.PUBLIC_ORIGIN,
        "content-type": "application/json",
        ...(cookie ? { cookie } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
  }
  const login = await send("/sessions", "POST", { email, password });
  assert.equal(login.status, 204);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  let codes;
  let previousTotp;
  await suite.test(
    "MFA enrollment requires reauthentication and stores an encrypted secret and digests",
    async () => {
      const started = await send(
        "/mfa/enrollment",
        "POST",
        { password },
        cookie,
      );
      assert.equal(started.status, 201);
      assert.equal(started.headers.get("cache-control"), "no-store");
      const { secret, qr } = await started.json();
      assert.match(qr, /^data:image\/png;base64,/u);
      const stored = await db.mfaCredential.findUniqueOrThrow({
        where: { userId: user.id },
      });
      assert.ok(!stored.encryptedSecret.includes(secret));
      previousTotp = codeFor(
        decodeBase32(secret),
        BigInt(Math.floor(Date.now() / 30000)),
      );
      const confirmed = await send(
        "/mfa/confirmation",
        "POST",
        { factor: previousTotp },
        cookie,
      );
      assert.equal(confirmed.status, 201);
      codes = (await confirmed.json()).recoveryCodes;
      assert.equal(codes.length, 8);
      assert.ok(
        await db.recoveryCode.findUnique({
          where: {
            userId_digest: { userId: user.id, digest: digestToken(codes[0]) },
          },
        }),
      );
    },
  );
  await suite.test(
    "MFA challenge creates no session and denies TOTP replay",
    async () => {
      const before = await db.session.count({ where: { userId: user.id } });
      const challenge = await send("/sessions", "POST", { email, password });
      assert.equal(challenge.status, 202);
      assert.deepEqual(await challenge.json(), { mfaRequired: true });
      assert.equal(challenge.headers.get("set-cookie"), null);
      assert.equal(
        (
          await send("/sessions", "POST", {
            email,
            password,
            factor: previousTotp,
          })
        ).status,
        401,
      );
      assert.equal(
        await db.session.count({ where: { userId: user.id } }),
        before,
      );
    },
  );
  await suite.test(
    "concurrent recovery-code login consumes the code once",
    async () => {
      const responses = await Promise.all([
        send("/sessions", "POST", { email, password, factor: codes[0] }),
        send("/sessions", "POST", { email, password, factor: codes[0] }),
      ]);
      assert.deepEqual(
        responses.map(({ status }) => status).sort(),
        [204, 401],
      );
      assert.ok(
        (
          await db.recoveryCode.findUniqueOrThrow({
            where: {
              userId_digest: { userId: user.id, digest: digestToken(codes[0]) },
            },
          })
        ).usedAt,
      );
    },
  );
  await suite.test(
    "MFA regeneration and disable require password and an unused factor",
    async () => {
      const regenerated = await send(
        "/mfa/recovery-codes",
        "POST",
        { password, factor: codes[1] },
        cookie,
      );
      assert.equal(regenerated.status, 201);
      const replacement = (await regenerated.json()).recoveryCodes;
      assert.equal(
        await db.recoveryCode.count({
          where: { userId: user.id, digest: digestToken(codes[2]) },
        }),
        0,
      );
      const disabled = await send(
        "/mfa",
        "DELETE",
        { password, factor: replacement[0] },
        cookie,
      );
      assert.equal(disabled.status, 200);
      assert.equal(
        await db.mfaCredential.count({ where: { userId: user.id } }),
        0,
      );
    },
  );
});
