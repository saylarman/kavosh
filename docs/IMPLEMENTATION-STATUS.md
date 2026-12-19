# Implementation status

Release readiness is **NOT READY**. The original prompt and all 157 original IDs are preserved. Revision 02 added 30 section-level IDs with their underlying clauses retained verbatim. Revision 03 added the continuous execution requirement KAV-18-001. The [traceability matrix](REQUIREMENTS-TRACEABILITY.md) and [remediation backlog](REMEDIATION-BACKLOG.md) track remaining work.

| Phase | Implementation | Verification | Integration |
|---|---|---|---|
| 00 | PARTIAL. Native PowerShell tooling and container-free CI, npm workspaces, API readiness, filesystem storage adapter and BullMQ probe. | PARTIAL. Windows filesystem, source checks and isolated API checks passed. | BLOCKED for unconfigured native PostgreSQL and Redis. Backup, recovery, storage integration and full local runtime remain open. |
| 01 | PARTIAL. Session controls, permission-scoped contexts, audited organization creation and rename, team creation and rename, member listing and custom role creation and assignment. | PARTIAL. Isolated HTTP integration and authenticated browser team creation passed. | PARTIAL. Management flow uses existing identity schema and browser UI. Native acceptance and remaining account lifecycle, team membership and archival, organization settings and lifecycle, role editing, and MFA are pending. |
| 02 | PENDING. Provider constraints documented. | PENDING. | BLOCKED for live Telegram and Instagram credentials. |
| 03–12 | PENDING. | PENDING. | PENDING. |

The supported local runtime is native Windows. ADR 004 supersedes earlier local container assumptions. The existing Compose manifest remains optional deployment material. No production deployment has occurred.

This checkpoint uses the existing identity migration. New endpoints are `GET /api/v1/health/ready` and `GET / POST /api/v1/organizations/:organizationId/teams`. The Persian management page lists and creates teams only after the backend checks current organization membership and the explicit organization role permission. Team creation records a correlated audit event in the same transaction. The isolated test checks cross-tenant read/write denial and behavior without the permission.

See [test evidence](TEST-EVIDENCE.md) for exact commands, outcomes, and limitations. The next dependency-ordered work is native service acceptance and the remaining Phase 01 identity administration and authentication flows.

## Revision 03 continuation state

Started from clean checkpoint `f2417b4`. This batch uses the existing identity migration and adds organization creation and rename, organization members, custom roles and role assignment, and team rename in `/management`. New organizations provision four role records and give the creator a separate explicit organization membership. Platform administration alone grants no member or content access. Role mutation rejects self-assignment, foreign tenant roles and permissions outside the acting membership. Changes and audit events share a serializable transaction.

Native environment discovery again found no configured application environment or PostgreSQL utilities. See the Native Windows setup for provisioning dedicated databases and an authorized Redis service. Isolated verification does not close either native gate. The next local work is invitation issue, revoke and atomic acceptance with an authorized delivery path, followed by verified password reset, TOTP and recovery codes. Continue with team membership and role administration before provider connection management.

## Revision 04 checkpoint

| Phase | Implementation | Verification | Integration |
|---|---|---|---|
| 00 | PARTIAL. Shared secret encryption reused for MFA and connector credentials. | Isolated security and persistence checks. | Native PostgreSQL, Redis and protected storage closure pending. |
| 01 | PARTIAL. Invitations, verified activation, account mail actions, MFA and recovery codes. | Isolated HTTP and authenticated Edge flows. | Live SMTP/native acceptance and remaining administration pending. |
| 02 | PARTIAL. Telegram Bot API connection, encryption, shared visibility, disconnect and reauthorization. | Provider fixtures and source access tests. | Live Telegram blocked. Instagram OAuth and MTProto pending. |
| 03 | PARTIAL. Authorized read scope, canonical source URL, scoped registration and lifecycle. | Source fixtures, deduplication and cross-team denial. | Full source metadata, imports and live qualification pending. |
| 04 | PARTIAL. Internal idempotent observations with preserved versions and explicit absent metrics. | Fixture ingestion and authorization checks. | Redis worker, scheduler and Job Center pending. |
| 05 | PARTIAL. Deterministic normalized phrase, hashtag and Boolean preview, personal saved rules, immutable versions and activation in both portals. | Unit, HTTP and isolated browser coverage. | Shared rules, topics, execution history and matched-result workflows pending. |
| 06 | PARTIAL. Authorized recent-observation archive in both portals. | Fixture archive and inherited visibility checks. | Source profiles, detail, retention and evidence pending. |
| 07 | PARTIAL. Normalized text search with a PostgreSQL GIN index and authorization applied in the search query. | Isolated Persian query and result access tests. | Native benchmarks, search filters, pagination, excerpts, saved views and export pending. |
| 08–12 | PENDING. | PENDING. | PENDING. |

