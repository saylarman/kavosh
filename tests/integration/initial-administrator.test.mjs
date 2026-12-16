import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { verifyPassword } from "../../dist/apps/api/src/identity/credentials.js";
import { Database } from "../../dist/apps/api/src/identity/database.js";
import { initializeAdministrator } from "../../dist/apps/api/src/identity/initial-administrator.js";

test("initial administrator setup is restricted to a fresh database", async () => {
  const instance = await PGlite.create();
  const socket = new PGLiteSocketServer({
    db: instance,
    host: "127.0.0.1",
    port: 0,
    maxConnections: 2,
  });
  let db;
  try {
    const migrations = new URL("../../prisma/migrations/", import.meta.url);
    const directories = await readdir(migrations, { withFileTypes: true });
    for (const entry of directories
      .filter((entry) => entry.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name))) {
      await instance.exec(
        await readFile(
          new URL(entry.name + "/migration.sql", migrations),
          "utf8",
        ),
      );
    }
    await socket.start();
    process.env.DATABASE_URL =
      "postgresql://postgres@" +
      socket.getServerConn() +
      "/postgres?sslmode=disable";
    db = new Database();
    const password = "Synthetic bootstrap password";
    await assert.rejects(
      initializeAdministrator(db, "invalid", password),
      RangeError,
    );
    await assert.rejects(
      initializeAdministrator(db, "admin@example.invalid", "short"),
      RangeError,
    );
    assert.equal(await db.user.count(), 0);
    assert.equal(
      await initializeAdministrator(db, " ADMIN@EXAMPLE.INVALID ", password),
      true,
    );
    const user = await db.user.findUniqueOrThrow({
      where: { email: "admin@example.invalid" },
    });
    assert.equal(user.platformAdmin, true);
    assert.ok(user.verifiedAt);
    assert.ok(await verifyPassword(password, user.passwordHash));
    const audit = await db.auditEvent.findFirstOrThrow({
      where: { action: "identity.initial_administrator_created" },
    });
    assert.equal(audit.actorId, user.id);
    assert.equal(audit.objectId, user.id);
    assert.equal(
      await initializeAdministrator(db, "other@example.invalid", password),
      false,
    );
    await db.user.delete({ where: { id: user.id } });
    assert.equal(
      await initializeAdministrator(db, "other@example.invalid", password),
      false,
    );
    assert.equal(await db.user.count(), 0);
  } finally {
    await db?.$disconnect();
    await socket.stop();
    await instance.close();
  }
});
