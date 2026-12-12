import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

export default defineConfig({
  ...base,
  testMatch: "authenticated-ui-audit.spec.ts",
  outputDir: "./test-results/auth-ui-audit",
});
