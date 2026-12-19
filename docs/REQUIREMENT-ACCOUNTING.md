# Requirement accounting

Each dimension shows PASS / PARTIAL / PENDING / BLOCKED / NOT APPLICABLE. PASS percentage uses applicable rows for that dimension. The traceability matrix preserves the original notes and evidence.

The explicitly reviewed documentation obligations have no integration or runtime operation. Other historical evidence is credited conservatively. Native and live prerequisites remain separate from implementation.

| Phase | Rows | Implementation | Verification | Integration | Runtime |
|---|---:|---|---|---|---|
| 00 | 11 | 3 / 8 / 0 / 0 / 0 (27.27%) | 2 / 7 / 2 / 0 / 0 (18.18%) | 0 / 0 / 8 / 0 / 3 (0.00%) | 0 / 0 / 5 / 3 / 3 (0.00%) |
| 01 | 12 | 1 / 9 / 2 / 0 / 0 (8.33%) | 1 / 9 / 2 / 0 / 0 (8.33%) | 0 / 2 / 10 / 0 / 0 (0.00%) | 0 / 0 / 5 / 7 / 0 (0.00%) |
| 02 | 10 | 1 / 6 / 3 / 0 / 0 (10.00%) | 1 / 6 / 3 / 0 / 0 (10.00%) | 0 / 1 / 7 / 1 / 1 (0.00%) | 0 / 0 / 2 / 7 / 1 (0.00%) |
| 03 | 10 | 0 / 7 / 3 / 0 / 0 (0.00%) | 0 / 7 / 3 / 0 / 0 (0.00%) | 0 / 1 / 9 / 0 / 0 (0.00%) | 0 / 0 / 3 / 7 / 0 (0.00%) |
| 04 | 17 | 2 / 12 / 3 / 0 / 0 (11.76%) | 2 / 11 / 4 / 0 / 0 (11.76%) | 1 / 2 / 14 / 0 / 0 (5.88%) | 0 / 0 / 7 / 10 / 0 (0.00%) |
| 05 | 8 | 2 / 5 / 1 / 0 / 0 (25.00%) | 2 / 5 / 1 / 0 / 0 (25.00%) | 0 / 5 / 3 / 0 / 0 (0.00%) | 0 / 0 / 2 / 6 / 0 (0.00%) |
| 06 | 8 | 0 / 5 / 3 / 0 / 0 (0.00%) | 0 / 5 / 3 / 0 / 0 (0.00%) | 0 / 2 / 6 / 0 / 0 (0.00%) | 0 / 0 / 4 / 4 / 0 (0.00%) |
| 07 | 7 | 0 / 3 / 4 / 0 / 0 (0.00%) | 0 / 3 / 4 / 0 / 0 (0.00%) | 0 / 1 / 6 / 0 / 0 (0.00%) | 0 / 0 / 4 / 3 / 0 (0.00%) |
| 08 | 12 | 1 / 8 / 3 / 0 / 0 (8.33%) | 1 / 8 / 3 / 0 / 0 (8.33%) | 0 / 5 / 7 / 0 / 0 (0.00%) | 0 / 0 / 3 / 9 / 0 (0.00%) |
| 09 | 9 | 0 / 8 / 1 / 0 / 0 (0.00%) | 0 / 8 / 1 / 0 / 0 (0.00%) | 0 / 2 / 7 / 0 / 0 (0.00%) | 0 / 0 / 1 / 8 / 0 (0.00%) |
| 10 | 10 | 1 / 8 / 1 / 0 / 0 (10.00%) | 1 / 8 / 1 / 0 / 0 (10.00%) | 0 / 5 / 5 / 0 / 0 (0.00%) | 0 / 0 / 4 / 6 / 0 (0.00%) |
| 11 | 9 | 0 / 2 / 7 / 0 / 0 (0.00%) | 0 / 2 / 7 / 0 / 0 (0.00%) | 0 / 2 / 7 / 0 / 0 (0.00%) | 0 / 0 / 9 / 0 / 0 (0.00%) |
| 12 | 8 | 0 / 0 / 8 / 0 / 0 (0.00%) | 0 / 0 / 8 / 0 / 0 (0.00%) | 0 / 0 / 8 / 0 / 0 (0.00%) | 0 / 0 / 8 / 0 / 0 (0.00%) |
| All | 58 | 1 / 5 / 52 / 0 / 0 (1.72%) | 1 / 4 / 53 / 0 / 0 (1.72%) | 0 / 1 / 56 / 0 / 1 (0.00%) | 0 / 0 / 56 / 1 / 1 (0.00%) |
| Overall | 189 | 12 / 86 / 91 / 0 / 0 (6.35%) | 11 / 83 / 95 / 0 / 0 (5.82%) | 1 / 29 / 153 / 1 / 5 (0.54%) | 0 / 0 / 113 / 71 / 5 (0.00%) |

## Explicit PASS evidence

