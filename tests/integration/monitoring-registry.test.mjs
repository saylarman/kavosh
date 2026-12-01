import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";
import { Database } from "../../dist/apps/api/src/identity/database.js";
import { hashPassword } from "../../dist/apps/api/src/identity/credentials.js";
import { TelegramBotAdapter } from "../../dist/apps/api/src/monitoring/providers.js";
import { ObservationWriter } from "../../dist/apps/api/src/monitoring/observation-writer.js";
import { openSecret } from "../../dist/apps/api/src/security/secrets.js";

test(
  "provider registry and source permissions with a Telegram fixture",
  { timeout: 50000 },
  async (suite) => {
    const database = process.env.KAVOSH_TEST_DATABASE_URL;
    assert.ok(database);
    assert.equal(new URL(database).pathname, "/kavosh_test");
    process.env.DATABASE_URL = database;
    process.env.PUBLIC_ORIGIN = "https://kavosh.example.invalid";
    process.env.KAVOSH_CREDENTIAL_KEY = randomBytes(32).toString("hex");
    const app = await createApp();
    suite.after(() => app.close());
    suite.mock.method(
      app.get(TelegramBotAdapter),
      "verifyCredential",
      async (secret) => {
        switch (secret) {
          case "12345:synthetic-team-token":
            return { externalId: "12345", label: "synthetic_team_bot" };
          case "12345:synthetic-rotated-token":
            return { externalId: "12345", label: "synthetic_renamed_bot" };
          default:
            assert.fail("Unexpected fixture credential");
        }
      },
    );
    await app.listen(0, "127.0.0.1");
    suite.mock.method(
      app.get(TelegramBotAdapter),
      "verifySource",
      async (secret, identifier) =>
        secret === "12345:synthetic-team-token" &&
        identifier === "fixturechannel"
          ? "-10012345"
          : null,
    );
    const base = (await app.getUrl()) + "/api/v1";
    const db = app.get(Database);
    const organization = await db.organization.create({
      data: {
        slug: "monitoring-" + randomUUID(),
        name: "Synthetic monitoring",
      },
    });
    const unrelated = await db.organization.create({
      data: { slug: "unrelated-" + randomUUID(), name: "Synthetic unrelated" },
    });
    const role = await db.role.create({
      data: { organizationId: organization.id, name: "Reviewer" },
    });
    const team = await db.team.create({
      data: { organizationId: organization.id, name: "Fixture team" },
    });
    const password = "Synthetic monitoring password";
    const hash = await hashPassword(password);
    const users = [];
    for (const inTeam of [true, true, false]) {
      const user = await db.user.create({
        data: {
          email: randomUUID() + "@example.invalid",
          passwordHash: hash,
          verifiedAt: new Date(),
        },
      });
      await db.membership.create({
        data: {
          organizationId: organization.id,
          roleId: role.id,
          userId: user.id,
        },
      });
      if (inTeam)
        await db.teamMembership.create({
          data: {
            organizationId: organization.id,
            teamId: team.id,
            roleId: role.id,
            userId: user.id,
          },
        });
      const result = await fetch(base + "/sessions", {
        method: "POST",
        headers: {
          origin: process.env.PUBLIC_ORIGIN,
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: user.email, password }),
      });
      assert.equal(result.status, 204);
      users.push({
        id: user.id,
        cookie: result.headers.get("set-cookie").split(";")[0],
      });
    }
    function request(actor, path, method = "GET", data, org = organization.id) {
      return fetch(base + "/organizations/" + org + path, {
        method,
        headers: {
          origin: process.env.PUBLIC_ORIGIN,
          cookie: users[actor].cookie,
          "content-type": "application/json",
        },
        body: data ? JSON.stringify(data) : undefined,
      });
    }
    const credential = "12345:synthetic-team-token";
    let connection;
    let source;
    await suite.test(
      "credential is encrypted and inaccessible to a different team or tenant",
      async () => {
        const created = await request(0, "/connections", "POST", {
          provider: "TELEGRAM",
          visibility: "TEAM",
          teamId: team.id,
          credential,
        });
        assert.equal(created.status, 201);
        connection = await created.json();
        assert.equal(connection.encryptedCredential, undefined);
        const secret = await db.socialConnection.findUniqueOrThrow({
          where: { id: connection.id },
        });
        assert.ok(!secret.encryptedCredential.includes(credential));
        assert.equal(
          openSecret(
            secret.encryptedCredential,
            "kavosh:connection:" + organization.id + ":TELEGRAM:12345",
          ).toString(),
          credential,
        );
        const list = await request(1, "/connections");
        assert.equal((await list.json()).length, 1);
        assert.deepEqual(await (await request(2, "/connections")).json(), []);
        assert.equal(
          (await request(0, "/connections", "GET", undefined, unrelated.id))
            .status,
          403,
        );
      },
    );
    await suite.test(
      "source registration canonicalizes and deduplicates URL and enforces connection ownership",
      async () => {
        const registration = {
          connectionId: connection.id,
          url: "https://t.me/FixtureChannel/",
        };
        assert.equal(
          (await request(1, "/sources", "POST", registration)).status,
          403,
        );
        assert.equal(
          (
            await request(0, "/sources", "POST", {
              ...registration,
              url: "https://t.me/+PrivateInvite",
            })
          ).status,
          400,
        );
        const created = await request(0, "/sources", "POST", registration);
        assert.equal(created.status, 201);
        source = await created.json();
        assert.equal(source.canonicalUrl, "https://t.me/fixturechannel");
        assert.equal(source.accessState, "UNVERIFIED");
        assert.equal(
          (await request(1, "/sources/" + source.id + "/check-access", "POST"))
            .status,
          403,
        );
        const checked = await request(
          0,
          "/sources/" + source.id + "/check-access",
          "POST",
        );
        assert.equal(checked.status, 201);
        assert.equal((await checked.json()).accessState, "AUTHORIZED");
        assert.equal(
          (
            await request(0, "/sources", "POST", {
              ...registration,
              url: "https://t.me/fixturechannel",
            })
          ).status,
          409,
        );
        assert.deepEqual(await (await request(2, "/sources")).json(), []);
        assert.equal(
          (
            await request(1, "/sources/" + source.id, "PATCH", {
              state: "SUSPENDED",
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await request(0, "/sources/" + source.id, "PATCH", {
              state: "SUSPENDED",
            })
          ).status,
          200,
        );
      },
    );

    await suite.test(
      "idempotent observations preserve versions, null metrics and zero",
      async () => {
        const writer = app.get(ObservationWriter);
        assert.equal(
          (
            await request(0, "/sources/" + source.id, "PATCH", {
              state: "ACTIVE",
            })
          ).status,
          200,
        );
        const data = {
          organizationId: organization.id,
          sourceId: source.id,
          actorId: users[0].id,
          verifiedRemoteId: "-10012345",
          externalId: "7",
          observationKey: "event_7",
          observedAt: new Date(),
          originalUrl: source.canonicalUrl + "/7",
          text: "كِتاب ۱۲",
          views: 0n,
        };
        await assert.rejects(
          () => writer.write({ ...data, actorId: users[1].id }),
          { status: 403 },
        );
        const first = await writer.write(data);
        const repeat = await writer.write(data);
        assert.equal(first.contentId, repeat.contentId);
        assert.equal(first.observationId, repeat.observationId);
        assert.equal(repeat.created, false);
        await assert.rejects(() => writer.write({ ...data, views: 2n }), {
          status: 409,
        });
        const next = await writer.write({
          ...data,
          observationKey: "event_8",
          text: "نسخهٔ دوم",
          views: undefined,
        });
        const latest = await db.contentObservation.findUniqueOrThrow({
          where: { id: next.observationId },
        });
        assert.equal(latest.views, null);
        const original = await db.contentObservation.findUniqueOrThrow({
          where: { id: first.observationId },
          include: { version: true },
        });
        assert.equal(original.views, 0n);
        assert.equal(original.version.normalizedText, "کتاب 12");
        const permitted = await (await request(1, "/content")).json();
        assert.equal(permitted.length, 2);
        assert.ok(permitted.some(({ views }) => views === "0"));
        assert.ok(permitted.some(({ views }) => views === null));
        const search = "/content?query=" + encodeURIComponent("کتاب");
        const hits = await (await request(1, search)).json();
        assert.equal(hits.length, 1);
        assert.equal(hits[0].text, "كِتاب ۱۲");
        assert.deepEqual(await (await request(2, search)).json(), []);
        assert.deepEqual(await (await request(2, "/content")).json(), []);
        assert.equal(
          (await request(0, "/content", "GET", undefined, unrelated.id)).status,
          403,
        );

        assert.equal(
          await db.contentVersion.count({
            where: { contentId: first.contentId },
          }),
          2,
        );
      },
    );

    await suite.test(
      "rule preview is tenant guarded and returns original text offsets",
      async () => {
        const body = {
          text: "كِتاب‌خانه",
          rule: { kind: "term", value: "کتاب خانه" },
        };
        assert.equal(
          (await request(0, "/rules/preview", "POST", body, unrelated.id))
            .status,
          403,
        );
        const result = await request(2, "/rules/preview", "POST", body);
        assert.equal(result.status, 200);
        const outcome = await result.json();
        assert.equal(outcome.matched, true);
        assert.deepEqual(
          outcome.spans.map(({ start, end }) => body.text.slice(start, end)),
          [body.text],
        );
        assert.equal(
          (
            await request(0, "/rules/preview", "POST", {
              ...body,
              rule: { kind: "not", rule: null },
            })
          ).status,
          400,
        );
      },
    );

    await suite.test(
      "saved rules are personal, versioned and reject stale edits",
      async () => {
        const body = {
          name: "Synthetic rule",
          rule: { kind: "term", value: "کتاب خانه" },
        };
        const created = await request(0, "/saved-rules", "POST", body);
        assert.equal(created.status, 201);
        const record = await created.json();
        assert.equal(record.currentVersion, 1);
        const uri = "/saved-rules/" + record.id;
        assert.deepEqual(await (await request(1, "/saved-rules")).json(), []);
        assert.equal((await request(1, uri + "/versions")).status, 403);
        const update = {
          ...body,
          rule: { kind: "not", rule: { kind: "term", value: "لغو" } },
          expectedVersion: 1,
          active: false,
        };
        assert.equal((await request(1, uri, "PATCH", update)).status, 403);
        const versioned = await request(0, uri, "PATCH", update);
        assert.equal(versioned.status, 200);
        assert.equal((await versioned.json()).currentVersion, 2);
        assert.equal((await request(0, uri, "PATCH", update)).status, 409);
        const history = await (await request(0, uri + "/versions")).json();
        assert.equal(history.active, false);
        assert.deepEqual(
          history.versions.map(({ version }) => version),
          [2, 1],
        );
        assert.equal(history.versions[1].definition.value, "کتاب خانه");
      },
    );

    await suite.test(
      "disconnect erases credential and blocks new sources until reauthorization",
      async () => {
        assert.equal(
          (await request(1, "/connections/" + connection.id, "DELETE")).status,
          403,
        );
        assert.equal(
          (await request(0, "/connections/" + connection.id, "DELETE")).status,
          200,
        );
        assert.equal(
          (
            await db.socialConnection.findUniqueOrThrow({
              where: { id: connection.id },
            })
          ).encryptedCredential,
          null,
        );
        assert.equal(
          (
            await request(0, "/sources", "POST", {
              connectionId: connection.id,
              url: "https://t.me/second_fixture",
            })
          ).status,
          403,
        );
        const repaired = await request(
          0,
          "/connections/" + connection.id + "/credential",
          "PATCH",
          { credential: "12345:synthetic-rotated-token" },
        );
        assert.equal(repaired.status, 200);
        assert.equal((await repaired.json()).state, "CONNECTED");
        await db.teamMembership.delete({
          where: {
            organizationId_teamId_userId: {
              organizationId: organization.id,
              teamId: team.id,
              userId: users[1].id,
            },
          },
        });
        assert.deepEqual(await (await request(1, "/sources")).json(), []);
        assert.deepEqual(await (await request(1, "/content")).json(), []);
      },
    );
  },
);
