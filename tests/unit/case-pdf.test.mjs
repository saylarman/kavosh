import { test } from "node:test";
import assert from "node:assert/strict";
import { casePdfBody } from "../../apps/api/src/reports/workload-pdf.ts";

test("case PDF body isolates Persian text and escapes untrusted labels and values", () => {
  const body = casePdfBody([
    ["عنوان<&", "پروندهٔ آزمایشی"],
    ["Detail", "</td><script>alert(1)</script>"],
  ]);
  assert.match(body, /<th scope="row"><bdi>عنوان&lt;&amp;<\/bdi><\/th>/u);
  assert.match(body, /<td><bdi>پروندهٔ آزمایشی<\/bdi><\/td>/u);
  assert.match(body, /&lt;\/td&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(body, /<script>/);
});