- KAV-00-009 — AGENTS.md in baseline 0da1fde and current HEAD explicitly requires all six authoritative documents before working.
- KAV-02-001 — Baseline 0da1fde and inventory in IMPLEMENTATION-STATUS.md.
- KAV-02-004 — ARCHITECTURE.md records assumptions and unresolved infrastructure.
- KAV-02-005 — Git ancestry from baseline 0da1fde to application checkpoints.
- KAV-04-007 — PROVIDER-CAPABILITIES.md and ACCEPTANCE.md distinguish official Telegram and Instagram prerequisites, adapter limits and unavailable live evidence.
- KAV-06-001 — Implementation and verification only. ProviderRegistry implements Telegram Bot and Instagram OAuth source adapters. provider-capabilities.ts explicitly distinguishes supported, permission-gated, unavailable, unknown and unsupported features. The two controlled monitoring journeys, provider-capabilities.test.mjs and bilingual source profile Edge scenario verify this contract. MTProto remains unavailable pending separate authorization under KAV-04-003.
- KAV-07-002 — Implementation and verification only. The shared matching engine normalizes Arabic yeh/kaf, Arabic and Persian digits, marks and joining spaces while preserving original offsets. tests/unit/matching.test.mjs verifies exact versus normalized behavior and original UTF-16 slices. ObservationWriter stores both strings.
- KAV-06-007 — Implementation and verification only. ObservationWriter persists input.text and normalizeContent(input.text) in separate non-null ContentVersion columns. The version replay and authenticated Telegram webhook scenarios in monitoring-registry.test.mjs assert original diacritics and Persian digits alongside independently normalized text.
- KAV-10-005 — Implementation and verification only. Ranking projects popularity separately from relevance. It uses only one latest authorized observation per distinct post and exposes metric coverage without substituting zero for missing data. The matching integration and Persian Edge topic workflow verify these properties.
- KAV-07-006 — Implementation and verification only. Matching reads persisted observations and writes match evidence without collecting additional data. The organization matching regression verifies observation counts and zero collection runs.
- KAV-03-009 — Implementation and verification only. Original gate: no tokens in localStorage. Repository source inspection found no localStorage-backed application tokens, and the authenticated Edge session assertion checks both properties.
- KAV-12-005 — Implementation and verification only. Original gate: recurring workload schedules, XLSX/PDF, Persian RTL, history, expiring private grants, export audit, and formula safety. Migrations 028/031/033; workload execution integration, PDF Edge download, and XLSX structure/formula tests.

## Controlled integration evidence

- KAV-10-003 — Controlled Telegram and Instagram topic snapshots use current rule matches. Edge verifies duplicate evidence, private decisions and independent source and connection revocation. Narrative summaries and automatic recalculation remain open.
- KAV-07-002 — Controlled Telegram ingestion preserves original text while the matching pipeline consumes the observation. Native worker verification remains open.
- KAV-06-007 (PASS) — Controlled Telegram webhook through ObservationWriter, matching and archive in monitoring-registry.test.mjs. Native persistence and live provider acceptance remain open.
- KAV-01-006 — Controlled six-kind Job Center projects authorized domain records, reuses cancel and retry, and verifies stable filtering, cursors and independent source and connection revocation.
- KAV-03-007 — Controlled accounts verify one-time synthetic mail links, reset and replay denial, and updated-password sign-in in authenticated Edge.
- KAV-10-005 — Controlled topic ranking verifies actual zero, missing metrics, duplicate observations, immutable saved totals and Persian presentation.
- KAV-07-003 — Controlled versioned historical replay verifies lease recovery, source and connection revocation, cancellation, atomic publication and concurrent selected-volume reservation.
- KAV-07-005 — Controlled topic management and distinct topic statistics use current authorization; the Persian browser scenario exercises the persisted rule and topic workflow.
- KAV-07-006 — Controlled personal and organization matching consumes existing observations and creates no collection runs or observations.
- KAV-07-001 — Organization-shared rule versions, authorized source binding, member projections and replay-safe matching in isolated integration.
- KAV-12-007 — Controlled in-app event suppression and versioned self preferences verified across four notice kinds with default-on behavior and tenant isolation.
- KAV-03-009 — Authenticated Edge observed an HttpOnly session cookie and verified the current token was absent from local storage.
- KAV-04-004 — Controlled Instagram OAuth, connected-account authorization, concurrent manual refresh fencing, scheduled maintenance and encrypted token rotation.
- KAV-05-005 — Controlled Telegram and owned Instagram profile refresh, protected image capture, scoped history and grant authorization.
- KAV-06-001 — Controlled Instagram collection commits bounded pages, watermarks and shared observation outbox, including revocation and expiry denial.
- KAV-06-011 — Controlled Telegram and owned Instagram attachment collection, carousel provenance, destination validation and revocation of protected grants.
- KAV-08-001 — Source profile projects persisted authorized metadata and bilingual capability states and returns denial after revocation.
- KAV-08-003 — Controlled archive version history with current source grants, protected file references and media filters.
- KAV-09-002 — Controlled archive tests cover exact observation and saved canonical whole-term filters, filter-bound pagination, and current topic, rule, team, source and connection access.
- KAV-10-004 — Isolated ranking API verifies ACL, weighted score explanations, policy version publication and request overrides.
- KAV-10-006 — Persisted evaluations retain score explanations and disappear on evidence revocation. Trend periods and canonical ranked-term scopes open the current-authorized archive.
- KAV-10-001 — Controlled observation-to-analysis flows verify deterministic and selected-source Claude execution, budget settlement and actor-private activity after separate source and connection revocation.
- KAV-11-004 — Persisted case transitions and within-column ordering in the authenticated Persian board.
- KAV-11-005 — Case and observation access plus protected evidence grants in isolated integration.
- KAV-12-004 — Saved workload configuration and authorized preview in isolated integration and Edge.
- KAV-12-001 — Tenant-scoped workspace and platform dashboard routes verified with source and connection isolation.
- KAV-12-005 — Controlled production handler and scheduler verify private XLSX and Persian/English PDF, protected download, deduplication and disabled-owner rejection.
- KAV-12-006 — Case, expiry and workload completion notices retain recipient, ownership and current artifact provenance guards. The no-store toolbar count shares those guards and excludes a notice after a connection ownership transfer.
- KAV-13-003 — Protected evidence holds and guarded manual deletion, persistent scan lease recovery, and audited manual provider-file quarantine with prior grant invalidation.
- KAV-13-006 — Isolated regression covers workload exports and case evidence after access revocation.
