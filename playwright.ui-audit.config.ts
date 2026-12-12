import { defineConfig } from "@playwright/test";

const port = 43291;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "ui-audit.spec.ts",
  workers: 1,
  outputDir: "./test-results/ui-audit",
  use: { baseURL, channel: "msedge" },
  webServer: {
    command: `node node_modules/next/dist/bin/next start apps/web --port ${port} --hostname 127.0.0.1`,
    url: baseURL,
    timeout: 60_000,
  },
});
