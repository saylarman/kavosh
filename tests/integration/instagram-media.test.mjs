import assert from "node:assert/strict";
import { test } from "node:test";
import dns from "node:dns/promises";
import https from "node:https";
import { EventEmitter } from "node:events";
import { fetchInstagramMedia } from "../../dist/apps/api/src/monitoring/provider-media.js";
import {
  listInstagramCarousel,
  resolveInstagramMedia,
} from "../../dist/apps/api/src/monitoring/instagram-media.js";

test("Instagram children traversal is owned, ordered and bounded to the official parent route", async (suite) => {
  const previous = process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION;
  process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION = "v26.0";
  suite.after(() => {
    if (previous === undefined)
      delete process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION;
    else process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION = previous;
  });
  let owner = "456";
  const visits = [];
  suite.mock.method(globalThis, "fetch", async (target, options) => {
    assert.equal(target.origin, "https://graph.instagram.com");
    assert.equal(options.redirect, "error");
    if (target.pathname === "/v26.0/123")
      return Response.json({
        id: "123",
        owner: { id: owner },
        media_type: "CAROUSEL_ALBUM",
      });
    assert.equal(target.pathname, "/v26.0/123/children");
    assert.equal(target.searchParams.get("limit"), "10");
    const cursor = target.searchParams.get("after");
    visits.push(cursor);
    return Response.json({
      data: cursor
        ? [
            { id: "321", media_type: "IMAGE" },
            { id: "654", media_type: "VIDEO" },
          ]
        : [
            { id: "321", media_type: "IMAGE" },
            { id: "500" },
            { id: "123", media_type: "VIDEO" },
          ],
      paging: {
        next: "https://arbitrary.example/ignored",
        cursors: { after: cursor ? "third" : "second" },
      },
    });
  });
  assert.deepEqual(await listInstagramCarousel("synthetic", "456", "123"), {
    state: "AVAILABLE",
    incomplete: true,
    children: [
      { id: "321", mediaType: "IMAGE", position: 1 },
      { id: "654", mediaType: "VIDEO", position: 5 },
    ],
  });
  assert.deepEqual(visits, [null, "second"]);
  owner = "999";
  assert.deepEqual(await listInstagramCarousel("synthetic", "456", "123"), {
    state: "DENIED",
  });
  assert.deepEqual(visits, [null, "second"]);
});

test("Instagram only resolves matching owned media through the official endpoint", async (suite) => {
  const previous = process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION;
  process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION = "v26.0";
  suite.after(() => {
    if (previous === undefined)
      delete process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION;
    else process.env.KAVOSH_INSTAGRAM_GRAPH_VERSION = previous;
  });
  const url =
    "https://scontent-fixture.cdninstagram.com/image.jpg?test=signature";
  let value = {
    id: "123",
    owner: { id: "456" },
    media_type: "IMAGE",
    media_url: url,
  };
  suite.mock.method(globalThis, "fetch", async (target, options) => {
    assert.equal(target.origin, "https://graph.instagram.com");
    assert.equal(target.pathname, "/v26.0/123");
    assert.equal(
      target.searchParams.get("fields"),
      "id,owner,media_type,media_url",
    );
    assert.deepEqual(options.headers, { authorization: "Bearer synthetic" });
    assert.equal(options.redirect, "error");
    return Response.json(value);
  });
  const resolve = (mime = "image/jpeg") =>
    resolveInstagramMedia("synthetic", "456", "123", mime);
  assert.deepEqual(await resolve(), { state: "AVAILABLE", mediaUrl: url });
  assert.deepEqual(await resolve("video/mp4"), { state: "UNAVAILABLE" });
  value = { ...value, media_type: "VIDEO" };
  assert.deepEqual(await resolve("video/mp4"), {
    state: "AVAILABLE",
    mediaUrl: url,
  });
  assert.deepEqual(await resolve(), { state: "UNAVAILABLE" });
  value = { ...value, media_url: undefined };
  assert.deepEqual(await resolve("video/mp4"), { state: "UNAVAILABLE" });
  value = { ...value, owner: { id: "999" } };
  assert.deepEqual(await resolve("video/mp4"), { state: "DENIED" });
  value = { ...value, unknown: "a".repeat(66_000) };
  await assert.rejects(resolve(), /Instagram media lookup failed/);
});

test("Instagram media transfers validate the signed CDN host, DNS, headers and streaming bound", async (suite) => {
  let destination = "127.0.0.1";
  let mode = "redirect";
  let contentType = "image/jpeg";
  let bytes = Buffer.from("ffd8ff00", "hex");
  let requests = 0;
  let lookups = 0;
  suite.mock.method(dns, "lookup", async () => {
    lookups++;
    return [{ address: destination, family: 4 }];
  });
  suite.mock.method(https, "request", (options, receive) => {
    requests++;
    assert.equal(options.hostname, destination);
    assert.equal(options.servername, "scontent-fixture.cdninstagram.com");
    assert.deepEqual(options.headers, { Host: options.servername });
    assert.equal(options.path, "/image.jpg?test=signature");
    const request = new EventEmitter();
    request.end = () => {
      const response = new EventEmitter();
      response.destroy = () => {};
      response.statusCode = mode === "redirect" ? 302 : 200;
      response.headers = {
        "content-type": mode === "html" ? "text/html" : contentType,
      };
      receive(response);
      if (mode === "oversized") response.emit("data", Buffer.alloc(33));
      if (mode === "complete") response.emit("data", bytes);
      response.emit("end");
    };
    return request;
  });
  for (const unsafe of [
    "https://scontent-fixture.cdninstagram.com.example.invalid/image.jpg",
    "https://scontent-fixture.cdninstagram.com@127.0.0.1/image.jpg",
    "http://scontent-fixture.cdninstagram.com/image.jpg",
    "https://scontent-fixture.cdninstagram.com:8080/image.jpg",
    "https://other.cdninstagram.com/image.jpg",
  ])
    await assert.rejects(
      fetchInstagramMedia(unsafe, 32, "image/jpeg"),
      /Invalid Instagram media destination/,
    );
  assert.equal(lookups, 0);
  const download = (mime = "image/jpeg") =>
    fetchInstagramMedia(
      "https://scontent-fixture.cdninstagram.com/image.jpg?test=signature",
      32,
      mime,
    );
  await assert.rejects(download(), /Invalid provider media destination/);
  assert.equal(requests, 0);
  destination = "93.184.216.34";
  await assert.rejects(download(), /Rejected provider media response/);
  mode = "html";
  await assert.rejects(download(), /Rejected provider media response/);
  mode = "oversized";
  await assert.rejects(download(), /exceeds the byte limit/);
  mode = "complete";
  assert.deepEqual(await download(), Buffer.from("ffd8ff00", "hex"));
  await assert.rejects(
    download("video/mp4"),
    /Rejected provider media response/,
  );
  contentType = "video/mp4";
  bytes = Buffer.from(
    "000000186674797069736f6d0000020069736f6d6d703431",
    "hex",
  );
  mode = "oversized";
  await assert.rejects(download("video/mp4"), /exceeds the byte limit/);
  mode = "complete";
  assert.deepEqual(await download("video/mp4"), bytes);
});
