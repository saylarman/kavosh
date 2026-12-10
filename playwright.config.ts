import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { defineConfig } from "@playwright/test";
import { readPort } from "./packages/config/env";

const port = readPort(process.env.KAVOSH_E2E_PORT, 3100);
const url = "http://127.0.0.1:" + port;
const authenticated = process.env.KAVOSH_AUTH_E2E === "1";
const apiPort = readPort(process.env.KAVOSH_E2E_API_PORT, 3101);
const apiOrigin = "http://127.0.0.1:" + apiPort;
const webMode = process.env.KAVOSH_E2E_BUILT_WEB === "1" ? "start" : "dev";
const web = {
  command:
    "node node_modules/next/dist/bin/next " +
    webMode +
    " apps/web --port " +
    port +
    " --hostname 127.0.0.1",
  url,
  timeout: 60000,
  env: authenticated ? { KAVOSH_API_ORIGIN: apiOrigin } : undefined,
};
const database = process.env.KAVOSH_TEST_DATABASE_URL;
if (
  authenticated &&
  (!database || new URL(database).pathname !== "/kavosh_test")
) {
  throw new Error(
    "Authenticated browser tests require a dedicated kavosh_test database",
  );
}

if (authenticated && !process.env.KAVOSH_TEST_MAIL_CAPTURE) {
  process.env.KAVOSH_TEST_MAIL_CAPTURE = mkdtempSync(
    join(tmpdir(), "kavosh-test-mail-"),
  );
}
if (authenticated && !process.env.KAVOSH_CREDENTIAL_KEY) {
  process.env.KAVOSH_CREDENTIAL_KEY = randomBytes(32).toString("hex");
}

export default defineConfig({
  testDir: "./tests/e2e",
  workers: authenticated ? 1 : undefined,
  timeout: authenticated ? 60_000 : 30_000,
  expect: { timeout: authenticated ? 12_000 : 5_000 },
  globalTeardown: authenticated ? "./tests/support/clear-mail.mjs" : undefined,
  testMatch: authenticated
    ? ["identity.spec.ts", "report-execution.spec.ts"]
    : "entry.spec.ts",
  use: { baseURL: url, channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL },
  webServer:
    authenticated && database
      ? [
          {
            command: "node dist/apps/api/src/main.js",
            url: apiOrigin + "/api/v1/health/ready",
            env: {
              DATABASE_URL: database,
              NODE_ENV: "test",
              KAVOSH_TEST_MAIL_CAPTURE: process.env.KAVOSH_TEST_MAIL_CAPTURE!,
              KAVOSH_CREDENTIAL_KEY: process.env.KAVOSH_CREDENTIAL_KEY!,
              PUBLIC_ORIGIN: url,
              PORT: String(apiPort),
              HOST: "127.0.0.1",
            },
            timeout: 30000,
          },
          web,
        ]
      : web,
});
