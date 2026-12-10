import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rmdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";
import { Database } from "../../dist/apps/api/src/identity/database.js";
import {
  hashPassword,
  issueToken,
} from "../../dist/apps/api/src/identity/credentials.js";
import { FilesystemStorage } from "../../dist/packages/storage/filesystem.js";

const database = process.env.KAVOSH_TEST_DATABASE_URL;

test(
  "manual provider quarantine preserves bytes and holds and invalidates earlier grants permanently",
  {
    timeout: 90_000,
    skip: !database && "Test database is not configured",
  },
  async (suite) => {
    assert.equal(new URL(database).pathname, "/kavosh_test");
    process.env.DATABASE_URL = database;
    const origin = "https://kavosh.example.invalid";
    process.env.PUBLIC_ORIGIN = origin;
    const root = await mkdtemp(join(tmpdir(), "kavosh-quarantine-fixture-"));
    process.env.KAVOSH_STORAGE_ROOT = root;
    const app = await createApp();
    suite.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const db = app.get(Database);
    const organization = await db.organization.create({
      data: { slug: randomUUID(), name: "Synthetic quarantine fixture" },
    });
    const organizationId = organization.id;
    const manager = await db.role.create({
      data: { organizationId, name: "Storage Manager" },
    });
    const member = await db.role.create({
      data: { organizationId, name: "Member" },
    });
    await db.permission.upsert({
      where: { key: "workspace.manage" },
      update: {},
      create: { key: "workspace.manage" },
    });
    await db.rolePermission.create({
      data: {
        organizationId,
        roleId: manager.id,
        permissionKey: "workspace.manage",
      },
    });
    const password = "Synthetic quarantine " + randomUUID();
    const passwordHash = await hashPassword(password);
    async function actor(roleId) {
      const user = await db.user.create({
        data: {
          email: randomUUID() + "@example.invalid",
          verifiedAt: new Date(),
          passwordHash,
        },
      });
      await db.membership.create({
        data: { organizationId, roleId, userId: user.id },
      });
      const secret = issueToken();
      await db.session.create({
        data: {
          userId: user.id,
          tokenDigest: secret.digest,
          expiresAt: new Date(Date.now() + 180_000),
        },
      });
      return { id: user.id, cookie: "__Host-kavosh-session=" + secret.value };
    }
    const owner = await actor(manager.id);
    const unrelatedManager = await actor(manager.id);
    const regularMember = await actor(member.id);
    const provenance = {
      organizationId,
      ownerId: owner.id,
      provider: "TELEGRAM",
    };
    const connection = await db.socialConnection.create({
      data: {
        ...provenance,
        label: "Fixture",
        externalId: "12345",
        visibility: "PERSONAL",
        encryptedCredential: "synthetic-envelope",
      },
    });
    const source = await db.monitoringSource.create({
      data: {
        ...provenance,
        connectionId: connection.id,
        canonicalUrl: "https://t.me/fixture_channel",
        identifier: "fixture_channel",
        accessState: "AUTHORIZED",
      },
    });
    const bytes = Buffer.from("ffd8ff00", "hex");
    const storage = await FilesystemStorage.create(root, 1024);
    const stored = await storage.put(organizationId, "image/jpeg", bytes);
    const path = join(root, organizationId, stored.key);
    suite.after(async () => {
      await unlink(path);
      await rmdir(join(root, organizationId));
      await rmdir(root);
    });
    const file = await db.protectedFile.create({
      data: {
        organizationId,
        sourceId: source.id,
        creatorId: owner.id,
        filename: "fixture.jpg",
        mime: stored.mime,
        bytes: stored.bytes,
        checksum: stored.checksum,
        storageKey: stored.key,
      },
    });
    const photo = await db.telegramMediaCollection.create({
      data: {
        organizationId,
        sourceId: source.id,
        actorId: owner.id,
        reference: "fixture-photo",
        providerUniqueId: "fixture-photo",
        mime: stored.mime,
        fileId: file.id,
        state: "READY",
      },
    });
    const at = new Date();
    await db.collectionRun.create({
      data: {
        organizationId,
        sourceId: source.id,
        actorId: owner.id,
        key: randomUUID(),
        trigger: "MANUAL",
        status: "COMPLETED",
        availableAt: at,
        finishedAt: at,
        metadata: { title: "Fixture", profileMediaId: photo.id },
      },
    });
    const hold = await db.evidencePreservationHold.create({
      data: {
        organizationId,
        fileId: file.id,
        actorId: owner.id,
        reason: "Synthetic preservation fixture",
      },
    });
    const base = (await app.getUrl()) + "/api/v1/organizations";
    const review = "/sources/" + source.id + "/profile";
    const lifecycle = "/storage/provider-files/" + file.id + "/quarantine";
    const filePath = review + "/files/" + file.id;
    const request = (resource, options = {}) =>
      fetch(base + "/" + (options.org ?? organizationId) + resource, {
        method: options.method ?? "GET",
        headers: {
          origin: options.origin ?? origin,
          cookie: (options.actor ?? owner).cookie,
          ...(options.body ? { "content-type": "application/json" } : {}),
          ...(options.grant ? { "x-file-grant": options.grant } : {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
      });
    const issue = () =>
      request(filePath + "/grants/preview", { method: "POST" });
    const redeem = (grant) =>
      request(filePath + "/content/preview", { method: "POST", grant });
    const mutate = (operation, expectedVersion, extra = {}) =>
      request(lifecycle + "/" + operation, {
        method: "POST",
        body: {
          expectedVersion,
          currentPassword: password,
          reason: "Synthetic " + operation,
        },
        ...extra,
      });
    assert.equal(
      (await request(lifecycle, { actor: unrelatedManager })).status,
      404,
    );
    assert.equal(
      (await request(lifecycle, { actor: regularMember })).status,
      403,
    );
    assert.equal((await request(lifecycle, { org: randomUUID() })).status, 403);
    assert.equal(
      (
        await mutate("isolate", 0, {
          origin: "https://unrelated.example.invalid",
        })
      ).status,
      403,
    );
    const prepared = await issue();
    assert.equal(prepared.status, 201);
    const old = (await prepared.json()).secret;
    const results = await Promise.all([
      mutate("isolate", 0),
      mutate("isolate", 0),
    ]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
    assert.equal((await issue()).status, 404);
    assert.equal((await redeem(old)).status, 404);
    assert.equal(
      (await (await request(review)).json()).currentImage.file,
      null,
    );
    assert.deepEqual(
      (await (await request(review + "/images")).json()).items,
      [],
    );
    assert.deepEqual(await readFile(path), bytes);
    const inspection = await (await request("/storage/reconciliation")).json();
    assert.ok(
      inspection.files.find(({ id }) => id === file.id)?.quarantineEligible,
    );
    await db.monitoringSource.update({
      where: { id: source.id },
      data: { accessState: "ACCESS_DENIED" },
    });
    assert.equal((await mutate("release", 1)).status, 404);
    await db.monitoringSource.update({
      where: { id: source.id },
      data: { accessState: "AUTHORIZED" },
    });
    assert.equal((await mutate("release", 1)).status, 201);
    assert.equal((await redeem(old)).status, 404);
    const fresh = await issue();
    assert.equal(fresh.status, 201);
    assert.deepEqual(
      Buffer.from(
        await (await redeem((await fresh.json()).secret)).arrayBuffer(),
      ),
      bytes,
    );
    const history = await (await request(lifecycle)).json();
    assert.equal(history.quarantineVersion, 2);
    assert.deepEqual(
      history.events.map(({ state }) => state),
      ["RELEASED", "QUARANTINED"],
    );
    assert.equal(
      await db.evidencePreservationHold.count({
        where: { id: hold.id, release: null },
      }),
      1,
    );
  },
);