See [next execution state](NEXT-EXECUTION-STATE.md) for routes, outstanding acceptance and exact continuation files.

## Revision 05 pipeline checkpoint

| Phase | Implementation | Verification and integration |
|---|---|---|
| 02 | PARTIAL. The connection owner can explicitly configure Telegram channel delivery when a public HTTPS ingress is set. The shared secret is sent directly to Telegram and stored as a digest. Credential rotation and disconnect clear local webhook authorization. | Bot API operations use authorized fixtures in tests. No live credentials were used. Meta OAuth and authorized MTProto remain pending. |
| 03 | PARTIAL. New sources are personal by default. Explicit team and organization sharing combine with existing connection permissions. Migration 010 backfills existing source visibility from the associated connection. | Isolated scope tests cover shared connections with personal sources and combined source/connection access. Native migration acceptance remains open. |
| 04 | PARTIAL. Authenticated Telegram channel text creates an idempotent observation and outbox record together. BullMQ dispatch uses the durable event ID; workers retry with exponential backoff and record terminal failures. Both portals show durable matching work for owned sources. | Fixture tests cover delivery authentication, source eligibility, duplicate delivery, automatic matching and search. Redis runtime and recovery, scheduled/manual collection, collection-run tracking and complete Job Center remain open. |
| 05 | PARTIAL. The worker processes active personal rule versions with current source visibility, records the source observation, rule version and evidence spans, and exposes authorized results. | Fixture dispatch and processing exercised through the production functions. Shared rules, topic rules and historical reprocessing remain open. |
| 00–01, 06–07 | Remain PARTIAL. Archive and search now also apply independent source visibility. | Native and product acceptance remain open. |
| 08–12 | PENDING. | PENDING. |

No live provider or production deployment was attempted. Telegram webhook delivery does not provide arbitrary history or a scheduler.

Revision 05 follow-up adds owner-controlled source visibility editing, audited within the mutation transaction. Source scope changes apply to details, archive, search and persisted matching results at read time.


### Revision 06 collection checkpoint

Phase 04 remains partial. Telegram metadata collection now supports manual and scheduled runs, pause/resume, cancellation, source-scoped history, renewable scheduling, expiring leases and bounded retries. The Job Center lists collection and matching for owned sources. Source-level audited retry is available. Provider cursors and native Redis acceptance remain open.


Phase 07 remains partial. The archive and normalized full-text results now support scoped keyset pagination. Saved searches, advanced filters, source and case indexing, and production search benchmarks remain open.

Revision 07 begins Phase 08 with an authenticated deterministic source ranking API and Persian explanation page. Implementation, verification and integration remain partial. External AI, persisted analysis, configurable rankings, review workflows and reporting remain open.

Phase 08 also supports on-demand deterministic analysis with normalized term frequencies, hashtags, a bounded excerpt and the current actor’s matching evidence. The Persian observation page links from the archive. Persisted runs, provider administration and human corrections remain open.

## Revision 08

Phase 08, PARTIAL. The personal deterministic observation result can be saved and fetched again using migration 012. Provider-backed execution and budgets remain open.

Phase 09, PARTIAL. Migration 013 supports owner-private manual and linked cases and a real Persian board. Status mutations are versioned and audited. Assignments, tasks, decisions and evidence attachments remain open.

