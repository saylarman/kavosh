import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";
import { issueToken } from "../../dist/apps/api/src/identity/credentials.js";
import { Database } from "../../dist/apps/api/src/identity/database.js";
import {
  publishReviewNotification,
  publishWorkloadCompletionNotice,
} from "../../dist/apps/api/src/notifications/events.js";
import { publishInstagramExpiryNotifications } from "../../dist/apps/api/src/notifications/instagram-expiry.js";

const database = process.env.KAVOSH_TEST_DATABASE_URL;
const defaults = {
  version: 0,
  caseAssigned: true,
  reviewDecision: true,
  workloadReportCompleted: true,
  instagramCredentialExpiry: true,
};

test(
  "in-app preferences are private, versioned and applied at publication",
  { skip: !database },
  async (suite) => {
    assert.equal(new URL(database).pathname, "/kavosh_test");
    process.env.DATABASE_URL = database;
    const origin = "https://kavosh.example.invalid";
    process.env.PUBLIC_ORIGIN = origin;
    const app = await createApp();
    suite.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const db = app.get(Database);
    const organization = await db.organization.create({
      data: {
        slug: randomUUID(),
        name: "Synthetic inbox preference workspace",
      },
    });
    const foreign = await db.organization.create({
      data: { slug: randomUUID(), name: "Synthetic other workspace" },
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
      return { id: user.id, cookie: "__Host-kavosh-session=" + token.value };
    }
    const owner = await member();
    const teammate = await member();
    const base = (await app.getUrl()) + "/api/v1/organizations/";
    function request(
      actor,
      {
        data,
        org = organization.id,
        source = origin,
        path = "/preferences",
      } = {},
    ) {
      return fetch(base + org + "/notifications" + path, {
        method: data ? "PATCH" : "GET",
        headers: {
          origin: source,
          cookie: actor.cookie,
          ...(data ? { "content-type": "application/json" } : {}),
        },
        body: data && JSON.stringify(data),
      });
    }
    assert.deepEqual(await (await request(owner)).json(), defaults);
    assert.equal((await request(owner, { org: foreign.id })).status, 403);
    const payload = {
      version: 0,
      caseAssigned: false,
      reviewDecision: false,
      workloadReportCompleted: false,
      instagramCredentialExpiry: false,
    };
    assert.equal(
      (
        await request(owner, {
          data: payload,
          source: "https://foreign.invalid",
        })
      ).status,
      403,
    );
    assert.equal(
      (await request(owner, { data: { ...payload, userId: teammate.id } }))
        .status,
      400,
    );

    const review = await db.reviewCase.create({
      data: {
        organizationId: organization.id,
        ownerId: owner.id,
        title: "Synthetic case",
      },
    });
    function reviewEvent(kind, version) {
      return db.$transaction((tx) =>
        publishReviewNotification(tx, {
          organizationId: organization.id,
          recipientId: owner.id,
          caseId: review.id,
          kind,
          version,
        }),
      );
    }
    await reviewEvent("CASE_ASSIGNED", 1);
    const changed = await request(owner, { data: payload });
    assert.equal(changed.status, 200);
    assert.deepEqual(await changed.json(), { ...payload, version: 1 });
    assert.equal((await request(owner, { data: payload })).status, 409);
    assert.deepEqual(await (await request(teammate)).json(), defaults);
    await reviewEvent("CASE_ASSIGNED", 2);
    await reviewEvent("REVIEW_DECISION", 2);

    const execution = await db.workloadExecution.create({
      data: {
        organizationId: organization.id,
        ownerId: owner.id,
        requestKey: randomUUID(),
        correlationId: randomUUID(),
        scope: "mine",
        days: 7,
        locale: "fa",
        format: "xlsx",
      },
    });
    await db.$transaction((tx) =>
      publishWorkloadCompletionNotice(tx, {
        organizationId: organization.id,
        recipientId: owner.id,
        workloadExecutionId: execution.id,
      }),
    );
    const connection = await db.socialConnection.create({
      data: {
        organizationId: organization.id,
        ownerId: owner.id,
        provider: "INSTAGRAM",
        label: "Synthetic account",
        externalId: "123",
        visibility: "PERSONAL",
        encryptedCredential: "synthetic-envelope",
        credentialExpiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    await publishInstagramExpiryNotifications(db);
    const processed = await db.socialConnection.findUniqueOrThrow({
      where: { id: connection.id },
    });
    assert.ok(processed.credentialExpiryNotifiedAt);
    const notices = () =>
      db.notification.findMany({
        where: { organizationId: organization.id, recipientId: owner.id },
        orderBy: { kind: "asc" },
      });
    assert.deepEqual(
      (await notices()).map(({ kind }) => kind),
      ["CASE_ASSIGNED"],
    );
    assert.equal((await (await request(owner, { path: "" })).json()).unread, 1);

    const enabled = await request(owner, { data: { ...defaults, version: 1 } });
    assert.equal(enabled.status, 200);
    assert.equal((await enabled.json()).version, 2);
    await publishInstagramExpiryNotifications(db);
    await reviewEvent("REVIEW_DECISION", 3);
    assert.deepEqual(
      (await notices()).map(({ kind }) => kind),
      ["CASE_ASSIGNED", "REVIEW_DECISION"],
    );
    const revisions = await db.notificationPreferenceRevision.findMany({
      where: { organizationId: organization.id, userId: owner.id },
      orderBy: { version: "asc" },
    });
    assert.deepEqual(
      revisions.map(({ version }) => version),
      [1, 2],
    );
    assert.equal(
      await db.auditEvent.count({
        where: {
          organizationId: organization.id,
          actorId: owner.id,
          action: "notification.preferences_updated",
          objectId: { in: revisions.map(({ id }) => id) },
        },
      }),
      2,
    );
  },
);
