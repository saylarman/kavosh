import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";
import { AccountMail } from "../../dist/apps/api/src/identity/account-mail.js";
import { Database } from "../../dist/apps/api/src/identity/database.js";
import {
  digestToken,
  hashPassword,
  verifyPassword,
} from "../../dist/apps/api/src/identity/credentials.js";

test(
  "account lifecycle with synthetic mail capture",
  { timeout: 50000 },
  async (suite) => {
    const connectionString = process.env.KAVOSH_TEST_DATABASE_URL;
    assert.ok(connectionString);
    assert.equal(new URL(connectionString).pathname, "/kavosh_test");
    process.env.DATABASE_URL = connectionString;
    const origin = "https://kavosh.example.invalid";
    process.env.PUBLIC_ORIGIN = origin;
    const app = await createApp();
    suite.after(() => app.close());
    const mail = new Map();
    suite.mock.method(
      app.get(AccountMail),
      "deliver",
      async (email, page, token) => {
        mail.set(email, { page, token });
      },
    );
    await app.listen(0, "127.0.0.1");
    const base = (await app.getUrl()) + "/api/v1";
    const db = app.get(Database);
    const adminEmail = randomUUID() + "@example.invalid";
    const password = "Synthetic account lifecycle password";
    const admin = await db.user.create({
      data: {
        email: adminEmail,
        passwordHash: await hashPassword(password),
        verifiedAt: new Date(),
        platformAdmin: true,
      },
    });
    async function send(path, method = "POST", data, cookie) {
      return fetch(base + path, {
        method,
        headers: {
          origin,
          "content-type": "application/json",
          ...(cookie ? { cookie } : {}),
        },
        body: data ? JSON.stringify(data) : undefined,
      });
    }
    async function login(email, loginPassword) {
      const response = await send("/sessions", "POST", {
        email,
        password: loginPassword,
      });
      assert.equal(response.status, 204);
      return response.headers.get("set-cookie").split(";")[0];
    }
    const cookie = await login(adminEmail, password);
    const orgResponse = await send(
      "/organizations",
      "POST",
      { name: "Synthetic invitations", slug: "invite-" + randomUUID() },
      cookie,
    );
    assert.equal(orgResponse.status, 201);
    const org = await orgResponse.json();
    const role = await db.role.findFirstOrThrow({
      where: { organizationId: org.id, name: "Reviewer" },
    });
    const team = await db.team.create({
      data: { organizationId: org.id, name: "Synthetic team" },
    });
    const invitations = "/organizations/" + org.id + "/invitations";

    async function issue(email) {
      const response = await send(
        invitations,
        "POST",
        { email, roleId: role.id, teamId: team.id },
        cookie,
      );
      assert.equal(response.status, 201);
      return response.json();
    }
    async function awaitMail(email) {
      for (let attempt = 0; attempt < 100; attempt++) {
        if (mail.has(email)) return mail.get(email);
        await wait(25);
      }
      assert.fail("Message not captured for test recipient");
    }

    const invitee = randomUUID() + "@example.invalid";
    let invitation;
    let token;
    await suite.test(
      "invitation issue sends only through mail and stores a digest",
      async () => {
        invitation = await issue(invitee);
        token = (await awaitMail(invitee)).token;
        assert.equal(invitation.tokenDigest, undefined);
        const stored = await db.invitation.findUniqueOrThrow({
          where: { id: invitation.id },
        });
        assert.equal(stored.tokenDigest, digestToken(token));
        assert.equal(stored.issuedById, admin.id);
        const response = await send(invitations, "GET", undefined, cookie);
        assert.equal(response.status, 200);
        assert.ok(!(await response.text()).includes(token));
      },
    );
    await suite.test("invitation resend replaces the token", async () => {
      const response = await send(
        invitations + "/" + invitation.id + "/resend",
        "POST",
        undefined,
        cookie,
      );
      assert.equal(response.status, 200);
      assert.equal(
        (await send("/invitations/accept", "POST", { token, password })).status,
        400,
      );
      token = (await awaitMail(invitee)).token;
    });
    await suite.test(
      "concurrent invitation acceptance activates one account and binds its tenant and team",
      async () => {
        const result = await Promise.all([
          send("/invitations/accept", "POST", { token, password }),
          send("/invitations/accept", "POST", { token, password }),
        ]);
        assert.equal(result.filter(({ status }) => status === 204).length, 1);
        assert.ok(result.some(({ status }) => [400, 409].includes(status)));
        const account = await db.user.findUniqueOrThrow({
          where: { email: invitee },
        });
        assert.ok(account.verifiedAt);
        assert.equal(
          await db.teamMembership.count({
            where: {
              userId: account.id,
              organizationId: org.id,
              teamId: team.id,
            },
          }),
          1,
        );
      },
    );
    await suite.test("invitation replay is denied", async () => {
      assert.equal(
        (await send("/invitations/accept", "POST", { token, password })).status,
        400,
      );
    });
    await suite.test("revoked and expired invitations are denied", async () => {
      const email = randomUUID() + "@example.invalid";
      const revoked = await issue(email);
      assert.equal(
        (
          await send(
            invitations + "/" + revoked.id,
            "DELETE",
            undefined,
            cookie,
          )
        ).status,
        204,
      );
      assert.equal(
        (
          await send("/invitations/accept", "POST", {
            token: (await awaitMail(email)).token,
            password,
          })
        ).status,
        400,
      );
      const expired = await issue(email);
      await db.invitation.update({
        where: { id: expired.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      assert.equal(
        (
          await send("/invitations/accept", "POST", {
            token: (await awaitMail(email)).token,
            password,
          })
        ).status,
        400,
      );
    });
    await suite.test(
      "mail verification changes verified status once",
      async () => {
        const email = randomUUID() + "@example.invalid";
        const user = await db.user.create({
          data: { email, passwordHash: await hashPassword(password) },
        });
        assert.equal(
          (
            await send("/account-actions/request", "POST", {
              email,
              kind: "VERIFY",
            })
          ).status,
          202,
        );
        const { token } = await awaitMail(email);
        assert.equal(
          (await send("/account-actions/confirm", "POST", { token })).status,
          201,
        );
        assert.ok(
          (await db.user.findUniqueOrThrow({ where: { id: user.id } }))
            .verifiedAt,
        );
        assert.equal(
          (await send("/account-actions/confirm", "POST", { token })).status,
          400,
        );
      },
    );
    await suite.test(
      "password reset updates the hash, revokes sessions and rejects replay",
      async () => {
        const inviteeCookie = await login(invitee, password);
        mail.delete(invitee);
        const unknown = await send("/account-actions/request", "POST", {
          email: randomUUID() + "@example.invalid",
          kind: "RESET",
        });
        const request = await send("/account-actions/request", "POST", {
          email: invitee,
          kind: "RESET",
        });
        assert.equal(unknown.status, 202);
        assert.equal(request.status, unknown.status);
        assert.equal(await request.text(), await unknown.text());
        const { token } = await awaitMail(invitee);
        const replacement = "Replacement synthetic password";
        assert.equal(
          (
            await send("/account-actions/confirm", "POST", {
              token,
              password: replacement,
            })
          ).status,
          201,
        );
        assert.equal(
          (await send("/sessions", "GET", undefined, inviteeCookie)).status,
          401,
        );
        const changed = await db.user.findUniqueOrThrow({
          where: { email: invitee },
        });
        assert.ok(await verifyPassword(replacement, changed.passwordHash));
        assert.equal(
          (
            await send("/account-actions/confirm", "POST", {
              token,
              password: replacement,
            })
          ).status,
          400,
        );
      },
    );
  },
);