Phase 10, PARTIAL. The Persian review board uses authorized database totals by status. Broader dashboards, reports, protected downloads and notifications remain open. Native infrastructure gates remain open.

Migration 014 adds case tasks with optional due dates and idempotent audited completion. The Persian board loads tasks on demand. Tasks inherit current case and observation access. Assignment, editing and reminders remain open.

Phase 08 remains PARTIAL. The Claude settings route supports encrypted configuration, enable and disable, key rotation and explicit model discovery. Fixture tests cover the structured request and provider response parser. Queued provider-run execution, prompt versioning, budgets and corrections remain open.

Revision 09 remains partial in phases 08 through 10. Migration 016 adds durable deterministic runs, Redis dispatch wiring and authorized query/cancel endpoints. Migration 017 adds individual case assignment to eligible organization members with independent source access. Reports, notifications and provider-backed job execution remain open.

## Revision 10

08 PARTIAL. The organization token ledger enforces UTC daily and monthly allowances. Pricing and provider dispatch remain open.

09 PARTIAL. Owner task assignment grants completion only for the current case reviewer. Decision history captures reasons for completion, closure and reopening. Team grants and protected evidence remain open.

10 PARTIAL. In-app case assignment and decision notices publish in the case transaction. Inbox, unread count and writes enforce the current underlying case grant. Broader notifications, dashboards and exports remain open.

Phase 08 remains PARTIAL. The existing worker supports an explicit Claude mode, binds a pinned model and prompt digest, reserves tokens and settles reported usage, and preserves human summary corrections separately. Native worker, live Claude, prompt administration, automatic policies and broader human review remain open.

## Revision 11 collaborative review

Phase 09 remains PARTIAL. Case owners assign eligible teams with a reason and guarded version. Current team members gain read access only after case and source checks. Observation evidence references use their own current ACL. Personal and team board filters also constrain aggregate counts. File evidence, collaborative mutation permissions and reports remain open.

## Revision 12

09 PARTIAL. Case-bound image evidence uses the native adapter, audited persistence and single-use actor-bound access. Existing owner-controlled task edits enforce title and date validation with version conflict protection. General file lifecycle, additional evidence types and delegated permissions remain open.

10 PARTIAL. The inbox has unread filtering and keyset pagination. Broader notifications, dashboard views and exports remain open.

The review board also shows authorization-scoped task workload over 7, 30 and 90 days. Team scope only includes tasks the current viewer may read. Organization-wide and platform metrics remain pending.

Case owners who created an image can detach it from an open case. Evidence lists and existing grants immediately exclude detached records. File bytes remain stored pending a reconciliation and retention workflow.

## Revision 13

Four-dimensional accounting is generated from all 189 matrix rows with documentary PASS evidence reviewed separately. Storage reconciliation and file redemption share case and provenance authorization. A bounded read-only scan reports missing and inconsistent records and aggregate untracked or staged candidates. A single authorized workload report has a real Persian preview. Deletion, retention, saved reports, schedules and XLSX/PDF artifacts remain open.

Saved workload reports now persist the allow-listed scope and period without storing a generated dataset. Configurations are owner-private and audited on creation.
## Revision 14 functional checkpoint

FC-01, FC-02 and FC-03 remain partial. Migrations 027–028 ship detached-evidence policy publication and an owner-private manual workload XLSX workflow. Review adds versioned case title updates, scoped title search and owner-visible case audit activity. FC-09 has targeted web-to-API and adversarial download evidence. The [execution queue](EXECUTION-QUEUE.md) maps all ten packages to existing work and the [accounting](REQUIREMENT-ACCOUNTING.md) covers all 189 IDs. Release remains NOT READY.
## Revision 15 checkpoint

Storage supports protected evidence preservation holds and release history through migration 029. Inspection projects the historical minimum retention window. The reporting workspace shows owner-private expired XLSX history and refuses expired downloads. The storage page React key collision was corrected. KAV-00-009 passes documentary verification against the original and current AGENTS.md. FC-01 and FC-02 remain partial.
## Revision 16 checkpoint

