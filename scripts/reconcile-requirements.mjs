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

const matrixPhases = new Map(entries.map((row) => [row[1], row[2]]));
let masterPhase;
for (const line of master.split(/\r?\n/u)) {
  if (line.startsWith("## "))
    masterPhase = /^## \d+\. Phase (\d{2}) —/u.exec(line)?.[1];
  const requirement = /^- \*\*(KAV-\d{2}-\d{3})\*\*/u.exec(line)?.[1];
  if (masterPhase && requirement)
    assert.equal(matrixPhases.get(requirement), masterPhase, requirement);
}

const review = {
  "KAV-00-009": {
    evidence:
      "AGENTS.md in baseline 0da1fde and current HEAD explicitly requires all six authoritative documents before working",
  },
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
  "KAV-04-007": {
    evidence:
      "PROVIDER-CAPABILITIES.md and ACCEPTANCE.md distinguish official Telegram and Instagram prerequisites, adapter limits and unavailable live evidence",
  },
};
const integrationEvidence = {
  "KAV-10-003":
    "Controlled Telegram and Instagram topic snapshots use current rule matches. Edge verifies duplicate evidence, private decisions and independent source and connection revocation. Narrative summaries and automatic recalculation remain open",
  "KAV-07-002":
    "Controlled Telegram ingestion preserves original text while the matching pipeline consumes the observation. Native worker verification remains open",
  "KAV-06-007":
    "Controlled Telegram webhook through ObservationWriter, matching and archive in monitoring-registry.test.mjs. Native persistence and live provider acceptance remain open",
  "KAV-01-006":
    "Controlled six-kind Job Center projects authorized domain records, reuses cancel and retry, and verifies stable filtering, cursors and independent source and connection revocation",
  "KAV-03-007":
    "Controlled accounts verify one-time synthetic mail links, reset and replay denial, and updated-password sign-in in authenticated Edge",
  "KAV-10-005":
    "Controlled topic ranking verifies actual zero, missing metrics, duplicate observations, immutable saved totals and Persian presentation",
  "KAV-07-003":
    "Controlled versioned historical replay verifies lease recovery, source and connection revocation, cancellation, atomic publication and concurrent selected-volume reservation",
  "KAV-07-005":
    "Controlled topic management and distinct topic statistics use current authorization; the Persian browser scenario exercises the persisted rule and topic workflow",
  "KAV-07-006":
    "Controlled personal and organization matching consumes existing observations and creates no collection runs or observations",
  "KAV-07-001":
    "Organization-shared rule versions, authorized source binding, member projections and replay-safe matching in isolated integration",
  "KAV-12-007":
    "Controlled in-app event suppression and versioned self preferences verified across four notice kinds with default-on behavior and tenant isolation",
  "KAV-03-009":
    "Authenticated Edge observed an HttpOnly session cookie and verified the current token was absent from local storage",
  "KAV-04-004":
    "Controlled Instagram OAuth, connected-account authorization, concurrent manual refresh fencing, scheduled maintenance and encrypted token rotation",
  "KAV-05-005":
    "Controlled Telegram and owned Instagram profile refresh, protected image capture, scoped history and grant authorization",
  "KAV-06-001":
    "Controlled Instagram collection commits bounded pages, watermarks and shared observation outbox, including revocation and expiry denial",
  "KAV-06-011":
    "Controlled Telegram and owned Instagram attachment collection, carousel provenance, destination validation and revocation of protected grants",
  "KAV-08-001":
    "Source profile projects persisted authorized metadata and bilingual capability states and returns denial after revocation",
  "KAV-08-003":
    "Controlled archive version history with current source grants, protected file references and media filters",
  "KAV-09-002":
    "Controlled archive tests cover exact observation and saved canonical whole-term filters, filter-bound pagination, and current topic, rule, team, source and connection access",
  "KAV-10-004":
    "Isolated ranking API verifies ACL, weighted score explanations, policy version publication and request overrides",
  "KAV-10-006":
    "Persisted evaluations retain score explanations and disappear on evidence revocation. Trend periods and canonical ranked-term scopes open the current-authorized archive",
  "KAV-10-001":
    "Controlled observation-to-analysis flows verify deterministic and selected-source Claude execution, budget settlement and actor-private activity after separate source and connection revocation",
  "KAV-11-004":
    "Persisted case transitions and within-column ordering in the authenticated Persian board",
  "KAV-11-005":
    "Case and observation access plus protected evidence grants in isolated integration",
  "KAV-12-004":
    "Saved workload configuration and authorized preview in isolated integration and Edge",
  "KAV-12-001":
    "Tenant-scoped workspace and platform dashboard routes verified with source and connection isolation",
  "KAV-12-005":
    "Controlled production handler and scheduler verify private XLSX and Persian/English PDF, protected download, deduplication and disabled-owner rejection",
  "KAV-12-006":
    "Case, expiry and workload completion notices retain recipient, ownership and current artifact provenance guards. The no-store toolbar count shares those guards and excludes a notice after a connection ownership transfer",
  "KAV-13-003":
    "Protected evidence holds and guarded manual deletion, persistent scan lease recovery, and audited manual provider-file quarantine with prior grant invalidation",
  "KAV-13-006":
    "Isolated regression covers workload exports and case evidence after access revocation",
};
const domainReview = {
  "KAV-06-001":
    "ProviderRegistry implements Telegram Bot and Instagram OAuth source adapters. provider-capabilities.ts explicitly distinguishes supported, permission-gated, unavailable, unknown and unsupported features. The two controlled monitoring journeys, provider-capabilities.test.mjs and bilingual source profile Edge scenario verify this contract. MTProto remains unavailable pending separate authorization under KAV-04-003.",
  "KAV-07-002":
    "The shared matching engine normalizes Arabic yeh/kaf, Arabic and Persian digits, marks and joining spaces while preserving original offsets. tests/unit/matching.test.mjs verifies exact versus normalized behavior and original UTF-16 slices. ObservationWriter stores both strings.",
  "KAV-06-007":
    "ObservationWriter persists input.text and normalizeContent(input.text) in separate non-null ContentVersion columns. The version replay and authenticated Telegram webhook scenarios in monitoring-registry.test.mjs assert original diacritics and Persian digits alongside independently normalized text.",
  "KAV-10-005":
    "Ranking projects popularity separately from relevance. It uses only one latest authorized observation per distinct post and exposes metric coverage without substituting zero for missing data. The matching integration and Persian Edge topic workflow verify these properties.",
  "KAV-07-006":
    "Matching reads persisted observations and writes match evidence without collecting additional data. The organization matching regression verifies observation counts and zero collection runs.",
  "KAV-03-009":
    "Original gate: no tokens in localStorage. Repository source inspection found no localStorage-backed application tokens, and the authenticated Edge session assertion checks both properties.",
  "KAV-12-005":
    "Original gate: recurring workload schedules, XLSX/PDF, Persian RTL, history, expiring private grants, export audit, and formula safety. Migrations 028/031/033; workload execution integration, PDF Edge download, and XLSX structure/formula tests.",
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
  const integrated = integrationEvidence[id]
    ? "PARTIAL"
    : row[13].startsWith("Blocked")
      ? "BLOCKED"
      : "PENDING";
  const runtime =
    /native|live|configured services|authorized accounts|external delivery/iu.test(
      row[13],
    )
      ? "BLOCKED"
      : "PENDING";
  return [
    domainReview[id] ? "PASS" : implemented,
    domainReview[id] ? "PASS" : verified,
    id === "KAV-06-007" && integrationEvidence[id] && domainReview[id]
      ? "PASS"
      : integrated,
    runtime,
  ];
}
const statuses = ["PASS", "PARTIAL", "PENDING", "BLOCKED", "NOT APPLICABLE"];
const groups = [...new Set(entries.map((row) => row[2]))].sort();
const lines = [
  "# Requirement accounting",
  "",
  "Each dimension shows PASS / PARTIAL / PENDING / BLOCKED / NOT APPLICABLE. PASS percentage uses applicable rows for that dimension. The traceability matrix preserves the original notes and evidence.",
  "",
  "The explicitly reviewed documentation obligations have no integration or runtime operation. Other historical evidence is credited conservatively. Native and live prerequisites remain separate from implementation.",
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
for (const [id, evidence] of Object.entries(domainReview))
  lines.push(
    "- " + id + " — Implementation and verification only. " + evidence,
  );
lines.push("", "## Controlled integration evidence", "");
for (const [id, source] of Object.entries(integrationEvidence))
  lines.push(
    "- " + id + (id === "KAV-06-007" ? " (PASS)" : "") + " — " + source + ".",
  );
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
    evidence: review[row[1]]?.evidence ?? domainReview[row[1]] ?? row[10],
    ...(integrationEvidence[row[1]] && {
      integrationEvidence: integrationEvidence[row[1]],
    }),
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
