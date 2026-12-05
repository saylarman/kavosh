import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Database } from "../../dist/apps/api/src/identity/database.js";
import { maintainInstagramCredentials } from "../../dist/apps/api/src/monitoring/instagram-oauth.js";
import {
  openSecret,
  sealSecret,
} from "../../dist/apps/api/src/security/secrets.js";

const database = process.env.KAVOSH_TEST_DATABASE_URL;
const day = 86_400_000;

test(
  "scheduled Instagram maintenance rotates only current connections and backs off failures",
  { skip: !database },
  async (suite) => {
    assert.equal(new URL(database).pathname, "/kavosh_test");
    process.env.DATABASE_URL = database;
    process.env.KAVOSH_CREDENTIAL_KEY = "ab".repeat(32);
    const db = new Database();
    suite.after(() => db.$disconnect());
    const organization = await db.organization.create({
      data: { slug: randomUUID(), name: "Synthetic credential maintenance" },
    });
    const role = await db.role.create({
      data: { organizationId: organization.id, name: "Reviewer" },
    });
    const owner = await db.user.create({
      data: {
        email: randomUUID() + "@example.invalid",
        verifiedAt: new Date(),
      },
    });
    await db.membership.create({
      data: {
        organizationId: organization.id,
        roleId: role.id,
        userId: owner.id,
      },
    });
    const context = (externalId) =>
      "kavosh:connection:" + organization.id + ":INSTAGRAM:" + externalId;
    async function connection(externalId, issuedAt, expiresAt) {
      return db.socialConnection.create({
        data: {
          organizationId: organization.id,
          ownerId: owner.id,
          provider: "INSTAGRAM",
          externalId,
          label: "Synthetic account",
          visibility: "PERSONAL",
          credentialIssuedAt: issuedAt,
          credentialExpiresAt: expiresAt,
          encryptedCredential: sealSecret(
            Buffer.from("fixture-" + externalId),
            context(externalId),
          ),
        },
      });
    }
    const now = Date.now();
    const due = await connection(
      "101",
      new Date(now - 53 * day),
      new Date(now + day),
    );
    const unknown = await connection("102", null, new Date(now + day));
    const expired = await connection(
      "103",
      new Date(now - 61 * day),
      new Date(now - day),
    );
    const healthy = await connection(
      "104",
      new Date(now - 2 * day),
      new Date(now + 58 * day),
    );
    const failures = await maintainInstagramCredentials(db, {
      async refresh(value) {
        assert.equal(value, "fixture-101");
        throw new Error("synthetic transport failure");
      },
    });
    assert.deepEqual(
      failures.map((entry) => entry.status),
      ["rejected"],
    );
    const get = ({ id }) =>
      db.socialConnection.findUniqueOrThrow({ where: { id } });
    const failed = await get(due);
    assert.ok(+failed.credentialRefreshNextAt > now);
    assert.equal(failed.credentialRefreshFailure, "ROTATION_INCOMPLETE");
    assert.equal(failed.credentialRefreshLeaseUntil, null);
    assert.deepEqual(
      await maintainInstagramCredentials(db, {
        async refresh() {
          assert.fail("retry ran before backoff ended");
        },
      }),
      [],
    );
    await db.socialConnection.update({
      where: { id: due.id },
      data: { credentialRefreshNextAt: new Date(0) },
    });
    const successes = await maintainInstagramCredentials(db, {
      async refresh(value) {
        assert.equal(value, "fixture-101");
        return { credential: "fixture-rotated", expiresIn: 60 * 86400 };
      },
    });
    assert.deepEqual(
      successes.map((entry) => entry.status),
      ["fulfilled"],
    );
    const rotated = await get(due);
    assert.equal(rotated.credentialRefreshFailure, null);
    assert.ok(rotated.credentialRefreshNextAt > rotated.credentialIssuedAt);
    assert.ok(rotated.credentialRefreshNextAt < rotated.credentialExpiresAt);
    assert.ok(rotated.credentialExpiresAt > due.credentialExpiresAt);
    assert.equal(
      openSecret(
        rotated.encryptedCredential,
        context(due.externalId),
      ).toString(),
      "fixture-rotated",
    );
    for (const ineligible of [unknown, expired, healthy]) {
      assert.equal(
        (await get(ineligible)).encryptedCredential,
        ineligible.encryptedCredential,
      );
    }
    await db.user.update({
      where: { id: owner.id },
      data: { disabledAt: new Date() },
    });
    await db.socialConnection.update({
      where: { id: healthy.id },
      data: { credentialExpiresAt: new Date(now + day) },
    });
    let transmitted = false;
    const disabled = await maintainInstagramCredentials(db, {
      async refresh() {
        transmitted = true;
        throw new Error("Unexpected refresh");
      },
    });
    assert.deepEqual(
      disabled.map((entry) => entry.status),
      ["rejected"],
    );
    assert.equal(transmitted, false);
    assert.equal(
      (await get(healthy)).credentialRefreshFailure,
      "AUTHORIZATION_CHANGED",
    );
  },
);
