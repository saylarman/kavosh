import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";
import { issueToken } from "../../dist/apps/api/src/identity/credentials.js";
import { Database } from "../../dist/apps/api/src/identity/database.js";
import { scheduleDueWorkloads } from "../../dist/apps/api/src/reports/workload-schedule.js";
import {
  dispatchWorkloadExecutions,
  runWorkloadExecution,
} from "../../dist/apps/api/src/reports/workload-execution.js";

const database = process.env.KAVOSH_TEST_DATABASE_URL;

test(
  "durable workload handlers recover leases, fence cancellation, and publish protected artifacts",
  {
    timeout: 90000,
    skip: !database && "Test database is not configured",
  },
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
      data: { slug: randomUUID(), name: "فضای گزارش آزمایشی" },
    });
    const role = await db.role.create({
      data: { organizationId: organization.id, name: "Fixture reviewer" },
    });
    async function actor() {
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
          expiresAt: new Date(Date.now() + 120000),
        },
      });
      return { id: user.id, cookie: "__Host-kavosh-session=" + token.value };
    }
    const owner = await actor();
    const other = await actor();
    const base =
      (await app.getUrl()) +
      "/api/v1/organizations/" +
      organization.id +
      "/review-cases/reports";
    function request(
      path,
      { method = "GET", data, cookie = owner.cookie, secret } = {},
    ) {
      return fetch(base + path, {
        method,
        headers: {
          origin,
          cookie,
          ...(data && { "content-type": "application/json" }),
          ...(secret && { "x-file-grant": secret }),
        },
        body: data && JSON.stringify(data),
      });
    }
    const input = {
      requestKey: randomUUID(),
      scope: "mine",
      days: 7,
      locale: "fa",
      format: "xlsx",
    };
    async function submit(data = input) {
      const response = await request("/executions", { method: "POST", data });
      assert.equal(response.status, 201);
      return response.json();
    }
    const row = await submit();
    assert.equal((await submit()).id, row.id);
    assert.equal(
      (
        await request("/executions", {
          method: "POST",
          data: { ...input, days: 30 },
        })
      ).status,
      409,
    );
    assert.deepEqual(
      await (await request("/executions", { cookie: other.cookie })).json(),
      [],
    );
    const scheduled = [];
    await dispatchWorkloadExecutions(db, async (id, generation) =>
      scheduled.push([id, generation]),
    );
    assert.ok(
      scheduled.some(([id, generation]) => id === row.id && generation === 0),
    );
    await db.workloadExecution.update({
      where: { id: row.id },
      data: {
        status: "RUNNING",
        attempts: 1,
        leaseId: randomUUID(),
        leaseUntil: new Date(0),
      },
    });
    const recovered = [];
    await dispatchWorkloadExecutions(db, async (id, generation) =>
      recovered.push([id, generation]),
    );
    assert.ok(
      recovered.some(([id, generation]) => id === row.id && generation === 1),
    );
    await runWorkloadExecution(db, row.id, 0);
    await runWorkloadExecution(db, row.id, 1);
    await runWorkloadExecution(db, row.id, 1);
    const finished = await db.workloadExecution.findUniqueOrThrow({
      where: { id: row.id },
    });
    assert.equal(finished.status, "COMPLETED");
    assert.equal(finished.attempts, 2);
    assert.equal(
      await db.workloadExport.count({ where: { ownerId: owner.id } }),
      1,
    );
    await suite.test(
      "completion notices share live artifact access and hide revoked reports",
      async () => {
        const path =
          (await app.getUrl()) +
          "/api/v1/organizations/" +
          organization.id +
          "/notifications";
        const inbox = (suffix = "", method = "GET", cookie = owner.cookie) =>
          fetch(path + suffix, { method, headers: { origin, cookie } });
        const result = await (await inbox()).json();
        assert.equal(result.unread, 1);
        assert.equal(result.items.length, 1);
        const notice = result.items[0];
        assert.equal(notice.kind, "WORKLOAD_REPORT_COMPLETED");
        assert.equal(notice.workloadExecutionId, finished.id);
        assert.equal(notice.caseId, null);
        assert.equal(notice.connectionId, null);
        assert.deepEqual(await (await inbox("", "GET", other.cookie)).json(), {
          items: [],
          unread: 0,
        });
        assert.equal(
          (await inbox("/" + notice.id + "/read", "POST", other.cookie)).status,
          404,
        );
        const artifact = await db.workloadExport.findUniqueOrThrow({
          where: { id: finished.exportId },
        });
        async function assertDenied() {
          assert.deepEqual(await (await inbox()).json(), {
            items: [],
            unread: 0,
          });
          assert.equal((await inbox("?after=" + notice.id)).status, 404);
          assert.equal(
            (await inbox("/" + notice.id + "/read", "POST")).status,
            404,
          );
          assert.equal(
            (await inbox("/" + notice.id + "/archive", "POST")).status,
            404,
          );
          assert.deepEqual(await (await inbox("/read-all", "POST")).json(), {
            count: 0,
          });
        }
        await db.workloadExport.update({
          where: { id: artifact.id },
          data: {
            snapshot: {
              ...artifact.snapshot,
              provenance: "synthetic-changed-provenance",
            },
          },
        });
        await assertDenied();
        await db.workloadExport.update({
          where: { id: artifact.id },
          data: { snapshot: artifact.snapshot, createdAt: new Date(0) },
        });
        await assertDenied();
        await db.workloadExport.update({
          where: { id: artifact.id },
          data: { createdAt: artifact.createdAt },
        });
        await db.membership.deleteMany({
          where: { organizationId: organization.id, userId: owner.id },
        });
        await assertDenied();
        await db.membership.create({
          data: {
            organizationId: organization.id,
            userId: owner.id,
            roleId: role.id,
          },
        });
        assert.equal(
          (await inbox("/" + notice.id + "/read", "POST")).status,
          201,
        );
        assert.deepEqual(await (await inbox("?filter=unread")).json(), {
          items: [],
          unread: 0,
        });
      },
    );
    await suite.test(
      "accepted schedule recipients get separate artifacts and lose access on revocation",
      async () => {
        await db.user.update({
          where: { id: owner.id },
          data: { disabledAt: null },
        });
        const recipient = await db.user.findUniqueOrThrow({
          where: { id: other.id },
        });
        const scheduleResponse = await request("/schedules", {
          method: "POST",
          data: {
            name: "Synthetic private configuration",
            scope: "mine",
            days: 7,
            locale: "en",
            format: "xlsx",
            timezone: "Asia/Tehran",
            cadence: "daily",
            localTime: "08:00",
          },
        });
        assert.equal(scheduleResponse.status, 201);
        const schedule = await scheduleResponse.json();
        const external = await db.user.create({
          data: {
            email: randomUUID() + "@example.invalid",
            verifiedAt: new Date(),
          },
        });
        const foreign = await db.organization.create({
          data: { slug: randomUUID(), name: "Synthetic other workspace" },
        });
        const foreignRole = await db.role.create({
          data: { organizationId: foreign.id, name: "Fixture reviewer" },
        });
        await db.membership.create({
          data: {
            organizationId: foreign.id,
            userId: external.id,
            roleId: foreignRole.id,
          },
        });
        assert.equal(
          (
            await request("/recipient-grants", {
              method: "POST",
              data: {
                scheduleId: schedule.id,
                scheduleVersion: schedule.version,
                recipientEmail: external.email,
              },
            })
          ).status,
          404,
        );
        const offer = await request("/recipient-grants", {
          method: "POST",
          data: {
            scheduleId: schedule.id,
            scheduleVersion: schedule.version,
            recipientEmail: recipient.email,
          },
        });
        assert.equal(offer.status, 201);
        const offered = await offer.json();
        const decide = (cookie, version, state) =>
          request("/recipient-grants/" + offered.id + "/decision", {
            method: "POST",
            cookie,
            data: { version, state },
          });
        const invitations = await (
          await request("/recipient-grants", { cookie: other.cookie })
        ).json();
        assert.equal(invitations[0].scope, "mine");
        assert.ok(!JSON.stringify(invitations).includes(schedule.name));
        assert.ok(!JSON.stringify(invitations).includes(schedule.id));
        assert.equal(
          (await decide(owner.cookie, offered.version, "ACCEPTED")).status,
          409,
        );
        const accepted = await decide(
          other.cookie,
          offered.version,
          "ACCEPTED",
        );
        assert.equal(accepted.status, 201);
        const grant = await accepted.json();
        const review = await db.reviewCase.create({
          data: {
            organizationId: organization.id,
            ownerId: other.id,
            title: "Synthetic recipient-only case",
          },
        });
        await db.reviewTask.create({
          data: {
            organizationId: organization.id,
            caseId: review.id,
            assigneeId: other.id,
            title: "Synthetic task",
          },
        });
        const slot = new Date(schedule.nextRunAt);
        await scheduleDueWorkloads(db, slot);
        await scheduleDueWorkloads(db, slot);
        const [ownerRuns, recipientRuns] = await Promise.all([
          db.workloadExecution.findMany({ where: { scheduleId: schedule.id } }),
          db.workloadExecution.findMany({
            where: { recipientGrantId: grant.id },
          }),
        ]);
        assert.equal(ownerRuns.length, 1);
        assert.equal(recipientRuns.length, 1);
        assert.equal(recipientRuns[0].ownerId, other.id);
        for (const run of [ownerRuns[0], recipientRuns[0]])
          await runWorkloadExecution(db, run.id, run.generation);
        const readArtifact = ({ id }) =>
          db.workloadExecution.findUniqueOrThrow({
            where: { id },
            include: { artifact: true },
          });
        const ownRun = await readArtifact(ownerRuns[0]);
        const otherRun = await readArtifact(recipientRuns[0]);
        assert.equal(ownRun.artifact.snapshot.active, 0);
        assert.equal(otherRun.artifact.snapshot.active, 1);
        assert.notEqual(ownRun.artifact.checksum, otherRun.artifact.checksum);
        const artifactPath = "/exports/" + otherRun.exportId;
        assert.equal(
          (await request(artifactPath + "/grant", { method: "POST" })).status,
          404,
        );
        const issued = await request(artifactPath + "/grant", {
          method: "POST",
          cookie: other.cookie,
        });
        assert.equal(issued.status, 201);
        const { secret } = await issued.json();
        const inboxPath =
          (await app.getUrl()) +
          "/api/v1/organizations/" +
          organization.id +
          "/notifications";
        const inbox = () =>
          fetch(inboxPath, { headers: { cookie: other.cookie } }).then(
            (reply) => reply.json(),
          );
        const dashboardReports = async () => {
          const dashboardPath = inboxPath.replace(
            /notifications$/u,
            "dashboard",
          );
          const response = await fetch(dashboardPath, {
            headers: { cookie: other.cookie },
          });
          assert.equal(response.status, 200);
          return (await response.json()).reports;
        };
        assert.equal((await inbox()).items[0].workloadExecutionId, otherRun.id);
        assert.equal(await dashboardReports(), 1);
        const updated = await db.workloadSchedule.findUniqueOrThrow({
          where: { id: schedule.id },
        });
        await scheduleDueWorkloads(db, updated.nextRunAt);
        const queued = await db.workloadExecution.findFirstOrThrow({
          where: { recipientGrantId: grant.id, status: "QUEUED" },
        });
        assert.equal(
          (await decide(owner.cookie, grant.version, "REVOKED")).status,
          201,
        );
        await runWorkloadExecution(db, queued.id, queued.generation);
        const denied = await readArtifact(queued);
        assert.equal(denied.failureCode, "ACCESS_REVOKED");
        assert.equal(denied.artifact, null);
        assert.deepEqual(await inbox(), { items: [], unread: 0 });
        assert.equal(await dashboardReports(), 0);
        assert.equal(
          (
            await request(artifactPath + "/grant", {
              method: "POST",
              cookie: other.cookie,
            })
          ).status,
          404,
        );
        assert.equal(
          (
            await request(artifactPath + "/download", {
              method: "POST",
              cookie: other.cookie,
              secret,
            })
          ).status,
          404,
        );
        assert.deepEqual(
          await (await request("/exports", { cookie: other.cookie })).json(),
          [],
        );
        assert.deepEqual(
          await (await request("/executions", { cookie: other.cookie })).json(),
          [],
        );
      },
    );
    async function download(id) {
      const issued = await request("/exports/" + id + "/grant", {
        method: "POST",
      });
      assert.equal(issued.status, 201);
      const { secret } = await issued.json();
      const response = await request("/exports/" + id + "/download", {
        method: "POST",
        secret,
      });
      assert.equal(response.status, 200);
      return response;
    }
    const xlsx = await download(finished.exportId);
    assert.equal(
      Buffer.from(await xlsx.arrayBuffer())
        .subarray(0, 2)
        .toString(),
      "PK",
    );
    for (const locale of ["fa", "en"]) {
      const pdf = await submit({
        ...input,
        format: "pdf",
        locale,
        requestKey: randomUUID(),
      });
      await runWorkloadExecution(db, pdf.id, 0);
      const complete = await db.workloadExecution.findUniqueOrThrow({
        where: { id: pdf.id },
      });
      assert.equal(complete.status, "COMPLETED");
      const response = await download(complete.exportId);
      assert.match(response.headers.get("content-type"), /^application\/pdf/u);
      assert.match(
        Buffer.from(await response.arrayBuffer()).toString("latin1"),
        /^%PDF-/u,
      );
    }

    const cancelled = await submit({ ...input, requestKey: randomUUID() });
    const cancel = "/executions/" + cancelled.id + "/cancel";
    assert.equal(
      (await request(cancel, { method: "POST", cookie: other.cookie })).status,
      409,
    );
    assert.equal((await request(cancel, { method: "POST" })).status, 201);
    await runWorkloadExecution(db, cancelled.id, 0);
    assert.equal(
      (
        await db.workloadExecution.findUniqueOrThrow({
          where: { id: cancelled.id },
        })
      ).status,
      "CANCELLED",
    );
    const revoked = await submit({ ...input, requestKey: randomUUID() });
    await db.user.update({
      where: { id: owner.id },
      data: { disabledAt: new Date() },
    });
    await runWorkloadExecution(db, revoked.id, 0);
    const failed = await db.workloadExecution.findUniqueOrThrow({
      where: { id: revoked.id },
    });
    assert.equal(failed.status, "FAILED");
    assert.equal(failed.failureCode, "ACCESS_REVOKED");
    assert.equal(failed.exportId, null);
    await db.user.update({
      where: { id: owner.id },
      data: { disabledAt: null },
    });
    const retry = "/executions/" + revoked.id + "/retry";
    assert.equal((await request(retry, { method: "POST" })).status, 201);
    await runWorkloadExecution(db, revoked.id, failed.generation + 1);
    const retried = await db.workloadExecution.findUniqueOrThrow({
      where: { id: revoked.id },
    });
    assert.equal(retried.status, "COMPLETED");
    await suite.test(
      "a due report schedule creates a single private execution and pauses a disabled owner",
      async () => {
        const config = {
          name: "Synthetic morning schedule",
          scope: "mine",
          days: 7,
          locale: "fa",
          format: "xlsx",
          timezone: "Asia/Tehran",
          cadence: "daily",
          localTime: "08:00",
        };
        const response = await request("/schedules", {
          method: "POST",
          data: config,
        });
        assert.equal(response.status, 201);
        const schedule = await response.json();
        assert.deepEqual(
          await (await request("/schedules", { cookie: other.cookie })).json(),
          [],
        );
        const scheduledFor = new Date(schedule.nextRunAt);
        const now = new Date(+scheduledFor + 2 * 86_400_000);
        await Promise.all([
          scheduleDueWorkloads(db, now),
          scheduleDueWorkloads(db, now),
        ]);
        const runs = await db.workloadExecution.findMany({
          where: { scheduleId: schedule.id },
        });
        assert.equal(runs.length, 1);
        assert.equal(runs[0].ownerId, owner.id);
        assert.deepEqual(runs[0].scheduledFor, scheduledFor);
        await runWorkloadExecution(db, runs[0].id, runs[0].generation);
        assert.equal(
          (await db.workloadExecution.findUnique({ where: { id: runs[0].id } }))
            .status,
          "COMPLETED",
        );
        const updated = await db.workloadSchedule.findUniqueOrThrow({
          where: { id: schedule.id },
        });
        assert.ok(updated.nextRunAt > now);
        await db.user.update({
          where: { id: owner.id },
          data: { disabledAt: new Date() },
        });
        await scheduleDueWorkloads(db, updated.nextRunAt);
        const paused = await db.workloadSchedule.findUniqueOrThrow({
          where: { id: schedule.id },
        });
        assert.equal(paused.state, "PAUSED");
        assert.equal(paused.nextRunAt, null);
        assert.equal(
          await db.workloadExecution.count({
            where: { scheduleId: schedule.id },
          }),
          1,
        );
      },
    );
  },
);
