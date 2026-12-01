import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../apps/api/src/identity/credentials.ts";

test(
  "session authentication, owner checks, revocation and disabled users",
  { timeout: 30000 },
  async (context) => {
    const connectionString = process.env.KAVOSH_TEST_DATABASE_URL;
    assert.ok(
      connectionString,
      "KAVOSH_TEST_DATABASE_URL is required for database integration tests",
    );
    assert.equal(new URL(connectionString).pathname, "/kavosh_test");
    const db = new PrismaClient({
      adapter: new PrismaPg({ connectionString }),
    });
    context.after(() => db.$disconnect());
    const password = "Synthetic account test password " + randomUUID();
    const passwordHash = await hashPassword(password);
    const accounts = await Promise.all(
      Array.from({ length: 2 }, async () => {
        const email = randomUUID() + "@example.invalid";
        return db.user.create({
          data: { email, passwordHash, verifiedAt: new Date() },
        });
      }),
    );

    const origin = "https://kavosh.example.invalid";
    process.env.DATABASE_URL = connectionString;
    process.env.PUBLIC_ORIGIN = origin;
    const app = await createApp();
    context.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const base = (await app.getUrl()) + "/api/v1";

    async function login(email, requestOrigin = origin) {
      return fetch(base + "/sessions", {
        method: "POST",
        headers: { origin: requestOrigin, "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
    }
    assert.equal(
      (await login(accounts[0].email, "https://untrusted.example.invalid"))
        .status,
      403,
    );
    const cookies = [];
    for (const account of accounts) {
      const response = await login(account.email);
      assert.equal(response.status, 204);
      const cookie = response.headers.get("set-cookie");
      assert.match(cookie, /HttpOnly/i);
      assert.match(cookie, /Secure/i);
      cookies.push(cookie.split(";")[0]);
    }
    const sessionList = (cookie) =>
      fetch(base + "/sessions", { headers: { cookie } });
    const organizations = await Promise.all(
      accounts.map(async (account) => {
        const organization = await db.organization.create({
          data: { slug: randomUUID(), name: "Synthetic tenant" },
        });
        const role = await db.role.create({
          data: { organizationId: organization.id, name: "Reviewer" },
        });
        await db.membership.create({
          data: {
            organizationId: organization.id,
            userId: account.id,
            roleId: role.id,
          },
        });
        const team = await db.team.create({
          data: { organizationId: organization.id, name: "Synthetic team" },
        });
        await db.teamMembership.create({
          data: {
            organizationId: organization.id,
            userId: account.id,
            teamId: team.id,
            roleId: role.id,
          },
        });
        return { organization, role, team };
      }),
    );
    await assert.rejects(
      db.teamMembership.create({
        data: {
          organizationId: organizations[0].organization.id,
          userId: accounts[0].id,
          teamId: organizations[1].team.id,
          roleId: organizations[0].role.id,
        },
      }),
      { code: "P2003" },
    );
    const scopeResponse = await fetch(base + "/sessions/scopes", {
      headers: { cookie: cookies[0] },
    });
    assert.equal(scopeResponse.status, 200);
    const scopes = await scopeResponse.json();
    assert.deepEqual(
      scopes.map((entry) => entry.organization.id),
      [organizations[0].organization.id],
    );
    assert.deepEqual(
      scopes[0].teams.map((entry) => entry.team.id),
      [organizations[0].team.id],
    );
    const [secondSession] = await (await sessionList(cookies[1])).json();
    const revokeAs = (cookie, id) =>
      fetch(base + "/sessions/" + id, {
        method: "DELETE",
        headers: { cookie, origin },
      });
    assert.equal((await revokeAs(cookies[0], secondSession.id)).status, 204);
    assert.equal((await sessionList(cookies[1])).status, 200);
    assert.equal((await revokeAs(cookies[1], secondSession.id)).status, 204);
    assert.equal((await sessionList(cookies[1])).status, 401);
    assert.equal(
      await db.auditEvent.count({
        where: { actorId: accounts[1].id, action: "session.revoked" },
      }),
      1,
    );
    await db.user.update({
      where: { id: accounts[0].id },
      data: { disabledAt: new Date() },
    });
    assert.equal((await sessionList(cookies[0])).status, 401);
  },
);
