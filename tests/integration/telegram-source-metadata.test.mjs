import assert from "node:assert/strict";
import dns from "node:dns/promises";
import { EventEmitter } from "node:events";
import https from "node:https";
import { test } from "node:test";
import { TelegramBotAdapter } from "../../dist/apps/api/src/monitoring/providers.js";
import { fetchTelegramMedia } from "../../dist/apps/api/src/monitoring/provider-media.js";
import { telegramMediaReference } from "../../dist/apps/api/src/monitoring/telegram-media.js";

test("Telegram media rejects arbitrary destinations and invalid references before network access", async () => {
  const token = "12345:" + "a".repeat(24);
  for (const path of [
    "https://127.0.0.1/photos/file.jpg",
    "//api.telegram.org/photos/file.jpg",
    "photos/../file.jpg",
    "photos/file%2fother.jpg",
    "photos/file.jpg?query",
    "photos/file.pdf",
    "other/file.jpg",
  ]) {
    await assert.rejects(
      fetchTelegramMedia(token, path, "image/jpeg", 64),
      /Invalid provider media reference/,
    );
  }
  assert.equal(
    telegramMediaReference(
      {
        file_id: "fixture",
        file_unique_id: "fixture",
        file_size: 6 * 1024 * 1024,
      },
      "image/jpeg",
    ),
    undefined,
  );
});

test("Telegram media pins public DNS results and rejects redirects and oversized streamed content", async (suite) => {
  let destination = "127.0.0.1";
  let mode = "redirect";
  let requests = 0;
  suite.mock.method(dns, "lookup", async () => [
    { address: destination, family: 4 },
  ]);
  suite.mock.method(https, "request", (options, handleResponse) => {
    requests++;
    assert.equal(options.hostname, destination);
    assert.equal(options.servername, "api.telegram.org");
    const request = new EventEmitter();
    request.end = () => {
      const response = new EventEmitter();
      response.destroy = () => {};
      response.statusCode = mode === "redirect" ? 302 : 200;
      response.headers = {
        "content-type": "image/jpeg",
        location: "https://example.invalid/",
      };
      handleResponse(response);
      if (mode === "oversized") {
        response.emit("data", Buffer.alloc(33));
        response.emit("data", Buffer.alloc(32));
      }
      response.emit("end");
    };
    return request;
  });
  const fetchMedia = () =>
    fetchTelegramMedia(
      "12345:" + "a".repeat(24),
      "photos/file.jpg",
      "image/jpeg",
      64,
    );
  await assert.rejects(fetchMedia(), /Invalid provider media destination/);
  assert.equal(requests, 0);
  destination = "93.184.216.34";
  await assert.rejects(fetchMedia(), /Rejected provider media response/);
  mode = "oversized";
  await assert.rejects(fetchMedia(), /exceeds the byte limit/);
  assert.equal(requests, 2);
});

test("Telegram metadata preserves zero, unavailable counts, and immutable source binding", async (suite) => {
  const methods = [];
  let metric = Response.json({ ok: true, result: 0 });
  suite.mock.method(globalThis, "fetch", async (url, init) => {
    const request = new URL(url);
    assert.equal(request.origin, "https://api.telegram.org");
    const method = request.pathname.split("/").at(-1);
    const body = JSON.parse(init.body);
    methods.push(method);
    if (method === "getChat") {
      assert.ok(["@sample_channel", "-10012345"].includes(body.chat_id));
      return Response.json({
        ok: true,
        result: { id: -10012345, type: "channel", title: "Synthetic channel" },
      });
    }
    if (method === "getChatMember") {
      assert.deepEqual(body, { chat_id: -10012345, user_id: 12345 });
      return Response.json({ ok: true, result: { status: "administrator" } });
    }
    assert.equal(method, "getChatMemberCount");
    assert.equal(body.chat_id, "-10012345");
    return metric;
  });
  const adapter = new TelegramBotAdapter();
  const token = "12345:" + "a".repeat(24);
  const get = (expected = "-10012345") =>
    adapter.refreshMetadata(token, "sample_channel", "12345", expected);
  assert.equal((await get()).memberCount, 0);
  metric = new Response(null, { status: 403 });
  assert.equal((await get()).memberCount, null);
  metric = Response.json({ ok: true, result: -1 });
  await assert.rejects(get(), (error) => error.getStatus() === 502);
  methods.length = 0;
  assert.equal(await get("-10098765"), null);
  assert.ok(!methods.includes("getChatMemberCount"));
});
