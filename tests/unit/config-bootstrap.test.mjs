import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { parseEnv } from "node:util";

test("configuration bootstrap keeps generated keys private and refuses replacement", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "kavosh-config-"));
  try {
    const run = () =>
      spawnSync(
        process.execPath,
        [resolve("scripts/initialize-environment.mjs")],
        { cwd, encoding: "utf8" },
      );
    const first = run();
    assert.equal(first.status, 0);
    const file = join(cwd, ".env");
    const text = await readFile(file, "utf8");
    const { KAVOSH_CREDENTIAL_KEY: key, KAVOSH_SESSION_SECRET: secret } =
      parseEnv(text);
    for (const value of [key, secret]) {
      assert.match(value, /^[a-f0-9]{64}$/u);
      assert.ok(!(first.stdout + first.stderr).includes(value));
    }
    assert.notEqual(key, secret);
    assert.notEqual(run().status, 0);
    assert.equal(await readFile(file, "utf8"), text);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
