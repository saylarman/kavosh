import { test } from "node:test";
import assert from "node:assert/strict";
import { topicFrequency } from "../../dist/apps/api/src/matching/topic-frequency.js";

test("term comparisons use full-window counts before ranking either period", () => {
  const current = [
    { id: "current", sourceId: "source", text: "#کاوش #كاوش #common" },
  ];
  const previous = [
    {
      id: "previous",
      sourceId: "source",
      text:
        "#common " +
        Array.from(
          { length: 20 },
          (_, index) => "#other" + index + " #other" + index,
        ).join(" "),
    },
  ];
  const ranking = topicFrequency(current, previous);
  assert.deepEqual(ranking.hashtags, [
    {
      term: "#کاوش",
      occurrences: 2,
      observations: 1,
      sources: 1,
      previousOccurrences: 0,
    },
    {
      term: "#common",
      occurrences: 1,
      observations: 1,
      sources: 1,
      previousOccurrences: 1,
    },
  ]);
  assert.equal(ranking.previous.hashtags.length, 20);
  assert.equal(
    ranking.previous.hashtags.some(({ term }) => term === "#common"),
    false,
  );
});
