import { test } from "node:test";
import assert from "node:assert/strict";
import { providerCapabilities } from "../../apps/api/src/monitoring/provider-capabilities.ts";
test("capabilities distinguish authorized Telegram delivery, Instagram pagination and unavailable transports", () => {
  const states = (name) =>
    Object.fromEntries(
      providerCapabilities(name).map(({ feature, state }) => [feature, state]),
    );
  const bot = states("TELEGRAM"),
    ig = states("INSTAGRAM");
  assert.equal(bot.webhooks, "PERMISSION_REQUIRED");
  assert.equal(bot.historicalContent, "UNSUPPORTED");
  assert.equal(ig.incrementalContent, "SUPPORTED");
  assert.equal(ig.tokenRefresh, "PERMISSION_REQUIRED");
  assert.equal(ig.historicalContent, "TEMPORARILY_UNAVAILABLE");
  assert.deepEqual(Object.keys(bot), Object.keys(ig));
  const { tokenRefresh, ...other } = states("TELEGRAM_MTPROTO");
  assert.equal(tokenRefresh, "UNSUPPORTED");
  assert.ok(
    Object.values(other).every((v) =>
      ["UNKNOWN", "TEMPORARILY_UNAVAILABLE"].includes(v),
    ),
  );
  assert.ok(Object.values(states("UNKNOWN")).every((v) => v === "UNKNOWN"));
});
