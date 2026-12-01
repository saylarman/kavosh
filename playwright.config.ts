import { defineConfig } from "@playwright/test";
import { readPort } from "./packages/config/env";

const port = readPort(process.env.KAVOSH_E2E_PORT, 3100);
const url = "http://127.0.0.1:" + port;

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    baseURL: url,
    channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL,
  },
  webServer: {
    command:
      "node node_modules/next/dist/bin/next dev apps/web --port " +
      port +
      " --hostname 127.0.0.1",
    url,
    timeout: 60000,
  },
});
