import assert from "node:assert/strict";
import { test } from "node:test";
import {
  matchContent,
  normalizeContent,
} from "../../apps/api/src/matching/rules.ts";

test("Persian normalization preserves explainable original UTF-16 spans", () => {
  const text = "📌 كِتاب‌خانه ۱۲۳";
  assert.equal(normalizeContent(text), "📌 کتاب خانه 123");
  const result = matchContent(text, { kind: "term", value: "کتاب خانه ١٢٣" });
  assert.equal(result.matched, true);
  assert.deepEqual(
    result.spans.map(({ start, end }) => text.slice(start, end)),
    ["كِتاب‌خانه ۱۲۳"],
  );
});

test("hashtags and exact phrases respect Unicode boundaries", () => {
  const text = "#پایش_اجتماعی #پایش‌ و کاوشگران کاوش";
  assert.deepEqual(
    matchContent(text, {
      kind: "term",
      value: "پایش",
      hashtag: true,
    }).spans.map(({ start, end }) => text.slice(start, end)),
    ["#پایش"],
  );
  assert.deepEqual(
    matchContent(text, { kind: "term", value: "کاوش", exact: true }).spans.map(
      ({ start, end }) => text.slice(start, end),
    ),
    ["کاوش"],
  );
  assert.equal(
    matchContent("KAVOSH", { kind: "term", value: "kavosh", exact: true })
      .matched,
    false,
  );
});

test("boolean groups explain positive terms and reject invalid complexity", () => {
  const rule = {
    kind: "and",
    rules: [
      {
        kind: "or",
        rules: [
          { kind: "term", value: "پایش" },
          { kind: "term", value: "monitoring" },
        ],
      },
      { kind: "not", rule: { kind: "term", value: "لغو" } },
    ],
  };
  assert.equal(matchContent("پایش لغو شد", rule).matched, false);
  assert.deepEqual(matchContent("پایش آغاز شد", rule), {
    matched: true,
    spans: [{ start: 0, end: 4 }],
  });
  assert.throws(
    () => matchContent("text", { kind: "or", rules: [] }),
    RangeError,
  );
  assert.throws(
    () =>
      matchContent("text", {
        kind: "and",
        rules: Array(26).fill({ kind: "term", value: "text" }),
      }),
    RangeError,
  );
});

test("Arabic yeh and kaf, joining spaces and both digit sets share searchable spans", () => {
  for (const original of ["مِي‌كند ۱۲٣", "مى‍کند ١٢۳", "می کند 123"]) {
    assert.equal(normalizeContent(original), "می کند 123");
    const result = matchContent(original, {
      kind: "term",
      value: "می کند 123",
      exact: false,
    });
    assert.equal(result.matched, true);
    assert.equal(
      matchContent(original, { kind: "term", value: "می کند 123", exact: true })
        .matched,
      original === "می کند 123",
    );
    assert.deepEqual(
      result.spans.map(({ start, end }) => original.slice(start, end)),
      [original],
    );
  }
});
