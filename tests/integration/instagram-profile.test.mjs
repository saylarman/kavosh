import assert from "node:assert/strict";
import { test } from "node:test";
import { collectInstagramProfile } from "../../dist/apps/api/src/monitoring/instagram-profile.js";

test("Instagram only accepts the owned profile and distinguishes zero, missing fields and no image", async (suite) => {
  const previous = process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION;
  process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION = "v26.0";
  suite.after(() => {
    if (previous === undefined)
      delete process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION;
    else process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION = previous;
  });
  let payload = {
    user_id: "123",
    username: "fixture_owner",
    name: "Synthetic profile",
    biography: "شرح آزمایشی",
    followers_count: 0,
    has_profile_pic: true,
    profile_picture_url:
      "https://scontent-fixture.cdninstagram.com/profile.jpg?token=synthetic",
  };
  suite.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url.origin, "https://graph.instagram.com");
    assert.equal(url.pathname, "/v26.0/me");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.authorization, "Bearer fixture");
    assert.ok(url.searchParams.get("fields").includes("followers_count"));
    return Response.json(payload);
  });
  const get = () => collectInstagramProfile("fixture", "123");
  const owned = await get();
  assert.equal(owned.state, "AVAILABLE");
  assert.equal(owned.followerCount, 0);
  assert.equal(owned.description, "شرح آزمایشی");
  assert.match(owned.photo.fingerprint, /^[0-9a-f]{64}$/u);
  payload = {
    ...payload,
    profile_picture_url:
      "https://scontent-fixture.cdninstagram.com/profile.jpg?token=another",
  };
  assert.equal((await get()).photo.fingerprint, owned.photo.fingerprint);
  payload = {
    ...payload,
    name: undefined,
    followers_count: undefined,
    has_profile_pic: false,
  };
  const sparse = await get();
  assert.equal(sparse.title, "fixture_owner");
  assert.equal(sparse.followerCount, null);
  assert.equal(sparse.photo, null);
  payload = { ...payload, user_id: "999" };
  assert.deepEqual(await get(), { state: "DENIED" });
});
