import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";
import { issueToken } from "../../dist/apps/api/src/identity/credentials.js";
import { Database } from "../../dist/apps/api/src/identity/database.js";
import { InstagramOAuthTransport } from "../../dist/apps/api/src/monitoring/instagram-oauth.js";
import { openSecret } from "../../dist/apps/api/src/security/secrets.js";

const database = process.env.KAVOSH_TEST_DATABASE_URL;
test(
  "Instagram OAuth binds state to the active session and persists only encrypted credentials",
  { skip: !database },
  async (suite) => {
    assert.equal(new URL(database).pathname, "/kavosh_test");
    const origin = "https://kavosh.example.invalid";
    Object.assign(process.env, {
      DATABASE_URL: database,
      PUBLIC_ORIGIN: origin,
      KAVOSH_INSTAGRAM_APP_ID: "12345",
      KAVOSH_INSTAGRAM_APP_SECRET: "synthetic-app-secret",
      KAVOSH_INSTAGRAM_GRAPH_VERSION: "v21.0",
      KAVOSH_CREDENTIAL_KEY: "ab".repeat(32),
    });
    const app = await createApp();
    suite.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const db = app.get(Database);
    const org = await db.organization.create({
      data: { slug: randomUUID(), name: "Synthetic Meta fixture" },
    });
    const role = await db.role.create({
      data: { organizationId: org.id, name: "Reviewer" },
    });
    async function signIn() {
      const user = await db.user.create({
        data: {
          email: randomUUID() + "@example.invalid",
          verifiedAt: new Date(),
        },
      });
      await db.membership.create({
        data: { organizationId: org.id, roleId: role.id, userId: user.id },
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
    const actor = await signIn();
    const other = await signIn();
    const base = (await app.getUrl()) + "/api/v1";
    const start = () =>
      fetch(base + "/organizations/" + org.id + "/instagram/oauth", {
        method: "POST",
        headers: { origin, cookie: actor.cookie },
      });
    const callback = (state, cookie = actor.cookie) =>
      fetch(
        base +
          "/instagram/oauth/callback?" +
          new URLSearchParams({ state, code: "synthetic-code" }),
        { headers: { cookie }, redirect: "manual" },
      );
    const calls = [];
    app.get(InstagramOAuthTransport).request = async (url, init) => {
      calls.push(url.hostname + url.pathname);
      if (url.hostname === "api.instagram.com") {
        assert.equal(init.body.get("code"), "synthetic-code");
        return {
          data: [
            {
              access_token: "synthetic-short-token",
              permissions: "instagram_business_basic",
            },
          ],
        };
      }
      if (url.pathname === "/access_token")
        return { access_token: "synthetic-long-token", expires_in: 60 * 86400 };
      assert.equal(init.headers.authorization, "Bearer synthetic-long-token");
      return { user_id: "17841400000000123", username: "test_professional" };
    };
    const result = await start();
    assert.equal(result.status, 201);
    const authorization = new URL((await result.json()).authorizationUrl);
    const state = authorization.searchParams.get("state");
    assert.equal(authorization.origin, "https://www.instagram.com");
    assert.equal(
      authorization.searchParams.get("scope"),
      "instagram_business_basic",
    );
    assert.equal((await callback(state, other.cookie)).status, 403);
    assert.equal(calls.length, 0);
    const linked = await callback(state);
    assert.equal(linked.status, 303);
    assert.equal(linked.headers.get("location"), "/management");
    assert.equal((await callback(state)).status, 403);
    assert.deepEqual(calls, [
      "api.instagram.com/oauth/access_token",
      "graph.instagram.com/access_token",
      "graph.instagram.com/v21.0/me",
    ]);
    const connection = await db.socialConnection.findFirstOrThrow({
      where: { ownerId: actor.user.id },
    });
    assert.equal(connection.visibility, "PERSONAL");
    const sourcePath = base + "/organizations/" + org.id + "/sources";
    const post = (url, body) =>
      fetch(url, {
        method: "POST",
        headers: {
          origin,
          cookie: actor.cookie,
          "content-type": "application/json",
        },
        body: body && JSON.stringify(body),
      });
    for (const [handle, accessState] of [
      ["test_professional", "AUTHORIZED"],
      ["unrelated_profile", "ACCESS_DENIED"],
    ]) {
      const created = await post(sourcePath, {
        connectionId: connection.id,
        url: "https://www.instagram.com/" + handle + "/",
      });
      assert.equal(created.status, 201);
      const source = await created.json();
      const checked = await post(
        sourcePath + "/" + source.id + "/check-access",
      );
      assert.equal(checked.status, 201);
      assert.equal((await checked.json()).accessState, accessState);
    }
    assert.ok(connection.credentialExpiresAt > new Date());
    assert.ok(!connection.encryptedCredential.includes("synthetic"));
    assert.equal(
      openSecret(
        connection.encryptedCredential,
        "kavosh:connection:" + org.id + ":INSTAGRAM:" + connection.externalId,
      ).toString(),
      "synthetic-long-token",
    );
  },
);
