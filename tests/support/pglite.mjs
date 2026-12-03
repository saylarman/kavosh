import { readdir, readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const browser = process.argv[2] === "browser";
const database = await PGlite.create();
const server = new PGLiteSocketServer({
  db: database,
  host: "127.0.0.1",
  port: 0,
  maxConnections: 10,
});
let exitCode = 1;
try {
  const migrations = new URL("../../prisma/migrations/", import.meta.url);
  const directories = await readdir(migrations, { withFileTypes: true });
  for (const directory of directories
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name))) {
    await database.exec(
      await readFile(
        new URL(directory.name + "/migration.sql", migrations),
        "utf8",
      ),
    );
  }
  await server.start();
  const address = server.getServerConn();
  if (!/^127\.0\.0\.1:[1-9]\d*$/u.test(address))
    throw new Error("Isolated test socket did not bind");
  const args = browser
    ? ["node_modules/playwright/cli.js", "test", ...process.argv.slice(3)]
    : ["--test", "--test-concurrency=1", "tests/integration/*.test.mjs"];
  const child = spawn(process.execPath, args, {
    stdio: "inherit",
    env: {
      ...process.env,
      KAVOSH_DATABASE_POOL_MAX: "1",
      KAVOSH_AUTH_E2E: browser ? "1" : "0",
      KAVOSH_TEST_DATABASE_URL:
        "postgresql://postgres@" + address + "/kavosh_test?sslmode=disable",
    },
  });
  const [code] = await once(child, "exit");
  exitCode = code ?? 1;
} finally {
  await server.stop();
  await database.close();
}
process.exitCode = exitCode;
