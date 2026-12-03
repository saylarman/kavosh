import assert from "node:assert/strict";
import { test } from "node:test";
import { evidenceRetentionWindow } from "../../apps/api/src/files/retention-window.ts";

test("the historical retention minimum has an exact UTC boundary and holds take precedence", () => {
  const detachedAt = new Date("2026-01-20T13:00:00Z");
  const policy = { version: 3, detachedRetentionDays: 30 };
  const deadline = new Date("2026-02-19T13:00:00Z");
  assert.deepEqual(
    evidenceRetentionWindow(detachedAt, false, policy, deadline),
    {
      state: "PERIOD_ELAPSED",
      policyVersion: 3,
      retainUntil: deadline,
    },
  );
  assert.equal(
    evidenceRetentionWindow(detachedAt, false, policy, new Date(+deadline - 1))
      .state,
    "RETAINED",
  );
  assert.equal(
    evidenceRetentionWindow(detachedAt, true, policy, deadline).state,
    "HELD",
  );
  assert.equal(
    evidenceRetentionWindow(detachedAt, false, null, deadline).state,
    "NO_POLICY",
  );
  assert.equal(
    evidenceRetentionWindow(null, false, null, deadline).state,
    "REFERENCED",
  );
});