Migration 030 introduces guarded physical deletion and history for detached case evidence. Migration 031 introduces manual durable workload execution, private protected XLSX and PDF downloads, and Job Center visibility. The Persian review board supports drag-and-drop status transitions. FC-01, FC-02 and FC-03 are partial. Release is NOT READY.
## Revision 17 checkpoint

Migrations 032–034 extend FC-01 durable evidence reconciliation, FC-02 scheduled execution, and FC-03 persistent Kanban ordering. FC-04 adds scoped dashboard views. These packages remain partial against their full acceptance criteria. Release is NOT READY.
## Revision 18 checkpoint

CORE-01, CORE-02, CORE-07 and CORE-08 advanced through Telegram member-count snapshots, Instagram professional-account OAuth, filtered explainable ranking and combined archive filters. This is a partial checkpoint. Instagram source collection, automated AI analysis, persisted ranking policies and recommendations remain open. Release is NOT READY.
## Revision 19 checkpoint

Controlled fixtures exercise Instagram incremental page ingestion, automatic deterministic analysis, private saved search persistence, and Telegram-backed source profile history. Media binaries, token refresh, MTProto, scoped external automatic AI, policy history and recommendations remain open. Release is NOT READY.

## Revision 20 checkpoint

Migrations 039–041 extend protected observation media, Instagram traversal tracking and scoped automatic Claude. The source profile shows bilingual provider capabilities. These slices are partial against their broader acceptance criteria. Release is NOT READY.

Migrations 042–044 cover owner-triggered Instagram refresh, published organization ranking policies and protected Telegram source-profile images. Scheduled Instagram slots can process up to five durable pages. Related-source suggestions explain shared private rules using currently authorized observations. Provider refresh scheduling, ranking evaluation history, recommendation feedback and native/live acceptance remain open.

Migration 045 adds source-scoped pagination for older metadata, including snapshots with tied timestamps. The report catalog can recover from a failed read without a full reload.

Migrations 046–048 add scheduled Instagram rotation, saved actor-private ranking evaluations and private feedback on authorized related-source recommendations. The source archive filters recognized media types and can page through content versions and their protected files. Instagram traversal recovery preserves durable observations and the completed watermark.

Migration 049 extends the shared protected media queue to JPEG attachments from owned Instagram posts. The worker re-resolves the stable provider ID, confirms current ownership, validates the HTTPS CDN destination and stores the bytes through existing protected media grants.

Migration 050 adds owner-scoped in-app Instagram expiration notices with a connection provenance constraint. Successful credential renewal archives notices for the superseded credential. The ranking workspace can compare two authorized published evaluations in Persian and English.

Migration 051 allows protected MP4 for owned Instagram VIDEO posts under the same bounded provider transfer and storage authorization. The current size ceiling remains 5 MiB. Album and profile media, broader video delivery and live qualification remain open.

Migration 052 adds an internal workload completion notice for the owner. Its inbox reads and mutations recompute the current artifact authorization, including expiry and provenance. Migration 053 adds ordered, bounded child retrieval for an authorized Instagram album. The worker stores eligible JPEG and MP4 children with parent observation provenance and flags incomplete listings.

Migration 054 adds authorized Instagram professional-account metadata and protected profile photos. Metadata retains a distinct nullable follower count. Photo history records actual capture time and reuses an existing file when its checksum matches. The provider prerequisites and limitations documentation requirement has independent PASS evidence.

Migration 055 adds explicit schedule-owner offers and member consent for scheduled workload reports. The recipient owns a separate artifact and notice. Grant or schedule changes fence pending publication and invalidate access to affected artifacts. Ad hoc delegation and external delivery remain open.

The next batch adds notification preferences for the four supported in-app kinds, source-bound organization matching rules, and reversible provider file quarantine. Full acceptance remains open across team/topic rules, past observations, expanded delivery, provider media retention, automatic quarantine and native/live execution.

Migration 059 extends the source-bound matching rule and its version history to a selected team. Team rule creation and updates require current team membership, a suitable manager permission and independent source and connection access.

CORE-07 adds saved ranking trends with matching policy, weights, scope and window length. Missing ranks stay unavailable and saved evaluations are reauthorized when the user loads a trend.

