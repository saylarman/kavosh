import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, rmdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApp } from "../../dist/apps/api/src/app.js";
import { issueToken } from "../../dist/apps/api/src/identity/credentials.js";
import { Database } from "../../dist/apps/api/src/identity/database.js";
import {
  runCollection,
  scheduleDue,
} from "../../dist/apps/api/src/monitoring/collection-engine.js";
import {
  collectInstagramPage,
  planInstagramPage,
} from "../../dist/apps/api/src/monitoring/instagram-collection.js";
import { runWorkloadExecution } from "../../dist/apps/api/src/reports/workload-execution.js";
import { runProviderMedia } from "../../dist/apps/api/src/monitoring/telegram-media.js";

test("Instagram checkpoint promotes the pending watermark only at the end of traversal", () => {
  const completed = new Date("2026-11-20T00:00:00Z");
  const newest = new Date("2026-12-01T00:00:00Z");
  const first = planInstagramPage(
    { posts: [{ publishedAt: newest }], nextCursor: "page-two" },
    completed,
    null,
  );
  assert.equal(first.completed, completed);
  assert.equal(first.pending, newest);
  const older = { publishedAt: new Date("2026-11-12T00:00:00Z") };
  const last = planInstagramPage(
    { posts: [older], nextCursor: null },
    first.completed,
    first.pending,
  );
  assert.equal(last.completed, newest);
  assert.equal(last.pending, null);
});
import { processObservation } from "../../dist/apps/api/src/matching/pipeline.js";
import { runAnalysis } from "../../dist/apps/api/src/intelligence/runs.js";
import { InstagramOAuthTransport } from "../../dist/apps/api/src/monitoring/instagram-oauth.js";
import { queueAutomaticAnalysis } from "../../dist/apps/api/src/intelligence/automatic.js";
import {
  openSecret,
  sealSecret,
} from "../../dist/apps/api/src/security/secrets.js";

