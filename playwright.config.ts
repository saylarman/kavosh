import { defineConfig } from "@playwright/test";
import { readPort } from "./packages/config/env";

const port = readPort(process.env.KAVOSH_E2E_PORT, 3100);
const url = "http://127.0.0.1:" + port;
const authenticated = process.env.KAVOSH_AUTH_E2E === "1";
const apiPort = readPort(process.env.KAVOSH_E2E_API_PORT, 3101);
const apiOrigin = "http://127.0.0.1:" + apiPort;
const web = {
  command:
    "node node_modules/next/dist/bin/next dev apps/web --port " +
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

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: authenticated ? "identity.spec.ts" : "entry.spec.ts",
  use: { baseURL: url, channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL },
  webServer:
    authenticated && database
      ? [
          {
            command: "node dist/apps/api/src/main.js",
            url: apiOrigin + "/api/v1/health/ready",
            env: {
              DATABASE_URL: database,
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
