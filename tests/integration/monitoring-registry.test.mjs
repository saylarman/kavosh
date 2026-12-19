import { runWorkloadExecution } from "../../dist/apps/api/src/reports/workload-execution.js";
import { runDueProposals } from "../../dist/apps/api/src/monitoring/registry.js";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  readFile,
  rm,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HttpException } from "@nestjs/common";
import {
  dispatchCollection,
  scheduleDue,
  runCollection,
} from "../../dist/apps/api/src/monitoring/collection-engine.js";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";
import { Database } from "../../dist/apps/api/src/identity/database.js";
import { hashPassword } from "../../dist/apps/api/src/identity/credentials.js";
import { TelegramBotAdapter } from "../../dist/apps/api/src/monitoring/providers.js";
import { runTelegramMedia } from "../../dist/apps/api/src/monitoring/telegram-media.js";
import {
  dispatchObservations,
  processObservation,
} from "../../dist/apps/api/src/matching/pipeline.js";
import { ObservationWriter } from "../../dist/apps/api/src/monitoring/observation-writer.js";
import { ClaudeIntelligenceProvider } from "../../dist/apps/api/src/intelligence/provider.js";
import {
  dispatchAnalysis,
  runAnalysis,
} from "../../dist/apps/api/src/intelligence/runs.js";
import {
  reserveTokens,
  startReservation,
  finishReservation,
} from "../../dist/apps/api/src/intelligence/budget.js";
import { openSecret } from "../../dist/apps/api/src/security/secrets.js";

