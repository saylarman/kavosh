import { readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const master = await readFile("KAVOSH-MASTER-REQUIREMENTS.md", "utf8");
const matrix = await readFile("docs/REQUIREMENTS-TRACEABILITY.md", "utf8");
const ids = [...master.matchAll(/^- \*\*(KAV-\d{2}-\d{3})\*\*/gm)].map(
  ([, id]) => id,
);
const entries = matrix
  .split(/\r?\n/u)
  .filter((line) => /^\| KAV-/u.test(line))
  .map((line) => line.split("|").map((part) => part.trim()));
assert.equal(ids.length, 189);
assert.deepEqual(entries.map((row) => row[1]).sort(), ids.sort());

const review = {
  "KAV-02-001": {
    evidence: "Baseline 0da1fde and inventory in IMPLEMENTATION-STATUS.md",
  },
  "KAV-02-004": {
    evidence:
      "ARCHITECTURE.md records assumptions and unresolved infrastructure",
  },
  "KAV-02-005": {
    evidence: "Git ancestry from baseline 0da1fde to application checkpoints",
  },
};
function dimensions(row) {
  const [, id] = row;
  if (review[id])
    return [
      "PASS",
      id === "KAV-02-004" ? "PARTIAL" : "PASS",
      "NOT APPLICABLE",
      "NOT APPLICABLE",
    ];
  const implemented =
    row[11] === "Implemented" || row[11] === "Partial" ? "PARTIAL" : "PENDING";
  const verified = row[12].startsWith("Pending") ? "PENDING" : "PARTIAL";
  const integrated = row[13].startsWith("Blocked") ? "BLOCKED" : "PENDING";
  const runtime =
    /native|live|configured services|authorized accounts|external delivery/iu.test(
      row[13],
    )
      ? "BLOCKED"
      : "PENDING";
  return [implemented, verified, integrated, runtime];
}
const statuses = ["PASS", "PARTIAL", "PENDING", "BLOCKED", "NOT APPLICABLE"];
const groups = [...new Set(entries.map((row) => row[2]))].sort();
const lines = [
  "# Requirement accounting",
  "",
  "Each dimension shows PASS / PARTIAL / PENDING / BLOCKED / NOT APPLICABLE. PASS percentage uses applicable rows for that dimension. The traceability matrix preserves the original notes and evidence.",
  "",
  "The three explicitly reviewed entries are documentary baseline obligations with no integration or runtime operation. Other historical evidence is credited conservatively. Native and live prerequisites remain separate from implementation.",
  "",
  "| Phase | Rows | Implementation | Verification | Integration | Runtime |",
  "|---|---:|---|---|---|---|",
];
for (const phase of [...groups, "Overall"]) {
  const rows = entries.filter((row) => phase === "Overall" || row[2] === phase);
  const vectors = rows.map(dimensions);
  const columns = [0, 1, 2, 3].map((index) => {
    const counts = statuses.map(
      (status) => vectors.filter((vector) => vector[index] === status).length,
    );
    const applicable = rows.length - counts[4];
    return (
      counts.join(" / ") +
      " (" +
      (applicable ? ((100 * counts[0]) / applicable).toFixed(2) + "%" : "N/A") +
      ")"
    );
  });
  lines.push("| " + [phase, rows.length, ...columns].join(" | ") + " |");
}
lines.push("", "## Explicit PASS evidence", "");
for (const [id, source] of Object.entries(review))
  lines.push("- " + id + " — " + source.evidence + ".");
await writeFile("docs/REQUIREMENT-ACCOUNTING.md", lines.join("\n") + "\n");

const evidenceRows = entries.map((row) => {
  const [implementation, verification, integration, runtime] = dimensions(row);
  return JSON.stringify({
    id: row[1],
    phase: row[2],
    implementation,
    verification,
    integration,
    runtime,
    module: row[14],
    evidence: review[row[1]]?.evidence ?? row[10],
    remaining: row[15],
    legacy: {
      implementation: row[11],
      verification: row[12],
      integration: row[13],
      status: row[18],
    },
  });
});
await writeFile(
  "docs/REQUIREMENT-EVIDENCE.jsonl",
  evidenceRows.join("\n") + "\n",
);
