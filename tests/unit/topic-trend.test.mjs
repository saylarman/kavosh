import assert from "node:assert/strict";
import { test } from "node:test";
import {
  topicTrend,
  topicMetricChange,
} from "../../apps/api/src/matching/topic-trend.ts";

test("comparison does not report a percentage with missing coverage or a zero denominator", () => {
  assert.deepEqual(topicMetricChange(8n, 4n), {
    absolute: "4",
    percentage: 100,
  });
  assert.deepEqual(topicMetricChange(8n, 0n), {
    absolute: "8",
    percentage: null,
  });
  assert.deepEqual(topicMetricChange(8n, null), {
    absolute: null,
    percentage: null,
  });
});

test("topic trends preserve UTC boundaries, distinct sources and metric coverage", () => {
  const rows = [
    {
      observedAt: new Date("2025-01-05T23:59:59Z"),
      sourceId: "a",
      engagement: null,
      views: 0n,
    },
    {
      observedAt: new Date("2025-01-06T00:00:00Z"),
      sourceId: "a",
      engagement: 2n,
      views: null,
    },
    {
      observedAt: new Date("2025-01-06T00:01:00Z"),
      sourceId: "a",
      engagement: 3n,
      views: null,
    },
    {
      observedAt: new Date("2025-03-01T00:00:00Z"),
      sourceId: "b",
      engagement: null,
      views: null,
    },
  ];
  const weekly = topicTrend(rows, "week");
  assert.deepEqual(
    weekly.map(({ from }) => from),
    [
      "2024-12-30T00:00:00.000Z",
      "2025-01-06T00:00:00.000Z",
      "2025-02-24T00:00:00.000Z",
    ],
  );
  assert.equal(weekly[0].views, "0");
  assert.equal(weekly[1].views, null);
  assert.equal(weekly[1].engagement, "5");
  assert.equal(weekly[1].engagementObservations, 2);
  assert.equal(weekly[1].sources, 1);
  assert.deepEqual(
    topicTrend(rows, "month").map(({ from }) => from),
    ["2025-01-01T00:00:00.000Z", "2025-03-01T00:00:00.000Z"],
  );
});