test(
  "provider registry and source permissions with a Telegram fixture",
  { timeout: 120000 },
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
    process.env.KAVOSH_TELEGRAM_WEBHOOK_ORIGIN =
      "https://monitoring.example.invalid";
    let deliverySecret;
    suite.mock.method(
      app.get(TelegramBotAdapter),
      "configureDelivery",
      async (_credential, url, secret) => {
        assert.match(
          url,
          /^https:\/\/monitoring\.example\.invalid\/api\/v1\/webhooks\/telegram\//u,
        );
        deliverySecret = secret;
      },
    );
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
    await suite.test(
      "AI provider settings require a current tenant grant and store rotated credentials encrypted",
      async (t) => {
        const path = "/intelligence/provider";
        const administrator = await db.role.create({
          data: {
            organizationId: organization.id,
            name: "AI fixture administrator",
          },
        });
        await db.permission.upsert({
          where: { key: "workspace.manage" },
          create: { key: "workspace.manage" },
          update: {},
        });
        await db.rolePermission.create({
          data: {
            organizationId: organization.id,
            roleId: administrator.id,
            permissionKey: "workspace.manage",
          },
        });
        await db.membership.update({
          where: {
            organizationId_userId: {
              organizationId: organization.id,
              userId: users[0].id,
            },
          },
          data: { roleId: administrator.id },
        });
        t.mock.method(
          app.get(ClaudeIntelligenceProvider),
          "discover",
          async (secret) => {
            assert.equal(secret, "rotated-fixture-key");
            return [{ id: "fixture-model", structuredOutput: true }];
          },
        );
        const first = {
          password,
          enabled: true,
          model: "fixture-model",
          credential: "first-fixture-key",
        };
        try {
          assert.equal((await request(1, path, "PUT", first)).status, 403);
          assert.equal(
            (await request(0, path, "GET", undefined, unrelated.id)).status,
            403,
          );
          assert.equal(
            (await request(0, path, "PUT", { ...first, password: "incorrect" }))
              .status,
            401,
          );
          const saved = await request(0, path, "PUT", first);
          assert.equal(saved.status, 200);
          const response = await saved.json();
          assert.equal(response.configuration.enabled, true);
          assert.ok(!JSON.stringify(response).includes(first.credential));
          const disabled = await request(0, path, "PUT", {
            ...first,
            enabled: false,
            credential: "rotated-fixture-key",
          });
          assert.equal(disabled.status, 200);
          assert.equal((await disabled.json()).configuration.enabled, false);
          const stored = await db.aiProviderSettings.findUniqueOrThrow({
            where: { organizationId: organization.id },
          });
          assert.notEqual(stored.encryptedCredential, "rotated-fixture-key");
          assert.equal(
            openSecret(
              stored.encryptedCredential,
              "kavosh:ai:" + organization.id + ":CLAUDE",
            ).toString(),
            "rotated-fixture-key",
          );
          const verified = await request(0, path + "/verify", "POST");
          assert.equal(verified.status, 201);
          assert.deepEqual(await verified.json(), {
            configuredModelFound: true,
            models: [{ id: "fixture-model", structuredOutput: true }],
          });
        } finally {
          await db.membership.update({
            where: {
              organizationId_userId: {
                organizationId: organization.id,
                userId: users[0].id,
              },
            },
            data: { roleId: role.id },
          });
        }
      },
    );
    await suite.test(
      "token quota serializes competing reservations and rejects replay",
      async () => {
        await db.aiBudgetPolicy.create({
          data: {
            organizationId: organization.id,
            dailyTokens: 100n,
            monthlyTokens: 300n,
          },
        });
        const ids = [randomUUID(), randomUUID()];
        const entries = await Promise.all(
          ids.map((id) => reserveTokens(db, organization.id, id, 70n)),
        );
        assert.deepEqual(entries.map(({ state }) => state).sort(), [
          "INSUFFICIENT",
          "RESERVED",
        ]);
        const selected =
          ids[entries.findIndex(({ state }) => state === "RESERVED")];
        assert.equal(
          (await reserveTokens(db, organization.id, selected, 70n)).state,
          "REPLAY",
        );
        assert.equal(
          (await reserveTokens(db, unrelated.id, selected, 70n)).state,
          "UNCONFIGURED",
        );
        assert.equal(
          await finishReservation(db, organization.id, selected, {
            state: "RELEASED",
          }),
          true,
        );
        assert.equal(
          await startReservation(db, organization.id, selected),
          false,
        );
      },
    );

    await suite.test(
      "uncertain usage stays reserved and provider usage settles exactly once",
      async () => {
        const key = randomUUID();
        assert.equal(
          (await reserveTokens(db, organization.id, key, 70n)).state,
          "RESERVED",
        );
        assert.equal(await startReservation(db, organization.id, key), true);
        assert.equal(
          await finishReservation(db, organization.id, key, {
            state: "UNCERTAIN",
          }),
          true,
        );
        assert.equal(
          (await reserveTokens(db, organization.id, randomUUID(), 31n)).state,
          "INSUFFICIENT",
        );
        const outcome = {
          state: "SETTLED",
          inputTokens: 10n,
          outputTokens: 5n,
        };
        assert.equal(
          await finishReservation(db, organization.id, key, outcome),
          true,
        );
        assert.equal(
          await finishReservation(db, organization.id, key, outcome),
          false,
        );
        assert.equal(
          (await reserveTokens(db, organization.id, randomUUID(), 85n)).state,
          "RESERVED",
        );
      },
    );

    await suite.test(
      "expired held reservations cannot start and release unused capacity",
      async () => {
        const hold = await db.aiUsageReservation.findFirstOrThrow({
          where: { organizationId: organization.id, state: "HELD" },
        });
        await db.aiUsageReservation.update({
          where: { id: hold.id },
          data: { expiresAt: new Date(0) },
        });
        assert.equal(
          await startReservation(db, organization.id, hold.executionKey),
          false,
        );
        assert.equal(
          (await reserveTokens(db, organization.id, randomUUID(), 85n)).state,
          "RESERVED",
        );
        assert.equal((await request(1, "/intelligence/budget")).status, 403);
        assert.equal(
          (
            await request(1, "/intelligence/budget", "PUT", {
              dailyTokens: "10",
              monthlyTokens: "100",
            })
          ).status,
          403,
        );
      },
    );
    await suite.test(
      "assigned reviewer can complete only the task explicitly assigned to them",
      async (reviewTest) => {
        const org = await db.organization.create({
          data: {
            slug: "task-" + randomUUID(),
            name: "Synthetic task workspace",
          },
        });
        const role = await db.role.create({
          data: { organizationId: org.id, name: "Fixture reviewer" },
        });
        await db.membership.createMany({
          data: users.map((user) => ({
            organizationId: org.id,
            roleId: role.id,
            userId: user.id,
          })),
        });
        const local = (actor, path, method, data) =>
          request(actor, path, method, data, org.id);
        const review = await (
          await local(0, "/review-cases", "POST", {
            title: "Synthetic collaborative review",
          })
        ).json();
        const path = "/review-cases/" + review.id;
        const task = await (
          await local(0, path + "/tasks", "POST", {
            title: "Synthetic assigned task",
          })
        ).json();
        const privateTask = await (
          await local(0, path + "/tasks", "POST", {
            title: "Synthetic owner task",
          })
        ).json();
        const assignment = path + "/tasks/" + task.id + "/assignee";
        const completion = path + "/tasks/" + task.id + "/complete";
        assert.equal(
          (
            await local(0, path + "/assignee", "PATCH", {
              assigneeId: users[1].id,
              version: 1,
            })
          ).status,
          200,
        );
        assert.equal((await local(1, completion, "PATCH")).status, 404);
        const editPath = path + "/tasks/" + privateTask.id;
        const edit = {
          title: "Synthetic updated task",
          dueAt: "2030-01-02",
          version: 1,
        };
        assert.equal((await local(1, editPath, "PATCH", edit)).status, 404);
        const edited = await local(0, editPath, "PATCH", edit);
        assert.equal(edited.status, 200);
        assert.equal((await edited.json()).title, edit.title);
        assert.equal((await local(0, editPath, "PATCH", edit)).status, 409);
        assert.equal(
          (
            await local(0, assignment, "PATCH", {
              assigneeId: users[2].id,
              version: 1,
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await local(0, assignment, "PATCH", {
              assigneeId: users[1].id,
              version: 1,
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await local(0, assignment, "PATCH", {
              assigneeId: null,
              version: 1,
            })
          ).status,
          409,
        );
        const visible = await (await local(1, path + "/tasks")).json();
        assert.deepEqual(
          visible.map(({ id }) => id),
          [task.id],
        );
        assert.equal(
          (
            await local(
              1,
              path + "/tasks/" + privateTask.id + "/complete",
              "PATCH",
            )
          ).status,
          404,
        );
        assert.equal(
          (
            await local(1, assignment, "PATCH", {
              assigneeId: null,
              version: 2,
            })
          ).status,
          404,
        );
        assert.equal((await local(1, completion, "PATCH")).status, 200);
        assert.equal(
          await db.auditEvent.count({
            where: {
              objectId: task.id,
              action: "review.task_completed",
              actorId: users[1].id,
            },
          }),
          1,
        );
        await reviewTest.test(
          "workload aggregates only currently visible tasks",
          async () => {
            const catalog = "/review-cases/reports";
            assert.deepEqual(await (await local(1, catalog)).json(), [
              {
                id: "workload",
                scopes: ["mine", "team", "all"],
                days: [7, 30, 90],
              },
            ]);
            assert.equal(
              (await request(0, catalog, "GET", undefined, unrelated.id))
                .status,
              403,
            );
            const saved = "/review-cases/reports/saved";
            const configuration = {
              name: "Synthetic workload",
              scope: "mine",
              days: 7,
            };
            const created = await local(1, saved, "POST", configuration);
            assert.equal(created.status, 201);
            const definition = await created.json();
            assert.deepEqual(await (await local(1, saved)).json(), [
              definition,
            ]);
            assert.deepEqual(await (await local(0, saved)).json(), []);
            assert.equal(
              (
                await local(1, saved, "POST", {
                  ...configuration,
                  scope: "global",
                })
              ).status,
              400,
            );
            assert.equal(
              (await request(1, saved, "GET", undefined, unrelated.id)).status,
              403,
            );
            const workload = "/review-cases/workload?scope=all&days=7";
            assert.deepEqual(await (await local(0, workload)).json(), {
              days: 7,
              active: 1,
              completed: 1,
              overdue: 0,
            });
            assert.deepEqual(await (await local(1, workload)).json(), {
              days: 7,
              active: 0,
              completed: 1,
              overdue: 0,
            });
            assert.deepEqual(await (await local(2, workload)).json(), {
              days: 7,
              active: 0,
              completed: 0,
              overdue: 0,
            });
            assert.equal(
              (await local(0, "/review-cases/workload?days=999")).status,
              400,
            );
            assert.equal(
              (await request(0, workload, "GET", undefined, unrelated.id))
                .status,
              403,
            );

            const exports = catalog + "/exports";
            const workbook = await local(1, exports, "POST", {
              scope: "all",
              days: 7,
              locale: "fa",
            });
            assert.equal(workbook.status, 201);
            const exported = await workbook.json();
            const route = exports + "/" + exported.id;
            assert.deepEqual(await (await local(1, exports)).json(), [
              exported,
            ]);
            assert.deepEqual(await (await local(0, exports)).json(), []);
            assert.equal(
              (await local(0, route + "/grant", "POST")).status,
              404,
            );
            async function issue() {
              const issued = await local(1, route + "/grant", "POST");
              assert.equal(issued.status, 201);
              return (await issued.json()).secret;
            }
            function download(secret, actor = 1, tenant = org.id) {
              return fetch(
                base + "/organizations/" + tenant + route + "/download",
                {
                  method: "POST",
                  headers: {
                    origin: process.env.PUBLIC_ORIGIN,
                    cookie: users[actor].cookie,
                    "x-file-grant": secret,
                  },
                },
              );
            }
            const grant = await issue();
            assert.equal((await download(grant, 0)).status, 404);
            assert.equal((await download(grant, 1, unrelated.id)).status, 404);
            const replies = await Promise.all([
              download(grant),
              download(grant),
            ]);
            assert.deepEqual(
              replies.map((reply) => reply.status).sort(),
              [200, 404],
            );
            const bytes = Buffer.from(
              await replies.find((reply) => reply.ok).arrayBuffer(),
            );
            assert.equal(bytes.subarray(0, 4).toString("hex"), "504b0304");
            const integrityGrant = await issue();
            await db.workloadExport.update({
              where: { id: exported.id },
              data: { artifact: Buffer.from("Corrupt fixture artifact") },
            });
            assert.equal((await download(integrityGrant)).status, 404);
            await db.workloadExport.update({
              where: { id: exported.id },
              data: { artifact: bytes },
            });
            assert.equal((await download(integrityGrant)).status, 200);
            const revoked = await issue();
            await db.reviewTask.update({
              where: { id: task.id },
              data: { assigneeId: null },
            });
            assert.equal((await download(revoked)).status, 404);
            assert.equal(
              (await local(1, route + "/grant", "POST")).status,
              404,
            );
          },
        );
      },
    );
    await suite.test(
      "expired workload exports retain private history and deny outstanding grants",
      async () => {
        const path = "/review-cases/reports/exports";
        const created = await request(0, path, "POST", {
          scope: "mine",
          days: 7,
          locale: "en",
        });
        assert.equal(created.status, 201);
        const report = await created.json();
        assert.equal(report.expired, false);
        assert.equal(
          Date.parse(report.expiresAt) - Date.parse(report.createdAt),
          86_400_000,
        );
        const url = path + "/" + report.id;
        const issued = await request(0, url + "/grant", "POST");
        assert.equal(issued.status, 201);
        const grant = await issued.json();
        await db.workloadExport.update({
          where: { id: report.id },
          data: { createdAt: new Date(Date.now() - 86_400_000) },
        });
        const history = await (await request(0, path)).json();
        const record = history.find((row) => row.id === report.id);
        assert.equal(record.expired, true);
        assert.equal(record.format, "xlsx");
        assert.deepEqual(Object.keys(record).sort(), [
          "createdAt",
          "days",
          "expired",
          "expiresAt",
          "format",
          "id",
          "scope",
        ]);
        assert.equal((await request(0, url + "/grant", "POST")).status, 410);
        assert.equal((await request(1, url + "/grant", "POST")).status, 404);
        const redeemed = await fetch(
          base + "/organizations/" + organization.id + url + "/download",
          {
            method: "POST",
            headers: {
              origin: process.env.PUBLIC_ORIGIN,
              cookie: users[0].cookie,
              "x-file-grant": grant.secret,
            },
          },
        );
        assert.equal(redeemed.status, 410);
        assert.equal(
          await db.workloadExportGrant.count({
            where: { exportId: report.id, usedAt: null },
          }),
          1,
        );
      },
    );
    await suite.test(
      "review decisions require reasons and preserve closure and reopening history",
      async () => {
        const org = await db.organization.create({
          data: {
            slug: "decision-" + randomUUID(),
            name: "Synthetic decision workspace",
          },
        });
        const role = await db.role.create({
          data: { organizationId: org.id, name: "Fixture reviewer" },
        });
        await db.membership.create({
          data: {
            organizationId: org.id,
            roleId: role.id,
            userId: users[0].id,
          },
        });
        const local = (path, method, data) =>
          request(0, path, method, data, org.id);
        const review = await (
          await local("/review-cases", "POST", {
            title: "Synthetic decision review",
          })
        ).json();
        const path = "/review-cases/" + review.id;
        const change = (status, version, reason) =>
          local(path + "/status", "PATCH", { status, version, reason });
        assert.equal((await change("TRIAGED", 1)).status, 200);
        assert.equal((await change("IN_REVIEW", 2)).status, 200);
        assert.equal((await change("COMPLETED", 3)).status, 400);
        assert.equal(
          (await change("COMPLETED", 3, "Evidence checked")).status,
          200,
        );
        assert.equal(
          (await change("CLOSED", 4, "Review concluded")).status,
          200,
        );
        assert.equal(
          (await change("IN_REVIEW", 5, "New evidence requires review")).status,
          200,
        );
        const history = await (await local(path + "/decisions")).json();
        assert.deepEqual(
          history.map(({ fromStatus, toStatus, reason }) => [
            fromStatus,
            toStatus,
            reason,
          ]),
          [
            ["CLOSED", "IN_REVIEW", "New evidence requires review"],
            ["COMPLETED", "CLOSED", "Review concluded"],
            ["IN_REVIEW", "COMPLETED", "Evidence checked"],
          ],
        );
        assert.ok(
          history.every(
            ({ actorId, createdAt }) => actorId === users[0].id && createdAt,
          ),
        );
        assert.equal((await request(0, path + "/decisions")).status, 404);
      },
    );
    await suite.test(
      "review inbox only exposes current assignments and supports read and archive",
      async (inboxTest) => {
        const org = await db.organization.create({
          data: {
            slug: "inbox-" + randomUUID(),
            name: "Synthetic inbox workspace",
          },
        });
        const role = await db.role.create({
          data: { organizationId: org.id, name: "Fixture reviewer" },
        });
        await db.membership.createMany({
          data: users.map((user) => ({
            organizationId: org.id,
            roleId: role.id,
            userId: user.id,
          })),
        });
        const local = (actor, path, method, data) =>
          request(actor, path, method, data, org.id);
        const review = await (
          await local(0, "/review-cases", "POST", {
            title: "Synthetic inbox case",
          })
        ).json();
        const path = "/review-cases/" + review.id + "/assignee";
        const inboxPath = "/notifications";
        assert.equal(
          (
            await local(0, path, "PATCH", {
              assigneeId: users[1].id,
              version: 1,
            })
          ).status,
          200,
        );
        const first = await (await local(1, inboxPath)).json();
        assert.equal(first.unread, 1);
        const [item] = first.items;
        assert.equal(item.kind, "CASE_ASSIGNED");
        assert.equal(
          (await local(2, inboxPath + "/" + item.id + "/read", "POST")).status,
          404,
        );
        assert.equal(
          (await local(1, inboxPath + "/read-all", "POST")).status,
          201,
        );
        assert.equal((await (await local(1, inboxPath)).json()).unread, 0);
        assert.equal(
          (await local(1, inboxPath + "/" + item.id + "/archive", "POST"))
            .status,
          201,
        );
        assert.deepEqual((await (await local(1, inboxPath)).json()).items, []);
        assert.equal(
          (await local(0, path, "PATCH", { assigneeId: null, version: 2 }))
            .status,
          200,
        );
        assert.equal(
          (
            await local(0, path, "PATCH", {
              assigneeId: users[1].id,
              version: 3,
            })
          ).status,
          200,
        );
        assert.equal((await (await local(1, inboxPath)).json()).unread, 1);
        assert.equal(
          (await local(0, path, "PATCH", { assigneeId: null, version: 4 }))
            .status,
          200,
        );
        assert.deepEqual(await (await local(1, inboxPath)).json(), {
          items: [],
          unread: 0,
        });
        await inboxTest.test(
          "inbox paging scopes cursor and unread metrics to current recipient",
          async () => {
            assert.equal(
              (
                await local(0, path, "PATCH", {
                  assigneeId: users[1].id,
                  version: 5,
                })
              ).status,
              200,
            );
            await db.notification.createMany({
              data: Array.from({ length: 51 }, (_, index) => ({
                organizationId: org.id,
                recipientId: users[1].id,
                caseId: review.id,
                kind: "CASE_ASSIGNED",
                eventKey: "page-fixture-" + index,
                readAt: index === 0 ? new Date() : null,
              })),
            });
            const first = await (
              await local(1, inboxPath + "?filter=unread")
            ).json();
            assert.equal(first.items.length, 50);
            assert.equal(first.unread, 52);
            const nextPath = inboxPath + "?filter=unread&after=" + first.next;
            const next = await (await local(1, nextPath)).json();
            assert.equal(next.items.length, 2);
            assert.equal(
              new Set([...first.items, ...next.items].map(({ id }) => id)).size,
              52,
            );
            assert.equal((await local(2, nextPath)).status, 404);
          },
        );
      },
    );
    await suite.test(
      "team assignment grants read-only access and membership removal revokes it",
      async () => {
        const org = await db.organization.create({
          data: {
            slug: "team-case-" + randomUUID(),
            name: "Synthetic collaborative workspace",
          },
        });
        const role = await db.role.create({
          data: { organizationId: org.id, name: "Fixture reviewer" },
        });
        const team = await db.team.create({
          data: { organizationId: org.id, name: "Fixture review team" },
        });
        const blocked = await db.team.create({
          data: { organizationId: org.id, name: "Unrelated review team" },
        });
        await db.membership.createMany({
          data: users.map((user) => ({
            organizationId: org.id,
            roleId: role.id,
            userId: user.id,
          })),
        });
        await db.teamMembership.createMany({
          data: users.slice(0, 2).map((user) => ({
            organizationId: org.id,
            teamId: team.id,
            roleId: role.id,
            userId: user.id,
          })),
        });
        const local = (actor, path, method, data) =>
          request(actor, path, method, data, org.id);
        const review = await (
          await local(0, "/review-cases", "POST", {
            title: "Synthetic team review",
          })
        ).json();
        const path = "/review-cases/" + review.id;
        const change = (teamId, version, reason) =>
          local(0, path + "/team", "PATCH", { teamId, version, reason });
        assert.deepEqual(
          (await (await local(0, path + "/teams")).json()).map(({ id }) => id),
          [team.id],
        );
        assert.equal(
          (await change(blocked.id, 1, "Unauthorized team")).status,
          403,
        );
        assert.equal(
          (await change(team.id, 1, "Explicit team review")).status,
          200,
        );
        assert.equal((await change(null, 1, "Stale edit")).status, 409);
        const shared = await (await local(1, "/review-cases")).json();
        assert.equal(shared[0].id, review.id);
        assert.equal(shared[0].canManage, false);
        assert.equal(
          (await (await local(1, "/review-cases?scope=team")).json()).length,
          1,
        );
        assert.deepEqual(
          await (await local(1, "/review-cases?scope=mine")).json(),
          [],
        );
        assert.deepEqual(
          await (await local(2, "/review-cases/summary?scope=team")).json(),
          { byStatus: {}, total: 0 },
        );
        assert.deepEqual(await (await local(2, "/review-cases")).json(), []);
        assert.equal(
          (
            await local(1, path + "/status", "PATCH", {
              status: "TRIAGED",
              version: 2,
            })
          ).status,
          404,
        );
        const history = await (await local(0, path + "/team-history")).json();
        assert.equal(history[0].reason, "Explicit team review");
        const rename = (actor, title, version) =>
          local(actor, path + "/title", "PATCH", { title, version });
        assert.equal((await rename(1, "Denied team edit", 2)).status, 404);
        assert.equal((await rename(2, "Denied unrelated edit", 2)).status, 404);
        assert.equal((await rename(0, "   ", 2)).status, 400);
        assert.equal((await rename(0, "x".repeat(181), 2)).status, 400);
        const renamed = await rename(0, "  Updated team review  ", 2);
        assert.equal(renamed.status, 200);
        const changed = await renamed.json();
        assert.equal(changed.title, "Updated team review");
        assert.equal(changed.version, 3);
        assert.equal((await rename(0, "Prior version", 2)).status, 409);
        assert.equal(
          (await (await local(1, "/review-cases")).json())[0].title,
          changed.title,
        );
        const search = (actor, prefix, query, scope = "all") =>
          local(actor, prefix + "?" + new URLSearchParams({ q: query, scope }));
        const matches = await (
          await search(1, "/review-cases", "  TEAM REVIEW  ", "team")
        ).json();
        assert.deepEqual(
          matches.map(({ id }) => id),
          [review.id],
        );
        const filteredSummary = await (
          await search(1, "/review-cases/summary", "Updated team", "team")
        ).json();
        assert.deepEqual(filteredSummary, { byStatus: { NEW: 1 }, total: 1 });
        for (const [actor, query] of [
          [2, "team"],
          [1, "%"],
          [1, "_"],
        ]) {
          assert.deepEqual(
            await (await search(actor, "/review-cases", query)).json(),
            [],
          );
        }
        assert.equal(
          (await search(0, "/review-cases", "x".repeat(181))).status,
          400,
        );
        assert.equal(
          await db.auditEvent.count({
            where: {
              organizationId: org.id,
              actorId: users[0].id,
              objectId: review.id,
              action: "review.title_updated",
            },
          }),
          1,
        );
        const activityPath = path + "/activity";
        const ownerActivity = await local(0, activityPath);
        assert.equal(ownerActivity.status, 200);
        assert.equal(ownerActivity.headers.get("cache-control"), "no-store");
        const events = await ownerActivity.json();
        assert.deepEqual(events.map((event) => event.action).sort(), [
          "review.case_created",
          "review.team_assignment_changed",
          "review.title_updated",
        ]);
        assert.ok(
          events.every(
            (event) =>
              Object.keys(event).sort().join(",") === "action,id,occurredAt" &&
              Number.isFinite(Date.parse(event.occurredAt)),
          ),
        );
        assert.equal((await local(1, activityPath)).status, 404);
        assert.equal((await local(2, activityPath)).status, 404);
        await db.teamMembership.deleteMany({
          where: {
            organizationId: org.id,
            teamId: team.id,
            userId: users[1].id,
          },
        });
        assert.deepEqual(await (await local(1, "/review-cases")).json(), []);
      },
    );
    const credential = "12345:synthetic-team-token";
    let connection;
    await suite.test(
      "Kanban ordering persists authorized swaps and fences competing versions",
      async (scenario) => {
        const fixtureIds = [];
        scenario.after(() =>
          db.reviewCase.deleteMany({
            where: { organizationId: organization.id, id: { in: fixtureIds } },
          }),
        );
        async function create(actor, title) {
          const response = await request(actor, "/review-cases", "POST", {
            title,
          });
          assert.equal(response.status, 201);
          const row = await response.json();
          fixtureIds.push(row.id);
          assert.equal(row.boardPosition, undefined);
          return row;
        }
        const older = await create(0, "Synthetic board order first");
        const newer = await create(0, "Synthetic board order second");
        const foreign = await create(1, "Synthetic board order restricted");
        const list = async () => {
          const response = await request(
            0,
            "/review-cases?q=Synthetic%20board%20order",
          );
          assert.equal(response.status, 200);
          return (await response.json()).map(({ id, boardPosition }) => {
            assert.equal(boardPosition, undefined);
            return id;
          });
        };
        const body = { anchorId: newer.id, version: 1, anchorVersion: 1 };
        const path = "/review-cases/" + older.id + "/position";
        assert.deepEqual(await list(), [newer.id, older.id]);
        assert.equal((await request(1, path, "PATCH", body)).status, 404);
        assert.equal(
          (await request(0, path, "PATCH", { ...body, anchorId: foreign.id }))
            .status,
          404,
        );
        const results = await Promise.all([
          request(0, path, "PATCH", body),
          request(0, path, "PATCH", body),
        ]);
        assert.deepEqual(
          results.map(({ status }) => status).sort(),
          [200, 409],
        );
        assert.deepEqual(await list(), [older.id, newer.id]);
        assert.equal(
          (
            await request(0, "/review-cases/" + newer.id + "/status", "PATCH", {
              version: 2,
              status: "TRIAGED",
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await request(0, path, "PATCH", {
              anchorId: newer.id,
              version: 2,
              anchorVersion: 3,
            })
          ).status,
          409,
        );
      },
    );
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
          visibility: "TEAM",
          teamId: team.id,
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
        const personal = await request(0, "/sources", "POST", {
          connectionId: connection.id,
          url: "https://t.me/private_registry",
        });
        assert.equal(personal.status, 201);
        const privateId = (await personal.json()).id;
        const shared = await (await request(1, "/sources")).json();
        assert.ok(!shared.some(({ id }) => id === privateId));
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
          text: "نسخهٔ دوم #كاوش و #کاوشگر",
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
        assert.equal(original.version.text, data.text);
        assert.equal(original.version.normalizedText, "کتاب 12");
        const historyPath = "/content/" + first.contentId + "/versions";
        const historyResponse = await request(1, historyPath);
        assert.equal(historyResponse.status, 200);
        const history = await historyResponse.json();
        assert.deepEqual(
          new Set(history.versions.map(({ text }) => text)),
          new Set([data.text, "نسخهٔ دوم #كاوش و #کاوشگر"]),
        );
        assert.ok(
          history.versions.every(
            ({ observationCount }) => observationCount === "1",
          ),
        );
        assert.equal(history.next, null);
        const remaining = await (
          await request(1, historyPath + "?after=" + history.versions[0].id)
        ).json();
        assert.deepEqual(remaining.versions, history.versions.slice(1));
        assert.equal(
          (await request(1, historyPath + "?after=" + randomUUID())).status,
          404,
        );
        assert.equal((await request(2, historyPath)).status, 404);
        assert.equal(
          (await request(0, historyPath, "GET", undefined, unrelated.id))
            .status,
          403,
        );
        const permitted = await (await request(1, "/content")).json();
        assert.equal(permitted.length, 2);
        assert.ok(permitted.some(({ views }) => views === "0"));
        assert.ok(permitted.some(({ views }) => views === null));
        const search = "/content?query=" + encodeURIComponent("کتاب");
        const hits = await (await request(1, search)).json();
        assert.equal(hits.length, 1);
        assert.equal(hits[0].text, "كِتاب ۱۲");
        const filtered =
          "/content?" +
          new URLSearchParams({
            source: source.id,
            provider: "TELEGRAM",
            hashtag: "#كاوش",
            observedFrom: latest.observedAt.toISOString().slice(0, 10),
            observedThrough: latest.observedAt.toISOString().slice(0, 10),
            sort: "newest",
          });
        const filteredHits = await (await request(1, filtered)).json();
        assert.deepEqual(
          filteredHits.map(({ id }) => id),
          [latest.id],
        );
        const partialTag = "/content?hashtag=" + encodeURIComponent("کاو");
        assert.deepEqual(await (await request(1, partialTag)).json(), []);
        assert.deepEqual(await (await request(2, filtered)).json(), []);
        assert.deepEqual(
          await (
            await request(1, filtered + "&publishedFrom=2000-01-01")
          ).json(),
          [],
        );
        assert.equal(
          (await request(1, filtered + "&publishedFrom=2026-02-31")).status,
          400,
        );
        const seeded = Array.from({ length: 51 }, (_, index) => ({
          organizationId: original.organizationId,
          contentId: original.contentId,
          versionId: original.versionId,
          observedAt: original.observedAt,
          observationKey: "archive-page-fixture-" + index,
        }));
        await db.contentObservation.createMany({ data: seeded });
        try {
          const pagePath = search + "&paged=true";
          const page = await (await request(1, pagePath)).json();
          assert.equal(page.entries.length, 50);
          assert.equal(typeof page.next, "string");
          const restPath = pagePath + "&after=" + page.next;
          const rest = await (await request(1, restPath)).json();
          assert.equal(
            (await request(1, restPath + "&mediaType=UNKNOWN")).status,
            400,
          );
          const counted = await (await request(1, historyPath)).json();
          assert.equal(
            counted.versions.find(({ id }) => id === original.versionId)
              .observationCount,
            "52",
          );
          assert.equal(
            (await request(1, restPath + "&sort=newest")).status,
            400,
          );
          assert.equal(rest.entries.length, 2);
          assert.equal(rest.next, null);
          assert.equal(
            new Set([...page.entries, ...rest.entries].map(({ id }) => id))
              .size,
            52,
          );
          assert.equal((await request(2, restPath)).status, 400);
          assert.equal(
            (await request(1, "/content?paged=true&after=" + page.next)).status,
            400,
          );
        } finally {
          await db.contentObservation.deleteMany({
            where: {
              organizationId: original.organizationId,
              contentId: original.contentId,
              observationKey: { startsWith: "archive-page-fixture-" },
            },
          });
        }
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
      "observed links require current grants and explicit idempotent suspended registration",
      async () => {
        const organizationId = organization.id;
        const path = "/sources/" + source.id + "/proposals";
        const anchor = await db.monitoringSource.findUniqueOrThrow({
          where: { id: source.id },
        });
        const evidence = await app.get(ObservationWriter).write({
          organizationId,
          sourceId: source.id,
          actorId: users[0].id,
          verifiedRemoteId: "-10012345",
          externalId: "proposalfixture",
          observationKey: "proposalfixture",
          observedAt: new Date(),
          text: "https://t.me/Trial_Channel https://t.me/trial_channel https://t.me/expired_channel https://t.me/login https://example.invalid/x",
        });
        try {
          const generated = await request(0, path, "POST", {});
          assert.equal(generated.status, 201);
          const rows = await generated.json();
          assert.equal(rows.length, 2);
          const row = rows.find((r) =>
            r.canonicalUrl.endsWith("/trial_channel"),
          );
          assert.equal(row.observationId, evidence.observationId);
          assert.deepEqual(
            await (await request(0, path, "POST", {})).json(),
            rows,
          );
          assert.equal((await request(1, path)).status, 403);
          assert.equal(
            (await request(0, path, "GET", undefined, unrelated.id)).status,
            403,
          );
          const decide = (action, revision, id = row.id) =>
            request(0, path + "/" + id, "PATCH", { action, revision });
          const expired = rows.find((r) => r.id !== row.id);
          await db.registrationProposal.update({
            where: { id: expired.id },
            data: { expiresAt: new Date(0) },
          });
          assert.equal((await decide("ACCEPT", 0, expired.id)).status, 409);
          assert.equal((await decide("USEFUL", 0)).status, 200);
          assert.equal((await decide("DISMISS", 0)).status, 409);
          await db.monitoringSource.update({
            where: { id: source.id },
            data: { accessState: "UNVERIFIED" },
          });
          assert.equal((await request(0, path)).status, 403);
          assert.equal((await decide("ACCEPT", 1)).status, 403);
          await db.monitoringSource.update({
            where: { id: source.id },
            data: { accessState: anchor.accessState },
          });
          await db.socialConnection.update({
            where: { id: anchor.connectionId },
            data: { credentialExpiresAt: new Date(0) },
          });
          assert.equal((await decide("ACCEPT", 1)).status, 403);
          await db.socialConnection.update({
            where: { id: anchor.connectionId },
            data: { credentialExpiresAt: null },
          });
          const result = await decide("ACCEPT", 1);
          assert.equal(result.status, 200);
          const accepted = await result.json();
          assert.equal(accepted.status, "ACCEPTED");
          assert.deepEqual(await (await decide("ACCEPT", 1)).json(), accepted);
          assert.equal(
            await db.auditEvent.count({
              where: { objectId: row.id, action: "proposal.accept" },
            }),
            1,
          );
          const registered = await db.monitoringSource.findUniqueOrThrow({
            where: { id: accepted.registeredId },
            include: { collectionSchedule: true },
          });
          assert.equal(registered.state, "SUSPENDED");
          assert.equal(registered.collectionSchedule, null);
          assert.equal(registered.visibility, "PERSONAL");
        } finally {
          await db.monitoringSource.update({
            where: { id: source.id },
            data: { accessState: anchor.accessState },
          });
          await db.socialConnection.update({
            where: { id: anchor.connectionId },
            data: { credentialExpiresAt: null },
          });
          await db.collectedContent.delete({
            where: { id: evidence.contentId },
          });
          await db.monitoringSource.deleteMany({
            where: { organizationId, identifier: "trial_channel" },
          });
        }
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
      "observation outbox dispatch and automatic matching are authorized and idempotent",
      async () => {
        const rule = await request(0, "/saved-rules", "POST", {
          name: "Automatic Persian rule",
          rule: { kind: "term", value: "کتاب" },
        });
        assert.equal(rule.status, 201);
        const identifier = (await rule.json()).id;
        const events = await db.monitoringOutbox.findMany({
          where: { organizationId: organization.id },
        });
        assert.equal(events.length, 2);
        const queued = new Set();
        const push = async (id) => {
          queued.add(id);
        };
        await dispatchObservations(db, push);
        await dispatchObservations(db, push);
        for (const event of events) {
          assert.ok(queued.has(event.id));
          await processObservation(db, event.id);
          await processObservation(db, event.id);
        }
        const matches = await (await request(0, "/matches")).json();
        assert.equal(matches.length, 1);
        assert.equal(matches[0].ruleId, identifier);
        assert.equal(matches[0].version, 1);
        const { start, end } = matches[0].spans[0];
        assert.equal(
          matches[0].observation.version.text.slice(start, end),
          "كِتاب",
        );
        assert.deepEqual(await (await request(1, "/matches")).json(), []);
      },
    );

    await suite.test(
      "authenticated Telegram channel delivery reaches matching, archive and search without duplicate receipt",
      async () => {
        const delivery = "/connections/" + connection.id + "/delivery";
        assert.equal((await request(1, delivery, "POST")).status, 403);
        const configured = await request(0, delivery, "POST");
        assert.equal(configured.status, 201);
        assert.deepEqual(await configured.json(), { configured: true });
        const post = {
          update_id: 250,
          channel_post: {
            message_id: 25,
            date: Math.floor(Date.now() / 1000) - 1,
            chat: { id: -10012345, type: "channel" },
            text: "پایش کتاب تازه",
            photo: [
              { file_id: "fixture-photo", file_unique_id: "fixture-unique" },
            ],
          },
        };
        function deliver(secret, update) {
          return fetch(base + "/webhooks/telegram/" + connection.id, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-telegram-bot-api-secret-token": secret,
            },
            body: JSON.stringify(update),
          });
        }
        assert.equal((await deliver("invalid", post)).status, 403);
        assert.deepEqual(
          await (
            await deliver(deliverySecret, {
              ...post,
              channel_post: {
                ...post.channel_post,
                chat: { id: -100888, type: "channel" },
              },
            })
          ).json(),
          { accepted: false },
        );
        for (let attempt = 0; attempt < 2; attempt++)
          assert.deepEqual(await (await deliver(deliverySecret, post)).json(), {
            accepted: true,
          });
        const receipt = await db.contentObservation.findMany({
          where: {
            organizationId: organization.id,
            observationKey: "telegram-250",
          },
        });
        assert.equal(receipt.length, 1);
        const [media] = await db.telegramMediaCollection.findMany({
          where: { observationId: receipt[0].id },
        });
        assert.ok(media);
        assert.equal(media.state, "PENDING");
        const root = await mkdtemp(join(tmpdir(), "kavosh-provider-media-"));
        const previousRoot = process.env.KAVOSH_STORAGE_ROOT;
        process.env.KAVOSH_STORAGE_ROOT = root;
        try {
          const adapter = app.get(TelegramBotAdapter);
          const provider = {
            verifySource: adapter.verifySource.bind(adapter),
            async resolveMedia(_credential, reference) {
              assert.equal(reference, "fixture-photo");
              return { file_path: "photos/fixture.jpg", file_size: 4 };
            },
          };
          await runTelegramMedia(db, provider, media.id, 0, async () =>
            Buffer.from("skip"),
          );
          const failed = await db.telegramMediaCollection.findUniqueOrThrow({
            where: { id: media.id },
          });
          assert.equal(failed.failure, "STORAGE_REJECTED");
          const bytes = Buffer.from("ffd8ff00", "hex");
          let fetched = 0;
          const download = async () => {
            fetched++;
            return bytes;
          };
          await runTelegramMedia(db, provider, media.id, 1, download);
          await runTelegramMedia(db, provider, media.id, 1, download);
          assert.equal(fetched, 1);
          const observationPath = "/observations/" + receipt[0].id;
          const files = await (
            await request(0, observationPath + "/files")
          ).json();
          assert.equal(files.length, 1);
          const images = await (
            await request(0, "/content?provider=TELEGRAM&mediaType=IMAGE")
          ).json();
          assert.ok(
            images.some(
              ({ id, content }) =>
                id === receipt[0].id && content.mediaType === "IMAGE",
            ),
          );
          const videos = await (
            await request(0, "/content?provider=TELEGRAM&mediaType=VIDEO")
          ).json();
          assert.ok(videos.every(({ id }) => id !== receipt[0].id));
          assert.equal(
            (await request(0, "/content?mediaType=image")).status,
            400,
          );
          const saved = await request(0, "/content/saved-searches", "POST", {
            name: "Synthetic image search",
            filters: { provider: "TELEGRAM", mediaType: "IMAGE" },
          });
          assert.equal(saved.status, 201);
          const savedImage = await saved.json();
          assert.deepEqual(savedImage.filters, {
            provider: "TELEGRAM",
            mediaType: "IMAGE",
          });
          assert.equal(
            (
              await request(
                0,
                "/content/saved-searches/" + savedImage.id,
                "DELETE",
              )
            ).status,
            200,
          );
          const path = observationPath + "/files/" + files[0].id;
          assert.equal(
            (
              await request(
                0,
                path + "/grants/preview",
                "POST",
                undefined,
                unrelated.id,
              )
            ).status,
            404,
          );
          const reply = await request(0, path + "/grants/preview", "POST");
          assert.equal(reply.status, 201);
          const { secret } = await reply.json();
          const redeem = (grant = secret) =>
            fetch(
              base +
                "/organizations/" +
                organization.id +
                path +
                "/content/preview",
              {
                method: "POST",
                headers: {
                  origin: process.env.PUBLIC_ORIGIN,
                  cookie: users[0].cookie,
                  "x-file-grant": grant,
                },
              },
            );
          const content = await redeem();
          assert.equal(content.status, 200);
          assert.deepEqual(Buffer.from(await content.arrayBuffer()), bytes);
          assert.equal((await redeem()).status, 404);
          const renewable = await request(0, path + "/grants/preview", "POST");
          const secondGrant = (await renewable.json()).secret;
          const interrupted = await db.telegramMediaCollection.create({
            data: {
              organizationId: media.organizationId,
              observationId: media.observationId,
              actorId: media.actorId,
              webhookSecretDigest: media.webhookSecretDigest,
              mime: media.mime,
              reference: media.reference,
              providerUniqueId: "fixture-revoked",
            },
          });
          try {
            await runTelegramMedia(
              db,
              provider,
              interrupted.id,
              0,
              async () => {
                await db.monitoringSource.update({
                  where: { id: source.id },
                  data: { accessState: "ACCESS_DENIED" },
                });
                return bytes;
              },
            );
            const revoked = await db.telegramMediaCollection.findUniqueOrThrow({
              where: { id: interrupted.id },
            });
            assert.equal(revoked.failure, "ACCESS_CHANGED");
            assert.equal(revoked.fileId, null);
            assert.equal((await redeem(secondGrant)).status, 404);
            assert.equal(
              (await request(0, observationPath + "/media-status")).status,
              404,
            );
          } finally {
            await db.monitoringSource.update({
              where: { id: source.id },
              data: { accessState: "AUTHORIZED" },
            });
          }
        } finally {
          if (previousRoot === undefined)
            delete process.env.KAVOSH_STORAGE_ROOT;
          else process.env.KAVOSH_STORAGE_ROOT = previousRoot;
          await db.telegramMediaCollection.deleteMany({
            where: { observationId: receipt[0].id },
          });
          const protectedFiles = await db.protectedFile.findMany({
            where: { observationId: receipt[0].id, caseId: null },
          });
          for (const file of protectedFiles) {
            await db.protectedFile.delete({ where: { id: file.id } });
            await unlink(join(root, organization.id, file.storageKey));
          }
          if (protectedFiles.length) await rmdir(join(root, organization.id));
          await rmdir(root);
        }
        const event = await db.monitoringOutbox.findUniqueOrThrow({
          where: {
            organizationId_observationId: {
              organizationId: organization.id,
              observationId: receipt[0].id,
            },
          },
        });
        const queuedRows = await (await request(0, "/monitoring-jobs")).json();
        assert.ok(
          queuedRows.some(
            (row) => row.id === event.id && row.status === "PENDING",
          ),
        );
        await processObservation(db, event.id);
        const jobRows = await (await request(0, "/monitoring-jobs")).json();
        assert.ok(
          jobRows.some(
            (row) => row.id === event.id && row.status === "COMPLETED",
          ),
        );
        assert.deepEqual(
          await (await request(1, "/monitoring-jobs")).json(),
          [],
        );
        const results = await (await request(0, "/matches")).json();
        assert.ok(results.some((item) => item.observationId === receipt[0].id));
        const search = await (
          await request(0, "/content?query=" + encodeURIComponent("تازه"))
        ).json();
        assert.equal(search[0].id, receipt[0].id);
        const detail = await request(1, "/sources/" + source.id);
        assert.equal(detail.status, 200);
        assert.ok(
          (await detail.json()).history.some(({ id }) => id === receipt[0].id),
        );
        assert.equal((await request(2, "/sources/" + source.id)).status, 403);
        assert.deepEqual(
          await (
            await request(2, "/content?query=" + encodeURIComponent("تازه"))
          ).json(),
          [],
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
      "manual collection is durable and duplicate processing does not call the provider twice",
      async () => {
        const path = "/sources/" + source.id + "/collection";
        const key = randomUUID();
        assert.equal(
          (
            await request(1, path + "/runs", "POST", {
              key,
              operation: "METADATA",
            })
          ).status,
          403,
        );
        const accepted = await request(0, path + "/runs", "POST", {
          key,
          operation: "METADATA",
        });
        assert.equal(accepted.status, 201);
        const run = await accepted.json();
        assert.equal(run.status, "QUEUED");
        assert.equal(
          (
            await (
              await request(0, path + "/runs", "POST", {
                key,
                operation: "METADATA",
              })
            ).json()
          ).id,
          run.id,
        );
        assert.equal(
          (
            await request(0, path + "/runs", "POST", {
              key,
              operation: "HISTORY",
            })
          ).status,
          409,
        );
        const jobs = new Map();
        await dispatchCollection(db, async (id, generation) =>
          jobs.set(id, generation),
        );
        assert.equal(jobs.get(run.id), 0);
        let calls = 0;
        const provider = {
          refreshMetadata: async () => {
            calls++;
            return {
              remoteId: "-10012345",
              title: "Synthetic metadata",
              description: null,
              memberCount: 0,
            };
          },
        };
        await Promise.all([
          runCollection(db, provider, run.id, 0),
          runCollection(db, provider, run.id, 0),
        ]);
        assert.equal(calls, 1);
        const ownJobs = await (await request(0, "/monitoring-jobs")).json();
        assert.ok(
          ownJobs.some(
            (job) =>
              job.id === run.id &&
              job.kind === "COLLECT_METADATA" &&
              job.status === "COMPLETED",
          ),
        );
        const otherJobs = await (await request(1, "/monitoring-jobs")).json();
        assert.ok(otherJobs.every((job) => job.id !== run.id));
        const byOwner = async (viewer, owner) =>
          (
            await request(
              viewer,
              "/monitoring-jobs?kind=COLLECT_METADATA&q=" +
                run.id +
                "&owner=" +
                owner,
            )
          ).json();
        assert.deepEqual(
          (await byOwner(0, "mine")).items.map(({ id }) => id),
          [run.id],
        );
        assert.deepEqual((await byOwner(0, "others")).items, []);
        await db.collectionRun.update({
          where: { id: run.id },
          data: { actorId: users[1].id },
        });
        try {
          assert.deepEqual((await byOwner(0, "mine")).items, []);
          const visible = (await byOwner(0, "others")).items;
          assert.deepEqual(
            visible.map(({ id }) => id),
            [run.id],
          );
          assert.equal(visible[0].actorId, undefined);
          assert.deepEqual((await byOwner(1, "mine")).items, []);
        } finally {
          await db.collectionRun.update({
            where: { id: run.id },
            data: { actorId: users[0].id },
          });
        }
        const listing = await (await request(0, path)).json();
        assert.ok(
          listing.runs.some(
            (row) =>
              row.id === run.id &&
              row.status === "COMPLETED" &&
              row.metadata.title === "Synthetic metadata" &&
              row.metadata.memberCount === 0,
          ),
        );
        const profilePath = "/sources/" + source.id + "/profile";
        const profileResponse = await request(0, profilePath);
        assert.equal(profileResponse.status, 200);
        const profile = await profileResponse.json();
        const tiedDate = new Date(Date.now() - 3 * 86_400_000);
        const generated = await db.collectionRun.createManyAndReturn({
          data: Array.from({ length: 31 }, (_, index) => ({
            organizationId: organization.id,
            sourceId: source.id,
            actorId: users[0].id,
            key: "profile-history-fixture-" + index,
            trigger: "MANUAL",
            status: "COMPLETED",
            availableAt: tiedDate,
            finishedAt: tiedDate,
            metadata: { title: "Synthetic profile", memberCount: 0 },
          })),
          select: { id: true },
        });
        try {
          const seededIds = new Set(generated.map(({ id }) => id));
          const initial = await (await request(0, profilePath)).json();
          assert.equal(initial.metadataHistory.length, 30);
          assert.equal(typeof initial.metadataNext, "string");
          const historyPath =
            profilePath + "/metadata?after=" + initial.metadataNext;
          const response = await request(0, historyPath);
          assert.equal(response.status, 200);
          const older = await response.json();
          assert.equal(older.next, null);
          const rows = [...initial.metadataHistory, ...older.items].filter(
            ({ id }) => seededIds.has(id),
          );
          assert.equal(rows.length, 31);
          assert.equal(new Set(rows.map(({ id }) => id)).size, 31);
          assert.ok(rows.every(({ memberCount }) => memberCount === 0));
          assert.equal(
            (await request(0, historyPath, "GET", undefined, unrelated.id))
              .status,
            403,
          );
          assert.equal(
            (await request(0, profilePath + "/metadata?after=" + randomUUID()))
              .status,
            404,
          );
        } finally {
          await db.collectionRun.deleteMany({
            where: { id: { in: generated.map(({ id }) => id) } },
          });
        }
        const capabilities = Object.fromEntries(
          profile.capabilities.map(({ feature, state }) => [feature, state]),
        );
        assert.equal(Object.keys(capabilities).length, 15);
        assert.equal(capabilities.historicalContent, "UNSUPPORTED");
        assert.equal(capabilities.memberCounts, "PERMISSION_REQUIRED");
        assert.equal(capabilities.screenshots, "UNSUPPORTED");
        assert.deepEqual(profile.metadataHistory[0], {
          id: run.id,
          observedAt: listing.runs.find((row) => row.id === run.id).finishedAt,
          title: "Synthetic metadata",
          description: null,
          memberCount: 0,
        });
        const revokedRun = await (
          await request(0, path + "/runs", "POST", {
            key: randomUUID(),
            operation: "METADATA",
          })
        ).json();
        await runCollection(
          db,
          {
            refreshMetadata: async () => {
              await db.monitoringSource.update({
                where: { id: source.id },
                data: {
                  accessState: "ACCESS_DENIED",
                  accessCheckedAt: new Date(),
                },
              });
              return {
                remoteId: "-10012345",
                title: "Synthetic revoked snapshot",
                description: null,
                memberCount: 7,
              };
            },
          },
          revokedRun.id,
          0,
        );
        const revoked = await db.collectionRun.findUniqueOrThrow({
          where: { id: revokedRun.id },
        });
        assert.equal(revoked.failureCode, "ACCESS_REVOKED");
        assert.equal(revoked.metadata, null);
        assert.equal((await request(0, profilePath)).status, 403);
        assert.equal(
          (
            await db.monitoringSource.findUniqueOrThrow({
              where: { id: source.id },
            })
          ).accessState,
          "ACCESS_DENIED",
        );
        await db.monitoringSource.update({
          where: { id: source.id },
          data: { accessState: "AUTHORIZED" },
        });
        const directory = await mkdtemp(
          join(tmpdir(), "kavosh-profile-images-"),
        );
        const previousRoot = process.env.KAVOSH_STORAGE_ROOT;
        process.env.KAVOSH_STORAGE_ROOT = directory;
        const imagesPath = profilePath + "/images";
        const capture = async (version) => {
          const created = await request(0, path + "/runs", "POST", {
            key: randomUUID(),
            operation: "METADATA",
          });
          assert.equal(created.status, 201);
          const { id } = await created.json();
          await runCollection(
            db,
            {
              async refreshMetadata() {
                return {
                  remoteId: "-10012345",
                  title: "Synthetic profile",
                  description: null,
                  profilePhoto:
                    version === null
                      ? null
                      : {
                          big_file_id: "fixture-photo-" + version,
                          big_file_unique_id: "fixture-unique-" + version,
                        },
                };
              },
            },
            id,
            0,
          );
          const saved = await db.collectionRun.findUniqueOrThrow({
            where: { id },
          });
          assert.equal(saved.status, "COMPLETED");
          return saved.metadata.profileMediaId;
        };
        try {
          const firstImage = await capture("first");
          const latestImage = await capture("second");
          assert.notEqual(firstImage, latestImage);
          assert.equal(await capture("second"), latestImage);
          assert.equal(
            await db.telegramMediaCollection.count({
              where: { sourceId: source.id },
            }),
            2,
          );
          const adapter = app.get(TelegramBotAdapter);
          for (const [image, bytes] of [
            [firstImage, "ffd8ff00"],
            [latestImage, "ffd8ff01"],
          ]) {
            await runTelegramMedia(
              db,
              {
                verifySource: adapter.verifySource.bind(adapter),
                async resolveMedia() {
                  return { file_path: "photos/profile.jpg", file_size: 4 };
                },
              },
              image,
              0,
              async () => Buffer.from(bytes, "hex"),
            );
          }
          const historyReply = await request(0, imagesPath);
          assert.equal(historyReply.status, 200);
          const history = await historyReply.json();
          assert.equal(history.items.length, 2);
          assert.notEqual(history.items[0].checksum, history.items[1].checksum);
          assert.ok(history.items.every((item) => item.observedAt));
          assert.equal(
            (await (await request(0, profilePath)).json()).currentImage.file.id,
            history.items[0].id,
          );
          assert.equal(
            (
              await (
                await request(0, imagesPath + "?after=" + history.items[0].id)
              ).json()
            ).items[0].id,
            history.items[1].id,
          );
          assert.equal(await capture(null), null);
          assert.equal(
            (await (await request(0, profilePath)).json()).currentImage,
            null,
          );
          assert.equal(
            (await (await request(0, imagesPath)).json()).items.length,
            2,
          );
          const grantPath =
            profilePath + "/files/" + history.items[0].id + "/grants/preview";
          assert.equal((await request(0, grantPath, "POST")).status, 201);
          assert.equal(
            (await request(0, grantPath, "POST", undefined, unrelated.id))
              .status,
            404,
          );
          await db.monitoringSource.update({
            where: { id: source.id },
            data: { accessState: "ACCESS_DENIED" },
          });
          assert.equal((await request(0, imagesPath)).status, 403);
          assert.equal((await request(0, grantPath, "POST")).status, 404);
        } finally {
          await db.monitoringSource.update({
            where: { id: source.id },
            data: { accessState: "AUTHORIZED" },
          });
          if (previousRoot === undefined)
            delete process.env.KAVOSH_STORAGE_ROOT;
          else process.env.KAVOSH_STORAGE_ROOT = previousRoot;
          await db.telegramMediaCollection.deleteMany({
            where: { sourceId: source.id },
          });
          const files = await db.protectedFile.findMany({
            where: { sourceId: source.id },
          });
          for (const file of files) {
            await db.protectedFile.delete({ where: { id: file.id } });
            await unlink(join(directory, organization.id, file.storageKey));
          }
          if (files.length) await rmdir(join(directory, organization.id));
          await rmdir(directory);
        }
      },
    );

    await suite.test(
      "scheduler coalesces missed slots, backs off rate limits and denies a revoked actor",
      async () => {
        const path = "/sources/" + source.id + "/collection";
        const configured = await request(0, path + "/schedule", "PUT", {
          intervalMinutes: 5,
          enabled: true,
        });
        assert.equal(configured.status, 200);
        const scheduledTime = new Date(Date.now() + 360000);
        await scheduleDue(db, scheduledTime);
        await scheduleDue(db, scheduledTime);
        const runs = await db.collectionRun.findMany({
          where: { sourceId: source.id, trigger: "SCHEDULED" },
        });
        assert.equal(runs.length, 1);
        const run = runs[0];
        await db.collectionRun.update({
          where: { id: run.id },
          data: { availableAt: new Date(Date.now() - 1000) },
        });
        await runCollection(
          db,
          {
            refreshMetadata: async () => {
              throw new HttpException("Fixture rate limit", 429);
            },
          },
          run.id,
          0,
        );
        const retry = await db.collectionRun.findUniqueOrThrow({
          where: { id: run.id },
        });
        assert.equal(retry.status, "QUEUED");
        assert.equal(retry.failureCode, "PROVIDER_RATE_LIMIT");
        assert.ok(retry.availableAt > new Date());
        await db.collectionRun.update({
          where: { id: run.id },
          data: { status: "RUNNING", leaseUntil: new Date(Date.now() - 1000) },
        });
        await db.user.update({
          where: { id: users[0].id },
          data: { disabledAt: new Date() },
        });
        try {
          await runCollection(
            db,
            {
              refreshMetadata: async () =>
                assert.fail("revoked actor reached provider"),
            },
            run.id,
            1,
          );
          assert.equal(
            (
              await db.collectionRun.findUniqueOrThrow({
                where: { id: run.id },
              })
            ).failureCode,
            "ACCESS_REVOKED",
          );
        } finally {
          await db.user.update({
            where: { id: users[0].id },
            data: { disabledAt: null },
          });
        }
        const retryPath = path + "/runs/" + run.id + "/retry";
        assert.equal((await request(1, retryPath, "POST")).status, 403);
        const accepted = await request(0, retryPath, "POST");
        assert.equal(accepted.status, 201);
        const replacement = await accepted.json();
        assert.notEqual(replacement.id, run.id);
        assert.equal(
          (await (await request(0, retryPath, "POST")).json()).id,
          replacement.id,
        );
        assert.equal(
          await db.auditEvent.count({
            where: { action: "collection.retried", objectId: run.id },
          }),
          1,
        );
        assert.equal(
          (
            await request(
              0,
              path + "/runs/" + replacement.id + "/cancel",
              "POST",
            )
          ).status,
          201,
        );
        assert.equal(
          (
            await request(0, path + "/schedule", "PUT", {
              intervalMinutes: 5,
              enabled: false,
            })
          ).status,
          200,
        );
      },
    );

    await suite.test(
      "source sharing changes revoke details, matching and search while the connection stays shared",
      async (scopeTest) => {
        const added = await request(1, "/saved-rules", "POST", {
          name: "Source visibility fixture",
          rule: { kind: "term", value: "کتاب" },
        });
        assert.equal(added.status, 201);
        const observation = await app.get(ObservationWriter).write({
          organizationId: organization.id,
          sourceId: source.id,
          actorId: users[0].id,
          verifiedRemoteId: "-10012345",
          externalId: "27",
          observationKey: "scope-fixture",
          observedAt: new Date(),
          text: "کتاب",
        });
        const event = await db.monitoringOutbox.findUniqueOrThrow({
          where: {
            organizationId_observationId: {
              organizationId: organization.id,
              observationId: observation.observationId,
            },
          },
        });
        await processObservation(db, event.id);
        assert.equal((await (await request(1, "/matches")).json()).length, 1);
        const analysisPath =
          "/intelligence/observations/" + observation.observationId;
        const analysis = await request(1, analysisPath);
        assert.equal(analysis.status, 200);
        const analyzed = await analysis.json();
        const externalPath = analysisPath + "/run?mode=CLAUDE";
        const model = "claude-haiku-4-5-20251001";
        assert.equal((await request(0, externalPath, "POST")).status, 403);
        const admin = await db.role.findFirstOrThrow({
          where: {
            organizationId: organization.id,
            name: "AI fixture administrator",
          },
        });
        const membershipKey = {
          organizationId_userId: {
            organizationId: organization.id,
            userId: users[0].id,
          },
        };
        const beforeRole = await db.membership.findUniqueOrThrow({
          where: membershipKey,
        });
        const priorFlag = process.env.KAVOSH_ALLOW_EXTERNAL_ANALYSIS;
        process.env.KAVOSH_ALLOW_EXTERNAL_ANALYSIS = "1";
        await db.membership.update({
          where: membershipKey,
          data: { roleId: admin.id },
        });
        try {
          await db.aiProviderSettings.update({
            where: { organizationId: organization.id },
            data: { enabled: true, model },
          });
          await db.aiBudgetPolicy.update({
            where: { organizationId: organization.id },
            data: { dailyTokens: 500000n, monthlyTokens: 500000n },
          });
          assert.equal((await request(1, externalPath, "POST")).status, 403);
          const queuedClaude = await request(0, externalPath, "POST");
          assert.equal(queuedClaude.status, 201);
          const claude = await queuedClaude.json();
          assert.match(claude.promptVersion, /^[0-9a-f]{64}$/u);
          const listed = (
            await (await request(0, "/monitoring-jobs")).json()
          ).find(({ id }) => id === claude.id);
          assert.equal(listed.kind, "ANALYZE_OBSERVATION");
          assert.equal(listed.status, "QUEUED");
          assert.equal(listed.observationId, observation.observationId);
          assert.equal("result" in listed, false);
          assert.equal("model" in listed, false);
          assert.equal(
            (await (await request(1, "/monitoring-jobs")).json()).some(
              ({ id }) => id === claude.id,
            ),
            false,
          );
          let calls = 0;
          const adapter = new ClaudeIntelligenceProvider(async (url, init) => {
            calls++;
            assert.equal(url, "https://api.anthropic.com/v1/messages");
            assert.equal(JSON.parse(init.body).model, model);
            return Response.json({
              model,
              stop_reason: "end_turn",
              content: [
                {
                  type: "text",
                  text: JSON.stringify({ summary: "Fixture summary" }),
                },
              ],
              usage: { input_tokens: 80, output_tokens: 12 },
            });
          });
          await Promise.all([
            runAnalysis(db, claude.id, 0, adapter),
            runAnalysis(db, claude.id, 0, adapter),
          ]);
          assert.equal(calls, 1);
          const complete = await (await request(0, externalPath)).json();
          assert.equal(complete.status, "SUCCEEDED");
          assert.equal(complete.result.method, "AI_GENERATED");
          assert.equal(complete.result.summary, "Fixture summary");
          const usage = await db.aiUsageReservation.findUniqueOrThrow({
            where: {
              organizationId_executionKey: {
                organizationId: organization.id,
                executionKey: claude.id,
              },
            },
          });
          assert.equal(usage.state, "SETTLED");
          assert.equal(usage.inputTokens, 80n);
          assert.equal(usage.outputTokens, 12n);
          assert.equal(
            (
              await request(0, "/intelligence/automatic", "PUT", {
                enabled: true,
                matchedOnly: false,
                claudeSourceId: source.id,
              })
            ).status,
            403,
          );
          const correctionPath = analysisPath + "/run/corrections";
          const edit = {
            summary: "Human summary",
            reason: "Corrected the context",
          };
          assert.equal(
            (await request(1, correctionPath, "POST", edit)).status,
            404,
          );
          const correction = await request(0, correctionPath, "POST", edit);
          assert.equal(correction.status, 201);
          const refreshed = await (await request(0, externalPath)).json();
          assert.equal(refreshed.result.summary, "Fixture summary");
          assert.equal(refreshed.corrections[0].summary, edit.summary);
        } finally {
          if (priorFlag === undefined)
            delete process.env.KAVOSH_ALLOW_EXTERNAL_ANALYSIS;
          else process.env.KAVOSH_ALLOW_EXTERNAL_ANALYSIS = priorFlag;
          await db.membership.update({
            where: membershipKey,
            data: { roleId: beforeRole.roleId },
          });
        }
        const runPath = analysisPath + "/run";
        const queued = await request(1, runPath, "POST");
        assert.equal(queued.status, 201);
        const run = await queued.json();
        assert.equal(run.status, "QUEUED");
        assert.equal(
          (await (await request(1, runPath, "POST")).json()).id,
          run.id,
        );
        const dispatched = new Map();
        await dispatchAnalysis(db, async (id, generation) =>
          dispatched.set(id, generation),
        );
        assert.equal(dispatched.get(run.id), 0);
        await Promise.all([
          runAnalysis(db, run.id, 0),
          runAnalysis(db, run.id, 0),
        ]);
        const success = await (await request(1, runPath)).json();
        assert.equal(success.status, "SUCCEEDED");
        assert.equal(success.attempts, 1);
        assert.equal(success.result.method, "DETERMINISTIC");
        assert.equal((await request(0, runPath)).status, 404);
        const cancel = await (await request(0, runPath, "POST")).json();
        assert.equal(
          (await request(0, runPath + "/cancel", "POST")).status,
          201,
        );
        await runAnalysis(db, cancel.id, 0);
        assert.equal(
          (await (await request(0, runPath)).json()).status,
          "CANCELLED",
        );
        const snapshotPath = analysisPath + "/snapshot";
        assert.equal((await request(1, snapshotPath)).status, 404);
        const firstSave = await request(1, snapshotPath, "POST");
        assert.equal(firstSave.status, 201);
        const snapshot = await firstSave.json();
        assert.equal(snapshot.result.method, "DETERMINISTIC");
        assert.deepEqual(
          (await (await request(1, snapshotPath, "POST")).json()).id,
          snapshot.id,
        );
        assert.equal(
          (await (await request(1, snapshotPath)).json()).id,
          snapshot.id,
        );
        assert.equal((await request(0, snapshotPath)).status, 404);
        assert.equal(
          await db.auditEvent.count({
            where: {
              objectId: snapshot.id,
              action: "analysis.snapshot_created",
            },
          }),
          1,
        );
        assert.equal(analyzed.method, "DETERMINISTIC");
        assert.deepEqual(analyzed.keywords, [["کتاب", 1]]);
        assert.equal(analyzed.matches.length, 1);
        assert.equal(
          (await request(1, analysisPath, "GET", undefined, unrelated.id))
            .status,
          404,
        );
        const cases = "/review-cases";
        const input = {
          title: "Synthetic linked review",
          observationId: observation.observationId,
        };
        const manual = await request(1, cases, "POST", {
          title: "Synthetic manual review",
        });
        assert.equal(manual.status, 201);
        const created = await request(1, cases, "POST", input);
        assert.equal(created.status, 201);
        const review = await created.json();
        assert.equal(review.status, "NEW");
        const tasksPath = cases + "/" + review.id + "/tasks";
        assert.equal((await request(0, tasksPath)).status, 404);
        assert.equal(
          (
            await request(1, tasksPath, "POST", {
              title: "Check source",
              dueAt: "2026-02-31",
            })
          ).status,
          400,
        );
        const taskRequest = await request(1, tasksPath, "POST", {
          title: "Check source",
          dueAt: "2026-12-10",
        });
        assert.equal(taskRequest.status, 201);
        const task = await taskRequest.json();
        const completedPath = tasksPath + "/" + task.id + "/complete";
        const completed = await request(1, completedPath, "PATCH");
        assert.equal(completed.status, 200);
        const firstCompletion = (await completed.json()).completedAt;
        assert.ok(firstCompletion);
        assert.equal(
          (await (await request(1, completedPath, "PATCH")).json()).completedAt,
          firstCompletion,
        );
        assert.equal(
          await db.auditEvent.count({
            where: { objectId: task.id, action: "review.task_completed" },
          }),
          1,
        );
        assert.deepEqual(await (await request(1, cases + "/summary")).json(), {
          byStatus: { NEW: 2 },
          total: 2,
        });
        assert.equal(
          (await request(1, cases + "/summary", "GET", undefined, unrelated.id))
            .status,
          403,
        );
        assert.equal((await request(1, cases, "POST", input)).status, 409);
        assert.equal((await request(2, cases, "POST", input)).status, 404);
        assert.equal(
          (await request(1, cases, "GET", undefined, unrelated.id)).status,
          403,
        );
        const statusPath = cases + "/" + review.id + "/status";
        assert.equal(
          (
            await request(1, statusPath, "PATCH", {
              status: "CLOSED",
              version: 1,
            })
          ).status,
          409,
        );
        const move = await Promise.all(
          [0, 1].map(() =>
            request(1, statusPath, "PATCH", { status: "TRIAGED", version: 1 }),
          ),
        );
        assert.deepEqual(move.map(({ status }) => status).sort(), [200, 409]);
        assert.equal(
          (await (await request(1, cases)).json()).find(
            ({ id }) => id === review.id,
          ).status,
          "TRIAGED",
        );
        assert.equal(
          await db.auditEvent.count({
            where: { objectId: review.id, action: "review.status_triaged" },
          }),
          1,
        );
        const assignmentPath = cases + "/" + review.id + "/assignee";
        const candidates = await (
          await request(1, cases + "/" + review.id + "/assignees")
        ).json();
        assert.ok(candidates.some(({ id }) => id === users[0].id));
        assert.ok(!candidates.some(({ id }) => id === users[2].id));
        assert.equal(
          (
            await request(1, assignmentPath, "PATCH", {
              assigneeId: users[2].id,
              version: 2,
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await request(1, assignmentPath, "PATCH", {
              assigneeId: randomUUID(),
              version: 2,
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await request(1, assignmentPath, "PATCH", {
              assigneeId: users[0].id,
              version: 2,
            })
          ).status,
          200,
        );
        assert.equal(
          (
            await request(1, assignmentPath, "PATCH", {
              assigneeId: null,
              version: 2,
            })
          ).status,
          409,
        );
        const assigned = (await (await request(0, cases)).json()).find(
          ({ id }) => id === review.id,
        );
        assert.equal(assigned.canManage, false);
        assert.equal(
          (
            await request(0, statusPath, "PATCH", {
              status: "IN_REVIEW",
              version: 3,
            })
          ).status,
          404,
        );
        assert.equal(
          await db.auditEvent.count({
            where: {
              objectId: review.id,
              action: "review.case_assignment_changed",
            },
          }),
          1,
        );
        const rankingPath = "/intelligence/rankings?source=" + source.id;
        await scopeTest.test(
          "related sources expose only authorized rule evidence",
          async () => {
            const anchor = await db.monitoringSource.findUniqueOrThrow({
              where: { id: source.id },
            });
            const candidate = await db.monitoringSource.create({
              data: {
                organizationId: anchor.organizationId,
                ownerId: anchor.ownerId,
                connectionId: anchor.connectionId,
                provider: anchor.provider,
                identifier: "related_fixture",
                canonicalUrl: "https://t.me/related_fixture",
                accessState: "AUTHORIZED",
                visibility: anchor.visibility,
                teamId: anchor.teamId,
              },
            });
            try {
              const record = await db.collectedContent.create({
                data: {
                  organizationId: anchor.organizationId,
                  sourceId: candidate.id,
                  externalId: "related-post",
                  firstObservedAt: new Date(),
                },
              });
              const version = await db.contentVersion.create({
                data: {
                  organizationId: anchor.organizationId,
                  contentId: record.id,
                  digest: "related-fixture",
                  text: "Synthetic evidence #monitoring",
                  normalizedText: "synthetic evidence #monitoring",
                },
              });
              const evidence = await db.contentObservation.create({
                data: {
                  organizationId: anchor.organizationId,
                  contentId: record.id,
                  versionId: version.id,
                  observationKey: "related-fixture",
                  observedAt: new Date(),
                },
              });
              const matched = await db.observationMatch.findFirstOrThrow({
                where: {
                  observationId: observation.observationId,
                  ruleVersion: { rule: { ownerId: users[1].id } },
                },
                include: { ruleVersion: { include: { rule: true } } },
              });
              await db.observationMatch.create({
                data: {
                  organizationId: anchor.organizationId,
                  observationId: evidence.id,
                  ruleId: matched.ruleId,
                  version: matched.version,
                  spans: [],
                },
              });
              const path = "/sources/" + source.id + "/recommendations";
              const list = await request(1, path);
              assert.equal(list.status, 200);
              assert.deepEqual((await list.json()).suggestions, [
                {
                  source: {
                    id: candidate.id,
                    identifier: candidate.identifier,
                  },
                  sharedRuleCount: 1,
                  feedback: null,
                  evidence: [
                    {
                      observationId: evidence.id,
                      rule: matched.ruleVersion.rule.name,
                    },
                  ],
                },
              ]);
              assert.equal(
                (await request(1, path, "GET", undefined, unrelated.id)).status,
                403,
              );
              const feedbackPath = path + "/" + candidate.id + "/feedback";
              const dismissed = await request(1, feedbackPath, "PUT", {
                decision: "DISMISSED",
              });
              assert.equal(dismissed.status, 200);
              assert.deepEqual(await dismissed.json(), {
                decision: "DISMISSED",
              });
              assert.equal(
                (await (await request(1, path)).json()).suggestions[0].feedback,
                "DISMISSED",
              );
              assert.equal(
                (
                  await request(0, feedbackPath, "PUT", {
                    decision: "ACCEPTED",
                  })
                ).status,
                404,
              );
              const accepted = await request(1, feedbackPath, "PUT", {
                decision: "ACCEPTED",
              });
              assert.deepEqual(await accepted.json(), { decision: "ACCEPTED" });
              const cleared = await request(1, feedbackPath, "PUT", {
                decision: "CLEAR",
              });
              assert.deepEqual(await cleared.json(), { decision: null });
              const post = await db.collectedContent.create({
                data: {
                  organizationId: anchor.organizationId,
                  sourceId: candidate.id,
                  externalId: "related-second-post",
                  firstObservedAt: new Date(),
                },
              });
              const postVersion = await db.contentVersion.create({
                data: {
                  organizationId: anchor.organizationId,
                  contentId: post.id,
                  digest: "related-fixture-second",
                  text: "Evidence evidence #monitoring",
                  normalizedText: "evidence evidence #monitoring",
                },
              });
              const second = await db.contentObservation.create({
                data: {
                  organizationId: anchor.organizationId,
                  contentId: post.id,
                  versionId: postVersion.id,
                  observationKey: "related-fixture-second",
                  observedAt: new Date(),
                },
              });
              await db.observationMatch.create({
                data: {
                  organizationId: anchor.organizationId,
                  observationId: second.id,
                  ruleId: matched.ruleId,
                  version: matched.version,
                  spans: [],
                },
              });
              const termsPath =
                "/sources/" + candidate.id + "/recommendations/terms";
              const termsResponse = await request(1, termsPath);
              assert.equal(termsResponse.status, 200);
              const { suggestions: terms } = await termsResponse.json();
              assert.deepEqual(
                terms
                  .map(({ kind, value, distinctPosts }) => ({
                    kind,
                    value,
                    distinctPosts,
                  }))
                  .sort((a, b) => a.kind.localeCompare(b.kind)),
                [
                  { kind: "HASHTAG", value: "#monitoring", distinctPosts: 2 },
                  { kind: "KEYWORD", value: "evidence", distinctPosts: 2 },
                ],
              );
              for (const term of terms) {
                assert.equal(term.explanation, "RECURRING_IN_MATCHED_POSTS");
                assert.deepEqual(
                  new Set(term.evidenceObservationIds),
                  new Set([evidence.id, second.id]),
                );
              }
              const historyPath = termsPath + "/history";
              const generated = await request(1, termsPath, "POST", {});
              assert.equal(generated.status, 201);
              const { suggestions: savedTerms } = await generated.json();
              assert.equal(savedTerms.length, 2);
              const repeated = await request(1, termsPath, "POST", {});
              assert.deepEqual((await repeated.json()).suggestions, savedTerms);
              const saved = savedTerms[0];
              assert.equal(saved.analysisVersion, "recurring-terms-v1");
              const termPath = termsPath + "/" + saved.id;
              const update = (decision, revision, actor = 1) =>
                request(actor, termPath + "/feedback", "PUT", {
                  decision,
                  revision,
                });
              assert.equal((await update("USEFUL", 0, 0)).status, 404);
              assert.equal((await update("USEFUL", 0)).status, 200);
              assert.equal((await update("USEFUL", 0)).status, 200);
              assert.equal((await update("DISMISSED", 0)).status, 409);
              assert.equal((await update("DISMISSED", 1)).status, 200);
              const events = await request(1, termPath + "/events");
              assert.deepEqual(
                (await events.json()).events.map(({ revision, decision }) => [
                  revision,
                  decision,
                ]),
                [
                  [2, "DISMISSED"],
                  [1, "USEFUL"],
                ],
              );
              const history = await request(1, historyPath);
              assert.equal(
                (await history.json()).suggestions.find(
                  ({ id }) => id === saved.id,
                ).decision,
                "DISMISSED",
              );
              const targetTopic = await db.matchingTopic.create({
                data: {
                  organizationId: anchor.organizationId,
                  name: "Synthetic term acceptance target topic",
                  ownerId: users[1].id,
                  visibility: "PERSONAL",
                },
              });
              const targetResponse = await request(1, "/saved-rules", "POST", {
                name: "Synthetic recommendation target",
                rule: { kind: "term", value: "existing" },
                topicId: targetTopic.id,
              });
              assert.equal(targetResponse.status, 201);
              const target = await targetResponse.json();
              const targets = await request(1, termsPath + "/rules");
              assert.equal(
                (await targets.json()).some(({ id }) => id === target.id),
                true,
              );
              const secondTerm = savedTerms[1];
              const accept = (term, ruleVersion, revision, actor = 1) =>
                request(actor, termsPath + "/" + term.id + "/accept", "POST", {
                  ruleId: target.id,
                  ruleVersion,
                  revision,
                });
              assert.equal((await accept(secondTerm, 1, 0, 0)).status, 404);
              assert.equal((await accept(secondTerm, 2, 0)).status, 409);
              assert.equal((await accept(saved, 1, 2)).status, 409);
              const attempts = await Promise.all([
                accept(secondTerm, 1, 0),
                accept(secondTerm, 1, 0),
              ]);
              assert.ok(
                attempts.every(({ status }) => [201, 409].includes(status)),
              );
              const acceptedTerm = attempts.find(
                ({ status }) => status === 201,
              );
              assert.ok(acceptedTerm);
              const applied = await acceptedTerm.json();
              assert.equal(applied.ruleVersion, 2);
              assert.deepEqual(
                await (await accept(secondTerm, 1, 0)).json(),
                applied,
              );
              assert.equal((await update("CLEAR", 2)).status, 200);
              const acceptedPrevious = await accept(saved, 2, 3);
              assert.equal(acceptedPrevious.status, 201);
              assert.equal((await acceptedPrevious.json()).ruleVersion, 3);
              const targetHistory = await request(
                1,
                "/saved-rules/" + target.id + "/versions",
              );
              assert.deepEqual(
                (await targetHistory.json()).versions.map(
                  ({ version, definition }) => ({ version, definition }),
                ),
                [
                  {
                    version: 3,
                    definition: {
                      kind: "and",
                      rules: [
                        { kind: "term", value: "existing" },
                        {
                          kind: "term",
                          value: secondTerm.value,
                          hashtag: secondTerm.kind === "HASHTAG",
                        },
                        {
                          kind: "term",
                          value: saved.value,
                          hashtag: saved.kind === "HASHTAG",
                        },
                      ],
                    },
                  },
                  {
                    version: 2,
                    definition: {
                      kind: "and",
                      rules: [
                        { kind: "term", value: "existing" },
                        {
                          kind: "term",
                          value: secondTerm.value,
                          hashtag: secondTerm.kind === "HASHTAG",
                        },
                      ],
                    },
                  },
                  {
                    version: 1,
                    definition: { kind: "term", value: "existing" },
                  },
                ],
              );
              const appliedHistory = await request(1, historyPath);
              assert.equal(
                (await appliedHistory.json()).suggestions.every(
                  ({ applied }) => applied,
                ),
                true,
              );
              assert.equal(
                await db.auditEvent.count({
                  where: {
                    organizationId: anchor.organizationId,
                    action: "recommendations.term_accepted",
                    objectId: { in: [saved.id, secondTerm.id] },
                  },
                }),
                2,
              );
              assert.equal(
                await db.auditEvent.count({
                  where: {
                    organizationId: anchor.organizationId,
                    action: "matching.rule_versioned",
                    objectId: target.id,
                  },
                }),
                2,
              );
              await db.matchingRule.update({
                where: { id: target.id },
                data: { active: false },
              });
              try {
                assert.deepEqual(
                  (await (await request(1, historyPath)).json()).suggestions,
                  [],
                );
                assert.deepEqual(
                  (await (await request(1, termsPath, "POST", {})).json())
                    .suggestions,
                  [],
                );
                assert.equal(
                  (await request(1, termPath + "/events")).status,
                  404,
                );
                assert.equal((await accept(secondTerm, 1, 0)).status, 404);
                assert.equal(
                  (await (await request(1, termsPath)).json()).suggestions
                    .length,
                  2,
                );
              } finally {
                await db.matchingRule.update({
                  where: { id: target.id },
                  data: { active: true },
                });
              }
              await db.matchingRule.update({
                where: { id: target.id },
                data: { topicId: null },
              });
              await db.matchingTopic.update({
                where: { id: targetTopic.id },
                data: { status: "ARCHIVED" },
              });
              try {
                assert.deepEqual(
                  (await (await request(1, historyPath)).json()).suggestions,
                  [],
                );
                assert.equal((await accept(secondTerm, 1, 0)).status, 404);
              } finally {
                await db.matchingTopic.update({
                  where: { id: targetTopic.id },
                  data: { status: "ACTIVE" },
                });
                await db.matchingRule.update({
                  where: { id: target.id },
                  data: { topicId: targetTopic.id },
                });
              }
              const additionalPost = await db.collectedContent.create({
                data: {
                  organizationId: anchor.organizationId,
                  sourceId: candidate.id,
                  externalId: "related-topic-acceptance-post",
                  firstObservedAt: new Date(),
                },
              });
              const additionalVersion = await db.contentVersion.create({
                data: {
                  organizationId: anchor.organizationId,
                  contentId: additionalPost.id,
                  digest: "related-topic-acceptance",
                  text: "Evidence #monitoring",
                  normalizedText: "evidence #monitoring",
                },
              });
              const additionalEvidence = await db.contentObservation.create({
                data: {
                  organizationId: anchor.organizationId,
                  contentId: additionalPost.id,
                  versionId: additionalVersion.id,
                  observationKey: "related-topic-acceptance",
                  observedAt: new Date(),
                },
              });
              await db.observationMatch.create({
                data: {
                  organizationId: anchor.organizationId,
                  observationId: additionalEvidence.id,
                  ruleId: matched.ruleId,
                  version: matched.version,
                  spans: [],
                },
              });
              const eligibleTopicResponse = await request(
                1,
                termsPath + "/topics",
              );
              assert.equal(eligibleTopicResponse.status, 200);
              assert.equal(
                (await eligibleTopicResponse.json()).some(
                  ({ id }) => id === targetTopic.id,
                ),
                true,
              );
              const foreignTopic = await db.matchingTopic.create({
                data: {
                  organizationId: anchor.organizationId,
                  ownerId: users[0].id,
                  name: "Synthetic other actor topic",
                  visibility: "PERSONAL",
                },
              });
              const nextTerms = await (
                await request(1, termsPath, "POST", {})
              ).json();
              const topicTerm = nextTerms.suggestions.find(
                ({ value }) => value === "#monitoring",
              );
              assert.ok(topicTerm);
              assert.equal(topicTerm.distinctPosts, 3);
              const topicPath =
                termsPath + "/" + topicTerm.id + "/accept-topic";
              const acceptTopic = (topicId, topicVersion, actor = 1) =>
                request(actor, topicPath, "POST", {
                  topicId,
                  topicVersion,
                  ruleName: "Synthetic topic acceptance rule",
                  revision: topicTerm.revision,
                });
              assert.equal((await acceptTopic(foreignTopic.id, 1)).status, 403);
              assert.equal(
                (await acceptTopic(targetTopic.id, 1, 0)).status,
                404,
              );
              assert.equal((await acceptTopic(targetTopic.id, 2)).status, 409);
              const topicAttempts = await Promise.all([
                acceptTopic(targetTopic.id, 1),
                acceptTopic(targetTopic.id, 1),
              ]);
              assert.ok(
                topicAttempts.every(({ status }) =>
                  [201, 409].includes(status),
                ),
              );
              const acceptedTopicResponse = topicAttempts.find(
                ({ status }) => status === 201,
              );
              assert.ok(acceptedTopicResponse);
              const acceptedTopic = await acceptedTopicResponse.json();
              assert.equal(acceptedTopic.ruleVersion, 1);
              assert.deepEqual(
                await (await acceptTopic(targetTopic.id, 1)).json(),
                acceptedTopic,
              );
              assert.equal((await accept(topicTerm, 3, 0)).status, 409);
              const topicRuleHistory = await request(
                1,
                "/saved-rules/" + acceptedTopic.ruleId + "/versions",
              );
              const topicRule = await topicRuleHistory.json();
              assert.equal(topicRule.topicId, targetTopic.id);
              assert.deepEqual(
                topicRule.versions.map(({ topicId, definition }) => [
                  topicId,
                  definition,
                ]),
                [
                  [
                    targetTopic.id,
                    { kind: "term", value: "#monitoring", hashtag: true },
                  ],
                ],
              );
              assert.equal(
                await db.auditEvent.count({
                  where: {
                    organizationId: anchor.organizationId,
                    action: "recommendations.term_accepted",
                    objectId: topicTerm.id,
                  },
                }),
                1,
              );
              assert.equal(
                await db.auditEvent.count({
                  where: {
                    organizationId: anchor.organizationId,
                    action: "matching.rule_created",
                    objectId: acceptedTopic.ruleId,
                  },
                }),
                1,
              );
              await db.matchingTopic.update({
                where: { id: targetTopic.id },
                data: { status: "ARCHIVED" },
              });
              try {
                assert.equal(
                  (await acceptTopic(targetTopic.id, 1)).status,
                  404,
                );
                assert.equal(
                  (
                    await (await request(1, historyPath)).json()
                  ).suggestions.some(({ id }) => id === topicTerm.id),
                  false,
                );
              } finally {
                await db.matchingTopic.update({
                  where: { id: targetTopic.id },
                  data: { status: "ACTIVE" },
                });
              }
              const connection = await db.socialConnection.findUniqueOrThrow({
                where: { id: candidate.connectionId },
              });
              await db.socialConnection.update({
                where: { id: connection.id },
                data: { state: "DISCONNECTED", encryptedCredential: null },
              });
              try {
                assert.equal((await request(1, historyPath)).status, 403);
                assert.equal((await update("CLEAR", 2)).status, 403);
                assert.equal((await accept(secondTerm, 1, 0)).status, 403);
                assert.equal(
                  (await acceptTopic(targetTopic.id, 1)).status,
                  403,
                );
                assert.equal(
                  (await request(1, termPath + "/events")).status,
                  403,
                );
              } finally {
                await db.socialConnection.update({
                  where: { id: connection.id },
                  data: {
                    state: connection.state,
                    encryptedCredential: connection.encryptedCredential,
                  },
                });
              }
              await db.matchingRule.update({
                where: { id: matched.ruleId },
                data: { active: false },
              });
              try {
                assert.deepEqual(
                  (await (await request(1, historyPath)).json()).suggestions,
                  [],
                );
                assert.equal((await update("CLEAR", 2)).status, 404);
                assert.equal((await accept(secondTerm, 1, 0)).status, 404);
                assert.equal(
                  (await request(1, termPath + "/events")).status,
                  404,
                );
              } finally {
                await db.matchingRule.update({
                  where: { id: matched.ruleId },
                  data: { active: true },
                });
              }
              const termTopic = await db.matchingTopic.create({
                data: {
                  organizationId: anchor.organizationId,
                  name: "Synthetic term recommendation topic",
                  ownerId: users[1].id,
                  visibility: "PERSONAL",
                  status: "ARCHIVED",
                },
              });
              await db.matchingRule.update({
                where: { id: matched.ruleId },
                data: { topicId: termTopic.id },
              });
              try {
                assert.deepEqual(
                  (await (await request(1, historyPath)).json()).suggestions,
                  [],
                );
                assert.equal((await update("CLEAR", 2)).status, 404);
              } finally {
                await db.matchingRule.update({
                  where: { id: matched.ruleId },
                  data: { topicId: matched.ruleVersion.rule.topicId },
                });
                await db.matchingTopic.delete({ where: { id: termTopic.id } });
              }
              assert.deepEqual(
                (await (await request(0, termsPath)).json()).suggestions,
                [],
              );
              assert.equal(
                (await request(1, termsPath, "GET", undefined, unrelated.id))
                  .status,
                403,
              );
              await db.monitoringSource.update({
                where: { id: candidate.id },
                data: { accessState: "ACCESS_DENIED" },
              });
              assert.equal((await request(1, termsPath)).status, 403);
              assert.equal((await request(1, historyPath)).status, 403);
              assert.equal((await update("CLEAR", 2)).status, 403);
              assert.equal((await accept(secondTerm, 1, 0)).status, 403);
              assert.equal((await acceptTopic(targetTopic.id, 1)).status, 403);
              assert.deepEqual(
                (await (await request(1, path)).json()).suggestions,
                [],
              );
              assert.equal(
                (
                  await request(1, feedbackPath, "PUT", {
                    decision: "ACCEPTED",
                  })
                ).status,
                404,
              );
            } finally {
              await db.collectedContent.deleteMany({
                where: { sourceId: candidate.id },
              });
              await db.monitoringSource.delete({ where: { id: candidate.id } });
            }
          },
        );
        const before = await request(1, rankingPath);
        assert.equal(before.status, 200);
        const { method, rankings } = await before.json();
        assert.equal(method, "DETERMINISTIC");
        assert.equal(rankings.length, 1);
        assert.equal(rankings[0].factors.posts, 1);
        assert.equal(rankings[0].factors.rules, 1);
        assert.equal(rankings[0].score, 6 + rankings[0].factors.recency);
        const configured = await request(
          1,
          rankingPath +
            "&network=TELEGRAM&days=7&postsWeight=9&rulesWeight=0&recencyWeight=0",
        );
        assert.equal(configured.status, 200);
        const weighted = await configured.json();
        assert.deepEqual(weighted.weights, { posts: 9, rules: 0, recency: 0 });
        assert.deepEqual(weighted.rankings[0].contributions, {
          posts: 9,
          rules: 0,
          recency: 0,
        });
        assert.equal(weighted.rankings[0].score, 9);
        const excluded = await request(1, rankingPath + "&network=INSTAGRAM");
        assert.equal(excluded.status, 200);
        assert.deepEqual((await excluded.json()).rankings, []);
        for (const invalid of [
          "&days=7e0",
          "&network=OTHER",
          "&postsWeight=21",
          "&postsWeight=0&rulesWeight=0&recencyWeight=0",
        ]) {
          assert.equal((await request(1, rankingPath + invalid)).status, 400);
        }
        assert.equal(
          (await request(1, rankingPath, "GET", undefined, unrelated.id))
            .status,
          403,
        );
        await scopeTest.test(
          "organization ranking policy versions activate without bypassing authorization",
          async () => {
            const policyPath = "/intelligence/ranking-policies";
            const historical = { posts: 7, rules: 2, recency: 1 };
            const current = { posts: 8, rules: 0, recency: 0 };
            assert.equal((await request(1, policyPath)).status, 403);
            assert.equal(
              (await request(1, policyPath, "POST", current)).status,
              403,
            );
            await db.membership.update({
              where: membershipKey,
              data: { roleId: admin.id },
            });
            try {
              const publish = async (weights) => {
                const response = await request(0, policyPath, "POST", weights);
                assert.equal(response.status, 201);
                return response.json();
              };
              const first = await publish(historical);
              const second = await publish(current);
              assert.ok(second.version > first.version);
              const read = await request(
                0,
                policyPath + "?before=" + second.version,
              );
              const history = await read.json();
              assert.deepEqual(history.versions, [first]);
              const effective = await (await request(1, rankingPath)).json();
              assert.equal(effective.policyVersion, second.version);
              assert.equal(effective.rankings[0].score, 8);
              const custom = await (
                await request(1, rankingPath + "&postsWeight=3")
              ).json();
              assert.equal(custom.rankings[0].score, 3);
              assert.equal(
                await db.auditEvent.count({
                  where: {
                    organizationId: organization.id,
                    action: "intelligence.ranking_policy_published",
                    objectId: {
                      in: [String(first.version), String(second.version)],
                    },
                  },
                }),
                2,
              );
            } finally {
              await db.membership.update({
                where: membershipKey,
                data: { roleId: beforeRole.roleId },
              });
            }
          },
        );
        const evaluationHistory = "/intelligence/ranking-evaluations";
        const savedRanking = await request(
          1,
          evaluationHistory + "?source=" + source.id + "&days=7",
          "POST",
        );
        assert.equal(savedRanking.status, 201);
        const evaluation = await savedRanking.json();
        const evaluationDetail = evaluationHistory + "/" + evaluation.id;
        assert.equal(evaluation.result.rankings[0].position, 1);
        assert.equal(evaluation.result.algorithmVersion, 1);
        assert.ok(evaluation.result.policyVersion > 0);
        assert.ok(
          Date.parse(evaluation.result.periodStart) <
            Date.parse(evaluation.result.calculatedAt),
        );
        assert.deepEqual(
          (await (await request(1, evaluationHistory)).json()).evaluations,
          [{ id: evaluation.id, calculatedAt: evaluation.result.calculatedAt }],
        );
        assert.deepEqual(
          await (await request(1, evaluationDetail)).json(),
          evaluation,
        );
        assert.equal((await request(0, evaluationDetail)).status, 404);
        assert.equal(
          (await request(0, evaluationHistory + "?before=" + evaluation.id))
            .status,
          404,
        );
        const sourceCase = await (
          await request(0, cases, "POST", {
            title: "Synthetic inbox scope",
            observationId: observation.observationId,
          })
        ).json();
        assert.equal(
          (
            await request(
              0,
              cases + "/" + sourceCase.id + "/assignee",
              "PATCH",
              { assigneeId: users[1].id, version: 1 },
            )
          ).status,
          200,
        );
        const notice = (
          await (await request(1, "/notifications")).json()
        ).items.find(({ caseId }) => caseId === sourceCase.id);
        assert.ok(notice);
        const evidencePath = cases + "/" + sourceCase.id + "/evidence";
        await scopeTest.test(
          "observation evidence requires both case access and current source access",
          async () => {
            assert.equal(
              (
                await request(1, evidencePath, "POST", {
                  observationId: observation.observationId,
                })
              ).status,
              404,
            );
            const attached = await request(0, evidencePath, "POST", {
              observationId: observation.observationId,
            });
            assert.equal(attached.status, 201);
            const evidence = await attached.json();
            const duplicate = await request(0, evidencePath, "POST", {
              observationId: observation.observationId,
            });
            assert.equal((await duplicate.json()).id, evidence.id);
            assert.equal(
              (await (await request(1, evidencePath)).json())[0].id,
              evidence.id,
            );
            assert.equal((await request(2, evidencePath)).status, 404);
          },
        );
        const filePath = cases + "/" + sourceCase.id + "/files";
        const filesRoot = await mkdtemp(join(tmpdir(), "kavosh-evidence-"));
        process.env.KAVOSH_STORAGE_ROOT = filesRoot;
        const png = Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==",
          "base64",
        );
        function putFile(actor, filename, content) {
          return fetch(
            base +
              "/organizations/" +
              organization.id +
              filePath +
              "?" +
              new URLSearchParams({
                filename,
                observationId: observation.observationId,
              }),
            {
              method: "POST",
              headers: {
                origin: process.env.PUBLIC_ORIGIN,
                cookie: users[actor].cookie,
                "content-type": "application/octet-stream",
              },
              body: content,
            },
          );
        }
        let fileId;
        let revokedSecret;
        function redeem(actor, secret, action = "download") {
          return fetch(
            base +
              "/organizations/" +
              organization.id +
              filePath +
              "/" +
              fileId +
              "/content/" +
              action,
            {
              method: "POST",
              headers: {
                origin: process.env.PUBLIC_ORIGIN,
                cookie: users[actor].cookie,
                "x-file-grant": secret,
              },
            },
          );
        }
        await scopeTest.test(
          "protected file grants reject other actors, replay and mismatched operations",
          async () => {
            assert.equal((await putFile(1, "image.png", png)).status, 404);
            assert.equal((await putFile(0, "../image.png", png)).status, 400);
            assert.equal(
              (await putFile(0, "image.png", Buffer.from("not PNG"))).status,
              400,
            );
            const created = await putFile(0, "image.png", png);
            assert.equal(created.status, 201);
            fileId = (await created.json()).id;
            const grantPath = filePath + "/" + fileId + "/grants/download";
            const { secret } = await (
              await request(1, grantPath, "POST")
            ).json();
            assert.equal((await redeem(0, secret)).status, 404);
            assert.equal((await redeem(1, secret, "preview")).status, 404);
            const download = await redeem(1, secret);
            assert.equal(download.status, 200);
            assert.deepEqual(Buffer.from(await download.arrayBuffer()), png);
            assert.equal((await redeem(1, secret)).status, 404);
            const expired = (await (await request(1, grantPath, "POST")).json())
              .secret;
            await db.protectedFileGrant.update({
              where: {
                digest: createHash("sha256").update(expired).digest("hex"),
              },
              data: { expiresAt: new Date(0) },
            });
            assert.equal((await redeem(1, expired)).status, 404);
            const attachAgain = await putFile(0, "detach.png", png);
            assert.equal(attachAgain.status, 201);
            const detached = await attachAgain.json();
            const detachPath = filePath + "/" + detached.id;
            const issued = (
              await (
                await request(1, detachPath + "/grants/download", "POST")
              ).json()
            ).secret;
            assert.equal(
              (await request(1, detachPath + "/detach", "POST")).status,
              404,
            );
            assert.equal(
              (await request(0, detachPath + "/detach", "POST")).status,
              201,
            );
            const savedId = fileId;
            fileId = detached.id;
            assert.equal((await redeem(1, issued)).status, 404);
            fileId = savedId;
            assert.equal((await (await request(1, filePath)).json()).length, 1);
            revokedSecret = (await (await request(1, grantPath, "POST")).json())
              .secret;
          },
        );
        await scopeTest.test(
          "evidence preservation holds preserve history and isolate permissions",
          async () => {
            const endpoint = "/storage/evidence/" + fileId + "/holds";
            const administrator = await db.role.findFirstOrThrow({
              where: {
                organizationId: organization.id,
                name: "AI fixture administrator",
              },
            });
            const membershipKey = (userId) => ({
              organizationId_userId: {
                organizationId: organization.id,
                userId,
              },
            });
            const ownerKey = membershipKey(users[0].id);
            const restrictedKey = membershipKey(users[2].id);
            const oldOwner = await db.membership.findUniqueOrThrow({
              where: ownerKey,
            });
            const oldRestricted = await db.membership.findUniqueOrThrow({
              where: restrictedKey,
            });
            await db.membership.update({
              where: ownerKey,
              data: { roleId: administrator.id },
            });
            await db.membership.update({
              where: restrictedKey,
              data: { roleId: administrator.id },
            });
            try {
              assert.equal(
                (await request(0, endpoint, "GET", undefined, unrelated.id))
                  .status,
                403,
              );
              assert.equal((await request(2, endpoint)).status, 404);
              assert.equal((await request(1, endpoint)).status, 403);
              assert.equal(
                (
                  await request(0, endpoint, "POST", {
                    reason: "Wrong proof",
                    currentPassword: "wrong",
                  })
                ).status,
                403,
              );
              const issued = await Promise.all(
                ["Fixture hold", "Independent fixture hold"].map((reason) =>
                  request(0, endpoint, "POST", {
                    reason,
                    currentPassword: password,
                  }),
                ),
              );
              assert.deepEqual(
                issued.map(({ status }) => status),
                [201, 201],
              );
              const [first, second] = await Promise.all(
                issued.map((response) => response.json()),
              );
              assert.equal(first.scope, "evidence-object");
              assert.equal(first.actorId, users[0].id);
              assert.notEqual(first.id, second.id);
              const release = endpoint + "/" + first.id + "/release";
              const proof = {
                reason: "Synthetic release",
                currentPassword: password,
                expectedVersion: 1,
              };
              assert.equal(
                (await request(1, release, "POST", proof)).status,
                403,
              );
              assert.equal(
                (
                  await request(0, release, "POST", {
                    ...proof,
                    expectedVersion: 2,
                  })
                ).status,
                409,
              );
              const competing = await Promise.all([
                request(0, release, "POST", proof),
                request(0, release, "POST", proof),
              ]);
              assert.deepEqual(
                competing.map(({ status }) => status).sort(),
                [201, 409],
              );
              const history = (await (await request(0, endpoint)).json()).holds;
              const released = history.find(({ id }) => id === first.id);
              assert.equal(released.state, "RELEASED");
              assert.equal(released.version, 2);
              assert.equal(released.reason, first.reason);
              assert.equal(released.release.reason, proof.reason);
              assert.equal(released.release.actorId, users[0].id);
              assert.equal(
                history.find(({ id }) => id === second.id).state,
                "ACTIVE",
              );
              assert.equal(
                await db.evidencePreservationHold.count({
                  where: {
                    fileId,
                    organizationId: organization.id,
                    release: { is: null },
                  },
                }),
                1,
              );
              assert.equal(
                await db.auditEvent.count({
                  where: {
                    organizationId: organization.id,
                    objectType: "evidencePreservationHold",
                    objectId: { in: [first.id, second.id] },
                  },
                }),
                3,
              );
              assert.equal((await request(2, endpoint)).status, 404);
            } finally {
              await db.membership.update({
                where: ownerKey,
                data: { roleId: oldOwner.roleId },
              });
              await db.membership.update({
                where: restrictedKey,
                data: { roleId: oldRestricted.roleId },
              });
            }
          },
        );
        await scopeTest.test(
          "storage reconciliation is read-only and isolates tenant administration",
          async () => {
            const endpoint = "/storage/reconciliation";
            assert.equal((await request(1, endpoint)).status, 403);
            const administrator = await db.role.findFirstOrThrow({
              where: {
                organizationId: organization.id,
                name: "AI fixture administrator",
              },
            });
            const key = {
              organizationId_userId: {
                organizationId: organization.id,
                userId: users[0].id,
              },
            };
            const current = await db.membership.findUniqueOrThrow({
              where: key,
            });
            await db.membership.update({
              where: key,
              data: { roleId: administrator.id },
            });
            try {
              const row = await db.protectedFile.findUniqueOrThrow({
                where: { id: fileId },
              });
              const missing = await db.protectedFile.create({
                data: { ...row, id: randomUUID(), storageKey: randomUUID() },
              });
              const corrupt = await db.protectedFile.findFirstOrThrow({
                where: { caseId: sourceCase.id, detachedAt: { not: null } },
              });
              await writeFile(
                join(filesRoot, organization.id, corrupt.storageKey),
                Buffer.alloc(corrupt.bytes, 1),
              );
              const orphan = randomUUID();
              await writeFile(join(filesRoot, organization.id, orphan), png);
              await writeFile(
                join(filesRoot, organization.id, randomUUID() + ".pending"),
                png,
              );
              const response = await request(0, endpoint);
              assert.equal(response.status, 200);
              const result = await response.json();
              assert.ok(
                result.files.some(
                  ({ id, state }) => id === missing.id && state === "MISSING",
                ),
              );
              assert.ok(
                result.files.some(
                  ({ id, state }) =>
                    id === corrupt.id && state === "INCONSISTENT",
                ),
              );
              assert.deepEqual(result.inventory, {
                scannedObjects: 3,
                untrackedCandidates: 1,
                stagedCandidates: 1,
                truncated: false,
              });
              assert.equal(
                (await request(0, endpoint, "GET", undefined, unrelated.id))
                  .status,
                403,
              );
              assert.equal(
                (await (await request(0, endpoint)).json()).inventory
                  .untrackedCandidates,
                1,
              );
            } finally {
              await db.membership.update({
                where: key,
                data: { roleId: current.roleId },
              });
            }
          },
        );
        await scopeTest.test(
          "physical deletion checks references, hold and staging, removes bytes and replays safely",
          async () => {
            const admin = await db.role.findFirstOrThrow({
              where: {
                organizationId: organization.id,
                name: "AI fixture administrator",
              },
            });
            const key = {
              organizationId_userId: {
                organizationId: organization.id,
                userId: users[0].id,
              },
            };
            const membership = await db.membership.findUniqueOrThrow({
              where: key,
            });
            await db.membership.update({
              where: key,
              data: { roleId: admin.id },
            });
            try {
              const original = await db.protectedFile.findUniqueOrThrow({
                where: { id: fileId },
              });
              const detachedAt = new Date(Date.now() - 40 * 86_400_000);
              await db.evidenceRetentionPolicy.create({
                data: {
                  organizationId: organization.id,
                  version: 1,
                  detachedRetentionDays: 30,
                  effectiveAt: new Date(+detachedAt - 86_400_000),
                  reason: "Synthetic policy",
                },
              });
              const fixture = await db.protectedFile.create({
                data: {
                  ...original,
                  id: randomUUID(),
                  storageKey: randomUUID(),
                  detachedAt: null,
                },
              });
              const path = join(filesRoot, organization.id, fixture.storageKey);
              await writeFile(path, png);
              const endpoint = "/storage/evidence/" + fixture.id + "/deletion";
              const proof = {
                expectedDetachedAt: detachedAt.toISOString(),
                currentPassword: password,
                reason: "Synthetic deletion",
              };
              assert.equal(
                (await request(0, endpoint, "POST", proof, unrelated.id))
                  .status,
                403,
              );
              assert.equal(
                (await request(0, endpoint, "POST", proof)).status,
                409,
              );
              await db.protectedFile.update({
                where: { id: fixture.id },
                data: { detachedAt },
              });
              assert.equal(
                (
                  await request(0, endpoint, "POST", {
                    ...proof,
                    expectedDetachedAt: new Date(+detachedAt - 1).toISOString(),
                  })
                ).status,
                409,
              );
              const hold = await db.evidencePreservationHold.create({
                data: {
                  organizationId: organization.id,
                  fileId: fixture.id,
                  reason: "Synthetic hold",
                },
              });
              const secondHold = await db.evidencePreservationHold.create({
                data: {
                  organizationId: organization.id,
                  fileId: fixture.id,
                  reason: "Second synthetic hold",
                },
              });
              await db.evidencePreservationRelease.create({
                data: { holdId: hold.id, reason: "Synthetic release" },
              });
              assert.equal(
                (await request(0, endpoint, "POST", proof)).status,
                409,
              );
              assert.deepEqual(await readFile(path), png);
              await db.evidencePreservationRelease.create({
                data: { holdId: secondHold.id, reason: "Synthetic release" },
              });
              await writeFile(path + ".pending", png);
              const blocked = await request(0, endpoint, "POST", proof);
              assert.equal(blocked.status, 201);
              assert.equal((await blocked.json()).state, "FAILED");
              assert.deepEqual(await readFile(path), png);
              await unlink(path + ".pending");
              const done = await request(0, endpoint, "POST", proof);
              assert.equal(done.status, 201);
              const operation = await done.json();
              assert.equal(operation.state, "DELETED");
              assert.equal(operation.attempts, 2);
              await assert.rejects(readFile(path), { code: "ENOENT" });
              assert.deepEqual(
                await (await request(0, endpoint)).json(),
                operation,
              );
              assert.deepEqual(
                await (await request(0, endpoint, "POST", proof)).json(),
                operation,
              );

              const interrupted = await db.protectedFile.create({
                data: {
                  ...original,
                  id: randomUUID(),
                  storageKey: randomUUID(),
                  detachedAt,
                },
              });
              await db.evidenceDeletion.create({
                data: {
                  organizationId: organization.id,
                  fileId: interrupted.id,
                  detachedAt,
                  policyVersion: 1,
                  eligibleAt: new Date(+detachedAt + 31 * 86_400_000),
                  reason: "Synthetic interrupted operation",
                  state: "DELETING",
                  attempts: 1,
                  leaseId: randomUUID(),
                  leaseUntil: new Date(Date.now() - 10_000),
                },
              });
              const interruptedEndpoint =
                "/storage/evidence/" + interrupted.id + "/deletion";
              const recovered = await request(
                0,
                interruptedEndpoint,
                "POST",
                proof,
              );
              assert.equal(recovered.status, 201);
              assert.equal(
                (await recovered.json()).state,
                "RECONCILIATION_REQUIRED",
              );
              await assert.rejects(
                readFile(
                  join(filesRoot, organization.id, interrupted.storageKey),
                ),
                { code: "ENOENT" },
              );

              const missing = await db.protectedFile.create({
                data: {
                  ...original,
                  id: randomUUID(),
                  storageKey: randomUUID(),
                  detachedAt,
                },
              });
              const missingEndpoint =
                "/storage/evidence/" + missing.id + "/deletion";
              const missingResult = await request(
                0,
                missingEndpoint,
                "POST",
                proof,
              );
              assert.equal(missingResult.status, 201);
              assert.equal((await missingResult.json()).state, "MISSING");
            } finally {
              await db.membership.update({
                where: key,
                data: { roleId: membership.roleId },
              });
            }
          },
        );
        const url = "/sources/" + source.id;
        assert.equal(
          (
            await request(1, url + "/visibility", "PATCH", {
              visibility: "PERSONAL",
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await request(0, url + "/visibility", "PATCH", {
              visibility: "PERSONAL",
            })
          ).status,
          200,
        );
        assert.equal(
          (await (await request(1, "/connections")).json()).length,
          1,
        );
        assert.equal((await request(1, url)).status, 403);
        assert.equal((await redeem(1, revokedSecret)).status, 404);
        assert.deepEqual(await (await request(1, filePath)).json(), []);
        assert.equal((await request(1, evidencePath)).status, 404);
        assert.deepEqual(await (await request(1, "/notifications")).json(), {
          items: [],
          unread: 0,
        });
        assert.equal(
          (await request(1, "/notifications/" + notice.id + "/read", "POST"))
            .status,
          404,
        );
        assert.deepEqual(await (await request(1, "/matches")).json(), []);
        assert.equal((await request(1, analysisPath)).status, 404);
        assert.equal((await request(1, snapshotPath)).status, 404);
        assert.equal((await request(1, snapshotPath, "POST")).status, 404);
        assert.equal((await request(1, runPath)).status, 404);
        assert.equal((await request(1, tasksPath)).status, 404);
        assert.deepEqual(await (await request(1, cases + "/summary")).json(), {
          byStatus: { NEW: 1 },
          total: 1,
        });
        assert.ok(
          !(await (await request(1, cases)).json()).some(
            ({ id }) => id === review.id,
          ),
        );
        assert.equal(
          (
            await request(1, statusPath, "PATCH", {
              status: "IN_REVIEW",
              version: 2,
            })
          ).status,
          404,
        );
        assert.deepEqual(
          (await (await request(1, rankingPath)).json()).rankings,
          [],
        );
        assert.equal((await request(1, evaluationDetail)).status, 404);
        assert.deepEqual(
          (await (await request(1, evaluationHistory)).json()).evaluations,
          [],
        );
        assert.equal(
          (await request(1, evaluationHistory + "?source=" + source.id, "POST"))
            .status,
          404,
        );

        assert.deepEqual(
          await (
            await request(1, "/content?query=" + encodeURIComponent("کتاب"))
          ).json(),
          [],
        );
        assert.equal((await request(0, url)).status, 200);
      },
    );

    await suite.test(
      "disconnect erases credential and blocks new sources until reauthorization",
      async (scopeTest) => {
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
        assert.deepEqual(await (await request(0, "/matches")).json(), []);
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
    await suite.test(
      "authorized Telegram schedule and webhook lead through protected media, matching, analysis and evidence to a notified workload export",
      async (t) => {
        const { id: organizationId } = await db.organization.create({
          data: { slug: randomUUID(), name: "Synthetic monitoring journey" },
        });
        const reviewer = await db.role.create({
          data: { organizationId, name: "Journey reviewer" },
        });
        await db.membership.create({
          data: { organizationId, userId: users[0].id, roleId: reviewer.id },
        });
        const api = async (path, method = "GET", body) => {
          const response = await request(0, path, method, body, organizationId);
          assert.ok(
            response.ok,
            method + " " + path + " returned " + response.status,
          );
          return response.json();
        };
        const bot = await api("/connections", "POST", {
          provider: "TELEGRAM",
          visibility: "PERSONAL",
          credential,
        });
        const channel = await api("/sources", "POST", {
          connectionId: bot.id,
          url: "https://t.me/FixtureChannel/",
        });
        const anchor = "/sources/" + channel.id;
        assert.equal(
          (await api(anchor + "/check-access", "POST")).accessState,
          "AUTHORIZED",
        );
        const journeyTopic = await api("/saved-rules/topics", "POST", {
          visibility: "PERSONAL",
          name: "Journey topic",
        });
        const rule = await api("/saved-rules", "POST", {
          name: "Controlled journey",
          topicId: journeyTopic.id,
          rule: { kind: "term", value: "کتابخانه" },
        });
        const schedule = anchor + "/collection/schedule";
        await api(schedule, "PUT", { intervalMinutes: 5, enabled: true });
        // Bot schedules refresh metadata. New posts arrive through authenticated delivery.
        t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 360000 });
        try {
          await scheduleDue(db);
          const scheduled = await db.collectionRun.findFirstOrThrow({
            where: {
              organizationId,
              sourceId: channel.id,
              trigger: "SCHEDULED",
            },
          });
          const queue = new Map();
          await dispatchCollection(db, async (id, generation) =>
            queue.set(id, generation),
          );
          assert.equal(queue.get(scheduled.id), 0);
          await runCollection(
            db,
            {
              refreshMetadata: async () => ({
                remoteId: "-10012345",
                title: "Journey channel",
                description: null,
                memberCount: 0,
              }),
            },
            scheduled.id,
            queue.get(scheduled.id),
          );
          assert.ok(
            (await api("/monitoring-jobs")).some(
              (job) => job.id === scheduled.id && job.status === "COMPLETED",
            ),
          );
        } finally {
          t.mock.timers.reset();
        }
        await api(schedule, "PUT", { intervalMinutes: 5, enabled: false });
        await api("/connections/" + bot.id + "/delivery", "POST");
        const response = await fetch(base + "/webhooks/telegram/" + bot.id, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-telegram-bot-api-secret-token": deliverySecret,
          },
          body: JSON.stringify({
            update_id: 901,
            channel_post: {
              message_id: 901,
              date: Math.floor(Date.now() / 1000) - 1,
              chat: { id: -10012345, type: "channel" },
              caption: "کتابخانه #کاوش كِتاب ۱۲ https://t.me/observed_channel",
              photo: [
                { file_id: "journey-photo", file_unique_id: "journey-unique" },
              ],
            },
          }),
        });
        assert.deepEqual(await response.json(), { accepted: true });
        const { id: observationId, version: storedVersion } =
          await db.contentObservation.findFirstOrThrow({
            include: { version: true },
            where: {
              organizationId,
              observationKey: "telegram-901",
              version: { content: { sourceId: channel.id } },
            },
          });
        assert.equal(
          storedVersion.text,
          "کتابخانه #کاوش كِتاب ۱۲ https://t.me/observed_channel",
        );
        assert.ok(storedVersion.normalizedText.includes("کتاب 12"));
        const media = await db.telegramMediaCollection.findFirstOrThrow({
          where: { organizationId, observationId },
        });
        const root = await mkdtemp(join(tmpdir(), "kavosh-journey-"));
        const previous = process.env.KAVOSH_STORAGE_ROOT;
        process.env.KAVOSH_STORAGE_ROOT = root;
        t.after(async () => {
          if (previous === undefined) delete process.env.KAVOSH_STORAGE_ROOT;
          else process.env.KAVOSH_STORAGE_ROOT = previous;
          await rm(root, { recursive: true, force: true });
        });
        const bytes = Buffer.from("ffd8ff00", "hex");
        const adapter = app.get(TelegramBotAdapter);
        await runTelegramMedia(
          db,
          {
            verifySource: adapter.verifySource.bind(adapter),
            resolveMedia: async (_secret, reference) => {
              assert.equal(reference, "journey-photo");
              return {
                file_path: "photos/journey.jpg",
                file_size: bytes.length,
              };
            },
          },
          media.id,
          0,
          async () => bytes,
        );
        const files = await api("/observations/" + observationId + "/files");
        assert.equal(files.length, 1);
        const file = "/observations/" + observationId + "/files/" + files[0].id;
        const redeem = (path, secret) =>
          fetch(base + "/organizations/" + organizationId + path, {
            method: "POST",
            headers: {
              origin: process.env.PUBLIC_ORIGIN,
              cookie: users[0].cookie,
              "x-file-grant": secret,
            },
          });
        const preview = await api(file + "/grants/preview", "POST");
        assert.deepEqual(
          Buffer.from(
            await (
              await redeem(file + "/content/preview", preview.secret)
            ).arrayBuffer(),
          ),
          bytes,
        );
        const event = await db.monitoringOutbox.findUniqueOrThrow({
          where: {
            organizationId_observationId: { organizationId, observationId },
          },
        });
        await processObservation(db, event.id);
        const matches = await api("/matches");
        const clusters = "/saved-rules/topics/" + journeyTopic.id + "/clusters";
        const snapshot = await api(clusters, "POST", { days: 30 });
        assert.equal(snapshot.postCount, 1);
        assert.equal(snapshot.sourceCount, 1);
        assert.deepEqual(snapshot.groups, []);
        assert.equal((await api(clusters))[0].id, snapshot.id);
        const confirmed = await api(clusters + "/" + snapshot.id, "PATCH", {
          review: "CONFIRMED",
          revision: 0,
        });
        assert.equal(confirmed.revision, 1);

        assert.ok(
          matches.some(
            (match) =>
              match.ruleId === rule.id && match.observationId === observationId,
          ),
        );
        const archive = await api(
          "/content?provider=TELEGRAM&mediaType=IMAGE&query=" +
            encodeURIComponent("کتابخانه"),
        );
        assert.deepEqual(
          archive.map((row) => row.id),
          [observationId],
        );
        const analysis = "/intelligence/observations/" + observationId + "/run";
        const job = await api(analysis, "POST");
        await runAnalysis(db, job.id, 0);
        assert.equal((await api(analysis)).result.method, "DETERMINISTIC");
        const proposalPath = anchor + "/proposals";
        const schedulePath = proposalPath + "/schedule";
        const defaults = await api(schedulePath);
        assert.equal(defaults.enabled, false);
        assert.equal(defaults.intervalHours, 24);
        assert.equal(defaults.revision, 0);
        await runDueProposals(db);
        assert.deepEqual(await api(proposalPath), []);
        const optIn = {
          enabled: true,
          intervalHours: 1,
          revision: defaults.revision,
        };
        assert.equal(
          (
            await request(
              0,
              schedulePath,
              "PATCH",
              { ...optIn, intervalHours: 2 },
              organizationId,
            )
          ).status,
          400,
        );
        const enabled = await api(schedulePath, "PATCH", optIn);
        assert.equal(enabled.enabled, true);
        assert.equal(enabled.intervalHours, 1);
        assert.equal(enabled.revision, 1);
        assert.ok(Date.parse(enabled.nextAt) <= Date.now());
        assert.equal(
          (
            await request(
              0,
              schedulePath,
              "PATCH",
              { ...optIn, enabled: false },
              organizationId,
            )
          ).status,
          409,
        );
        assert.deepEqual(await api(schedulePath), enabled);
        const tick = new Date();
        await runDueProposals(db, tick);
        const proposals = await api(proposalPath);
        assert.equal(proposals.length, 1);
        assert.equal(proposals[0].observationId, observationId);
        assert.equal(
          proposals[0].canonicalUrl,
          "https://t.me/observed_channel",
        );
        const next = await api(schedulePath);
        assert.ok(Date.parse(next.nextAt) > tick.getTime());
        await runDueProposals(db, tick);
        assert.deepEqual(await api(schedulePath), next);
        await runDueProposals(db, new Date(next.nextAt));
        assert.deepEqual(await api(proposalPath), proposals);
        assert.deepEqual(await api(proposalPath, "POST", {}), proposals);
        assert.equal(
          await db.auditEvent.count({
            where: {
              organizationId,
              objectId: proposals[0].id,
              action: "proposal.generated",
            },
          }),
          1,
        );
        assert.equal((await api("/sources")).length, 1);
        const review = await api("/review-cases", "POST", {
          title: "بازبینی پیوند مشاهده‌شده",
          observationId,
        });
        const record = "/review-cases/" + review.id;
        const evidence = await api(record + "/evidence", "POST", {
          observationId,
        });
        assert.equal(evidence.observationId, observationId);
        const task = await api(record + "/tasks", "POST", {
          title: "تأیید شاهد",
        });
        await api(record + "/tasks/" + task.id + "/complete", "PATCH");
        for (const [index, status] of [
          "TRIAGED",
          "IN_REVIEW",
          "COMPLETED",
          "CLOSED",
        ].entries()) {
          await api(record + "/status", "PATCH", {
            version: index + 1,
            status,
            ...(index >= 2 ? { reason: "شاهد بررسی شد" } : {}),
          });
        }
        assert.equal((await api(record + "/decisions"))[0].toStatus, "CLOSED");
        assert.equal(
          (await api("/review-cases/workload?scope=mine&days=7")).completed,
          1,
        );
        const reports = "/review-cases/reports";
        const execution = await api(reports + "/executions", "POST", {
          scope: "mine",
          days: 7,
          format: "xlsx",
          locale: "fa",
          requestKey: randomUUID(),
        });
        await runWorkloadExecution(db, execution.id, 0);
        const finished = (await api(reports + "/executions")).find(
          (row) => row.id === execution.id,
        );
        assert.equal(finished.status, "COMPLETED");
        const artifact = reports + "/exports/" + finished.exportId;
        const grant = await api(artifact + "/grant", "POST");
        const download = await redeem(artifact + "/download", grant.secret);
        assert.equal(download.status, 200);
        assert.equal(
          Buffer.from(await download.arrayBuffer())
            .subarray(0, 2)
            .toString(),
          "PK",
        );
        assert.ok(
          (await api("/notifications")).items.some(
            (row) =>
              row.kind === "WORKLOAD_REPORT_COMPLETED" &&
              row.workloadExecutionId === execution.id,
          ),
        );
        const outstanding = await api(file + "/grants/preview", "POST");
        const report = await api(record + "/report");
        assert.equal(report.status, "CLOSED");
        assert.equal(report.observation.id, observationId);
        assert.equal(report.evidence[0].observation.id, observationId);
        assert.equal(report.tasks[0].title, "تأیید شاهد");
        assert.equal(report.decisions[0].toStatus, "CLOSED");
        assert.ok(report.activity.length > 0);

        const caseRun = await api(reports + "/executions", "POST", {
          scope: "mine",
          days: 7,
          format: "xlsx",
          locale: "en",
          requestKey: randomUUID(),
          caseId: review.id,
        });
        await runWorkloadExecution(db, caseRun.id, 0);
        const completedCase = (await api(reports + "/executions")).find(
          (item) => item.id === caseRun.id,
        );
        assert.equal(completedCase.status, "COMPLETED");
        const caseFile = reports + "/exports/" + completedCase.exportId;
        const caseGrant = await api(caseFile + "/grant", "POST");
        const pending = await api(schedulePath);
        assert.ok(Date.parse(pending.nextAt) > Date.parse(next.nextAt));
        await api("/connections/" + bot.id, "DELETE");
        assert.equal(
          (
            await request(
              0,
              record + "/report",
              "GET",
              undefined,
              organizationId,
            )
          ).status,
          404,
        );
        assert.deepEqual(await api(clusters), []);
        assert.equal(
          (await redeem(caseFile + "/download", caseGrant.secret)).status,
          404,
        );
        await runDueProposals(db, new Date(pending.nextAt));
        const paused = await db.registrationProposalSchedule.findFirstOrThrow({
          where: { organizationId, sourceId: channel.id, actorId: users[0].id },
        });
        assert.equal(paused.enabled, false);
        assert.equal(
          (await request(0, schedulePath, "GET", undefined, organizationId))
            .status,
          403,
        );
        assert.equal(
          (
            await request(
              0,
              schedulePath,
              "PATCH",
              { ...optIn, revision: paused.revision },
              organizationId,
            )
          ).status,
          403,
        );
        assert.equal(
          (await redeem(file + "/content/preview", outstanding.secret)).status,
          404,
        );
        assert.equal(
          (
            await request(
              0,
              anchor + "/proposals",
              "GET",
              undefined,
              organizationId,
            )
          ).status,
          403,
        );
        assert.deepEqual(await api("/content"), []);
      },
    );
  },
);
