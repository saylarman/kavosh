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

    assert.equal((await fetch(base + "/health/ready")).status, 200);
    const teamPath = (org) => base + "/organizations/" + org.id + "/teams";
    const createTeam = (org, cookie, name, requestOrigin = origin) =>
      fetch(teamPath(org), {
        method: "POST",
        headers: {
          cookie,
          origin: requestOrigin,
          "content-type": "application/json",
        },
        body: JSON.stringify({ name }),
      });
    const first = organizations[0];
    const second = organizations[1];
    assert.equal(
      (await createTeam(first.organization, cookies[0], "Denied")).status,
      403,
    );
    await db.permission.upsert({
      where: { key: "workspace.manage" },
      update: {},
      create: { key: "workspace.manage" },
    });
    await db.rolePermission.create({
      data: {
        organizationId: first.organization.id,
        roleId: first.role.id,
        permissionKey: "workspace.manage",
      },
    });
    assert.equal(
      (await createTeam(second.organization, cookies[0], "Denied")).status,
      403,
    );
    assert.equal(
      (
        await createTeam(
          first.organization,
          cookies[0],
          "Denied",
          "https://invalid.example",
        )
      ).status,
      403,
    );
    const created = await createTeam(
      first.organization,
      cookies[0],
      "تیم آزمایشی",
    );
    assert.equal(created.status, 201);
    const saved = await created.json();
    assert.equal(
      (await createTeam(first.organization, cookies[0], saved.name)).status,
      409,
    );
    assert.equal(
      (
        await fetch(teamPath(first.organization), {
          headers: { cookie: cookies[1] },
        })
      ).status,
      403,
    );
    const listed = await fetch(teamPath(first.organization), {
      headers: { cookie: cookies[0] },
    });
    assert.equal(listed.status, 200);
    assert.ok((await listed.json()).some((team) => team.id === saved.id));
    assert.equal(
      await db.auditEvent.count({
        where: {
          organizationId: first.organization.id,
          action: "team.created",
          objectId: saved.id,
        },
      }),
      1,
    );

    const organizationRequest = (path, cookie, method = "GET", data) =>
      fetch(base + "/organizations" + path, {
        method,
        headers: { cookie, origin, "content-type": "application/json" },
        body: data ? JSON.stringify(data) : undefined,
      });
    const newOrganization = {
      slug: "new-" + randomUUID(),
      name: "سازمان جدید",
    };
    assert.equal(
      (await organizationRequest("", cookies[0], "POST", newOrganization))
        .status,
      403,
    );
    await db.user.update({
      where: { id: accounts[0].id },
      data: { platformAdmin: true },
    });
    assert.equal(
      (
        await organizationRequest(
          "/" + second.organization.id + "/members",
          cookies[0],
        )
      ).status,
      403,
    );
    const orgResponse = await organizationRequest(
      "",
      cookies[0],
      "POST",
      newOrganization,
    );
    assert.equal(orgResponse.status, 201);
    const createdOrg = await orgResponse.json();
    assert.equal(
      (
        await organizationRequest("/" + createdOrg.id, cookies[1], "PATCH", {
          name: "Denied",
        })
      ).status,
      403,
    );
    const renamed = await organizationRequest(
      "/" + createdOrg.id,
      cookies[0],
      "PATCH",
      { name: "سازمان ویرایش‌شده" },
    );
    assert.equal(renamed.status, 200);
    assert.equal((await renamed.json()).name, "سازمان ویرایش‌شده");
    const roster = await organizationRequest(
      "/" + createdOrg.id + "/members",
      cookies[0],
    );
    assert.equal(roster.status, 200);
    const { roles } = await roster.json();
    assert.equal(roles.length, 4);
    const reviewer = roles.find((role) => role.name === "Reviewer");
    await db.membership.create({
      data: {
        organizationId: createdOrg.id,
        userId: accounts[1].id,
        roleId: reviewer.id,
      },
    });
    const assignment =
      "/" + createdOrg.id + "/members/" + accounts[1].id + "/role";
    assert.equal(
      (
        await organizationRequest(assignment, cookies[0], "PATCH", {
          roleId: second.role.id,
        })
      ).status,
      403,
    );
    const viewer = roles.find((role) => role.name === "Read-only viewer");
    assert.equal(
      (
        await organizationRequest(assignment, cookies[0], "PATCH", {
          roleId: viewer.id,
        })
      ).status,
      200,
    );
    assert.equal(
      await db.auditEvent.count({
        where: {
          organizationId: createdOrg.id,
          action: "membership.role_changed",
        },
      }),
      1,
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
