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
    const rankingPolicies = "/intelligence/ranking-policies";
    const scopedPolicies = rankingPolicies + "?topicId=" + topic.id;
    const topicQuery = "?topicId=" + topic.id;
    const baseWeights = { posts: 4, rules: 2, recency: 1 };
    const topicWeights = { posts: 9, rules: 0, recency: 0 };
    const basePolicy = await request(
      manager,
      rankingPolicies,
      "POST",
      baseWeights,
    );
    assert.equal(basePolicy.status, 201);
    assert.equal(
      (
        await request(member, rankingPolicies, "POST", {
          ...topicWeights,
          topicId: topic.id,
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await request(manager, rankingPolicies, "POST", {
          ...topicWeights,
          topicId: foreignTopic.id,
        })
      ).status,
      404,
    );
    const scopedPolicy = await request(manager, rankingPolicies, "POST", {
      ...topicWeights,
      topicId: topic.id,
    });
    assert.equal(scopedPolicy.status, 201);
    const policy = await scopedPolicy.json();
    assert.equal(
      (await (await request(manager, scopedPolicies)).json()).versions[0]
        .version,
      policy.version,
    );
    assert.equal((await request(member, scopedPolicies)).status, 404);
    assert.equal(
      (await (await request(manager, rankingPolicies)).json()).versions[0]
        .topicId,
      null,
    );
    assert.equal(
      (await (await request(member, topicRanking)).json()).policyVersion,
      policy.version,
    );
    const scheduledPolicy = await request(manager, rankingPolicies, "POST", {
      ...topicWeights,
      posts: 10,
      topicId: topic.id,
      effectiveAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    assert.equal(scheduledPolicy.status, 201);
    assert.equal(
      (await (await request(member, topicRanking)).json()).policyVersion,
      policy.version,
    );
    const evaluationPath = "/intelligence/ranking-evaluations";
    const savedTopicRanking = await request(
      member,
      evaluationPath + topicQuery,
      "POST",
    );
    assert.equal(savedTopicRanking.status, 201);
    const evaluation = await savedTopicRanking.json();
    const evaluationDetail = evaluationPath + "/" + evaluation.id;
    assert.equal(evaluation.result.policyVersion, policy.version);
    assert.equal(evaluation.result.topicId, topic.id);
    assert.equal(evaluation.result.rankings[0].score, 9);
    assert.deepEqual(evaluation.result.rankings[0].popularity, {
      views: { total: "0", postsWithMetric: 1 },
      engagement: { total: null, postsWithMetric: 0 },
    });
    assert.deepEqual(evaluation.result.rankings[0].evidenceObservationIds, [
      event.observationId,
    ]);
    assert.deepEqual(
      await (await request(member, evaluationDetail)).json(),
      evaluation,
    );
    assert.equal((await request(manager, evaluationDetail)).status, 404);
    assert.equal(
      (await request(member, evaluationPath + "?topicId=" + foreignTopic.id))
        .status,
      404,
    );
    assert.deepEqual(
      (
        await (await request(member, evaluationPath + topicQuery)).json()
      ).evaluations.map(({ id }) => id),
      [evaluation.id],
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
    const archivalFilters = new URLSearchParams({
      paged: "true",
      topicId: topic.id,
      source: target.id,
      ruleId: shared.id,
      provider: "INSTAGRAM",
      observedStart: trendResult.buckets[0].evidenceFrom,
      observedEnd: trendResult.buckets[0].evidenceThrough,
    });
    const analyticalArchive = "/content?" + archivalFilters;
    const analyticalObservation =
      analyticalArchive + "&observation=" + event.observationId;
    for (const path of [analyticalArchive, analyticalObservation]) {
      const archive = await request(member, path);
      assert.equal(archive.status, 200);
      assert.deepEqual(
        (await archive.json()).entries.map(({ id }) => id),
        [event.observationId],
      );
      assert.equal((await request(outsider, path)).status, 403);
    }
    const changedRule = new URLSearchParams(archivalFilters);
    changedRule.set("ruleId", randomUUID());
    assert.deepEqual(
      await (await request(member, "/content?" + changedRule)).json(),
      { entries: [], next: null },
    );
    const badWindow = new URLSearchParams(archivalFilters);
    badWindow.set("observedEnd", badWindow.get("observedStart"));
    assert.equal((await request(member, "/content?" + badWindow)).status, 400);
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
    const frequencyCompared = await (
      await request(
        member,
        frequencyPath +
          "?days=7&compare=previous&network=INSTAGRAM&source=" +
          target.id +
          "&rule=" +
          shared.id,
      )
    ).json();
    assert.equal(frequencyCompared.hashtags[0].previousOccurrences, 2);
    assert.equal(
      frequencyCompared.previous.keywords.find(({ term }) => term === "fixture")
        .previousOccurrences,
      2,
    );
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
    const filters = new URLSearchParams({
      network: "INSTAGRAM",
      source: target.id,
      rule: shared.id,
    });
    const filteredTrend = await (
      await request(member, trendPath + "?days=7&" + filters)
    ).json();
    assert.equal(filteredTrend.previous.buckets[0].observations, 1);
    const wrongNetwork = new URLSearchParams(filters);
    wrongNetwork.set("network", "TELEGRAM");
    assert.deepEqual(
      (await (await request(member, trendPath + "?" + wrongNetwork)).json())
        .buckets,
      [],
    );
    const wrongRule = new URLSearchParams(filters);
    wrongRule.set("rule", personal.id);
    assert.deepEqual(
      (await (await request(member, priorEvidence + "&" + wrongRule)).json())
        .entries,
      [],
    );
    const priorSnapshot = await db.contentObservation.findUniqueOrThrow({
      where: { id: priorEvent.observationId },
      select: { contentId: true, versionId: true, observedAt: true },
    });
    const pageIds = Array.from({ length: 20 }, () => randomUUID());
    const popularityRanking = "/intelligence/rankings?topicId=" + topic.id;
    const priorScore = (await (await request(member, popularityRanking)).json())
      .rankings[0].score;
    await db.contentObservation.createMany({
      data: pageIds.map((id, index) => ({
        ...priorSnapshot,
        observedAt: new Date(+priorSnapshot.observedAt + index + 1),
        views: index === 19 ? 7n : 100n,
        engagement: index === 19 ? null : 100n,
        id,
        organizationId: org.id,
        observationKey: "trend-evidence-" + id,
      })),
    });
    await db.observationMatch.createMany({
      data: pageIds.map((observationId) => ({
        organizationId: org.id,
        observationId,
        ruleId: shared.id,
        version: 2,
        spans: [],
      })),
    });
    const popularity = (await (await request(member, popularityRanking)).json())
      .rankings[0];
    assert.equal(popularity.score, priorScore);
    assert.deepEqual(popularity.popularity, {
      views: { total: "7", postsWithMetric: 2 },
      engagement: { total: null, postsWithMetric: 0 },
    });
    const filteredEvidence = priorEvidence + "&" + filters;
    const firstEvidence = await (
      await request(member, filteredEvidence)
    ).json();
    assert.equal(firstEvidence.entries.length, 20);
    const after = "&after=" + encodeURIComponent(firstEvidence.next);
    const lastEvidence = await (
      await request(member, filteredEvidence + after)
    ).json();
    assert.equal(lastEvidence.next, null);
    assert.equal(
      new Set(
        [...firstEvidence.entries, ...lastEvidence.entries].map(({ id }) => id),
      ).size,
      21,
    );
    assert.equal(
      (await request(manager, filteredEvidence + after)).status,
      400,
    );
    assert.equal(
      (await request(member, priorEvidence + "&" + wrongNetwork + after))
        .status,
      400,
    );

    const currentSnapshot = await db.contentObservation.findUniqueOrThrow({
      where: { id: event.observationId },
      select: { contentId: true, observedAt: true },
    });
    const publication = "2024-12-14";
    await db.collectedContent.update({
      where: { id: currentSnapshot.contentId },
      data: { publishedAt: new Date(publication + "T12:00:00Z") },
    });
    const observationDay = currentSnapshot.observedAt
      .toISOString()
      .slice(0, 10);
    const expressionScope =
      frequencyPath +
      "?" +
      new URLSearchParams({
        ...Object.fromEntries(filters),
        compare: "previous",
        observedFrom: observationDay,
        observedThrough: observationDay,
        publishedFrom: publication,
        publishedThrough: publication,
      });
    const expressionEvidence =
      expressionScope +
      "&kind=hashtags&period=current&term=" +
      encodeURIComponent("#کاوش");
    const keywordEvidence =
      expressionScope + "&kind=keywords&period=current&term=fixture";
    const datedFrequency = await (
      await request(member, expressionScope)
    ).json();
    assert.equal(datedFrequency.observations, 1);
    assert.equal(datedFrequency.hashtags[0].occurrences, 2);
    assert.equal(datedFrequency.previous.observations, 0);
    for (const [kind, expression] of [
      ["phrase", "fixture fixture"],
      ["keyword", "fixture"],
      ["hashtag", "#كاوش"],
    ]) {
      const query =
        "&" + new URLSearchParams({ expressionKind: kind, expression });
      assert.equal(
        (await (await request(member, expressionScope + query)).json())
          .observations,
        1,
      );
      assert.equal(
        (await (await request(member, expressionEvidence + query)).json())
          .entries.length,
        1,
      );
    }
    const nonExact =
      "&expressionKind=phrase&expression=" +
      encodeURIComponent("ixture fixture");
    assert.equal(
      (await (await request(member, expressionScope + nonExact)).json())
        .observations,
      0,
    );
    assert.deepEqual(
      (await (await request(member, expressionEvidence + nonExact)).json())
        .entries,
      [],
    );

    for (const path of [expressionEvidence, keywordEvidence]) {
      const evidence = await request(member, path);
      assert.equal(evidence.status, 200);
      const { entries } = await evidence.json();
      assert.deepEqual(
        entries.map(({ id }) => id),
        [event.observationId],
      );
      assert.equal(entries[0].publishedAt, publication + "T12:00:00.000Z");
    }
    const adjacent = await (
      await request(
        member,
        expressionScope.replaceAll(publication, "2024-12-15"),
      )
    ).json();
    assert.equal(adjacent.observations, 0);
    assert.equal(
      (await request(member, frequencyPath + "?observedFrom=2025-02-29"))
        .status,
      400,
    );
    assert.equal((await request(outsider, expressionEvidence)).status, 403);
    const previousExpression =
      frequencyPath +
      "?" +
      new URLSearchParams({
        ...Object.fromEntries(filters),
        days: "7",
        asOf: compared.through,
        kind: "hashtags",
        period: "previous",
        term: "#کاوش",
      });
    const firstTermPage = await (
      await request(member, previousExpression)
    ).json();
    assert.equal(firstTermPage.entries.length, 20);
    const termPageURL =
      previousExpression + "&after=" + encodeURIComponent(firstTermPage.next);
    const lastTermPage = await (await request(member, termPageURL)).json();
    assert.equal(lastTermPage.entries.length, 1);
    assert.equal(lastTermPage.next, null);
    assert.equal((await request(manager, termPageURL)).status, 404);
    assert.equal(
      (
        await request(
          member,
          termPageURL.replace("kind=hashtags", "kind=keywords"),
        )
      ).status,
      404,
    );
    const rankedArchive = new URLSearchParams(archivalFilters);
    rankedArchive.set("rankedKind", "hashtags");
    rankedArchive.set("rankedTerm", "#كاوش");
    rankedArchive.set("observedStart", compared.previous.from);
    rankedArchive.set("observedEnd", compared.previous.through);
    const rankedPath = "/content?" + rankedArchive;
    const currentRanked = new URLSearchParams(archivalFilters);
    currentRanked.set("rankedKind", "keywords");
    currentRanked.set("rankedTerm", "fixture");
    currentRanked.set("expression", "#كاوش");
    currentRanked.set("expressionKind", "hashtag");
    currentRanked.set("publishedFrom", publication);
    currentRanked.set("publishedThrough", publication);
    const currentRankedPath = "/content?" + currentRanked;
    const currentRankedPage = await request(member, currentRankedPath);
    assert.equal(currentRankedPage.status, 200);
    assert.deepEqual(
      (await currentRankedPage.json()).entries.map(({ id }) => id),
      [event.observationId],
    );
    assert.deepEqual(
      await (
        await request(
          member,
          currentRankedPath.replace("rankedTerm=fixture", "rankedTerm=ixture"),
        )
      ).json(),
      { entries: [], next: null },
    );
    const savedPath = "/content/saved-searches";
    const savedFilters = Object.fromEntries(currentRanked);
    delete savedFilters.paged;
    const inputRankedSearch = {
      name: "Synthetic ranked archive",
      filters: savedFilters,
    };
    const createdRankedSearch = await request(
      member,
      savedPath,
      "POST",
      inputRankedSearch,
    );
    assert.equal(createdRankedSearch.status, 201);
    const savedRankedSearch = await createdRankedSearch.json();
    const savedRankedPath = savedPath + "/" + savedRankedSearch.id;
    assert.deepEqual(savedRankedSearch.filters, {
      ...savedFilters,
      expression: "#کاوش",
    });
    assert.equal((await request(manager, savedRankedPath)).status, 404);
    assert.deepEqual(
      await (await request(member, savedRankedPath)).json(),
      savedRankedSearch,
    );
    assert.equal(
      (
        await request(member, savedPath, "POST", {
          ...inputRankedSearch,
          filters: { ...savedFilters, rankedTerm: "ixture" },
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await request(member, savedPath, "POST", {
          ...inputRankedSearch,
          filters: { ...savedFilters, observation: event.observationId },
        })
      ).status,
      400,
    );
    const rankedPageIds = Array.from({ length: 31 }, () => randomUUID());
    await db.contentObservation.createMany({
      data: rankedPageIds.map((id, index) => ({
        ...priorSnapshot,
        observedAt: new Date(+priorSnapshot.observedAt + 100 + index),
        id,
        organizationId: org.id,
        observationKey: "ranked-archive-" + id,
      })),
    });
    await db.observationMatch.createMany({
      data: rankedPageIds.map((observationId) => ({
        organizationId: org.id,
        observationId,
        ruleId: shared.id,
        version: 2,
        spans: [],
      })),
    });
    try {
      const firstRanked = await request(member, rankedPath);
      assert.equal(firstRanked.status, 200);
      const rankedRows = await firstRanked.json();
      assert.equal(rankedRows.entries.length, 50);
      assert.ok(rankedRows.next);
      const next = "&after=" + encodeURIComponent(rankedRows.next);
      const finalRanked = await request(member, rankedPath + next);
      assert.equal(finalRanked.status, 200);
      const finalRows = await finalRanked.json();
      assert.equal(finalRows.entries.length, 2);
      assert.equal(finalRows.next, null);
      assert.equal(
        new Set(
          [...rankedRows.entries, ...finalRows.entries].map(({ id }) => id),
        ).size,
        52,
      );
      assert.equal((await request(manager, rankedPath + next)).status, 400);
      assert.equal(
        (
          await request(
            member,
            rankedPath.replace("provider=INSTAGRAM", "provider=TELEGRAM") +
              next,
          )
        ).status,
        400,
      );
    } finally {
      await db.observationMatch.deleteMany({
        where: { observationId: { in: rankedPageIds } },
      });
      await db.contentObservation.deleteMany({
        where: { id: { in: rankedPageIds } },
      });
    }

    for (const [model, id] of [
      [db.socialConnection, connection.id],
      [db.monitoringSource, target.id],
    ]) {
      await model.update({ where: { id }, data: { visibility: "PERSONAL" } });
      assert.equal((await request(member, savedRankedPath)).status, 404);
      assert.ok(
        !(await (await request(member, savedPath)).json()).some(
          (row) => row.id === savedRankedSearch.id,
        ),
      );
      assert.equal(
        (await request(member, savedPath, "POST", inputRankedSearch)).status,
        404,
      );
      assert.equal((await request(member, evaluationDetail)).status, 404);
      for (const path of [expressionEvidence, keywordEvidence]) {
        const deniedEvidence = await request(member, path);
        assert.equal(deniedEvidence.status, 200);
        assert.deepEqual((await deniedEvidence.json()).entries, []);
      }
      assert.equal(
        (await request(member, filteredEvidence + after)).status,
        404,
      );
      assert.deepEqual(
        (await (await request(member, evaluationPath + topicQuery)).json())
          .evaluations,
        [],
      );
      assert.equal(
        (await request(member, versionPath + "/versions")).status,
        403,
      );
      assert.deepEqual(await (await request(member, "/matches")).json(), []);
      assert.deepEqual(await (await request(member, topicMatches)).json(), []);
      assert.deepEqual(await (await request(member, topicArchive)).json(), []);
      for (const path of [
        analyticalArchive,
        analyticalObservation,
        rankedPath,
        currentRankedPath,
      ])
        assert.deepEqual(await (await request(member, path)).json(), {
          entries: [],
          next: null,
        });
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
      assert.equal((await request(member, savedRankedPath)).status, 200);
    }
    const deactivated = await request(manager, versionPath, "PATCH", {
      ...versionInput,
      expectedVersion: 2,
      active: false,
    });
    assert.equal(deactivated.status, 200);
    assert.equal((await request(member, savedRankedPath)).status, 404);
    assert.deepEqual(await (await request(member, currentRankedPath)).json(), {
      entries: [],
      next: null,
    });
    assert.deepEqual(
      await (await request(member, analyticalObservation)).json(),
      {
        entries: [],
        next: null,
      },
    );
    assert.equal((await request(member, evaluationDetail)).status, 404);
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
        const teamArchivePath =
          "/content?" +
          new URLSearchParams({
            topicId: teamTopic.id,
            ruleId: teamRule.id,
            observation: event.observationId,
          });
        const teamArchive = async (viewer) => {
          const response = await request(viewer, teamArchivePath);
          assert.equal(response.status, 200);
          return (await response.json()).map(({ id }) => id);
        };
        assert.deepEqual(await teamArchive(member), [event.observationId]);
        assert.deepEqual(await teamArchive(bystander), []);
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
          assert.deepEqual(await teamArchive(member), []);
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
        assert.deepEqual(await teamArchive(member), []);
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
          data: Array.from({ length: 2051 }, (_, index) => ({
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
        const jobCenter = async (actor) =>
          (await request(actor, "/monitoring-jobs")).json();
        const listed = (await jobCenter(manager)).find(
          ({ id }) => id === job.id,
        );
        assert.equal(listed.kind, "HISTORICAL_MATCHING");
        assert.equal(listed.status, "QUEUED");
        assert.equal(listed.ruleId, rule.id);
        assert.equal(listed.sourceId, target.id);
        assert.equal("observationIds" in listed, false);
        assert.equal(
          (await jobCenter(member)).some(({ id }) => id === job.id),
          false,
        );
        assert.equal(
          (await jobCenter(outsider)).some(({ id }) => id === job.id),
          false,
        );
        const historyDate = new Date("2025-01-03T08:30:00Z");
        const historyRows = Array.from({ length: 53 }, () => ({
          id: randomUUID(),
          organizationId: org.id,
          actorId: manager.id,
          ruleId: rule.id,
          version: rule.currentVersion,
          sourceId: target.id,
          from: new Date("2025-01-01T00:00:00Z"),
          through: new Date("2025-01-01T00:00:00Z"),
          key: randomUUID(),
          correlationId: randomUUID(),
          observationIds: [],
          status: "SUCCEEDED",
          evaluated: 0,
          matched: 0,
          inserted: 0,
          createdAt: historyDate,
          finishedAt: historyDate,
        }));
        await db.historicalMatchingJob.createMany({ data: historyRows });
        const historyPath =
          "/monitoring-jobs?kind=HISTORICAL_MATCHING&status=SUCCEEDED&date=2025-01-03&limit=50";
        const historyPage = await (await request(manager, historyPath)).json();
        assert.equal(historyPage.items.length, 50);
        assert.ok(historyPage.next);
        const followingPath = historyPath + "&after=" + historyPage.next;
        const following = await (await request(manager, followingPath)).json();
        assert.equal(following.items.length, 3);
        assert.equal(following.next, null);
        assert.deepEqual(
          [...historyPage.items, ...following.items].map(({ id }) => id),
          historyRows
            .map(({ id }) => id)
            .sort()
            .reverse(),
        );
        assert.equal((await request(member, followingPath)).status, 400);
        assert.equal(
          (await request(manager, followingPath + "&q=changed-filter")).status,
          400,
        );
        for (const [model, id, revoked, restored] of [
          [
            db.monitoringSource,
            target.id,
            { accessState: "UNVERIFIED" },
            { accessState: "AUTHORIZED" },
          ],
          [
            db.socialConnection,
            connection.id,
            { state: "DISCONNECTED", encryptedCredential: null },
            {
              state: "CONNECTED",
              encryptedCredential: "synthetic-envelope",
            },
          ],
        ]) {
          await model.update({ where: { id }, data: revoked });
          assert.deepEqual(
            await (await request(manager, followingPath)).json(),
            {
              items: [],
              next: null,
            },
          );
          await model.update({ where: { id }, data: restored });
        }
        for (const query of [
          "date=2025-02-29",
          "limit=51",
          "after=bad",
          "kind=UNKNOWN",
        ])
          assert.equal(
            (await request(manager, "/monitoring-jobs?" + query)).status,
            400,
          );
        const byCorrelation = await (
          await request(
            manager,
            historyPath + "&q=" + historyRows[0].correlationId,
          )
        ).json();
        assert.deepEqual(
          byCorrelation.items.map(({ id }) => id),
          [historyRows[0].id],
        );
        const bySource = await (
          await request(
            manager,
            historyPath + "&q=" + encodeURIComponent(target.identifier),
          )
        ).json();
        assert.deepEqual(bySource.items, historyPage.items);
        assert.ok(bySource.next);
        assert.notEqual(bySource.next, historyPage.next);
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
        assert.equal(partial.selectedCount, 2051);
        const duringProcessing = await (
          await request(manager, "/monitoring-jobs?limit=1&q=" + job.id)
        ).json();
        assert.equal(duringProcessing.items[0].processed, 100);
        assert.equal(duringProcessing.items[0].selectedCount, 2051);
        assert.deepEqual(partial.observationIds, []);
        const segments = await db.historicalMatchingSegment.findMany({
          where: { organizationId: org.id, jobId: job.id },
          orderBy: { offset: "asc" },
        });
        assert.equal(segments.length, 21);
        assert.equal(segments[0].matches.length, 100);
        assert.equal(segments[20].observationIds.length, 51);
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
        for (let generation = 3; generation <= 20; generation++) {
          await runHistoricalMatchingJob(db, job.id, generation);
          assert.equal(
            await db.historicalMatchingRun.count({ where: { jobId: job.id } }),
            0,
          );
        }
        await runHistoricalMatchingJob(db, job.id, 21);
        const completed = await db.historicalMatchingJob.findUniqueOrThrow({
          where: { id: job.id },
        });
        assert.equal(completed.status, "SUCCEEDED");
        assert.equal(completed.inserted, 2051);
        assert.equal(
          await db.historicalMatchingSegment.count({
            where: {
              organizationId: org.id,
              jobId: job.id,
              matches: { equals: [] },
            },
          }),
          21,
        );
        assert.equal(
          await db.historicalMatchingRun.count({ where: { jobId: job.id } }),
          1,
        );
        assert.equal(
          (await (await request(manager, path)).json())[0].id,
          job.id,
        );

        const quotaFixtures = Array.from({ length: 11 }, () => ({
          id: randomUUID(),
          organizationId: org.id,
          actorId: member.id,
          ruleId: rule.id,
          version: rule.currentVersion,
          sourceId: target.id,
          from: new Date("2025-01-02T00:00:00Z"),
          through: new Date("2025-01-02T00:00:00Z"),
          key: randomUUID(),
          correlationId: randomUUID(),
          observationIds: [],
        }));
        await db.historicalMatchingJob.createMany({ data: quotaFixtures });
        const contenders = await Promise.all(
          [randomUUID(), randomUUID()].map((key) =>
            request(manager, path, "POST", {
              ...input,
              from: "2025-01-02",
              through: "2025-01-02",
              key,
            }),
          ),
        );
        assert.deepEqual(
          contenders.map(({ status }) => status).sort(),
          [201, 409],
        );
        const admitted = await contenders
          .find(({ status }) => status === 201)
          .json();
        assert.equal(
          (
            await request(
              manager,
              path + "/" + admitted.id + "/cancel",
              "POST",
              {},
            )
          ).status,
          201,
        );
        const reopened = await request(manager, path, "POST", {
          ...input,
          from: "2025-01-02",
          through: "2025-01-02",
          key: randomUUID(),
        });
        assert.equal(reopened.status, 201);
        const reopenedJob = await reopened.json();
        assert.equal(
          (
            await request(
              manager,
              path + "/" + reopenedJob.id + "/cancel",
              "POST",
              {},
            )
          ).status,
          201,
        );
        await db.historicalMatchingJob.deleteMany({
          where: {
            organizationId: org.id,
            id: { in: quotaFixtures.map(({ id }) => id) },
          },
        });

        const quotaPath = "/saved-rules/historical-quota";
        const config = { expectedVersion: 0, activeLimit: 2, runningLimit: 1 };
        assert.equal((await request(member, quotaPath)).status, 403);
        assert.equal(
          (await request(outsider, quotaPath, "PATCH", config)).status,
          403,
        );
        assert.equal(
          (
            await request(manager, quotaPath, "PATCH", {
              ...config,
              runningLimit: 3,
            })
          ).status,
          400,
        );
        const quotaChanged = await request(manager, quotaPath, "PATCH", config);
        assert.equal(quotaChanged.status, 200);
        const { history: quotaHistory, ...quotaSettings } =
          await quotaChanged.json();
        assert.ok(Array.isArray(quotaHistory));
        assert.deepEqual(quotaSettings, {
          active: 0,
          running: 0,
          activeLimit: 2,
          runningLimit: 1,
          selectedPerJobLimit: 5000,
          selectedActiveLimit: 10000,
          selectedReserved: 0,
          version: 1,
        });
        assert.equal(
          (await request(manager, quotaPath, "PATCH", config)).status,
          409,
        );
        const controlledJobs = [];
        for (let index = 0; index < 2; index++) {
          const queued = await request(manager, path, "POST", {
            ...input,
            from: "2025-01-02",
            through: "2025-01-02",
            key: randomUUID(),
          });
          assert.equal(queued.status, 201);
          controlledJobs.push(await queued.json());
        }
        assert.equal(
          (
            await request(manager, path, "POST", {
              ...input,
              key: randomUUID(),
            })
          ).status,
          409,
        );
        const [leased, waiting] = controlledJobs;
        await db.historicalMatchingJob.update({
          where: { id: leased.id },
          data: {
            status: "RUNNING",
            attempts: 1,
            generation: 1,
            leaseToken: randomUUID(),
            leaseUntil: new Date(Date.now() + 60_000),
          },
        });
        await runHistoricalMatchingJob(db, waiting.id, 0);
        const getJob = (id) =>
          db.historicalMatchingJob.findUniqueOrThrow({ where: { id } });
        assert.equal((await getJob(waiting.id)).status, "QUEUED");
        assert.equal(
          (await (await request(manager, quotaPath)).json()).running,
          1,
        );
        await db.historicalMatchingJob.update({
          where: { id: leased.id },
          data: { leaseUntil: new Date(Date.now() - 1000) },
        });
        await runHistoricalMatchingJob(db, waiting.id, 0);
        assert.equal((await getJob(waiting.id)).status, "SUCCEEDED");
        assert.equal(
          (
            await request(
              manager,
              path + "/" + leased.id + "/cancel",
              "POST",
              {},
            )
          ).status,
          201,
        );

        for (const resource of ["source", "connection"]) {
          const reply = await request(manager, path, "POST", {
            ...input,
            key: randomUUID(),
          });
          assert.equal(reply.status, 201);
          const next = await reply.json();
          const beforeRevocation = resource === "connection" ? 20 : 1;
          for (let generation = 0; generation < beforeRevocation; generation++)
            await runHistoricalMatchingJob(db, next.id, generation);
          assert.equal(
            await db.historicalMatchingRun.count({ where: { jobId: next.id } }),
            0,
          );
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
          assert.equal(
            (await jobCenter(manager)).some(({ id }) => id === next.id),
            false,
          );
          assert.equal(
            (
              await request(
                manager,
                path + "/" + next.id + "/cancel",
                "POST",
                {},
              )
            ).status,
            403,
          );
          await runHistoricalMatchingJob(db, next.id, beforeRevocation);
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
          for (let generation = 0; generation <= 20; generation++) {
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
        const currentQuota = async () =>
          (await request(manager, quotaPath)).json();
        const volume = {
          expectedVersion: 1,
          activeLimit: 2,
          runningLimit: 1,
          selectedPerJobLimit: 2050,
          selectedActiveLimit: 2051,
        };
        assert.equal(
          (
            await request(manager, quotaPath, "PATCH", {
              ...volume,
              selectedActiveLimit: 2049,
            })
          ).status,
          400,
        );
        assert.equal(
          (await request(manager, quotaPath, "PATCH", volume)).status,
          200,
        );
        assert.equal(
          (
            await request(manager, path, "POST", {
              ...input,
              key: randomUUID(),
            })
          ).status,
          413,
        );
        assert.equal((await currentQuota()).selectedReserved, 0);
        assert.equal(
          (
            await request(manager, quotaPath, "PATCH", {
              ...volume,
              expectedVersion: 2,
              selectedPerJobLimit: 2051,
            })
          ).status,
          200,
        );
        const today = new Date().toISOString().slice(0, 10);
        const historyBefore = (await currentQuota()).history.find(
          ({ date }) => date === today,
        );
        const volumeInputs = Array.from({ length: 2 }, () => ({
          ...input,
          key: randomUUID(),
        }));
        const volumeContenders = await Promise.all(
          volumeInputs.map((item) => request(manager, path, "POST", item)),
        );
        assert.deepEqual(
          volumeContenders.map(({ status }) => status).sort(),
          [201, 409],
        );
        const winner = volumeContenders.findIndex(
          ({ status }) => status === 201,
        );
        const reserved = await volumeContenders[winner].json();
        assert.equal(reserved.selectedCount, 2051);
        const duplicate = await request(
          manager,
          path,
          "POST",
          volumeInputs[winner],
        );
        assert.equal(duplicate.status, 201);
        assert.equal((await duplicate.json()).id, reserved.id);
        await runHistoricalMatchingJob(db, reserved.id, 0);
        const quotaWithSegment = await currentQuota();
        assert.equal(quotaWithSegment.selectedReserved, 2051);
        assert.equal(quotaWithSegment.active, 1);
        assert.equal(quotaWithSegment.running, 0);
        const historyWithSegment = quotaWithSegment.history.find(
          ({ date }) => date === today,
        );
        assert.deepEqual(historyWithSegment, {
          date: today,
          jobs: historyBefore.jobs + 1,
          selected: historyBefore.selected + 2051,
          processed: historyBefore.processed + 100,
          reserved: 2051,
        });
        assert.equal(
          (
            await request(
              manager,
              path + "/" + reserved.id + "/cancel",
              "POST",
              {},
            )
          ).status,
          201,
        );
        assert.equal((await currentQuota()).selectedReserved, 0);
        const requeued = await request(
          manager,
          path + "/" + reserved.id + "/retry",
          "POST",
          {
            key: randomUUID(),
          },
        );
        assert.equal(requeued.status, 201);
        const retryVolume = await requeued.json();
        assert.equal((await currentQuota()).selectedReserved, 2051);
        await db.historicalMatchingJob.update({
          where: { id: retryVolume.id },
          data: {
            status: "RUNNING",
            attempts: 4,
            leaseToken: randomUUID(),
            leaseUntil: new Date(Date.now() - 1000),
          },
        });
        assert.equal((await currentQuota()).selectedReserved, 2051);
        await dispatchHistoricalMatchingJobs(db, async () => {});
        assert.equal((await currentQuota()).selectedReserved, 0);
        assert.equal(
          (
            await db.historicalMatchingJob.findUniqueOrThrow({
              where: { id: retryVolume.id },
            })
          ).failureCode,
          "LEASE_EXHAUSTED",
        );
        const legacyIds = (
          await db.contentObservation.findMany({
            where: {
              organizationId: org.id,
              version: { content: { sourceId: target.id } },
            },
            select: { id: true },
            take: 3,
          })
        ).map(({ id }) => id);
        assert.equal(legacyIds.length, 3);
        const legacyReservation = await db.historicalMatchingJob.create({
          data: {
            organizationId: org.id,
            actorId: manager.id,
            sourceId: target.id,
            ruleId: rule.id,
            version: rule.currentVersion,
            from: new Date("2025-01-01T00:00:00Z"),
            through: new Date("2025-01-01T00:00:00Z"),
            key: randomUUID(),
            correlationId: randomUUID(),
            observationIds: legacyIds,
          },
        });
        assert.equal((await currentQuota()).selectedReserved, 3);
        assert.equal(
          (
            await request(manager, path, "POST", {
              ...input,
              key: randomUUID(),
            })
          ).status,
          409,
        );
        assert.equal(
          (
            await request(
              manager,
              path + "/" + legacyReservation.id + "/cancel",
              "POST",
              {},
            )
          ).status,
          201,
        );
        assert.equal((await currentQuota()).selectedReserved, 0);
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
        assert.equal((await currentQuota()).selectedReserved, 0);
      },
    );
  },
);