Migration 060 adds the organization topic catalog and source-bound organization rule associations. The bilingual editor and archive expose topic filters and saved searches retain them. Team/private topics and authorized historical evaluation remain open.

The historical matching endpoint evaluates existing observations for an active, editable shared rule using its current version and a bounded UTC date window. It records new match rows idempotently and audits requests; detailed execution history and larger asynchronous windows remain open.

Migration 061 persists version-bound historical execution history transactionally with matches and audit. The bilingual editor reloads the history after each execution and handles authorization loss.

Migration 062 adds queued historical matching for up to 90 UTC days and 250 existing observations. It uses client idempotency keys, lease and generation fences, current rule/source/connection checks, and atomic publication of matches and history.

Migrations 063–064 add scoped cancellation and idempotent retry of eligible historical jobs, plus durable replay in batches of 100 for up to 1,000 observations. Intermediate matches remain private until the final authorized transaction.

Migration 065 adds personal, team and organization topic catalogs with scoped management, versioned metadata, archive/restore and authorized audit history. Existing organization rule associations remain supported. Team and personal rule associations, topic statistics, intelligence and ranking remain open.

Topic statistics now count distinct matched observations and sources after current topic, rule, source and connection ACLs. The bilingual editor displays the actual counts for active topics, including read-only topics.

Migration 066 enables personal, team and organization rule-to-topic bindings in equivalent scopes. API and browser handle selection and explicit removal, while immutable versions retain historical attribution.

Topic trend shows UTC daily, Monday-based weekly and calendar-month buckets over 7/30/90 days. The counts apply to observations and sources. Metric totals sum available observation snapshots and explicitly report their coverage; empty buckets are omitted.

Topic trend comparison and paged evidence share the current topic, rule, source and connection gates. Topic ranking reuses the effective organization weights and shows the factor contributions. Migration 067 extends the existing frozen historical worker to 2,000 observations in 100-observation steps while keeping publication atomic. Topic ranking history, durable segments and native acceptance remain open.

Source inventory identified 18 frontend route patterns, eight static and ten dynamic. Edge verifies the Persian topic controls and selected bilingual workflows. Full per-route responsive, dark-mode, accessibility and screenshot evidence remains open.

Migrations 068–069 add durable actor-private topic rankings and segmented historical replay. Topic policies may replace organization defaults at their effective time. Private evaluations keep immutable scoring provenance and are withheld when any supporting observation or matched rule is no longer authorized. Replay stores selected IDs and intermediate matches in segments of at most 100. Organization managers can inspect and set active and concurrent operation caps. Final publication commits matches, run history and audit together.

Current/prior topic trends and evidence drill-down share the same optional network, source and rule filters. Evidence paging binds the cursor to actor, organization, topic, bounds and filters, and rechecks the cursor observation under the same authorization query.

KAV-10-005 passes implementation and verification. Relevance still uses authorized matched posts, rules and recency. A separate popularity projection records latest-per-post view and engagement values with coverage and explicit missing values. Controlled integration and the Persian Edge flow exercise the distinction. Native acceptance remains open.

Topic frequency compares the selected 7-, 30-, or 90-day window with the immediately preceding window. Both rankings use current topic, rule, source and connection access and identical scope filters. Existing frequency clients retain the single-window response unless they opt into comparison.

Topic expression evidence uses the same bounded date and scope query as frequency ranking. The API binds the continuation to the authenticated actor, organization, topic, expression, selected period and filters. Source term suggestions use current permission and active personal rules and disclose only bounded observation references.

The authenticated workspace toolbar links to the current organization's inbox and shows the unread count only after the current authorized request succeeds. The endpoint shares recipient, case, connection and report provenance filters with the inbox and returns only the count. Read and archive actions refresh it. The isolated expiry fixture verifies recipient privacy and count removal after connection ownership changes. KAV-12-006 remains partial pending the other approved events and channels.

Migration 070 adds actor-private keyword and hashtag recommendation snapshots and revisioned feedback. An explicit generation request persists the evidence and algorithm version. History and feedback revalidate every contributing observation against current rule, topic, source and connection access. Native acceptance, broader recommendation types and explicit application to rule versions remain open.

