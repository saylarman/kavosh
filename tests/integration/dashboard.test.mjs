import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";
import { issueToken } from "../../dist/apps/api/src/identity/credentials.js";
import { Database } from "../../dist/apps/api/src/identity/database.js";

const database = process.env.KAVOSH_TEST_DATABASE_URL;

test(
  "dashboards filter before aggregating and deny cross-tenant and platform access",
  { skip: !database },
  async (suite) => {
    assert.equal(new URL(database).pathname, "/kavosh_test");
    process.env.DATABASE_URL = database;
    const app = await createApp();
    suite.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const db = app.get(Database);
    const makeOrganization = () =>
      db.organization.create({
        data: { slug: randomUUID(), name: "Synthetic dashboard" },
      });
    const first = await makeOrganization();
    const second = await makeOrganization();
    const role = await db.role.create({
      data: { organizationId: first.id, name: "Reviewer" },
    });
    async function actor(platformAdmin) {
      const user = await db.user.create({
        data: {
          email: randomUUID() + "@example.invalid",
          verifiedAt: new Date(),
          platformAdmin,
        },
      });
      await db.membership.create({
        data: { organizationId: first.id, roleId: role.id, userId: user.id },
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
    const owner = await actor(false);
    const other = await actor(true);
    async function addSource(
      ownerId,
      visibility,
      connectionVisibility = visibility,
    ) {
      const externalId = randomUUID();
      const connection = await db.socialConnection.create({
        data: {
          organizationId: first.id,
          ownerId,
          externalId,
          label: "Synthetic",
          provider: "TELEGRAM",
          visibility: connectionVisibility,
          encryptedCredential: "synthetic",
        },
      });
      return db.monitoringSource.create({
        data: {
          organizationId: first.id,
          ownerId,
          connectionId: connection.id,
          provider: "TELEGRAM",
          identifier: externalId,
          canonicalUrl: "https://t.me/" + externalId,
          visibility,
          accessState: "AUTHORIZED",
        },
      });
    }
    await addSource(owner.id, "PERSONAL");
    await addSource(other.id, "PERSONAL");
    await addSource(other.id, "ORGANIZATION", "PERSONAL");
    const shared = await addSource(other.id, "ORGANIZATION");
    const base = (await app.getUrl()) + "/api/v1/";
    const read = (path, user = owner) =>
      fetch(base + path, { headers: { cookie: user.cookie } });
    const orgPath = "organizations/" + first.id + "/dashboard";
    assert.equal(
      (await read("organizations/" + second.id + "/dashboard")).status,
      403,
    );
    assert.equal((await read(orgPath + "?days=999")).status, 400);
    assert.equal((await read("platform/dashboard")).status, 403);
    const platform = await (await read("platform/dashboard", other)).json();
    assert.equal(platform.database, "healthy");
    assert.equal(platform.redis, null);
    assert.deepEqual(Object.keys(platform).sort(), [
      "api",
      "asOf",
      "database",
      "redis",
      "workers",
    ]);
    const all = await (await read(orgPath)).json();
    assert.equal(all.activeSources, 2);
    assert.equal(all.connections.CONNECTED, 2);
    assert.equal(all.observations, 0);
    assert.equal(all.aiCost, null);
    assert.equal(
      (await (await read(orgPath + "?scope=mine")).json()).activeSources,
      1,
    );
    const team = await (await read(orgPath + "?scope=team")).json();
    assert.equal(team.activeSources, 0);
    assert.equal(team.reports, null);
    await db.monitoringSource.update({
      where: { id: shared.id },
      data: { accessState: "UNVERIFIED" },
    });
    assert.equal((await (await read(orgPath)).json()).activeSources, 1);
  },
);