const database = process.env.KAVOSH_TEST_DATABASE_URL;
test("Instagram paging reconstructs requests on the trusted provider host and preserves zero metrics", async (scenario) => {
  process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION = "v21.0";
  scenario.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.origin, "https://graph.instagram.com");
    assert.equal(url.searchParams.get("after"), "old-cursor");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.authorization, "Bearer fixture-token");
    return Response.json({
      data: [
        {
          id: "123",
          timestamp: "2025-01-01T00:00:00Z",
          permalink: "https://unrelated.example/photo",
          media_type: "IMAGE",
          like_count: 0,
          comments_count: 0,
        },
      ],
      paging: {
        next: "https://unrelated.example/cursor",
        cursors: { after: "new-cursor" },
      },
    });
  });
  const page = await collectInstagramPage("fixture-token", "123", "old-cursor");
  assert.equal(page.nextCursor, "new-cursor");
  assert.equal(page.posts[0].originalUrl, undefined);
  assert.equal(page.posts[0].engagement, 0n);
});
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
    let authorized;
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
      if (accessState === "AUTHORIZED") authorized = source;
    }
    await suite.test(
      "incremental Instagram worker commits bounded pages and denies revoked or expired credentials",
      async (workspace) => {
        const path = sourcePath + "/" + authorized.id + "/collection/runs";
        const queue = async () => {
          const reply = await post(path, {
            key: randomUUID(),
            operation: "INCREMENTAL",
          });
          assert.equal(reply.status, 201);
          return reply.json();
        };
        const postRecord = {
          id: "123456",
          text: "Synthetic #instagram",
          publishedAt: new Date("2025-01-01"),
          mediaType: "IMAGE",
          engagement: 0n,
        };
        const cursors = [];
        const provider = {
          collectInstagram: async (credential, accountId, cursor) => {
            assert.equal(credential, "synthetic-long-token");
            assert.equal(accountId, connection.externalId);
            cursors.push(cursor);
            return {
              posts: [postRecord],
              nextCursor: cursor ? null : "fixture-cursor",
            };
          },
        };
        for (let page = 0; page < 2; page++) {
          const run = await queue();
          await runCollection(db, provider, run.id, 0);
          assert.equal(
            (await db.collectionRun.findUnique({ where: { id: run.id } }))
              .status,
            "COMPLETED",
          );
          const checkpoint = await db.monitoringSource.findUniqueOrThrow({
            where: { id: authorized.id },
          });
          assert.deepEqual(
            checkpoint.collectionHighWatermark,
            page === 0 ? null : postRecord.publishedAt,
          );
          assert.deepEqual(
            checkpoint.collectionPendingWatermark,
            page === 0 ? postRecord.publishedAt : null,
          );
        }
        assert.deepEqual(cursors, [null, "fixture-cursor"]);
        const content = await db.collectedContent.findFirstOrThrow({
          where: { sourceId: authorized.id },
        });
        assert.equal(content.mediaType, "IMAGE");
        assert.equal(
          await db.contentObservation.count({
            where: { contentId: content.id },
          }),
          1,
        );
        await db.automaticAnalysisPolicy.create({
          data: {
            organizationId: org.id,
            enabled: true,
            matchedOnly: false,
          },
        });
        const event = await db.monitoringOutbox.findFirstOrThrow({
          where: {
            observation: { contentId: content.id },
          },
        });
        await workspace.test(
          "authorized Instagram JPEG reaches existing protected media grants",
          async () => {
            const jobs = await db.telegramMediaCollection.findMany({
              where: { observationId: event.observationId },
            });
            assert.equal(jobs.length, 1);
            const [job] = jobs;
            assert.equal(job.provider, "INSTAGRAM");
            assert.equal(job.reference, postRecord.id);
            assert.equal(job.webhookSecretDigest, null);
            const root = await mkdtemp(
              join(tmpdir(), "kavosh-instagram-image-"),
            );
            const priorRoot = process.env.KAVOSH_STORAGE_ROOT;
            process.env.KAVOSH_STORAGE_ROOT = root;
            try {
              const jpeg = Buffer.from("ffd8ff00", "hex");
              let resolutions = 0;
              let downloads = 0;
              const noTelegram = {
                async verifySource() {
                  assert.fail("Instagram job reached Telegram");
                },
                async resolveMedia() {
                  assert.fail("Instagram job reached Telegram");
                },
              };
              const instagram = {
                async resolve(credential, accountId, mediaId) {
                  assert.equal(credential, "synthetic-long-token");
                  assert.equal(accountId, connection.externalId);
                  assert.equal(mediaId, postRecord.id);
                  resolutions++;
                  return {
                    state: "AVAILABLE",
                    mediaUrl:
                      "https://scontent-fixture.cdninstagram.com/image.jpg",
                  };
                },
                async download() {
                  downloads++;
                  return jpeg;
                },
              };
              await runProviderMedia(
                db,
                noTelegram,
                job.id,
                0,
                undefined,
                instagram,
              );
              await runProviderMedia(
                db,
                noTelegram,
                job.id,
                0,
                undefined,
                instagram,
              );
              assert.equal(resolutions, 2);
              assert.equal(downloads, 1);
              const status = await db.telegramMediaCollection.findUniqueOrThrow(
                { where: { id: job.id } },
              );
              assert.equal(status.state, "READY");
              const path =
                base +
                "/organizations/" +
                org.id +
                "/observations/" +
                event.observationId +
                "/files/" +
                status.fileId;
              const prepared = await post(path + "/grants/preview");
              assert.equal(prepared.status, 201);
              const { secret } = await prepared.json();
              const redeem = (cookie, grant) =>
                fetch(path + "/content/preview", {
                  method: "POST",
                  headers: { origin, cookie, "x-file-grant": grant },
                });
              assert.equal((await redeem(other.cookie, secret)).status, 404);
              const file = await redeem(actor.cookie, secret);
              assert.equal(file.status, 200);
              assert.deepEqual(Buffer.from(await file.arrayBuffer()), jpeg);
              const downloadGrant = (
                await (await post(path + "/grants/preview")).json()
              ).secret;
              await db.monitoringSource.update({
                where: { id: authorized.id },
                data: { accessState: "ACCESS_DENIED" },
              });
              assert.equal(
                (await redeem(actor.cookie, downloadGrant)).status,
                404,
              );
              assert.equal((await post(path + "/grants/preview")).status, 404);
            } finally {
              await db.monitoringSource.update({
                where: { id: authorized.id },
                data: { accessState: "AUTHORIZED" },
              });
              if (priorRoot === undefined)
                delete process.env.KAVOSH_STORAGE_ROOT;
              else process.env.KAVOSH_STORAGE_ROOT = priorRoot;
              const collected =
                await db.telegramMediaCollection.findUniqueOrThrow({
                  where: { id: job.id },
                  select: { file: { select: { id: true, storageKey: true } } },
                });
              await db.telegramMediaCollection.delete({
                where: { id: job.id },
              });
              if (collected.file) {
                await db.protectedFile.delete({
                  where: { id: collected.file.id },
                });
                await unlink(join(root, org.id, collected.file.storageKey));
                await rmdir(join(root, org.id));
              }
              await rmdir(root);
            }
          },
        );
        await workspace.test(
          "authorized Instagram MP4 is stored and served through the observation grant",
          async () => {
            const videoId = "123459";
            const run = await queue();
            await runCollection(
              db,
              {
                async collectInstagram() {
                  return {
                    posts: [{ ...postRecord, id: videoId, mediaType: "VIDEO" }],
                    nextCursor: null,
                  };
                },
              },
              run.id,
              0,
            );
            const videoContent = await db.collectedContent.findFirstOrThrow({
              where: { sourceId: authorized.id, externalId: videoId },
            });
            const job = await db.telegramMediaCollection.findFirstOrThrow({
              where: { observation: { contentId: videoContent.id } },
            });
            assert.equal(job.provider, "INSTAGRAM");
            assert.equal(job.mime, "video/mp4");
            const root = await mkdtemp(
              join(tmpdir(), "kavosh-instagram-video-"),
            );
            const priorRoot = process.env.KAVOSH_STORAGE_ROOT;
            process.env.KAVOSH_STORAGE_ROOT = root;
            try {
              const mp4 = Buffer.from(
                "000000186674797069736f6d0000020069736f6d6d703431000000086d646174",
                "hex",
              );
              let content = Buffer.from(
                "000001006674797069736f6d00000200",
                "hex",
              );
              const instagram = {
                async resolve(_credential, accountId, mediaId, mime) {
                  assert.equal(accountId, connection.externalId);
                  assert.equal(mediaId, videoId);
                  assert.equal(mime, "video/mp4");
                  return {
                    state: "AVAILABLE",
                    mediaUrl:
                      "https://scontent-fixture.cdninstagram.com/video.mp4",
                  };
                },
                async download(_url, _limit, mime) {
                  assert.equal(mime, "video/mp4");
                  return content;
                },
              };
              await runProviderMedia(db, {}, job.id, 0, undefined, instagram);
              const rejected =
                await db.telegramMediaCollection.findUniqueOrThrow({
                  where: { id: job.id },
                });
              assert.equal(rejected.failure, "STORAGE_REJECTED");
              assert.equal(rejected.fileId, null);
              content = mp4;
              await runProviderMedia(db, {}, job.id, 1, undefined, instagram);
              const ready = await db.telegramMediaCollection.findUniqueOrThrow({
                where: { id: job.id },
              });
              assert.equal(ready.state, "READY");
              const path =
                base +
                "/organizations/" +
                org.id +
                "/observations/" +
                job.observationId +
                "/files/" +
                ready.fileId;
              for (const action of ["preview", "download"]) {
                const grant = await post(path + "/grants/" + action);
                assert.equal(grant.status, 201);
                const { secret } = await grant.json();
                const response = await fetch(path + "/content/" + action, {
                  method: "POST",
                  headers: {
                    origin,
                    cookie: actor.cookie,
                    "x-file-grant": secret,
                  },
                });
                assert.equal(response.status, 200);
                assert.equal(response.headers.get("content-type"), "video/mp4");
                assert.match(
                  response.headers.get("content-disposition"),
                  action === "preview" ? /^inline/u : /^attachment/u,
                );
                assert.deepEqual(
                  Buffer.from(await response.arrayBuffer()),
                  mp4,
                );
              }
            } finally {
              if (priorRoot === undefined)
                delete process.env.KAVOSH_STORAGE_ROOT;
              else process.env.KAVOSH_STORAGE_ROOT = priorRoot;
              const collected =
                await db.telegramMediaCollection.findUniqueOrThrow({
                  where: { id: job.id },
                  select: { file: { select: { id: true, storageKey: true } } },
                });
              await db.telegramMediaCollection.delete({
                where: { id: job.id },
              });
              if (collected.file) {
                await db.protectedFile.delete({
                  where: { id: collected.file.id },
                });
                await unlink(join(root, org.id, collected.file.storageKey));
                await rmdir(join(root, org.id));
              }
              await db.collectedContent.delete({
                where: { id: videoContent.id },
              });
              await rmdir(root);
            }
          },
        );
        await workspace.test(
          "a protected Instagram album associates owned children and denies inaccessible siblings",
          async () => {
            const albumId = "123460";
            const run = await queue();
            await runCollection(
              db,
              {
                async collectInstagram() {
                  return {
                    posts: [
                      {
                        ...postRecord,
                        id: albumId,
                        mediaType: "CAROUSEL_ALBUM",
                      },
                    ],
                    nextCursor: null,
                  };
                },
              },
              run.id,
              0,
            );
            const content = await db.collectedContent.findFirstOrThrow({
              where: { sourceId: authorized.id, externalId: albumId },
            });
            const album = await db.telegramMediaCollection.findFirstOrThrow({
              where: { observation: { contentId: content.id } },
            });
            assert.equal(album.kind, "CAROUSEL");
            const root = await mkdtemp(
              join(tmpdir(), "kavosh-instagram-album-"),
            );
            const priorRoot = process.env.KAVOSH_STORAGE_ROOT;
            process.env.KAVOSH_STORAGE_ROOT = root;
            try {
              let downloads = 0;
              const instagram = {
                async list(_secret, account, parent) {
                  assert.equal(account, connection.externalId);
                  assert.equal(parent, albumId);
                  return {
                    state: "AVAILABLE",
                    incomplete: true,
                    children: [
                      { id: "123469", mediaType: "IMAGE", position: 1 },
                      { id: "123470", mediaType: "VIDEO", position: 2 },
                    ],
                  };
                },
                async resolve(_secret, _account, child) {
                  return child === "123469"
                    ? {
                        state: "AVAILABLE",
                        mediaUrl:
                          "https://scontent-fixture.cdninstagram.com/album.jpg",
                      }
                    : { state: "DENIED" };
                },
                async download() {
                  downloads++;
                  return Buffer.from("ffd8ff00", "hex");
                },
              };
              await runProviderMedia(db, {}, album.id, 0, undefined, instagram);
              await runProviderMedia(db, {}, album.id, 0, undefined, instagram);
              const children = await db.telegramMediaCollection.findMany({
                where: { parentReference: albumId },
                orderBy: { position: "asc" },
              });
              assert.deepEqual(
                children.map(({ reference, position, observationId }) => [
                  reference,
                  position,
                  observationId,
                ]),
                [
                  ["123469", 1, album.observationId],
                  ["123470", 2, album.observationId],
                ],
              );
              for (const child of children)
                await runProviderMedia(
                  db,
                  {},
                  child.id,
                  0,
                  undefined,
                  instagram,
                );
              assert.equal(downloads, 1);
              const state = await db.telegramMediaCollection.findMany({
                where: { observationId: album.observationId },
              });
              assert.equal(
                state.find(({ id }) => id === album.id).failure,
                "PROVIDER_CHILDREN_INCOMPLETE",
              );
              assert.equal(
                state.find(({ reference }) => reference === "123470").failure,
                "ACCESS_CHANGED",
              );
              const file = state.find(
                ({ reference }) => reference === "123469",
              );
              assert.equal(file.state, "READY");
              const mediaPath =
                base +
                "/organizations/" +
                org.id +
                "/observations/" +
                album.observationId;
              const gallery = await fetch(mediaPath + "/files", {
                headers: { cookie: actor.cookie },
              });
              assert.deepEqual(
                (await gallery.json()).map(({ id }) => id),
                [file.fileId],
              );
              assert.equal(
                (
                  await post(
                    mediaPath + "/files/" + file.fileId + "/grants/preview",
                  )
                ).status,
                201,
              );
            } finally {
              if (priorRoot === undefined)
                delete process.env.KAVOSH_STORAGE_ROOT;
              else process.env.KAVOSH_STORAGE_ROOT = priorRoot;
              const files = await db.protectedFile.findMany({
                where: { observationId: album.observationId },
              });
              await db.telegramMediaCollection.deleteMany({
                where: { observationId: album.observationId },
              });
              for (const file of files) {
                await db.protectedFile.delete({ where: { id: file.id } });
                await unlink(join(root, org.id, file.storageKey));
              }
              if (files.length) await rmdir(join(root, org.id));
              await db.collectedContent.delete({ where: { id: content.id } });
              await rmdir(root);
            }
          },
        );
        await workspace.test(
          "authorized Instagram profile captures actual protected photo bytes and deduplicates repeats",
          async () => {
            const root = await mkdtemp(
              join(tmpdir(), "kavosh-instagram-profile-"),
            );
            const priorRoot = process.env.KAVOSH_STORAGE_ROOT;
            process.env.KAVOSH_STORAGE_ROOT = root;
            const profilePath = sourcePath + "/" + authorized.id + "/profile";
            const shape = (fingerprint, followerCount) => ({
              state: "AVAILABLE",
              title: "Synthetic professional profile",
              description: "شرح آزمایشی",
              followerCount,
              photo: {
                url: "https://scontent-fixture.cdninstagram.com/profile.jpg",
                fingerprint,
              },
            });
            const snapshot = async (profile) => {
              const run = await queue();
              await runCollection(
                db,
                {
                  async collectInstagramProfile(credential, accountId) {
                    assert.equal(credential, "synthetic-long-token");
                    assert.equal(accountId, connection.externalId);
                    return profile;
                  },
                  async collectInstagram() {
                    return { posts: [], nextCursor: null };
                  },
                },
                run.id,
                0,
              );
              return db.collectionRun.findUniqueOrThrow({
                where: { id: run.id },
              });
            };
            try {
              const first = shape("a".repeat(64), 0);
              const current = await snapshot(first);
              assert.equal(current.metadata.followerCount, 0);
              assert.ok(
                !JSON.stringify(current.metadata).includes(first.photo.url),
              );
              const startedAt = new Date();
              await runProviderMedia(
                db,
                {},
                current.metadata.profileMediaId,
                0,
                undefined,
                {
                  async profile() {
                    return first;
                  },
                  async download() {
                    return Buffer.from("ffd8ff00", "hex");
                  },
                },
              );
              const firstResponse = await fetch(profilePath, {
                headers: { cookie: actor.cookie },
              });
              assert.equal(firstResponse.status, 200);
              const firstView = await firstResponse.json();
              assert.equal(firstView.metadataHistory[0].followerCount, 0);
              assert.ok(
                new Date(firstView.currentImage.file.observedAt) >= startedAt,
              );
              const repeated = shape("b".repeat(64), null);
              const duplicate = await snapshot(repeated);
              await runProviderMedia(
                db,
                {},
                duplicate.metadata.profileMediaId,
                0,
                undefined,
                {
                  async profile() {
                    return repeated;
                  },
                  async download() {
                    return Buffer.from("ffd8ff00", "hex");
                  },
                },
              );
              const gallery = await fetch(profilePath + "/images", {
                headers: { cookie: actor.cookie },
              });
              assert.deepEqual(
                (await gallery.json()).items.map(({ id }) => id),
                [firstView.currentImage.file.id],
              );
              const second = await (
                await fetch(profilePath, { headers: { cookie: actor.cookie } })
              ).json();
              assert.equal(
                second.currentImage.file.id,
                firstView.currentImage.file.id,
              );
              assert.equal(second.metadataHistory[0].followerCount, null);
              assert.equal(second.metadataHistory[1].followerCount, 0);
              assert.equal(
                (
                  await post(
                    profilePath +
                      "/files/" +
                      second.currentImage.file.id +
                      "/grants/preview",
                  )
                ).status,
                201,
              );
              const stale = await queue();
              let pageCalls = 0;
              try {
                await runCollection(
                  db,
                  {
                    async collectInstagramProfile() {
                      await db.monitoringSource.update({
                        where: { id: authorized.id },
                        data: { accessState: "ACCESS_DENIED" },
                      });
                      return first;
                    },
                    async collectInstagram() {
                      pageCalls++;
                      return { posts: [], nextCursor: null };
                    },
                  },
                  stale.id,
                  0,
                );
                assert.equal(pageCalls, 0);
                const revoked = await db.collectionRun.findUniqueOrThrow({
                  where: { id: stale.id },
                });
                assert.equal(
                  revoked.failureCode,
                  "ACCESS_OR_CHECKPOINT_CHANGED",
                );
                assert.equal(revoked.metadata, null);
              } finally {
                await db.monitoringSource.update({
                  where: { id: authorized.id },
                  data: { accessState: "AUTHORIZED" },
                });
              }
            } finally {
              if (priorRoot === undefined)
                delete process.env.KAVOSH_STORAGE_ROOT;
              else process.env.KAVOSH_STORAGE_ROOT = priorRoot;
              const files = await db.protectedFile.findMany({
                where: { sourceId: authorized.id },
              });
              await db.telegramMediaCollection.deleteMany({
                where: { sourceId: authorized.id },
              });
              for (const file of files) {
                await db.protectedFile.delete({ where: { id: file.id } });
                await unlink(join(root, org.id, file.storageKey));
              }
              if (files.length) await rmdir(join(root, org.id));
              await rmdir(root);
            }
          },
        );
        await processObservation(db, event.id);
        await processObservation(db, event.id);
        const runs = await db.analysisRun.findMany({
          where: { observationId: event.observationId },
        });
        assert.equal(runs.length, 1);
        assert.equal(runs[0].automaticPolicyVersion, 1);
        await runAnalysis(db, runs[0].id, 0);
        assert.equal(
          (await db.analysisRun.findUnique({ where: { id: runs[0].id } }))
            .status,
          "SUCCEEDED",
        );
        await workspace.test(
          "authorized automatic Claude uses the durable budget once",
          async () => {
            const priorFlag = process.env.KAVOSH_ALLOW_EXTERNAL_ANALYSIS;
            process.env.KAVOSH_ALLOW_EXTERNAL_ANALYSIS = "1";
            const model = "claude-haiku-4-5-20251001";
            try {
              await db.permission.upsert({
                where: { key: "workspace.manage" },
                create: { key: "workspace.manage" },
                update: {},
              });
              await db.rolePermission.create({
                data: {
                  organizationId: org.id,
                  roleId: role.id,
                  permissionKey: "workspace.manage",
                },
              });
              await db.aiProviderSettings.create({
                data: {
                  organizationId: org.id,
                  provider: "CLAUDE",
                  model,
                  enabled: true,
                  encryptedCredential: sealSecret(
                    Buffer.from("fixture-claude"),
                    "kavosh:ai:" + org.id + ":CLAUDE",
                  ),
                },
              });
              await db.aiBudgetPolicy.create({
                data: {
                  organizationId: org.id,
                  dailyTokens: 500000n,
                  monthlyTokens: 500000n,
                },
              });
              const updated = await fetch(
                base + "/organizations/" + org.id + "/intelligence/automatic",
                {
                  method: "PUT",
                  headers: {
                    origin,
                    cookie: actor.cookie,
                    "content-type": "application/json",
                  },
                  body: JSON.stringify({
                    enabled: true,
                    matchedOnly: false,
                    claudeSourceId: authorized.id,
                  }),
                },
              );
              assert.equal(updated.status, 200);
              const enqueue = () =>
                db.$transaction((tx) =>
                  queueAutomaticAnalysis(
                    tx,
                    org.id,
                    event.observationId,
                    actor.user.id,
                    false,
                  ),
                );
              await enqueue();
              await enqueue();
              const external = await db.analysisRun.findMany({
                where: { observationId: event.observationId, mode: "CLAUDE" },
              });
              assert.equal(external.length, 1);
              assert.equal(external[0].automaticPolicyVersion, 2);
              let transmissions = 0;
              const adapter = {
                async analyze(credential, requestedModel, excerpt) {
                  transmissions++;
                  assert.equal(credential, "fixture-claude");
                  assert.equal(requestedModel, model);
                  assert.ok(excerpt.length > 0);
                  return {
                    model,
                    summary: "Fixture automated summary",
                    inputTokens: 50,
                    outputTokens: 7,
                  };
                },
              };
              await runAnalysis(db, external[0].id, 0, adapter);
              await runAnalysis(db, external[0].id, 0, adapter);
              assert.equal(transmissions, 1);
              assert.equal(
                (
                  await db.analysisRun.findUniqueOrThrow({
                    where: { id: external[0].id },
                  })
                ).result.method,
                "AI_GENERATED",
              );
              assert.equal(
                (
                  await db.aiUsageReservation.findFirstOrThrow({
                    where: { executionKey: external[0].id },
                  })
                ).state,
                "SETTLED",
              );
              const activityPath =
                base +
                "/organizations/" +
                org.id +
                "/intelligence/automatic/activity";
              const activity = (cookie = actor.cookie) =>
                fetch(activityPath, { headers: { cookie } });
              const initial = await activity();
              assert.equal(initial.status, 200);
              assert.equal(initial.headers.get("cache-control"), "no-store");
              const { counts, recent } = await initial.json();
              assert.ok(
                counts.some(
                  ({ mode, status, count }) =>
                    mode === "CLAUDE" && status === "SUCCEEDED" && count === 1,
                ),
              );
              assert.ok(
                recent.some(
                  ({ id, result, observationId }) =>
                    id === external[0].id &&
                    result === undefined &&
                    observationId === event.observationId,
                ),
              );
              assert.equal((await fetch(activityPath)).status, 401);
              const otherActivity = await activity(other.cookie);
              assert.equal(otherActivity.status, 200);
              const otherProjection = await otherActivity.json();
              assert.deepEqual(otherProjection.counts, []);
              assert.deepEqual(otherProjection.recent, []);
              const savedConnection =
                await db.socialConnection.findUniqueOrThrow({
                  where: { id: connection.id },
                  select: { state: true, encryptedCredential: true },
                });
              for (const [model, id, revoked, restored] of [
                [
                  db.monitoringSource,
                  authorized.id,
                  { accessState: "ACCESS_DENIED" },
                  { accessState: "AUTHORIZED" },
                ],
                [
                  db.socialConnection,
                  connection.id,
                  { state: "DISCONNECTED", encryptedCredential: null },
                  savedConnection,
                ],
              ]) {
                await model.update({ where: { id }, data: revoked });
                const revokedActivity = await (await activity()).json();
                assert.deepEqual(revokedActivity.counts, []);
                assert.deepEqual(revokedActivity.recent, []);
                await model.update({ where: { id }, data: restored });
              }
            } finally {
              if (priorFlag === undefined)
                delete process.env.KAVOSH_ALLOW_EXTERNAL_ANALYSIS;
              else process.env.KAVOSH_ALLOW_EXTERNAL_ANALYSIS = priorFlag;
            }
          },
        );
        const searchPath =
          base + "/organizations/" + org.id + "/content/saved-searches";
        const saved = await post(searchPath, {
          name: "Synthetic search",
          filters: { source: authorized.id, hashtag: "instagram" },
        });
        assert.equal(saved.status, 201);
        const search = await saved.json();
        const read = (cookie) =>
          fetch(searchPath, { headers: { cookie } }).then((reply) =>
            reply.json(),
          );
        assert.equal((await read(actor.cookie))[0].id, search.id);
        assert.deepEqual(await read(other.cookie), []);
        const revoked = await queue();
        await runCollection(
          db,
          {
            collectInstagram: async () => {
              await db.monitoringSource.update({
                where: { id: authorized.id },
                data: { accessState: "ACCESS_DENIED" },
              });
              return {
                posts: [{ ...postRecord, id: "123457" }],
                nextCursor: "never-saved",
              };
            },
          },
          revoked.id,
          0,
        );
        assert.equal(
          (await db.collectionRun.findUnique({ where: { id: revoked.id } }))
            .failureCode,
          "ACCESS_OR_CHECKPOINT_CHANGED",
        );
        assert.equal(
          await db.collectedContent.count({
            where: { sourceId: authorized.id },
          }),
          1,
        );
        await db.monitoringSource.update({
          where: { id: authorized.id },
          data: { accessState: "AUTHORIZED" },
        });
        const expired = await queue();
        await db.socialConnection.update({
          where: { id: connection.id },
          data: { credentialExpiresAt: new Date(0) },
        });
        await runCollection(db, provider, expired.id, 0);
        assert.equal(
          (await db.collectionRun.findUnique({ where: { id: expired.id } }))
            .failureCode,
          "CREDENTIAL_EXPIRED",
        );
        assert.equal(cursors.length, 2);
        await db.socialConnection.update({
          where: { id: connection.id },
          data: { credentialExpiresAt: connection.credentialExpiresAt },
        });
        await workspace.test(
          "a scheduled slot durably continues at most five pages",
          async () => {
            const slot = new Date();
            const scope = { organizationId: org.id, sourceId: authorized.id };
            await db.collectionSchedule.create({
              data: {
                ...scope,
                actorId: actor.user.id,
                intervalMinutes: 5,
                enabled: true,
                nextAt: slot,
              },
            });
            await scheduleDue(db, slot);
            const slotKey = "slot-" + slot.getTime();
            for (let page = 1; page <= 5; page++) {
              const key = page === 1 ? slotKey : slotKey + "-page-" + page;
              const identity = { ...scope, key };
              const current = await db.collectionRun.findUniqueOrThrow({
                where: { organizationId_sourceId_key: identity },
              });
              await db.collectionRun.update({
                where: { id: current.id },
                data: { availableAt: new Date(0) },
              });
              const transport = {
                collectInstagram: async (_credential, _account, cursor) => {
                  assert.equal(
                    cursor,
                    page === 1 ? null : "scheduled-" + (page - 1),
                  );
                  return {
                    posts: page === 5 ? [postRecord] : [],
                    nextCursor: "scheduled-" + page,
                  };
                },
              };
              await runCollection(db, transport, current.id, 0);
              await runCollection(db, transport, current.id, 0);
              const stored = await db.collectionRun.findUniqueOrThrow({
                where: { id: current.id },
              });
              assert.equal(stored.status, "COMPLETED");
              assert.equal(
                Boolean(stored.metadata.continuationQueued),
                page < 5,
              );
            }
            const slots = await db.collectionRun.count({
              where: { ...scope, key: { startsWith: slotKey } },
            });
            assert.equal(slots, 5);
            const checkpoint = async () =>
              db.monitoringSource.findUniqueOrThrow({
                where: { id: authorized.id },
              });
            const beforeRecovery = await checkpoint();
            assert.equal(beforeRecovery.collectionCursor, "scheduled-5");
            assert.deepEqual(
              beforeRecovery.collectionPendingWatermark,
              postRecord.publishedAt,
            );
            const stalled = await queue();
            const traversal = "/sources/" + authorized.id + "/collection";
            await runCollection(
              db,
              {
                collectInstagram: async (_credential, _account, cursor) => ({
                  posts: [],
                  nextCursor: cursor,
                }),
              },
              stalled.id,
              0,
            );
            const sourceApi = base + "/organizations/" + org.id + traversal;
            const status = await fetch(sourceApi, {
              headers: { cookie: actor.cookie },
            });
            assert.equal((await status.json()).recoveryRunId, stalled.id);
            const recovery = path + "/" + stalled.id + "/restart-traversal";
            assert.equal(
              (
                await fetch(recovery, {
                  method: "POST",
                  headers: { origin, cookie: other.cookie },
                })
              ).status,
              403,
            );
            const restarted = await post(recovery);
            assert.equal(restarted.status, 201);
            const replacement = await restarted.json();
            assert.equal(
              (await (await post(recovery)).json()).id,
              replacement.id,
            );
            const afterRecovery = await checkpoint();
            assert.equal(afterRecovery.collectionCursor, null);
            assert.equal(afterRecovery.collectionPendingWatermark, null);
            assert.deepEqual(
              afterRecovery.collectionHighWatermark,
              beforeRecovery.collectionHighWatermark,
            );
            await runCollection(
              db,
              {
                collectInstagram: async (_credential, _account, cursor) => {
                  assert.equal(cursor, null);
                  return { posts: [postRecord], nextCursor: null };
                },
              },
              replacement.id,
              0,
            );
            assert.equal(
              await db.collectedContent.count({
                where: { sourceId: authorized.id },
              }),
              1,
            );
            assert.equal(
              await db.auditEvent.count({
                where: {
                  objectId: stalled.id,
                  action: "collection.traversal_restarted",
                },
              }),
              1,
            );
          },
        );
        await workspace.test(
          "a scheduled Instagram image reaches protected evidence, matching, automatic analysis, a private case export and revocable completion notice",
          async (journey) => {
            const overlaps = [];
            const onWarning = (warning) => {
              if (warning.message.includes("Calling client.query()"))
                overlaps.push(warning.name);
            };
            process.on("warning", onWarning);
            journey.after(() => {
              process.off("warning", onWarning);
              assert.deepEqual(overlaps, []);
            });
            const prefix = base + "/organizations/" + org.id;
            const call = (
              path,
              method = "GET",
              data,
              cookie = actor.cookie,
              grant,
            ) =>
              fetch(prefix + path, {
                method,
                headers: {
                  origin,
                  cookie,
                  ...(data && { "content-type": "application/json" }),
                  ...(grant && { "x-file-grant": grant }),
                },
                body: data && JSON.stringify(data),
              });
            const api = async (path, method, data) => {
              const reply = await call(path, method, data);
              assert.ok(
                reply.ok,
                (method ?? "GET") + " " + path + " returned " + reply.status,
              );
              return reply.json();
            };
            const source = "/sources/" + authorized.id;
            const schedule = source + "/collection/schedule";
            const policy = await api("/intelligence/automatic", "PUT", {
              enabled: true,
              matchedOnly: true,
              claudeSourceId: null,
            });
            const journeyTopic = await api("/saved-rules/topics", "POST", {
              visibility: "PERSONAL",
              name: "Journey topic",
            });
            const rule = await api("/saved-rules", "POST", {
              name: "Instagram journey",
              topicId: journeyTopic.id,
              rule: { kind: "term", value: "نمایشگاه" },
            });
            // Configure an already-due slot with a controlled clock, using the real owner endpoint.
            journey.mock.timers.enable({
              apis: ["Date"],
              now: Date.now() - 360000,
            });
            let configured;
            try {
              configured = await api(schedule, "PUT", {
                enabled: true,
                intervalMinutes: 5,
              });
            } finally {
              journey.mock.timers.reset();
            }
            await scheduleDue(db);
            const scheduled = await db.collectionRun.findFirstOrThrow({
              where: {
                organizationId: org.id,
                sourceId: authorized.id,
                trigger: "SCHEDULED",
                key: "slot-" + Date.parse(configured.nextAt),
              },
            });
            const item = {
              ...postRecord,
              id: "5678901",
              text: "نمایشگاه #کتاب https://www.instagram.com/journey_link/",
              publishedAt: new Date(Date.now() - 10000),
            };
            let calls = 0;
            const fixture = {
              collectInstagram: async (token, account, cursor) => {
                assert.equal(token, "synthetic-long-token");
                assert.equal(account, connection.externalId);
                assert.equal(cursor, null);
                calls++;
                return { posts: [item], nextCursor: null };
              },
            };
            await runCollection(db, fixture, scheduled.id, 0);
            await runCollection(db, fixture, scheduled.id, 0);
            assert.equal(calls, 1);
            assert.ok(
              (await api("/monitoring-jobs")).some(
                (row) => row.id === scheduled.id && row.status === "COMPLETED",
              ),
            );
            await api(schedule, "PUT", { enabled: false, intervalMinutes: 5 });
            const observation = await db.contentObservation.findFirstOrThrow({
              where: {
                organizationId: org.id,
                version: {
                  content: { sourceId: authorized.id, externalId: item.id },
                },
              },
              include: { outbox: true, telegramMedia: true },
            });
            const observationId = observation.id;
            assert.equal(observation.engagement, 0n);
            assert.equal(observation.telegramMedia.length, 1);
            const [media] = observation.telegramMedia;
            const previous = process.env.KAVOSH_STORAGE_ROOT;
            const root = await mkdtemp(
              join(tmpdir(), "kavosh-instagram-journey-"),
            );
            process.env.KAVOSH_STORAGE_ROOT = root;
            journey.after(async () => {
              if (previous === undefined)
                delete process.env.KAVOSH_STORAGE_ROOT;
              else process.env.KAVOSH_STORAGE_ROOT = previous;
              await rm(root, { recursive: true, force: true });
            });
            const bytes = Buffer.from("ffd8ff00", "hex");
            await runProviderMedia(db, {}, media.id, 0, undefined, {
              async resolve(token, account, id, mime) {
                assert.equal(token, "synthetic-long-token");
                assert.equal(account, connection.externalId);
                assert.equal(id, item.id);
                assert.equal(mime, "image/jpeg");
                return {
                  state: "AVAILABLE",
                  mediaUrl:
                    "https://scontent-fixture.cdninstagram.com/journey.jpg",
                };
              },
              async download() {
                return bytes;
              },
            });
            const gallery = "/observations/" + observationId + "/files";
            const files = await api(gallery);
            assert.equal(files.length, 1);
            const file = gallery + "/" + files[0].id;
            const preview = async () =>
              (await api(file + "/grants/preview", "POST")).secret;
            const redeem = (secret) =>
              call(
                file + "/content/preview",
                "POST",
                undefined,
                actor.cookie,
                secret,
              );
            const image = await redeem(await preview());
            assert.equal(image.status, 200);
            assert.deepEqual(Buffer.from(await image.arrayBuffer()), bytes);
            await processObservation(db, observation.outbox.id);
            const clusters =
              "/saved-rules/topics/" + journeyTopic.id + "/clusters";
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
              (await api("/matches")).some(
                (row) =>
                  row.observationId === observationId && row.ruleId === rule.id,
              ),
            );
            const archive =
              "/content?provider=INSTAGRAM&mediaType=IMAGE&query=" +
              encodeURIComponent("نمایشگاه");
            assert.deepEqual(
              (await api(archive)).map((row) => row.id),
              [observationId],
            );
            const analysis = await db.analysisRun.findFirstOrThrow({
              where: {
                observationId,
                mode: "DETERMINISTIC",
                automaticPolicyVersion: policy.version,
              },
            });
            await runAnalysis(db, analysis.id, 0);
            const analysisPath =
              "/intelligence/observations/" + observationId + "/run";
            assert.equal(
              (await api(analysisPath)).result.method,
              "DETERMINISTIC",
            );
            const proposals = await api(source + "/proposals", "POST", {});
            assert.ok(
              proposals.some(
                (row) =>
                  row.observationId === observationId &&
                  row.canonicalUrl ===
                    "https://www.instagram.com/journey_link/",
              ),
            );
            const review = await api("/review-cases", "POST", {
              title: "بازبینی تصویر نمایشگاه",
              observationId,
            });
            const record = "/review-cases/" + review.id;
            await api(record + "/evidence", "POST", { observationId });
            const task = await api(record + "/tasks", "POST", {
              title: "تأیید تصویر",
            });
            await api(record + "/tasks/" + task.id + "/complete", "PATCH");
            for (const [i, status] of [
              "TRIAGED",
              "IN_REVIEW",
              "COMPLETED",
              "CLOSED",
            ].entries()) {
              await api(record + "/status", "PATCH", {
                version: i + 1,
                status,
                ...(i >= 2 ? { reason: "تصویر بررسی شد" } : {}),
              });
            }
            const reportPath = record + "/report";
            const report = await api(reportPath);
            assert.equal(report.status, "CLOSED");
            assert.equal(report.observation.id, observationId);
            assert.equal(report.evidence[0].observation.id, observationId);
            assert.equal(report.decisions[0].toStatus, "CLOSED");
            assert.equal(
              (await call(reportPath, "GET", undefined, other.cookie)).status,
              404,
            );
            const reports = "/review-cases/reports";
            const execution = await api(reports + "/executions", "POST", {
              scope: "mine",
              days: 7,
              caseId: review.id,
              format: "xlsx",
              locale: "fa",
              requestKey: randomUUID(),
            });
            await runWorkloadExecution(db, execution.id, 0);
            const finished = (await api(reports + "/executions")).find(
              (row) => row.id === execution.id,
            );
            assert.equal(finished.status, "COMPLETED");
            assert.equal(finished.caseId, review.id);
            const artifact = reports + "/exports/" + finished.exportId;
            const issue = async () =>
              (await api(artifact + "/grant", "POST")).secret;
            const download = (secret) =>
              call(
                artifact + "/download",
                "POST",
                undefined,
                actor.cookie,
                secret,
              );
            const workbook = await download(await issue());
            assert.equal(workbook.status, 200);
            assert.equal(
              Buffer.from(await workbook.arrayBuffer())
                .subarray(0, 2)
                .toString(),
              "PK",
            );
            assert.equal(
              (await call(artifact + "/grant", "POST", undefined, other.cookie))
                .status,
              404,
            );
            const notified = async () =>
              (await api("/notifications")).items.some(
                (row) => row.workloadExecutionId === execution.id,
              );
            assert.ok(await notified());
            for (const [model, id, revoked, restored] of [
              [
                db.monitoringSource,
                authorized.id,
                { accessState: "ACCESS_DENIED" },
                { accessState: "AUTHORIZED" },
              ],
              [
                db.socialConnection,
                connection.id,
                { state: "DISCONNECTED", encryptedCredential: null },
                {
                  state: connection.state,
                  encryptedCredential: connection.encryptedCredential,
                },
              ],
            ]) {
              const mediaGrant = await preview();
              const reportGrant = await issue();
              try {
                await model.update({ where: { id }, data: revoked });
                assert.equal((await redeem(mediaGrant)).status, 404);
                assert.deepEqual(await api(archive), []);
                assert.equal((await call(source + "/proposals")).status, 403);
                assert.equal((await call(reportPath)).status, 404);
                assert.deepEqual(await api(clusters), []);
                assert.ok(
                  !(await api(reports + "/executions")).some(
                    (item) => item.caseId === review.id,
                  ),
                );
                assert.equal((await download(reportGrant)).status, 404);
                assert.equal(
                  (await call(artifact + "/grant", "POST")).status,
                  404,
                );
                assert.equal(await notified(), false);
              } finally {
                await model.update({ where: { id }, data: restored });
              }
            }
          },
        );
      },
    );
    assert.ok(connection.credentialExpiresAt > new Date());
    assert.ok(!connection.encryptedCredential.includes("synthetic"));
    assert.equal(
      openSecret(
        connection.encryptedCredential,
        "kavosh:connection:" + org.id + ":INSTAGRAM:" + connection.externalId,
      ).toString(),
      "synthetic-long-token",
    );
    await suite.test(
      "only one eligible owner refresh can rotate the token",
      async () => {
        const path =
          base +
          "/organizations/" +
          org.id +
          "/instagram/connections/" +
          connection.id +
          "/refresh";
        const refresh = (cookie = actor.cookie) =>
          fetch(path, { method: "POST", headers: { origin, cookie } });
        await db.socialConnection.update({
          where: { id: connection.id },
          data: { credentialExpiresAt: new Date(Date.now() + 30 * 86_400_000) },
        });
        assert.equal((await refresh()).status, 409);
        await db.socialConnection.update({
          where: { id: connection.id },
          data: { credentialIssuedAt: new Date(Date.now() - 2 * 86_400_000) },
        });
        assert.equal((await refresh(other.cookie)).status, 409);
        let release;
        let arrived;
        const arrival = new Promise((resolve) => {
          arrived = resolve;
        });
        const barrier = new Promise((resolve) => {
          release = resolve;
        });
        app.get(InstagramOAuthTransport).request = async (url) => {
          assert.equal(
            url.origin + url.pathname,
            "https://graph.instagram.com/refresh_access_token",
          );
          assert.equal(url.searchParams.get("grant_type"), "ig_refresh_token");
          assert.equal(
            url.searchParams.get("access_token"),
            "synthetic-long-token",
          );
          arrived();
          await barrier;
          return {
            access_token: "fixture-rotated-token",
            expires_in: 60 * 86400,
          };
        };
        const active = refresh();
        await Promise.race([
          arrival,
          active.then(() => assert.fail("Refresh never reached the provider")),
        ]);
        try {
          assert.equal((await refresh()).status, 409);
        } finally {
          release();
        }
        const response = await active;
        assert.equal(response.status, 201);
        assert.ok(!(await response.text()).includes("fixture-rotated-token"));
        const rotated = await db.socialConnection.findUniqueOrThrow({
          where: { id: connection.id },
        });
        assert.equal(rotated.credentialRefreshLeaseUntil, null);
        assert.equal(
          openSecret(
            rotated.encryptedCredential,
            "kavosh:connection:" +
              org.id +
              ":INSTAGRAM:" +
              connection.externalId,
          ).toString(),
          "fixture-rotated-token",
        );
        await db.socialConnection.update({
          where: { id: connection.id },
          data: {
            credentialIssuedAt: new Date(Date.now() - 2 * 86_400_000),
            credentialExpiresAt: new Date(Date.now() - 1),
          },
        });
        app.get(InstagramOAuthTransport).request = async () => {
          assert.fail("Expired credential reached the provider");
        };
        assert.equal((await refresh()).status, 409);

        await db.socialConnection.update({
          where: { id: connection.id },
          data: { credentialExpiresAt: new Date(Date.now() + 30 * 86_400_000) },
        });
        app.get(InstagramOAuthTransport).request = async () => {
          const disconnected = await fetch(
            base + "/organizations/" + org.id + "/connections/" + connection.id,
            { method: "DELETE", headers: { origin, cookie: actor.cookie } },
          );
          assert.equal(disconnected.status, 200);
          return {
            access_token: "fixture-stale-token",
            expires_in: 60 * 86400,
          };
        };
        assert.equal((await refresh()).status, 409);
        const revoked = await db.socialConnection.findUniqueOrThrow({
          where: { id: connection.id },
        });
        assert.equal(revoked.encryptedCredential, null);
        assert.equal(revoked.credentialRefreshLeaseUntil, null);
      },
    );
  },
);
