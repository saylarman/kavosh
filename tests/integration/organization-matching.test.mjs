import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";
import { issueToken } from "../../dist/apps/api/src/identity/credentials.js";
import { Database } from "../../dist/apps/api/src/identity/database.js";
import { processObservation } from "../../dist/apps/api/src/matching/pipeline.js";
import {
  dispatchHistoricalMatchingJobs,
  runHistoricalMatchingJob,
} from "../../dist/apps/api/src/matching/historical-jobs.js";
import { ObservationWriter } from "../../dist/apps/api/src/monitoring/observation-writer.js";

const database = process.env.KAVOSH_TEST_DATABASE_URL;
test(
  "organization matching observes current source and connection grants",
  { skip: !database },
  async (suite) => {
    assert.equal(new URL(database).pathname, "/kavosh_test");
    const origin = "https://matching.example.invalid";
    process.env.DATABASE_URL = database;
    process.env.PUBLIC_ORIGIN = origin;
    const app = await createApp();
    suite.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const db = app.get(Database);
    const createOrg = () =>
      db.organization.create({
        data: { slug: randomUUID(), name: "Synthetic matching workspace" },
      });
    const org = await createOrg();
    const foreignOrg = await createOrg();
    await db.permission.upsert({
      where: { key: "workspace.manage" },
      create: { key: "workspace.manage" },
      update: {},
    });
    async function actor(organizationId, manager = false) {
      const role = await db.role.create({
        data: { organizationId, name: randomUUID() },
      });
      if (manager) {
        await db.rolePermission.create({
          data: {
            organizationId,
            roleId: role.id,
            permissionKey: "workspace.manage",
          },
        });
      }
      const user = await db.user.create({
        data: {
          email: randomUUID() + "@example.invalid",
          verifiedAt: new Date(),
        },
      });
      await db.membership.create({
        data: { organizationId, userId: user.id, roleId: role.id },
      });
      const token = issueToken();
      await db.session.create({
        data: {
          userId: user.id,
          tokenDigest: token.digest,
          expiresAt: new Date(Date.now() + 120000),
        },
      });
      return {
        id: user.id,
        roleId: role.id,
        cookie: "__Host-kavosh-session=" + token.value,
      };
    }
    const manager = await actor(org.id, true);
    const member = await actor(org.id);
    const outsider = await actor(foreignOrg.id, true);
    const base = (await app.getUrl()) + "/api/v1/organizations/";
    const request = (who, path, method = "GET", data, tenant = org.id) =>
      fetch(base + tenant + path, {
        method,
        headers: {
          origin,
          cookie: who.cookie,
          ...(data ? { "content-type": "application/json" } : {}),
        },
        ...(data ? { body: JSON.stringify(data) } : {}),
      });
    const connection = await db.socialConnection.create({
      data: {
        organizationId: org.id,
        ownerId: manager.id,
        provider: "INSTAGRAM",
        externalId: "100",
        label: "Synthetic shared connection",
        visibility: "ORGANIZATION",
        encryptedCredential: "synthetic-envelope",
      },
    });
    const firstSource = (identifier, externalSourceId) =>
      db.monitoringSource.create({
        data: {
          organizationId: org.id,
          ownerId: manager.id,
          connectionId: connection.id,
          provider: "INSTAGRAM",
          identifier,
          externalSourceId,
          visibility: "ORGANIZATION",
          canonicalUrl: "https://www.instagram.com/" + identifier + "/",
          accessState: "AUTHORIZED",
          accessCheckedAt: new Date(),
        },
      });
    const target = await firstSource("matching_fixture", "101");
    const other = await firstSource("different_fixture", "102");
    const definition = { kind: "term", value: "fixture" };
    const topicPath = "/saved-rules/topics";
    assert.equal((await request(outsider, topicPath)).status, 403);
    assert.equal(
      (await request(member, topicPath, "POST", { name: "Synthetic topic" }))
        .status,
      403,
    );
    const createdTopic = await request(manager, topicPath, "POST", {
      name: "موضوع آزمایشی",
    });
    assert.equal(createdTopic.status, 201);
    const topic = await createdTopic.json();
    assert.deepEqual(await (await request(member, topicPath)).json(), [
      { ...topic, canManage: false },
    ]);
    const personalResponse = await request(member, topicPath, "POST", {
      name: topic.name,
      visibility: "PERSONAL",
      description: "Synthetic description",
      tags: ["fixture"],
      priority: 90,
    });
    assert.equal(personalResponse.status, 201);
    const privateTopic = await personalResponse.json();
    const privateHistory = topicPath + "/" + privateTopic.id + "/history";
    assert.equal((await request(manager, privateHistory)).status, 403);
    assert.equal((await request(outsider, privateHistory)).status, 403);
    assert.deepEqual(
      (await (await request(member, privateHistory)).json()).map(
        ({ action }) => action,
      ),
      ["matching.topic_created"],
    );
    assert.ok(
      !(await (await request(manager, topicPath)).json()).some(
        ({ id }) => id === privateTopic.id,
      ),
    );
    assert.equal(
      (
        await request(manager, topicPath + "/" + privateTopic.id, "PATCH", {
          expectedVersion: 1,
          status: "ARCHIVED",
        })
      ).status,
      403,
    );
    const archived = await request(
      member,
      topicPath + "/" + privateTopic.id,
      "PATCH",
      { expectedVersion: 1, status: "ARCHIVED" },
    );
    assert.equal(archived.status, 200);
    assert.equal((await archived.json()).version, 2);
    assert.equal(
      (
        await request(member, topicPath + "/" + privateTopic.id, "PATCH", {
          expectedVersion: 1,
          status: "ACTIVE",
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await request(member, topicPath + "/" + privateTopic.id, "PATCH", {
          expectedVersion: 2,
          status: "ACTIVE",
        })
      ).status,
      200,
    );
    assert.equal(
      (await request(manager, topicPath, "POST", { name: topic.name })).status,
      409,
    );
    const foreignInsert = await request(
      outsider,
      topicPath,
      "POST",
      { name: topic.name },
      foreignOrg.id,
    );
    assert.equal(foreignInsert.status, 201);
    const foreignTopic = await foreignInsert.json();
    assert.ok(
      (
        await (
          await request(outsider, topicPath, "GET", undefined, foreignOrg.id)
        ).json()
      ).some(({ id }) => id === foreignTopic.id),
    );
    const sharedInput = {
      name: "Synthetic shared rule",
      rule: definition,
      visibility: "ORGANIZATION",
      sourceId: target.id,
      topicId: topic.id,
    };
    assert.equal(
      (
        await request(manager, "/saved-rules", "POST", {
          ...sharedInput,
          topicId: foreignTopic.id,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await request(manager, "/saved-rules", "POST", {
          name: "Personal topic denied",
          rule: definition,
          topicId: topic.id,
        })
      ).status,
      403,
    );
    const ownTopicReply = await request(manager, topicPath, "POST", {
      name: "Own private topic",
      visibility: "PERSONAL",
    });
    assert.equal(ownTopicReply.status, 201);
    const ownTopic = await ownTopicReply.json();
    const personalInput = {
      name: "Synthetic scoped personal rule",
      rule: { kind: "term", value: "nonmatchingfixture" },
    };
    assert.equal(
      (
        await request(manager, "/saved-rules", "POST", {
          ...personalInput,
          topicId: privateTopic.id,
        })
      ).status,
      403,
    );
    const personalReply = await request(manager, "/saved-rules", "POST", {
      ...personalInput,
      topicId: ownTopic.id,
    });
    assert.equal(personalReply.status, 201);
    const boundPersonal = await personalReply.json();
    assert.equal(boundPersonal.topicId, ownTopic.id);
    const detachInput = {
      ...personalInput,
      active: true,
      expectedVersion: 1,
      topicId: null,
    };
    const personalPath = "/saved-rules/" + boundPersonal.id;
    assert.equal(
      (await request(member, personalPath, "PATCH", detachInput)).status,
      403,
    );
    const detached = await request(manager, personalPath, "PATCH", detachInput);
    assert.equal(detached.status, 200);
    assert.equal((await detached.json()).topicId, null);
    assert.equal(
      (await request(manager, personalPath, "PATCH", detachInput)).status,
      409,
    );
    assert.deepEqual(
      (
        await (await request(manager, personalPath + "/versions")).json()
      ).versions.map(({ topicId }) => topicId),
      [null, ownTopic.id],
    );
    assert.equal(
      (await request(member, "/saved-rules", "POST", sharedInput)).status,
      403,
    );
    assert.equal(
      (await request(outsider, "/saved-rules", "POST", sharedInput)).status,
      403,
    );
    assert.equal(
      (
        await request(manager, "/saved-rules", "POST", {
          ...sharedInput,
          sourceId: randomUUID(),
        })
      ).status,
      403,
    );
    const created = await request(manager, "/saved-rules", "POST", sharedInput);
    assert.equal(created.status, 201);
    const shared = await created.json();
    assert.equal(shared.visibility, "ORGANIZATION");
    assert.equal(shared.sourceId, target.id);
    assert.equal(shared.topicId, topic.id);
    const privateRule = await request(manager, "/saved-rules", "POST", {
      name: "Synthetic personal rule",
      rule: definition,
    });
    assert.equal(privateRule.status, 201);
    const personal = await privateRule.json();
    assert.equal(personal.visibility, "PERSONAL");
    assert.deepEqual(
      (await (await request(member, "/saved-rules")).json()).map(
        ({ id }) => id,
      ),
      [shared.id],
    );
    assert.equal(
      (await request(member, "/saved-rules/" + personal.id + "/versions"))
        .status,
      403,
    );
    const versionPath = "/saved-rules/" + shared.id;
    const versionInput = {
      name: shared.name,
      active: true,
      expectedVersion: 1,
      rule: definition,
    };
    assert.equal(
      (await request(member, versionPath, "PATCH", versionInput)).status,
      403,
    );
    assert.equal(
      (await request(manager, versionPath, "PATCH", versionInput)).status,
      200,
    );
    assert.equal(
      (await request(manager, versionPath, "PATCH", versionInput)).status,
      409,
    );
    const history = await request(member, versionPath + "/versions");
    assert.equal(history.status, 200);
    const versionHistory = await history.json();
    assert.equal(versionHistory.topicId, topic.id);
    assert.deepEqual(
      versionHistory.versions.map(({ version }) => version),
      [2, 1],
    );

    async function write(source, externalId, observedAt = new Date()) {
      const observation = await app.get(ObservationWriter).write({
        organizationId: org.id,
        sourceId: source.id,
        actorId: manager.id,
        verifiedRemoteId: source.externalSourceId,
        externalId,
        observationKey: "organization-matching-" + externalId,
        observedAt,
        text: "Synthetic fixture fixture #کاوش #كاوش",
        views: 0n,
      });
      return db.monitoringOutbox.findUniqueOrThrow({
        where: {
          organizationId_observationId: {
            organizationId: org.id,
            observationId: observation.observationId,
          },
        },
      });
    }
    const event = await write(target, "123");
    await processObservation(db, event.id);
    await processObservation(db, event.id);
    const otherEvent = await write(other, "124");
    await processObservation(db, otherEvent.id);
    const matches = await request(member, "/matches");
    assert.equal(matches.headers.get("cache-control"), "no-store");
    assert.deepEqual(
      (await matches.json()).map(({ observationId, ruleId, version }) => ({
        observationId,
        ruleId,
        version,
      })),
      [{ observationId: event.observationId, ruleId: shared.id, version: 2 }],
    );
    const topicMatches = "/matches?topicId=" + topic.id;
    const topicArchive = "/content?topicId=" + topic.id;
    const orgTopicPath = topicPath + "/" + topic.id;
    const statsPath = orgTopicPath + "/statistics";
    const frequencyPath = orgTopicPath + "/frequency";
    const trendPath = orgTopicPath + "/trend";
    const topicRanking = orgTopicPath + "/ranking?days=7";
    const topicRanks = await (await request(member, topicRanking)).json();
    assert.deepEqual(
      topicRanks.rankings.map(({ source, factors }) => [
        source.id,
        factors.rules,
      ]),
      [[target.id, 1]],
    );
    const trendResult = await (await request(member, trendPath)).json();
    assert.equal(trendResult.comparison.previous, null);
    assert.equal(trendResult.comparison.change, null);
    const bucketEvidence =
      trendPath +
      "/evidence?" +
      new URLSearchParams({
        from: trendResult.buckets[0].evidenceFrom,
        through: trendResult.buckets[0].evidenceThrough,
      });
    assert.deepEqual(
      (await (await request(member, bucketEvidence)).json()).entries.map(
        ({ id }) => id,
      ),
      [event.observationId],
    );
    assert.equal((await request(outsider, bucketEvidence)).status, 403);
    for (const interval of ["day", "week", "month"]) {
      const trend = await request(
        member,
        trendPath + "?days=7&interval=" + interval,
      );
      assert.equal(trend.status, 200);
      const { buckets } = await trend.json();
      assert.equal(buckets.length, 1);
      assert.equal(buckets[0].observations, 1);
      assert.equal(buckets[0].sources, 1);
      assert.equal(buckets[0].views, "0");
      assert.equal(buckets[0].engagement, null);
      const start = new Date(buckets[0].from);
      assert.equal(start.getUTCHours(), 0);
      if (interval === "week") assert.equal(start.getUTCDay(), 1);
      if (interval === "month") assert.equal(start.getUTCDate(), 1);
    }
    assert.equal((await request(outsider, trendPath)).status, 403);
    assert.equal(
      (await request(member, trendPath + "?interval=year")).status,
      400,
    );
    const frequency = await (
      await request(member, frequencyPath + "?days=7&network=INSTAGRAM")
    ).json();
    assert.equal(frequency.observations, 1);
    assert.deepEqual(frequency.hashtags, [
      { term: "#کاوش", occurrences: 2, observations: 1, sources: 1 },
    ]);
    assert.equal(
      frequency.keywords.find(({ term }) => term === "fixture").occurrences,
      2,
    );
    assert.equal((await request(outsider, frequencyPath)).status, 403);
    assert.equal(
      (
        await (
          await request(member, frequencyPath + "?network=TELEGRAM")
        ).json()
      ).observations,
      0,
    );
    assert.deepEqual(await (await request(member, statsPath)).json(), {
      matchedObservations: 1,
      matchedSources: 1,
    });
    assert.equal((await request(outsider, statsPath)).status, 403);
    assert.equal(
      (
        await request(
          manager,
          topicPath + "/" + privateTopic.id + "/statistics",
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await request(manager, orgTopicPath, "PATCH", {
          expectedVersion: 1,
          status: "ARCHIVED",
        })
      ).status,
      200,
    );
    assert.deepEqual(await (await request(member, topicArchive)).json(), []);
    assert.equal((await request(member, statsPath)).status, 404);
    assert.deepEqual(
      await (await request(member, "/matches?topicId=" + topic.id)).json(),
      [],
    );
    assert.equal(
      (
        await request(manager, orgTopicPath, "PATCH", {
          expectedVersion: 2,
          status: "ACTIVE",
        })
      ).status,
      200,
    );
    assert.deepEqual(
      (await (await request(member, topicArchive)).json()).map(({ id }) => id),
      [event.observationId],
    );
    assert.deepEqual(
      await (
        await request(member, "/content?topicId=" + foreignTopic.id)
      ).json(),
      [],
    );
    assert.equal(
      (
        await request(member, "/content/saved-searches", "POST", {
          name: "Synthetic topic search",
          filters: { topicId: topic.id },
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await request(member, "/content/saved-searches", "POST", {
          name: "Foreign topic search",
          filters: { topicId: foreignTopic.id },
        })
      ).status,
      403,
    );
    assert.equal(
      (await (await request(manager, topicMatches)).json()).length,
      1,
    );
    assert.deepEqual(
      await (
        await request(member, "/matches?topicId=" + foreignTopic.id)
      ).json(),
      [],
    );
    assert.equal(
      (await request(member, "/matches?topicId=invalid")).status,
      400,
    );
    assert.equal(
      await db.observationMatch.count({ where: { ruleId: shared.id } }),
      1,
    );
    assert.equal(
      await db.observationMatch.count({ where: { ruleId: personal.id } }),
      2,
    );
    assert.equal(
      await db.contentObservation.count({ where: { organizationId: org.id } }),
      2,
    );
    assert.equal(
      await db.collectionRun.count({ where: { organizationId: org.id } }),
      0,
    );

    const priorEvent = await write(
      target,
      "9125",
      new Date(Date.now() - 8 * 86400000),
    );
    await processObservation(db, priorEvent.id);
    const compared = await (
      await request(member, trendPath + "?days=7")
    ).json();
    assert.equal(compared.comparison.change.observations.absolute, "0");
    assert.equal(compared.comparison.change.views.percentage, null);
    const priorBucket = compared.previous.buckets[0];
    const priorEvidence =
      trendPath +
      "/evidence?" +
      new URLSearchParams({
        from: priorBucket.evidenceFrom,
        through: priorBucket.evidenceThrough,
      });
    assert.deepEqual(
      (await (await request(member, priorEvidence)).json()).entries.map(
        ({ id }) => id,
      ),
      [priorEvent.observationId],
    );
    for (const [model, id] of [
      [db.socialConnection, connection.id],
      [db.monitoringSource, target.id],
    ]) {
      await model.update({ where: { id }, data: { visibility: "PERSONAL" } });
      assert.equal(
        (await request(member, versionPath + "/versions")).status,
        403,
      );
      assert.deepEqual(await (await request(member, "/matches")).json(), []);
      assert.deepEqual(await (await request(member, topicMatches)).json(), []);
      assert.deepEqual(await (await request(member, topicArchive)).json(), []);
      assert.deepEqual(
        (await (await request(member, bucketEvidence)).json()).entries,
        [],
      );
      assert.deepEqual(
        (await (await request(member, priorEvidence)).json()).entries,
        [],
      );
      assert.deepEqual(
        (await (await request(member, topicRanking)).json()).rankings,
        [],
      );
      assert.equal(
        (await (await request(member, frequencyPath)).json()).observations,
        0,
      );
      assert.deepEqual(
        (await (await request(member, trendPath)).json()).buckets,
        [],
      );
      assert.deepEqual(await (await request(member, statsPath)).json(), {
        matchedObservations: 0,
        matchedSources: 0,
      });
      await model.update({
        where: { id },
        data: { visibility: "ORGANIZATION" },
      });
    }
    const deactivated = await request(manager, versionPath, "PATCH", {
      ...versionInput,
      expectedVersion: 2,
      active: false,
    });
    assert.equal(deactivated.status, 200);
    assert.deepEqual(await (await request(member, "/matches")).json(), []);
    assert.equal(
      await db.auditEvent.count({
        where: {
          organizationId: org.id,
          objectId: shared.id,
          objectType: "matchingRule",
        },
      }),
      3,
    );
    await suite.test(
      "team matches require current membership, publisher authority and independent source access",
      async () => {
        const team = await db.team.create({
          data: { organizationId: org.id, name: "Synthetic matching team" },
        });
        const unrelatedTeam = await db.team.create({
          data: { organizationId: foreignOrg.id, name: team.name },
        });
        const bystander = await actor(org.id);
        const teamPublisher = await actor(org.id);
        for (const [memberActor, roleId] of [
          [teamPublisher, manager.roleId],
          [member, member.roleId],
        ]) {
          await db.teamMembership.create({
            data: {
              organizationId: org.id,
              teamId: team.id,
              userId: memberActor.id,
              roleId,
            },
          });
        }
        const input = {
          rule: definition,
          sourceId: target.id,
          visibility: "TEAM",
          teamId: team.id,
          name: "Synthetic team rule",
        };
        const teamTopicInput = {
          name: topic.name,
          visibility: "TEAM",
          teamId: team.id,
        };
        assert.equal(
          (await request(manager, topicPath, "POST", teamTopicInput)).status,
          403,
        );
        assert.equal(
          (
            await request(teamPublisher, topicPath, "POST", {
              ...teamTopicInput,
              teamId: unrelatedTeam.id,
            })
          ).status,
          403,
        );
        const teamTopicResponse = await request(
          teamPublisher,
          topicPath,
          "POST",
          teamTopicInput,
        );
        assert.equal(teamTopicResponse.status, 201);
        const teamTopic = await teamTopicResponse.json();
        const foreignTeamTopic = await db.matchingTopic.create({
          data: {
            organizationId: foreignOrg.id,
            name: "Foreign team topic",
            visibility: "TEAM",
            teamId: unrelatedTeam.id,
          },
        });
        assert.equal(
          (
            await request(teamPublisher, "/saved-rules", "POST", {
              ...input,
              topicId: foreignTeamTopic.id,
            })
          ).status,
          403,
        );
        const teamStats = topicPath + "/" + teamTopic.id + "/statistics";
        assert.deepEqual(await (await request(member, teamStats)).json(), {
          matchedObservations: 0,
          matchedSources: 0,
        });
        assert.equal((await request(bystander, teamStats)).status, 404);
        assert.ok(
          (await (await request(member, topicPath)).json()).some(
            ({ id }) => id === teamTopic.id,
          ),
        );
        assert.ok(
          !(await (await request(bystander, topicPath)).json()).some(
            ({ id }) => id === teamTopic.id,
          ),
        );
        assert.equal(
          (await request(manager, "/saved-rules", "POST", input)).status,
          403,
        );
        assert.equal(
          (await request(member, "/saved-rules", "POST", input)).status,
          403,
        );
        assert.equal(
          (
            await request(teamPublisher, "/saved-rules", "POST", {
              ...input,
              teamId: unrelatedTeam.id,
            })
          ).status,
          403,
        );
        const created = await request(teamPublisher, "/saved-rules", "POST", {
          ...input,
          topicId: teamTopic.id,
        });
        assert.equal(created.status, 201);
        const teamRule = await created.json();
        assert.equal(teamRule.teamId, team.id);
        const path = "/saved-rules/" + teamRule.id;
        const update = {
          name: teamRule.name,
          active: true,
          expectedVersion: 1,
          rule: definition,
        };
        assert.equal(
          (await request(member, path, "PATCH", update)).status,
          403,
        );
        assert.equal(
          (await request(teamPublisher, path, "PATCH", update)).status,
          200,
        );
        assert.equal(
          (await request(teamPublisher, path, "PATCH", update)).status,
          409,
        );
        const history = await request(member, path + "/versions");
        assert.deepEqual(
          (await history.json()).versions.map(({ version }) => version),
          [2, 1],
        );
        assert.equal(
          (await request(bystander, path + "/versions")).status,
          403,
        );

        const event = await write(target, "125");
        await processObservation(db, event.id);
        await processObservation(db, event.id);
        assert.equal(
          await db.observationMatch.count({ where: { ruleId: teamRule.id } }),
          1,
        );
        const memberMatches = () =>
          request(member, "/matches").then((response) => response.json());
        assert.ok(
          (await memberMatches()).some(({ ruleId }) => ruleId === teamRule.id),
        );
        assert.deepEqual(
          await (await request(bystander, "/matches")).json(),
          [],
        );
        for (const [model, id] of [
          [db.socialConnection, connection.id],
          [db.monitoringSource, target.id],
        ]) {
          await model.update({
            where: { id },
            data: { visibility: "PERSONAL" },
          });
          assert.equal((await request(member, path + "/versions")).status, 403);
          assert.deepEqual(await memberMatches(), []);
          await model.update({
            where: { id },
            data: { visibility: "ORGANIZATION" },
          });
        }
        const membershipKey = (userId) => ({
          organizationId_teamId_userId: {
            organizationId: org.id,
            teamId: team.id,
            userId,
          },
        });
        await db.teamMembership.delete({ where: membershipKey(member.id) });
        assert.equal((await request(member, teamStats)).status, 404);
        assert.ok(
          !(await (await request(member, topicPath)).json()).some(
            ({ id }) => id === teamTopic.id,
          ),
        );
        assert.equal((await request(member, path + "/versions")).status, 403);
        assert.deepEqual(await memberMatches(), []);

        await db.teamMembership.update({
          where: membershipKey(teamPublisher.id),
          data: { roleId: member.roleId },
        });
        assert.equal(
          (
            await request(teamPublisher, path, "PATCH", {
              ...update,
              expectedVersion: 2,
            })
          ).status,
          403,
        );
        const afterRoleRevocation = await write(target, "126");
        await processObservation(db, afterRoleRevocation.id);
        assert.equal(
          await db.observationMatch.count({ where: { ruleId: teamRule.id } }),
          1,
        );
        assert.equal(
          await db.auditEvent.count({
            where: {
              organizationId: org.id,
              objectType: "matchingRule",
              objectId: teamRule.id,
            },
          }),
          2,
        );
      },
    );
    await suite.test(
      "historical matching checks current grants and inserts each version once",
      async () => {
        const created = await request(manager, "/saved-rules", "POST", {
          ...sharedInput,
          name: "Synthetic historical rule",
        });
        assert.equal(created.status, 201);
        const rule = await created.json();
        const path = "/saved-rules/" + rule.id + "/historical";
        const day = new Date().toISOString().slice(0, 10);
        const input = { expectedVersion: 1, from: day, through: day };
        for (const actor of [member, outsider])
          assert.equal((await request(actor, path, "POST", input)).status, 403);
        assert.equal(
          (
            await request(manager, path, "POST", {
              ...input,
              expectedVersion: 2,
            })
          ).status,
          409,
        );
        assert.equal(
          (
            await request(manager, path, "POST", {
              ...input,
              from: "2026-02-30",
              through: "2026-03-01",
            })
          ).status,
          400,
        );
        await db.monitoringSource.update({
          where: { id: target.id },
          data: { accessState: "UNVERIFIED" },
        });
        assert.equal((await request(manager, path, "POST", input)).status, 403);
        await db.monitoringSource.update({
          where: { id: target.id },
          data: { accessState: "AUTHORIZED" },
        });
        await db.socialConnection.update({
          where: { id: connection.id },
          data: { state: "DISCONNECTED", encryptedCredential: null },
        });
        assert.equal((await request(manager, path, "POST", input)).status, 403);
        await db.socialConnection.update({
          where: { id: connection.id },
          data: {
            state: "CONNECTED",
            encryptedCredential: "synthetic-envelope",
          },
        });
        const response = await request(manager, path, "POST", input);
        assert.equal(response.status, 201);
        assert.deepEqual(await response.json(), {
          evaluated: 3,
          matched: 3,
          inserted: 3,
        });
        assert.deepEqual(
          await (await request(manager, path, "POST", input)).json(),
          { evaluated: 3, matched: 3, inserted: 0 },
        );
        const { contentId, versionId } =
          await db.contentObservation.findUniqueOrThrow({
            where: { id: event.observationId },
            select: { contentId: true, versionId: true },
          });
        await db.contentObservation.createMany({
          data: Array.from({ length: 1051 }, (_, index) => ({
            organizationId: org.id,
            contentId,
            versionId,
            observationKey: "historical-limit-" + index,
            observedAt: new Date("2025-01-01T12:00:00Z"),
          })),
        });
        assert.equal(
          (
            await request(manager, path, "POST", {
              ...input,
              from: "2025-01-01",
              through: "2025-01-01",
            })
          ).status,
          413,
        );
        assert.equal(
          (
            await request(manager, path, "POST", {
              ...input,
              from: "2025-01-01",
              through: "2025-02-01",
            })
          ).status,
          400,
        );
        assert.equal(
          await db.observationMatch.count({ where: { ruleId: rule.id } }),
          3,
        );
        assert.equal(
          await db.auditEvent.count({
            where: {
              organizationId: org.id,
              objectId: rule.id,
              action: "matching.rule_historical_evaluated",
            },
          }),
          2,
        );
        const history = await request(manager, path);
        assert.equal(history.status, 200);
        assert.equal(history.headers.get("cache-control"), "no-store");
        const runs = await history.json();
        assert.equal(runs.length, 2);
        assert.deepEqual(runs.map(({ inserted }) => inserted).sort(), [0, 3]);
        assert.ok(
          runs.every(
            (run) =>
              run.from === day && run.through === day && run.version === 1,
          ),
        );
        assert.equal((await request(member, path)).status, 403);
        assert.equal((await request(outsider, path)).status, 403);
        const createdAt = new Date("2025-01-01T00:00:00Z");
        await db.historicalMatchingRun.createMany({
          data: Array.from({ length: 20 }, () => ({
            organizationId: org.id,
            ruleId: rule.id,
            version: 1,
            from: createdAt,
            through: createdAt,
            createdAt,
            evaluated: 0,
            matched: 0,
            inserted: 0,
          })),
        });
        const firstPageReply = await request(manager, path);
        const firstPage = await firstPageReply.json();
        const cursor = firstPageReply.headers.get("x-next-history-cursor");
        assert.equal(firstPage.length, 20);
        assert.equal(cursor, firstPage.at(-1).id);
        const secondPath = path + "?before=" + cursor;
        const secondPageReply = await request(manager, secondPath);
        assert.equal(
          secondPageReply.headers.get("x-next-history-cursor"),
          null,
        );
        const secondPage = await secondPageReply.json();
        assert.equal(secondPage.length, 2);
        assert.equal(
          new Set([...firstPage, ...secondPage].map(({ id }) => id)).size,
          22,
        );
        assert.equal(
          (await request(manager, path + "?before=" + randomUUID())).status,
          400,
        );
        await db.monitoringSource.update({
          where: { id: target.id },
          data: { accessState: "UNVERIFIED" },
        });
        assert.equal((await request(manager, path)).status, 403);
        assert.equal((await request(manager, secondPath)).status, 403);
        await db.monitoringSource.update({
          where: { id: target.id },
          data: { accessState: "AUTHORIZED" },
        });
        await db.socialConnection.update({
          where: { id: connection.id },
          data: { state: "DISCONNECTED", encryptedCredential: null },
        });
        assert.equal((await request(manager, path)).status, 403);
        assert.equal((await request(manager, secondPath)).status, 403);
        assert.equal(
          await db.collectionRun.count({ where: { organizationId: org.id } }),
          0,
        );
      },
    );
    await suite.test(
      "durable replay captures input and fences stale or revoked work",
      async () => {
        await db.socialConnection.update({
          where: { id: connection.id },
          data: {
            state: "CONNECTED",
            encryptedCredential: "synthetic-envelope",
          },
        });
        const rule = await db.matchingRule.findFirstOrThrow({
          where: { organizationId: org.id, name: "Synthetic historical rule" },
        });
        const path = "/saved-rules/" + rule.id + "/historical-jobs";
        const input = {
          expectedVersion: rule.currentVersion,
          from: "2025-01-01",
          through: "2025-01-01",
          key: randomUUID(),
        };
        assert.equal((await request(member, path, "POST", input)).status, 403);
        assert.equal((await request(outsider, path)).status, 403);
        const pending = await request(manager, path, "POST", input);
        assert.equal(pending.status, 201);
        const job = await pending.json();
        assert.equal(job.status, "QUEUED");
        assert.equal(
          (await (await request(manager, path, "POST", input)).json()).id,
          job.id,
        );
        const dispatched = [];
        await dispatchHistoricalMatchingJobs(db, (id, generation) =>
          dispatched.push([id, generation]),
        );
        assert.ok(
          dispatched.some(
            ([id, generation]) => id === job.id && generation === 0,
          ),
        );
        await runHistoricalMatchingJob(db, job.id, 0);
        await runHistoricalMatchingJob(db, job.id, 0);
        const partial = await db.historicalMatchingJob.findUniqueOrThrow({
          where: { id: job.id },
        });
        assert.equal(partial.status, "QUEUED");
        assert.equal(partial.processed, 100);
        assert.equal(
          await db.historicalMatchingRun.count({ where: { jobId: job.id } }),
          0,
        );
        assert.equal(
          await db.observationMatch.count({ where: { ruleId: rule.id } }),
          3,
        );
        await db.historicalMatchingJob.update({
          where: { id: job.id },
          data: {
            status: "RUNNING",
            attempts: 1,
            generation: 2,
            leaseToken: randomUUID(),
            leaseUntil: new Date(Date.now() - 1000),
          },
        });
        await runHistoricalMatchingJob(db, job.id, 1);
        assert.equal(
          (
            await db.historicalMatchingJob.findUniqueOrThrow({
              where: { id: job.id },
            })
          ).processed,
          100,
        );
        const recoveredDispatch = [];
        await dispatchHistoricalMatchingJobs(db, (id, generation) =>
          recoveredDispatch.push([id, generation]),
        );
        assert.ok(
          recoveredDispatch.some(
            ([id, generation]) => id === job.id && generation === 2,
          ),
        );
        await runHistoricalMatchingJob(db, job.id, 2);
        assert.equal(
          await db.historicalMatchingRun.count({ where: { jobId: job.id } }),
          0,
        );
        for (let generation = 3; generation <= 10; generation++) {
          await runHistoricalMatchingJob(db, job.id, generation);
          assert.equal(
            await db.historicalMatchingRun.count({ where: { jobId: job.id } }),
            0,
          );
        }
        await runHistoricalMatchingJob(db, job.id, 11);
        const completed = await db.historicalMatchingJob.findUniqueOrThrow({
          where: { id: job.id },
        });
        assert.equal(completed.status, "SUCCEEDED");
        assert.equal(completed.inserted, 1051);
        assert.equal(
          await db.historicalMatchingRun.count({ where: { jobId: job.id } }),
          1,
        );
        assert.equal(
          (await (await request(manager, path)).json())[0].id,
          job.id,
        );

        for (const resource of ["source", "connection"]) {
          const reply = await request(manager, path, "POST", {
            ...input,
            key: randomUUID(),
          });
          assert.equal(reply.status, 201);
          const next = await reply.json();
          await runHistoricalMatchingJob(db, next.id, 0);
          if (resource === "source")
            await db.monitoringSource.update({
              where: { id: target.id },
              data: { accessState: "UNVERIFIED" },
            });
          else
            await db.socialConnection.update({
              where: { id: connection.id },
              data: { state: "DISCONNECTED", encryptedCredential: null },
            });
          assert.equal((await request(manager, path)).status, 403);
          await runHistoricalMatchingJob(db, next.id, 1);
          const denied = await db.historicalMatchingJob.findUniqueOrThrow({
            where: { id: next.id },
          });
          assert.equal(denied.status, "FAILED");
          assert.equal(denied.failureCode, "ACCESS_REVOKED");
          assert.equal(
            await db.historicalMatchingRun.count({ where: { jobId: next.id } }),
            0,
          );
          if (resource === "source")
            await db.monitoringSource.update({
              where: { id: target.id },
              data: { accessState: "AUTHORIZED" },
            });
          else
            await db.socialConnection.update({
              where: { id: connection.id },
              data: {
                state: "CONNECTED",
                encryptedCredential: "synthetic-envelope",
              },
            });
        }
        for (const status of ["QUEUED", "RUNNING"]) {
          const created = await request(manager, path, "POST", {
            ...input,
            key: randomUUID(),
          });
          assert.equal(created.status, 201);
          const original = await created.json();
          const control = path + "/" + original.id;
          if (status === "QUEUED")
            await runHistoricalMatchingJob(db, original.id, 0);
          if (status === "RUNNING")
            await db.historicalMatchingJob.update({
              where: { id: original.id },
              data: {
                status,
                attempts: 1,
                leaseToken: randomUUID(),
                leaseUntil: new Date(Date.now() + 60_000),
              },
            });
          assert.equal(
            (await request(member, control + "/cancel", "POST", {})).status,
            403,
          );
          await db.monitoringSource.update({
            where: { id: target.id },
            data: { accessState: "UNVERIFIED" },
          });
          assert.equal(
            (await request(manager, control + "/cancel", "POST", {})).status,
            403,
          );
          await db.monitoringSource.update({
            where: { id: target.id },
            data: { accessState: "AUTHORIZED" },
          });
          const cancelled = await request(
            manager,
            control + "/cancel",
            "POST",
            {},
          );
          assert.equal(cancelled.status, 201);
          assert.equal((await cancelled.json()).status, "CANCELLED");
          assert.deepEqual(
            (
              await db.historicalMatchingJob.findUniqueOrThrow({
                where: { id: original.id },
              })
            ).staged,
            [],
          );
          await runHistoricalMatchingJob(
            db,
            original.id,
            status === "RUNNING" ? 1 : 0,
          );
          assert.equal(
            await db.historicalMatchingRun.count({
              where: { jobId: original.id },
            }),
            0,
          );
          const retryInput = { key: randomUUID() };
          await db.socialConnection.update({
            where: { id: connection.id },
            data: { state: "DISCONNECTED", encryptedCredential: null },
          });
          assert.equal(
            (await request(manager, control + "/retry", "POST", retryInput))
              .status,
            403,
          );
          await db.socialConnection.update({
            where: { id: connection.id },
            data: {
              state: "CONNECTED",
              encryptedCredential: "synthetic-envelope",
            },
          });
          const retried = await request(
            manager,
            control + "/retry",
            "POST",
            retryInput,
          );
          assert.equal(retried.status, 201);
          const retry = await retried.json();
          assert.equal(retry.retryOfId, original.id);
          assert.equal(
            (
              await (
                await request(manager, control + "/retry", "POST", retryInput)
              ).json()
            ).id,
            retry.id,
          );
          for (let generation = 0; generation <= 10; generation++) {
            await runHistoricalMatchingJob(db, retry.id, generation);
          }
          assert.equal(
            (
              await db.historicalMatchingJob.findUniqueOrThrow({
                where: { id: retry.id },
              })
            ).status,
            "SUCCEEDED",
          );
        }
        const stale = await (
          await request(manager, path, "POST", { ...input, key: randomUUID() })
        ).json();
        await db.matchingRule.update({
          where: { id: rule.id },
          data: { currentVersion: { increment: 1 } },
        });
        await runHistoricalMatchingJob(db, stale.id, 0);
        assert.equal(
          (
            await db.historicalMatchingJob.findUniqueOrThrow({
              where: { id: stale.id },
            })
          ).failureCode,
          "RULE_CHANGED",
        );
        assert.equal(
          await db.collectionRun.count({ where: { organizationId: org.id } }),
          0,
        );
      },
    );
  },
);
