import assert from "node:assert/strict";
import { test } from "node:test";
import {
  digestToken,
  hashPassword,
  issueToken,
  verifyPassword,
} from "../../apps/api/src/identity/credentials.ts";

test("password verification preserves exact Unicode input and rejects wrong credentials", async () => {
  const password = "عبارت ورود برای کاربر آزمایشی";
  const record = await hashPassword(password);
  assert.equal(await verifyPassword(password, record), true);
  assert.equal(await verifyPassword(password + " ", record), false);
  assert.equal(await verifyPassword(password, "invalid"), false);
  await assert.rejects(hashPassword("short"), RangeError);
});

test("opaque tokens are unique and have reproducible digests", () => {
  const first = issueToken();
  const second = issueToken();
  assert.match(first.value, /^[a-zA-Z0-9_-]{43}$/u);
  assert.equal(first.digest, digestToken(first.value));
  assert.notEqual(first.digest, second.digest);
});
