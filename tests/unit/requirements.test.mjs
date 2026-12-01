import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";

test("all baseline requirement IDs are unique and have a traceability row and acceptance gate", async () => {
  const [requirements, traceability, acceptance] = await Promise.all(
    [
      "KAVOSH-MASTER-REQUIREMENTS.md",
      "docs/REQUIREMENTS-TRACEABILITY.md",
      "docs/ACCEPTANCE.md",
    ].map((path) => readFile(path, "utf8")),
  );
  const ids = [...requirements.matchAll(/^\- \*\*(KAV-\d{2}-\d{3})\*\*/gm)].map(
    (match) => match[1],
  );
  assert.ok(ids.length > 0);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) {
    assert.equal(traceability.split("| " + id + " |").length, 2, id);
    assert.equal(acceptance.split("**" + id + "**").length, 2, id);
  }
  for (let section = 0; section <= 16; section++) {
    assert.ok(
      ids.some((id) =>
        id.startsWith("KAV-" + String(section).padStart(2, "0") + "-"),
      ),
    );
  }
});

test("every source section is preserved in the requirement catalog", async () => {
  const clean = (text) => text.replace(/\s+/gu, " ").trim();
  const prompt = (await readFile("KAVOSH-MASTER-PROMPT.md", "utf8"))
    .replace(/\r/gu, "")
    .replaceAll("\\_", "_");
  const requirements = (await readFile("KAVOSH-MASTER-REQUIREMENTS.md", "utf8"))
    .replace(/\r/gu, "")
    .split("\n## Revision 02, section 1 ")[0];
  const sourceSections = [
    ...prompt.matchAll(
      /^\d+\\\. (.+)\n\n([\s\S]*?)(?=^\d+\\\. |$(?![\s\S]))/gmu,
    ),
  ];
  const catalogSections = [
    ...requirements.matchAll(
      /^## \d+\. (.+)\n([\s\S]*?)(?=^## \d+\. |$(?![\s\S]))/gmu,
    ),
  ];
  assert.equal(sourceSections.length, 17);
  assert.deepEqual(
    catalogSections.map(([, title, body]) => [
      title,
      clean(body.replace(/^- \*\*KAV-\d{2}-\d{3}\*\* /gmu, "")),
    ]),
    sourceSections.map(([, title, body]) => [title, clean(body)]),
  );
});
