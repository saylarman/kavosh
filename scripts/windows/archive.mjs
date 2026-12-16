import { spawnSync } from "node:child_process";
import { mkdir, lstat, open } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import pg from "pg";
import {
  assertSeparatePaths,
  copyProtectedStorage,
  verifyBundle,
  verifyProtectedFileRecords,
  writeBundleManifest,
} from "./backup-bundle.mjs";

const [mode, tool, suppliedPath, confirmation, restoreStorage] =
  process.argv.slice(2);
const restore = mode === "restore";
const modeExpected = restore ? "pg_restore" : "pg_dump";
if (
  !["restore", "backup"].includes(mode) ||
  !tool ||
  !suppliedPath ||
  ![modeExpected, modeExpected + ".exe"].includes(basename(tool))
)
  throw new Error("Invalid operation");
if (restore && confirmation !== "--confirmed")
  throw new Error("Explicit confirmation is required for isolated restore.");
const path = resolve(suppliedPath);
const bundle = extname(path).toLowerCase() !== ".dump";
const liveStorage = process.env.KAVOSH_STORAGE_ROOT;
let restoredStorage;
if (bundle) {
  if (!liveStorage || process.env.KAVOSH_STORAGE_DRIVER !== "filesystem")
    throw new Error(
      "Configure protected filesystem storage for a backup bundle.",
    );
  await assertSeparatePaths(path, liveStorage);
  if (restore) {
    if (!restoreStorage)
      throw new Error("Choose a new isolated restore storage path.");
    await assertSeparatePaths(restoreStorage, liveStorage);
    await assertSeparatePaths(restoreStorage, path);
    restoredStorage = await verifyBundle(path);
  } else if (confirmation !== "--quiesced") {
    throw new Error(
      "Stop all Kavosh writers and confirm quiescence before backup.",
    );
  }
}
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
const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
if (
  !["postgresql:", "postgres:"].includes(url.protocol) ||
  url.pathname !== "/" + name ||
  !url.username ||
  [...url.searchParams.keys()].some((key) => key !== "sslmode")
) {
  throw new Error("Expected a dedicated " + name + " database.");
}
if (restore && !local) {
  throw new Error("The isolated restore database must be local.");
}
if (!local && url.searchParams.get("sslmode") !== "verify-full") {
  throw new Error("Remote database backups require sslmode=verify-full.");
}
const client = new pg.Client({
  connectionString: raw,
  connectionTimeoutMillis: 5000,
});

async function checkProtectedFiles(storage) {
  const connection = new pg.Client({
    connectionString: raw,
    connectionTimeoutMillis: 5000,
  });
  let records;
  try {
    await connection.connect();
    const { rows } = await connection.query(
      'SELECT "organizationId", "storageKey", bytes, checksum FROM "ProtectedFile" WHERE "detachedAt" IS NULL',
    );
    records = rows;
  } catch {
    throw new Error(
      "Could not verify protected-file metadata in the migrated database.",
    );
  } finally {
    await connection.end();
  }
  verifyProtectedFileRecords(storage, records);
}
try {
  await client.connect();
  if (restore) {
    const { rows } = await client.query(
      `SELECT
        EXISTS (SELECT FROM pg_namespace
          WHERE nspname NOT IN ('public', 'pg_catalog', 'information_schema', 'pg_toast')
            AND nspname NOT LIKE 'pg_temp_%' AND nspname NOT LIKE 'pg_toast_temp_%')
        OR EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace)
        OR EXISTS (SELECT FROM pg_proc WHERE pronamespace = 'public'::regnamespace)
        OR EXISTS (SELECT FROM pg_type WHERE typnamespace = 'public'::regnamespace)
        OR EXISTS (SELECT FROM pg_extension WHERE extname <> 'plpgsql')
        AS occupied`,
    );
    if (rows[0].occupied)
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
  const dump = bundle ? join(path, "database.dump") : path;
  if (restore) {
    if (!(await lstat(dump)).isFile())
      throw new Error("Restore input must be a regular archive file.");
    if (bundle) {
      const copied = await copyProtectedStorage(
        join(path, "storage"),
        restoreStorage,
      );
      if (JSON.stringify(copied) !== JSON.stringify(restoredStorage))
        throw new Error(
          "The verified storage changed during restore; discard the isolated copy.",
        );
    }
  } else {
    await mkdir(dirname(path), { recursive: true });
    if (bundle) await mkdir(path, { mode: 0o700 });
    const output = await open(dump, "wx", 0o600);
    await output.close();
  }
  const environment = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) =>
        /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP)$/iu.test(key),
      ),
    ),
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
        dump,
      ]
    : ["--format=custom", "--no-owner", "--no-privileges", "--file", dump];
  const result = spawnSync(tool, args, {
    env: environment,
    stdio: "inherit",
    windowsHide: true,
  });
  process.exitCode = result.status ?? 1;
  if (process.exitCode && !restore)
    console.error("Discard the incomplete archive before retrying.");
  if (process.exitCode && restore && bundle)
    console.error(
      "Restore failed. Discard the isolated storage copy before retrying.",
    );
  if (!process.exitCode && !restore && bundle) {
    const storage = await copyProtectedStorage(
      liveStorage,
      join(path, "storage"),
    );
    await checkProtectedFiles(storage);
    await writeBundleManifest(path, storage);
    await verifyBundle(path);
    console.log("Database and protected storage bundle verified.");
  }
  if (!process.exitCode && restore && bundle) {
    await checkProtectedFiles(restoredStorage);
    console.log("Database and protected storage restored to isolated targets.");
  }
}
