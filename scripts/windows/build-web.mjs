import { spawnSync } from "node:child_process";
import { loadEnvFile } from "node:process";

loadEnvFile(process.argv[2] ?? ".env");
const result = spawnSync(
  process.execPath,
  ["node_modules/next/dist/bin/next", "build", "apps/web"],
  { env: { ...process.env, NODE_ENV: "production" }, stdio: "inherit" },
);
process.exitCode = result.status ?? 1;
