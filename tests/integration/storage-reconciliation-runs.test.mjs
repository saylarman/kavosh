import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";
import { Database } from "../../dist/apps/api/src/identity/database.js";
import {
  hashPassword,
  issueToken,
} from "../../dist/apps/api/src/identity/credentials.js";
import {
  dispatchStorageScans,
  runStorageScan,
} from "../../dist/apps/api/src/files/reconciliation-runs.js";

const database = process.env.KAVOSH_TEST_DATABASE_URL;

test(
  "reconciliation persists authorized batches, fences recovered workers and records immutable acknowledgment",
  {
    timeout: 90_000,
    skip: !database && "Test database is not configured",
  },
  async (suite) => {
    assert.equal(new URL(database).pathname, "/kavosh_test");
    process.env.DATABASE_URL = database;
    const origin = "https://kavosh.example.invalid";
    process.env.PUBLIC_ORIGIN = origin;
    process.env.KAVOSH_STORAGE_ROOT = await mkdtemp(
      join(tmpdir(), "kavosh-reconciliation-test-"),
    );
    const app = await createApp();
    suite.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const db = app.get(Database);
    const organization = await db.organization.create({
      data: { slug: randomUUID(), name: "Synthetic evidence" },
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
    const password = "Synthetic storage " + randomUUID();
    async function actor(roleId) {
      const user = await db.user.create({
        data: {
          email: randomUUID() + "@example.invalid",
          verifiedAt: new Date(),
          passwordHash: await hashPassword(password),
        },
      });
      await db.membership.create({
        data: { organizationId, roleId, userId: user.id },
      });
      const token = issueToken();
      await db.session.create({
        data: {
          userId: user.id,
          tokenDigest: token.digest,
          expiresAt: new Date(Date.now() + 120_000),
        },
      });
      return { id: user.id, cookie: "__Host-kavosh-session=" + token.value };
    }
    const owner = await actor(manager.id);
    const forbidden = await actor(member.id);
    const ownerId = owner.id;
    const provenance = { organizationId, ownerId, provider: "TELEGRAM" };
    const connection = await db.socialConnection.create({
      data: {
        ...provenance,
        externalId: randomUUID(),
        label: "Fixture",
        encryptedCredential: "fixture-not-used",
        visibility: "PERSONAL",
      },
    });
    const source = await db.monitoringSource.create({
      data: {
        ...provenance,
        connectionId: connection.id,
        identifier: "fixture",
        canonicalUrl: "https://t.me/fixture",
        accessState: "AUTHORIZED",
      },
    });
    const content = await db.collectedContent.create({
      data: {
        organizationId,
        sourceId: source.id,
        externalId: "fixture",
        firstObservedAt: new Date(),
      },
    });
    const version = await db.contentVersion.create({
      data: {
        organizationId,
        contentId: content.id,
        digest: "fixture",
        text: "Synthetic evidence",
        normalizedText: "synthetic evidence",
      },
    });
    const observation = await db.contentObservation.create({
      data: {
        organizationId,
        contentId: content.id,
        versionId: version.id,
        observationKey: "fixture",
        observedAt: new Date(),
      },
    });
    const review = await db.reviewCase.create({
      data: { organizationId, ownerId, title: "Synthetic evidence" },
    });
    await db.protectedFile.createMany({
      data: Array.from({ length: 21 }, () => ({
        organizationId,
        caseId: review.id,
        observationId: observation.id,
        filename: "fixture.png",
        storageKey: randomUUID(),
        mime: "image/png",
        bytes: 42,
        checksum: "a".repeat(64),
      })),
    });
    const base =
      (await app.getUrl()) +
      "/api/v1/organizations/" +
      organizationId +
      "/storage/reconciliation/runs";
    const request = (suffix = "", payload, cookie = owner.cookie) =>
      fetch(base + suffix, {
        method: payload ? "POST" : "GET",
        headers: {
          origin,
          cookie,
          ...(payload ? { "content-type": "application/json" } : {}),
        },
        body: payload ? JSON.stringify(payload) : undefined,
      });
    assert.equal((await request("", undefined, forbidden.cookie)).status, 403);
    const payload = { requestKey: randomUUID() };
    const response = await request("", payload);
    assert.equal(response.status, 201);
    const run = await response.json();
    assert.equal((await (await request("", payload)).json()).id, run.id);
    await runStorageScan(db, run.id, run.generation);
    const suffix = "/" + run.id;
    const batch = await (await request(suffix)).json();
    assert.equal(batch.status, "QUEUED");
    assert.equal(batch.inspected, 20);
    await db.storageScan.update({
      where: { id: run.id },
      data: {
        status: "RUNNING",
        leaseId: randomUUID(),
        leaseUntil: new Date(0),
      },
    });
    const dispatched = [];
    await dispatchStorageScans(db, async (id, generation) =>
      dispatched.push({ id, generation }),
    );
    const recovered = dispatched.find(({ id }) => id === run.id);
    assert.equal(recovered.generation, batch.generation + 1);
    await runStorageScan(db, run.id, batch.generation);
    assert.equal((await (await request(suffix)).json()).inspected, 20);
    await runStorageScan(db, run.id, recovered.generation);
    const result = await (await request(suffix)).json();
    assert.equal(result.status, "COMPLETED");
    assert.equal(result.inspected, 21);
    assert.equal(result.findings.length, 20);
    assert.ok(result.findings.every(({ state }) => state === "MISSING"));
    assert.equal(
      (await (await request(suffix + "?after=" + result.next)).json()).findings
        .length,
      1,
    );
    const route =
      suffix + "/findings/" + result.findings[0].id + "/acknowledge";
    const resolution = {
      version: 0,
      currentPassword: password,
      reason: "Synthetic investigation complete",
    };
    assert.equal(
      (await request(route, resolution, forbidden.cookie)).status,
      403,
    );
    const acknowledgment = await request(route, resolution);
    assert.equal(acknowledgment.status, 201);
    assert.equal(
      (await acknowledgment.json()).resolution.reason,
      resolution.reason,
    );
    assert.equal((await request(route, resolution)).status, 409);
    await db.monitoringSource.update({
      where: { id: source.id },
      data: { accessState: "UNVERIFIED" },
    });
    const revoked = await (await request(suffix)).json();
    assert.equal(revoked.inspected, 0);
    assert.deepEqual(revoked.findings, []);
  },
);
