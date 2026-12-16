import { spawnSync } from "node:child_process";
import pg from "pg";

const test = process.argv[2] === "test";
const checkOnly = process.argv.includes("--check-only");
const variable = test ? "KAVOSH_TEST_DATABASE_URL" : "DATABASE_URL";
const value = process.env[variable];
const name = test ? "kavosh_test" : "kavosh";
if (!value)
  throw new Error(variable + " must point to a dedicated PostgreSQL database");
let endpoint;
try {
  endpoint = new URL(value);
} catch {
  throw new Error("Invalid database URL.");
}
if (
  !["postgresql:", "postgres:"].includes(endpoint.protocol) ||
  endpoint.pathname !== "/" + name ||
  !endpoint.username
) {
  throw new Error(
    variable + " must identify an application user and database " + name,
  );
}
const client = new pg.Client({
  connectionString: value,
  connectionTimeoutMillis: 5000,
});
try {
  await client.connect();
  const result = await client.query(
    "SELECT current_database() AS database, current_setting('server_version_num') AS version, (rolsuper OR rolcreatedb OR rolcreaterole) AS elevated FROM pg_roles WHERE rolname = current_user",
  );
  const server = result.rows[0];
  if (
    server.database !== name ||
    Number(server.version) < 160000 ||
    Number(server.version) >= 190000 ||
    (checkOnly && server.elevated)
  ) {
    throw new Error("Unsupported server or database");
  }
  console.log("Verified PostgreSQL " + server.version + " for " + name);
} catch (error) {
  console.error(
    "Could not verify the dedicated PostgreSQL database. Check service, permissions and configuration.",
    error?.code ?? "",
  );
  process.exitCode = 1;
} finally {
  await client.end();
}
if (!process.exitCode && !checkOnly) {
  for (const args of [
    ["generate"],
    ["migrate", "deploy"],
    ["migrate", "status"],
  ]) {
    const result = spawnSync(
      process.execPath,
      ["node_modules/prisma/build/cli.js", ...args],
      {
        env: { ...process.env, DATABASE_URL: value },
        stdio: "inherit",
      },
    );
    if (result.status !== 0) {
      process.exitCode = result.status ?? 1;
      break;
    }
  }
}
