import { test } from "node:test";
import assert from "node:assert/strict";
import { clusterPosts } from "../../dist/apps/api/src/matching/topic-clusters.js";

test("topic grouping uses shared distinct terms and does not chain weak matches", () => {
  const posts = [
    "کتاب نمایشگاه تهران #هنر",
    "کتاب نمایشگاه تهران",
    "کتاب نمایشگاه تهران فروش",
    "جشن موسیقی",
    "جشن موسیقی",
  ].map((text, index) => ({
    id: String(index),
    sourceId: String(index % 2),
    text,
  }));
  const result = clusterPosts(posts);
  assert.equal(result.sourceCount, 2);
  assert.equal(result.postCount, 5);
  assert.deepEqual(
    result.groups.map((g) => [g.kind, g.observationIds]),
    [
      ["SIMILAR", ["0", "1"]],
      ["DUPLICATE", ["3", "4"]],
    ],
  );
  assert.ok(
    result.highlights.every(
      (h) => h.posts === 3 && h.sources === 2 && h.example === "0",
    ),
  );
  assert.deepEqual(clusterPosts([]).groups, []);
});
