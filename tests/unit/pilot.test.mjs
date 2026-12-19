import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const script = (name) => readFileSync("scripts/ubuntu/" + name, "utf8");

test("pilot rejects non-TLS external endpoints before connecting without emitting the URL", () => {
  const result = spawnSync(process.execPath, ["scripts/ubuntu/preflight.mjs"], {
    env: {
      ...process.env,
      DATABASE_URL: "postgresql://test:private-marker@example.invalid/kavosh",
      REDIS_URL: "redis://example.invalid",
    },
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /secure remote connections/u);
  assert.doesNotMatch(result.stderr, /private-marker|example\.invalid/u);
});

test("pilot proxy and release switching preserve local-only and pre-migration checks", () => {
  const proxy = script("pilot.conf");
  assert.deepEqual(proxy.match(/listen [^;]+/gu), ["listen 127.0.0.1:8080"]);
  assert.match(proxy, /proxy_pass http:\/\/127\.0\.0\.1:3000/u);
  const upgrade = script("upgrade.sh");
  let previous = -1;
  for (const step of [
    "sha256sum --check",
    "src.extract",
    'version "$next"',
    'cmp "$file"',
    "backup --quiesced",
    "metadata.json",
    "setup-database",
    'mv -T "$next"',
    "kavoshctl health",
    "record ready",
  ]) {
    const index = upgrade.indexOf(step);
    assert.ok(index > previous, step);
    previous = index;
  }
});