The existing authorized job projection includes collection, observation matching, historical matching, analysis, workload reports and storage reconciliation. It displays the latest 50 authorized jobs and links to the relevant resources. Supported cancellation and retry operations use their existing domain routes. The historical per-rule listing rechecks source and connection grants, and report job rows use current recipient delegation. Older history, global server-side filters, complete attempt and timing history and native dispatch acceptance remain open.

Ranked expression evidence, trend periods, source rankings and recommendation evidence link to the current authorized archive. The archive accepts exact scope and observation parameters and intersects them with current access. The compact filter grid keeps the same controls and switches to one column at narrow viewport widths.

Migration 071 allows an actor to apply a saved keyword or hashtag explicitly as a required condition of an eligible personal rule. Rule version and acceptance audits commit together under the same authorization and concurrency checks. If the target rule or the topic bound to the applied version becomes unavailable, the acceptance is hidden with its persisted recommendation.

The six-kind Job Center uses server-side UTC creation date, type, status and source name or full identifier filters. Actor- and filter-bound cursors extend beyond 50 results. The ranked-evidence archive uses the same canonical term matching and analytical bounds as the topic analysis. An over-limit request returns an explicit limit state.

Migration 072 adds configurable historical matching budgets per job and for aggregate active selected observations. Admission reserves the entire selection under the existing organization lock. Durable job state retains the reservation through chunk yields and stale leases. Terminal state releases it, and administrators can inspect 30 days of usage through the existing quota workspace. Native PostgreSQL concurrency and BullMQ remain separate gates.

Migration 073 adds explicit application of a saved keyword or hashtag to an existing authorized personal topic by creating a named personal rule through the standard rule mutation. The acceptance and immutable topic-bound version commit with their audit events. The source, connection, supporting rule and topic are independently rechecked. Automatic analysis now projects actor-private 30-day status counts and recent runs to eligible workspace managers using current source and connection access.

Ranked analytical scopes can be saved and reopened through the existing private archive search store. Ranked saved scopes are hidden after their current evidence becomes unavailable. Ordinary saved searches remain supported. The shared shell links to a dedicated organization Job Center, which reuses the existing job API and controls.

The Job Center owner filter partitions the existing authorized result set into the caller's jobs and collection jobs initiated by another actor on a source the caller owns and can still access through its connection. Matching outbox entries use source ownership because they have no initiating actor. The filter keeps actor identifiers outside the response. A named owner directory and broader organization-wide job visibility are outside this slice of Release A implementation.

### 2026-12-17 • RC.4 work from 9e725c6

W10-B1/D1 (KAV-12-004, KAV-12-005, KAV-12-009) now carries review scope and task creation window into the authorized workload catalog. tests/e2e/report-execution.spec.ts covers team/90, preview, controlled PDF execution in both languages and protected downloads. This is aggregate reporting, not a case-specific report. No permission, migration or PASS changes. Next exercise populated case closure through notification and implement source-registration proposals.

Native Ubuntu templates and hybrid instructions are in UBUNTU.md. Node configuration bootstrap creates a new file exclusively. Ubuntu, systemd, live infrastructure, provider delivery and restore remain unverified. Release A NOT READY.

### RC.4 • 2026-12-17 • migration 074

KAV-05-001/002/003, KAV-09-003, KAV-12-004/005/006. Personal registration proposals derive from same-provider HTTPS tokens in the latest 100 authorized observations within 30 days (first 16,000 characters, up to 25 candidates, latest 100 proposals shown). Generation does not register or collect. Only the current connection owner with source access can review. Expiry, feedback, dismissal and suspended registration use serializable transactions, revision checks and audit. Registration still requires separate provider access verification and activation. No live discovery or inferred identities. Source profile and timeline link to authorized archive evidence. The team case browser journey now completes a task, records decisions, closes, reloads, previews aggregate workload, downloads protected PDFs and checks notices. The test drives the execution handler directly.

