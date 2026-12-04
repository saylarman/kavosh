import assert from "node:assert/strict";
import { test } from "node:test";
import { TelegramBotAdapter } from "../../dist/apps/api/src/monitoring/providers.js";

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
