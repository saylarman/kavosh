import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";
import { issueToken } from "../../dist/apps/api/src/identity/credentials.js";
import { Database } from "../../dist/apps/api/src/identity/database.js";
import { maintainInstagramCredentials } from "../../dist/apps/api/src/monitoring/instagram-oauth.js";
import { publishInstagramExpiryNotifications } from "../../dist/apps/api/src/notifications/instagram-expiry.js";
import { sealSecret } from "../../dist/apps/api/src/security/secrets.js";

const database = process.env.KAVOSH_TEST_DATABASE_URL;

test(
  "Instagram expiry is deduplicated and inbox access follows current ownership",
  { skip: !database },
  async (suite) => {
    const origin = "https://kavosh.example.invalid";
    process.env.DATABASE_URL = database;
    process.env.PUBLIC_ORIGIN = origin;
    process.env.KAVOSH_CREDENTIAL_KEY = "ef".repeat(32);
    assert.equal(new URL(database).pathname, "/kavosh_test");
    const app = await createApp();
    suite.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const db = app.get(Database);
    const organization = await db.organization.create({
      data: { slug: randomUUID(), name: "Synthetic notification workspace" },
    });
    const role = await db.role.create({
      data: { organizationId: organization.id, name: "Reviewer" },
    });
    async function member() {
      const user = await db.user.create({
        data: {
          email: randomUUID() + "@example.invalid",
          verifiedAt: new Date(),
        },
      });
      await db.membership.create({
        data: {
          organizationId: organization.id,
          userId: user.id,
          roleId: role.id,
        },
      });
      const token = issueToken();
      await db.session.create({
        data: {
          userId: user.id,
          tokenDigest: token.digest,
          expiresAt: new Date(Date.now() + 120_000),
        },
      });
      return { user, cookie: "__Host-kavosh-session=" + token.value };
    }
    const owner = await member();
    const teammate = await member();
    const connection = await db.socialConnection.create({
      data: {
        organizationId: organization.id,
        ownerId: owner.user.id,
        provider: "INSTAGRAM",
        externalId: "101",
        label: "Synthetic account",
        visibility: "ORGANIZATION",
        credentialIssuedAt: new Date(Date.now() - 3 * 86_400_000),
        credentialExpiresAt: new Date(Date.now() + 3_600_000),
        encryptedCredential: sealSecret(
          Buffer.from("synthetic-expiry-credential"),
          "kavosh:connection:" + organization.id + ":INSTAGRAM:101",
        ),
      },
    });
    await publishInstagramExpiryNotifications(db);
    await publishInstagramExpiryNotifications(db);
    const base =
      (await app.getUrl()) +
      "/api/v1/organizations/" +
      organization.id +
      "/notifications";
    const request = (actor, suffix = "", method = "GET") =>
      fetch(base + suffix, {
        method,
        headers: { origin, cookie: actor.cookie },
      });
    const first = await (await request(owner)).json();
    assert.equal(first.unread, 1);
    const ownerCount = await request(owner, "/unread-count");
    assert.equal(ownerCount.headers.get("cache-control"), "no-store");
    assert.deepEqual(await ownerCount.json(), { unread: 1 });
    assert.deepEqual(await (await request(teammate, "/unread-count")).json(), {
      unread: 0,
    });
    assert.equal((await fetch(base + "/unread-count")).status, 401);
    assert.equal(first.items.length, 1);
    const notice = first.items[0];
    assert.equal(notice.kind, "INSTAGRAM_CREDENTIAL_EXPIRY");
    assert.equal(notice.connectionId, connection.id);
    assert.equal(notice.caseId, null);
    assert.deepEqual(await (await request(teammate)).json(), {
      items: [],
      unread: 0,
    });
    assert.equal(
      (await request(teammate, "/" + notice.id + "/read", "POST")).status,
      404,
    );
    await db.socialConnection.update({
      where: { id: connection.id },
      data: { ownerId: teammate.user.id },
    });
    assert.deepEqual(await (await request(owner, "/unread-count")).json(), {
      unread: 0,
    });
    assert.deepEqual(await (await request(owner)).json(), {
      items: [],
      unread: 0,
    });
    assert.equal(
      (await request(owner, "/" + notice.id + "/archive", "POST")).status,
      404,
    );
    assert.deepEqual(await (await request(owner, "/read-all", "POST")).json(), {
      count: 0,
    });
    await db.socialConnection.update({
      where: { id: connection.id },
      data: { ownerId: owner.user.id },
    });
    const maintenance = await maintainInstagramCredentials(db, {
      async refresh(credential) {
        assert.equal(credential, "synthetic-expiry-credential");
        return {
          credential: "synthetic-next-credential",
          expiresIn: 60 * 86_400,
        };
      },
    });
    assert.deepEqual(
      maintenance.map(({ status }) => status),
      ["fulfilled"],
    );
    assert.deepEqual(await (await request(owner)).json(), {
      items: [],
      unread: 0,
    });
    const archived = await db.notification.findUniqueOrThrow({
      where: { id: notice.id },
    });
    assert.ok(archived.archivedAt);
  },
);