Remaining work includes automatic recommendation scheduling, proposal pagination and renewal, case-specific evidence reporting, real queue recovery and live acceptance. Next test an authorized collection through matching, archived evidence and case creation in one journey. No change to requirement counts. Release A NOT READY.

### Post-RC.4 • 2026-12-17 • migration 075

The connection owner can opt into 1/6/24-hour observed-link proposals and pause via the bilingual source panel. The existing worker polls due schedules, claims at most ten per pass and rechecks source, owner, connection, membership and expiration. A denied run pauses and audits. Renewal requires a newer distinct authorized observation. Acceptance remains suspended. No additional collection or external AI call.

The controlled Telegram journey in tests/integration/monitoring-registry.test.mjs now covers connection, verification, scheduled metadata, webhook observation, protected preview, matching, archive, deterministic analysis, scheduled recommendation, case evidence, task, decisions, protected workload XLSX, notice and revocation. This is a service journey with fixture handlers. A single browser journey, live delivery, native queue recovery and a dedicated case report remain open. Next implement a case-specific report with per-evidence authorization on preview, generation and download. Release A NOT READY. No operational .env, DATABASE_URL, REDIS_URL or KAVOSH_CREDENTIAL_KEY. Follow OPERATIONAL-SETUP-CHECKLIST.md.

### Owner case report preview after 5f8fefe

KAV-11-005 and KAV-12-004/005/006. GET review-cases/:id/report and case-report.tsx now provide an audited, no-store Persian owner preview in a repeatable-read transaction. Primary observation access gates the report. Additional evidence is filtered independently. The report shows up to 100 recent rows per section and links to the authorized archive. The Telegram journey checks loss of access after disconnect and report-execution.spec.ts opens a populated closed case in Edge.

Final integrated checks exited 0 on Windows. npm.cmd run build:services, build:web, lint, typecheck, format:check, prisma validate, test:unit (23), node tests/support/pglite.mjs (83), built Edge ports 43750/43751 via PGlite browser (26), public test:e2e (3), public and authenticated visual audit configs (2+1). 138 passed, zero failed/skipped. Next extend the protected report execution and artifact authorization to case-specific PDF/XLSX including file evidence and notifications. Existing files are workload exports only. No new migration or PASS. No native acceptance.

### Post-RC.4 • 2026-12-19 • migration 076

KAV-06-001 now passes implementation and verification for explicit provider adapters and capabilities. The controlled Telegram Bot and authorized-account Instagram journeys exercise collection, protected media, matching, archive, analysis, topic grouping, source proposals, case evidence, decisions, exports and revocation. Live runtime remains blocked. MTProto is not enabled. The fixtures invoke handlers without proving Redis dispatch or worker recovery.

KAV-10-003 remains partial. Actor-private topic snapshots use the latest authorized observation per post in 7/30/90 days. The maximum is 250 observations. Exact normalized duplicates and representative-based near matches use normalized-jaccard-v1 (at least three common tokens, Jaccard >= 0.75, first 4096 characters and 256 eligible tokens). Statistical highlights count distinct posts and sources. The newest ten snapshots are checked against current topic, rule, connection, source and observation evidence before display or review. No external inference. Next add human membership corrections and scheduled recalculation with the same evidence checks.

KAV-11-005 and KAV-12-005/006 reuse the owner case projection and existing queue, artifact, grant and notice services. Migration 076 binds the execution to the case and projection digest. Changed or revoked evidence invalidates download. Formats are Persian/English PDF and XLSX. The preview and files show up to 100 recent entries per section and observation references. Binary evidence is not embedded. Case-specific notification wording, broader collaboration and native delivery remain open. No new release archive. Release A NOT READY pending OPERATIONAL-SETUP-CHECKLIST.md.

## Release A RC.5 Ubuntu pilot

Source pilot for Ubuntu 24.04 amd64. See [bilingual setup](PILOT.md) and [upgrade](UPGRADE.md). Native acceptance, live Telegram/Instagram, delivery, scheduled clustering, Source 360 completion and Releases B/C remain open. The bilingual deterministic topic narrative uses server-authorized snapshots. Case projection reads related records sequentially within the original access scope.
