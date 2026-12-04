import assert from "node:assert/strict";
import { test } from "node:test";
import { nextWorkloadSlot } from "../../apps/api/src/reports/workload-calendar.ts";

test("workload schedules skip missing local times and run a repeated local time once", () => {
  const calendar = {
    timezone: "America/New_York",
    localTime: "02:30",
    weekday: null,
  };
  assert.equal(
    nextWorkloadSlot(calendar, new Date("2026-03-08T00:00:00Z")).toISOString(),
    "2026-03-09T06:30:00.000Z",
  );
  calendar.localTime = "01:30";
  assert.equal(
    nextWorkloadSlot(calendar, new Date("2026-11-01T04:00:00Z")).toISOString(),
    "2026-11-01T05:30:00.000Z",
  );
  assert.equal(
    nextWorkloadSlot(calendar, new Date("2026-11-01T05:31:00Z")).toISOString(),
    "2026-11-02T06:30:00.000Z",
  );
});
