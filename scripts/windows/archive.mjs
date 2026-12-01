import { spawnSync } from "node:child_process";
import { mkdir, lstat } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import pg from "pg";

const [mode, tool, suppliedPath] = process.argv.slice(2);
const restore = mode === "restore";
const modeExpected = restore ? "pg_restore" : "pg_dump";
if (
  !["restore", "backup"].includes(mode) ||
  !suppliedPath ||
  ![modeExpected, modeExpected + ".exe"].includes(basename(tool))
)
  throw new Error("Invalid operation");
const path = resolve(suppliedPath);
const raw =
  process.env[restore ? "KAVOSH_RESTORE_DATABASE_URL" : "DATABASE_URL"];
if (!raw) throw new Error("Set the database URL for the requested operation.");
let url;
try {
  url = new URL(raw);
} catch {
  throw new Error("Invalid database URL.");
}
const name = restore ? "kavosh_restore" : "kavosh";
if (
  !["postgresql:", "postgres:"].includes(url.protocol) ||
  url.pathname !== "/" + name ||
  !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
  !url.username ||
  [...url.searchParams.keys()].some((key) => key !== "sslmode")
) {
  throw new Error("Expected a dedicated local " + name + " database.");
}
const client = new pg.Client({
  connectionString: raw,
  connectionTimeoutMillis: 5000,
});
try {
  await client.connect();
  if (restore) {
    const { rows } = await client.query(
      "SELECT count(*)::int AS objects FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'",
    );
    if (rows[0].objects !== 0)
      throw new Error("Restore target must be an empty dedicated database.");
  }
} catch (error) {
  console.error(
    error?.code
      ? "Database verification failed: " + error.code
      : "Restore target verification failed.",
  );
  process.exitCode = 1;
} finally {
  await client.end();
}
if (!process.exitCode) {
  if (restore) {
    if (!(await lstat(path)).isFile())
      throw new Error("Restore input must be a regular archive file.");
  } else {
    await mkdir(dirname(path), { recursive: true });
    const output = await import("node:fs/promises").then(({ open }) =>
      open(path, "wx", 0o600),
    );
    await output.close();
  }
  const environment = {
    ...process.env,
    PGHOST: url.hostname.replace(/^\[|\]$/gu, ""),
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: name,
    PGSSLMODE: url.searchParams.get("sslmode") || "prefer",
  };
  const args = restore
    ? [
        "--dbname",
        name,
        "--single-transaction",
        "--exit-on-error",
        "--no-owner",
        "--no-privileges",
        path,
      ]
    : ["--format=custom", "--no-owner", "--no-privileges", "--file", path];
  const result = spawnSync(tool, args, {
    env: environment,
    stdio: "inherit",
    windowsHide: true,
  });
  process.exitCode = result.status ?? 1;
  if (process.exitCode && !restore)
    console.error("Discard the incomplete archive before retrying.");
}
