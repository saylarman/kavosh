import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";
import { Database } from "../../dist/apps/api/src/identity/database.js";
import {
  hashPassword,
  issueToken,
} from "../../dist/apps/api/src/identity/credentials.js";

const database = process.env.KAVOSH_TEST_DATABASE_URL;

test(
  "retention publication is tenant-scoped, protected and versioned",
  { timeout: 50000, skip: !database && "Test database is not configured" },
  async (suite) => {
    assert.ok(database);
    assert.equal(new URL(database).pathname, "/kavosh_test");
    process.env.DATABASE_URL = database;
    const origin = "https://kavosh.example.invalid";
    process.env.PUBLIC_ORIGIN = origin;
    const app = await createApp();
    suite.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const db = app.get(Database);
    const password = "Synthetic storage fixture passphrase";
    const passwordHash = await hashPassword(password);
    const makeOrganization = () =>
      db.organization.create({
        data: {
          slug: "retention-" + randomUUID(),
          name: "Synthetic workspace",
        },
      });
    const organization = await makeOrganization();
    const otherOrganization = await makeOrganization();
    await db.permission.upsert({
      where: { key: "workspace.manage" },
      create: { key: "workspace.manage" },
      update: {},
    });
    async function makeActor(canManage) {
      const user = await db.user.create({
        data: {
          email: randomUUID() + "@example.invalid",
          passwordHash,
          verifiedAt: new Date(),
        },
      });
      const role = await db.role.create({
        data: { organizationId: organization.id, name: "Role " + randomUUID() },
      });
      if (canManage)
        await db.rolePermission.create({
          data: {
            organizationId: organization.id,
            roleId: role.id,
            permissionKey: "workspace.manage",
          },
        });
      await db.membership.create({
        data: {
          organizationId: organization.id,
          roleId: role.id,
          userId: user.id,
        },
      });
      const token = issueToken();
      await db.session.create({
        data: {
          userId: user.id,
          tokenDigest: token.digest,
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      return { id: user.id, cookie: "__Host-kavosh-session=" + token.value };
    }
    const manager = await makeActor(true);
    const member = await makeActor(false);
    const url = (await app.getUrl()) + "/api/v1/organizations/";
    const path = (id) => url + id + "/storage/retention";
    const target = path(organization.id);
    const post = (body, cookie = manager.cookie, requestOrigin = origin) =>
      fetch(target, {
        method: "POST",
        headers: {
          cookie,
          origin: requestOrigin,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    const input = {
      expectedVersion: 0,
      detachedRetentionDays: 180,
      currentPassword: password,
      reason: "Synthetic retention policy",
    };
    assert.equal((await fetch(target)).status, 401);
    assert.equal(
      (await fetch(target, { headers: { cookie: member.cookie } })).status,
      403,
    );
    assert.equal(
      (
        await fetch(path(otherOrganization.id), {
          headers: { cookie: manager.cookie },
        })
      ).status,
      403,
    );
    assert.equal((await post(input, member.cookie)).status, 403);
    assert.equal(
      (await post(input, manager.cookie, "https://other.invalid")).status,
      403,
    );
    assert.equal(
      (await post({ ...input, detachedRetentionDays: 29 })).status,
      400,
    );
    assert.equal(
      (await post({ ...input, currentPassword: "invalid" })).status,
      403,
    );
    const first = await post(input);
    assert.equal(first.status, 201);
    const v1 = await first.json();
    assert.equal(v1.version, 1);
    assert.equal(v1.detachedRetentionDays, 180);
    assert.equal(v1.actorId, manager.id);
    assert.equal((await post(input)).status, 409);
    const second = await post({
      ...input,
      expectedVersion: 1,
      detachedRetentionDays: 30,
    });
    assert.equal(second.status, 201);
    const v2 = await second.json();
    assert.equal(v2.version, 2);
    assert.ok(Date.parse(v2.effectiveAt) >= Date.parse(v1.effectiveAt));
    const get = (suffix = "") =>
      fetch(target + suffix, { headers: { cookie: manager.cookie } });
    assert.deepEqual(await (await get()).json(), {
      policies: [v2, v1],
      next: null,
    });
    assert.deepEqual(await (await get("?before=2")).json(), {
      policies: [v1],
      next: null,
    });
    const events = await db.auditEvent.findMany({
      where: {
        organizationId: organization.id,
        action: "storage.retention_policy_published",
      },
    });
    assert.deepEqual(
      new Set(events.map((event) => event.objectId)),
      new Set([v1.id, v2.id]),
    );
    assert.ok(events.every((event) => event.actorId === manager.id));
  },
);
