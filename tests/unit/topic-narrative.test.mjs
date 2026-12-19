import assert from "node:assert/strict";
import { test } from "node:test";
import { topicNarrative } from "../../apps/web/app/intelligence/topic-narrative.ts";

test("localized topic narrative measures distinct grouped posts and uses only available highlights", () => {
  const snapshot = {
    days: 7,
    postCount: 3,
    sourceCount: 2,
    groups: [{ observationIds: ["a", "b", "a"] }],
  };
  assert.equal(topicNarrative(snapshot, "fa"), null);
  const record = {
    ...snapshot,
    highlights: [{ term: "باران", posts: 2, sources: 1 }],
  };
  assert.match(
    topicNarrative(record, "en"),
    /66\.7% of posts across 1 source\. 2 posts belonged/u,
  );
  assert.match(topicNarrative(record, "fa"), /۶۶٫۷٪ از پست‌ها و در ۱ منبع/u);
  assert.equal(topicNarrative({ ...record, postCount: 0 }, "en"), null);
});
