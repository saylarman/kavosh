# Next execution state

Revision 07 starts from bb51eb7. Earlier state is in [Revision 06](checkpoints/REVISION-06.md). Release remains NOT READY.

## Current implementation

Phase 08 has a deterministic source ranking endpoint and Persian page. It uses existing ObservationMatch records and current tenant, source and connection grants. Review and reporting remain open.

## Dependency-ordered queue

| IDs and phase | Dependencies and modules | Remaining implementation and verification |
|---|---|---|
| KAV-10-001 through KAV-10-011, KAV-17-019, Phase 08 | Observation and matching, intelligence module, shared queue and audit | Add migrations for enabled provider configuration, encrypted credentials, prompt versions, analysis runs and usage. Build scoped analysis execution, fallback, budgets, human corrections and history pages. Test locally with controlled inputs and exercise revocation on every derived projection. Live AI requires authorized configuration. |
| KAV-11-001 through KAV-11-008, KAV-17-020, Phase 09 | Identity grants, observation ACL and audit | Add case, task and timeline migrations. Implement guarded transitions, assignment, evidence projection and Persian board/detail. Verify concurrency, persistence, decisions and revoked evidence. |
| KAV-12-001 through KAV-12-009, KAV-17-021, Phase 10 | Scoped queries, case/task state, shared delivery and protected storage | Build dashboard totals, report jobs and exports, then notification preferences and delivery. Verify ACL, formula handling and revocation. Live SMTP and Telegram require authorized configuration. |
| Remaining Phase 00–07, 11–12 requirements | Existing native modules and verified domain slices | Use the [cumulative backlog](REMEDIATION-BACKLOG.md) and [full matrix](REQUIREMENTS-TRACEABILITY.md) for all IDs. Native PostgreSQL, Redis and live provider acceptance remain open. |

The Phase 08 observation page now computes deterministic term frequencies, hashtags and a bounded excerpt on demand, with current observation access enforced. The next Phase 08 slice is durable analysis configuration and run persistence.

Revision 08 tracks dependency-ready work in the [persistent execution queue](EXECUTION-QUEUE.md).

Revision 08 added deterministic snapshot persistence, private review cases, persistent board transitions and authorized case summaries. The current implementation and remaining dependencies are tracked in the execution queue.

Owner-scoped task creation and completion now run through W09-B1. The next review slice is authorized shared assignment with independent source access checks.

Revision 08 also adds migration 015 and tenant-scoped Claude provider configuration. W08-B2 now needs the worker-backed run model and prompt binding. Gate provider execution on concurrent budget reservation from W08-C1 before sending content.

## Revision 09

Start HEAD 361ac94. Deterministic analysis runs are now durably dispatched on the existing BullMQ queue. Individual case assignment requires current organization and source authorization, and assignees have read-only case visibility. Next executable slices are guarded team and task assignment and concurrent provider budget reservation.

## Revision 10

Start HEAD bbaaec0. Migrations 018 through 021 add token reservations, explicit task participation, review decisions and scoped in-app notices. Next implement immutable prompt binding plus worker-side verified model bounds, and bind Claude execution to reservation settlement and uncertain-outcome reconciliation. Team assignment and protected evidence are independent next work.

## Continuation after Revision 10

Start HEAD 5ad1df2. Migrations 022 and 023 add explicit manual Claude jobs and append-only summary correction history. Next implement team assignments with independently scoped source access, and controlled reconciliation for provider attempts with uncertain outcomes.

## Revision 11

Start HEAD 4713e24. Migration 024 adds versioned case team assignment, assignment history and protected observation references. Next implement resource-level file attachment authorization over packages/storage/filesystem.ts, then actor-bound expiring file grants and redemption-time source tests. Collaborative decision grants and task editing remain independently executable.

## Revision 12

Start HEAD fa8c32f. Migration 025 implements private case-bound PNG/JPEG evidence with separate observation provenance and single-use Preview/Download grants. Owners can edit open tasks with optimistic versions. Inbox pagination and unread filtering enforce existing access. Next add safe physical deletion, orphan reconciliation and shared policy integration for non-case files, granular collaborative decisions, then authorized dashboard/report scopes and export integration.

The review board workload endpoint now applies current task and case grants. Broader dashboard aggregates and report generation should reuse this authorization pattern.

## Revision 13

Starting HEAD 64ffad1. Four-dimensional requirement accounting, read-only storage reconciliation and an ACL-aware workload catalog/preview are implemented. Next add versioned retention policy and preservation holds before a leased physical-deletion job. Saved report configurations and export generation are independent next work.

Migration 026 persists owner-private workload report settings. Preview is re-evaluated through current task ACL on every run. Next add durable report runs with a shared authorization contract for generated artifacts, then schedule them and render XLSX/PDF.

## Revision 14

Started at `cf4bc4d`. Migration 027 versions detached-evidence retention policy with same-origin, current workspace permission, reauthentication and transactional audit. Migration 028 persists a generated workload XLSX, its digest, authorization provenance and private single-use download grants. The review board adds owner title edits, scope-aware title search and case activity. All 189 master IDs remain. Release is NOT READY.

Next executable item is FC-01/W09-D1 preservation holds. Extend protected evidence with organization-bound hold and immutable release history. Reuse workspace reauthentication, enforce current object permissions and optimistic versions, and verify cross-tenant denial and concurrent hold/release. Build leased physical deletion only after worker checks include active holds, authoritative references, object version and the policy effective at detachment. FC-02 asynchronous report execution and PDF are independent follow-on work.
## Revision 15

Started at `6979495`. Migration 029 adds object-bound evidence holds and separate release records. Current scoped storage inspection projects the retention minimum using the policy effective at detachment and gives active holds precedence. The storage panels now have distinct stable React identities. Report history shows expired artifacts to the owning member and the protected endpoints deny expired access. Release remains NOT READY.

Next executable item is FC-01/W09-D1 guarded physical deletion. Introduce a durable leased state on the existing protected file record and at its destructive boundary lock the same ProtectedFile row as hold creation/release. Recheck all authoritative references, staging, expected version, absence of every active hold, and historical retention plus grace. Exercise interrupted unlink and recovery only with disposable Windows fixtures. Durable reconciliation and the shared-queue report execution remain open.
## Revision 16

Started at `b815f80`. Migration 030 adds manually authorized, persisted physical deletion operations for detached case evidence. Hold, detach and deletion mutations share the database object lock. Migration 031 adds durable manual XLSX/PDF report execution to the existing worker queue and Job Center. The review board adds drag-and-drop through the same guarded status mutation used by the accessible buttons. Release remains NOT READY.

Next executable item is FC-01/W09-D1 durable reconciliation. Persist bounded inspection runs and scoped findings, enqueue through the existing worker, and add an authorized recovery path for ambiguous absent objects. Keep untracked candidates in dry-run status until uploads, staging and recovery references plus grace are checked. FC-02 report schedules, recipient authorization, completion notices and artifact purge remain independent.
## Revision 17

Started at `aafcf29`. Migration 032 adds durable protected-evidence reconciliation with scoped findings, recovery, cancellation and immutable acknowledgement. Migration 033 adds owner-private daily and weekly workload schedules through the existing report worker. Migration 034 persists within-column Kanban ordering. Workspace and platform dashboards now serve currently authorized data and distinguish unavailable metrics. Release remains NOT READY.

Next executable item is FC-02 recipient authorization and report-completion notifications. Extend the existing inbox/event authority with a report execution target, explicit recipients, recipient-specific snapshot authorization, deduplication and preference checks. Revalidate at inbox count/read and download. FC-01 quarantine and authorized repair for interrupted or inconsistent objects remain independent.
## Revision 18

Started at `77d7b8b`. Revision 18 prioritizes monitoring and intelligence. Telegram metadata snapshots preserve authorized member counts, including zero, and fence changed access before writeback. Instagram professional OAuth uses migration 035, active-session-bound single-use state, approved scope validation, encrypted long-lived token and provider expiry. Archive filters and ranking controls reuse the existing source and connection ACL.

Next executable item is CORE-02 bounded incremental collection for verified Instagram sources through the shared worker. Then extend CORE-01/03 Telegram media and CORE-06 automatic analysis where platform terms and authorization permit. Live Meta acceptance still requires approved app configuration and authorized professional accounts. Supporting packages remain in the cumulative queue.
## Revision 19

Started at `305c36d`. Migrations 036–038 add authorized Instagram collection cursors and media type, opt-in automatic deterministic analysis, and owner-private saved archive searches. Source profiles now expose a current-access-scoped metadata history and related cases. Schedule requests have bounded loading and an explicit retry path.

Next executable item is protected Telegram media metadata and retrieval bound to the authoritative message observation, followed by Instagram publication checkpoints beyond a bounded page, credential refresh, and configurable authorized automatic analysis. Native services and approved live provider acceptance remain open. Release is NOT READY.

## Revision 20

Started at `12018e9` on `master`. Migrations 039–041 add observation-bound Telegram media collection, Instagram publication watermarks and opt-in automatic Claude for a selected Instagram source. The authorized source profile exposes current product capability states in Persian and English.

The GitHub remote `origin` now points to `https://github.com/saylarman/kavosh.git`. The initial remote lookup and fetch succeeded and returned no branch refs. Automatic approval review rejected the first push of the unpublished history. GitHub synchronization remains blocked by approval. Authentication did not fail during the read-only check, and write authentication remains unverified. Preserve local changes and history. Retry only when the exact payload and destination have cleared review.

Scheduled Instagram collection now queues up to five bounded pages per enabled schedule slot, retaining the checkpoint at the cap. Next implement authorized Instagram token lifecycle and invalid-cursor recovery. Continue Telegram profile images and lifecycle reconciliation, then ranking policy versions/history and authorized recommendations. Native Windows service and live-provider acceptance remain open. Release is NOT READY.

The next Revision 20 batch adds manual owner-only Instagram refresh through migration 042, append-only organization ranking policy versions through 043, and source-bound Telegram profile images through 044. Related-source recommendations use recent matches from the current actor's active rules and enforce authorization on both sources and candidate evidence. Continue with scheduled Instagram refresh and notices, protection and retention across provider media, topic-level ranking and persisted ranking evaluations, recommendation feedback, and the remaining CORE and FC work.

Migration 045 adds stable metadata-history paging with a source-bound cursor and a chronological index. Report catalog reads have deadlines, a dedicated forbidden state and an explicit retry. The catalog fault fixture verifies recovery separately from the intermittent browser timeouts under concurrent testing.

An eligible Instagram source owner can restart a stalled or rejected traversal from page one. Restart validates the latest failed run, clears only pending traversal progress and preserves the completed watermark and observations. It queues one durable replacement using the failed run as the idempotency key and records a transactional audit event. Automatic provider-specific invalid-cursor diagnosis remains open.

Migration 046 adds due-token maintenance and retry state, 047 stores actor-private ranking evaluations, and 048 persists feedback on related-source recommendations. Archive filters include media types, and content history pages retain observation authorization for protected media. Next prioritize provider media for Instagram, binding it to current observations and the shared safe transport/storage pipeline. Then complete expiration notices, topic-specific ranking, ranking comparisons and trends, broader recommendation kinds, shared matching and the open FC packages.

Migrations 049–050 add protected JPEG from owned Instagram IMAGE posts and an internal expiration notice for the currently authorized connection owner. Current ranking evaluations can be compared side by side. Next extend protected Instagram media to eligible album, video and profile-image variants. Continue provider media retention, AI prompt governance, shared matching, ranking trends and delegated reports using the existing authorization and storage boundaries.

Migration 051 adds bounded MP4 transfer for owned Instagram VIDEO posts. Next implement officially supported carousel child ownership and storage provenance. Continue profile images, provider media retention, live media qualification, and the audited report completion and delegation work in FC-02.

Migrations 052–053 implement owner-only report completion notices and bounded authorized carousel attachments. Next close delegated report recipients with recipient-specific artifacts and reauthorization at scheduling, execution and download. Continue Instagram profile photos, notification preferences and authorized external delivery, topic/shared rules and remaining media lifecycle and release gates.

Migration 054 adds owned Instagram metadata and protected profile photo history. The first collection page checks account ownership and revalidates the source, actor and credential before the next provider request. The next FC-02 increment is accepted schedule-level delegation with per-recipient artifacts and current grant checks at publication, notification and file access.

Migration 055 adds member-consented report schedule delegation. Each accepted recipient gets a separately generated artifact under their current ACL. Next extend notification preferences for existing supported in-app events using the same current-resource access checks, then add authorized external delivery and protected media retention. Native/runtime and Git publishing gates remain open.

Migrations 056–058 stage per-member in-app notification settings, organization rules bound to one authorized source, and manual provider-file quarantine. Verify these together before recording acceptance. Next dependency-ready work is team rule visibility on the same matching ACL and rule history model. Keep topic association, historical matching, authorized notification delivery, and provider media retention in the cumulative queue.

Checkpoint 699aca2 completed controlled verification for migrations 056–058 with 76 isolated integration tests, 22 authenticated Edge tests and two public Edge tests passing. Team matching migration 059 remains in progress. Start with current team membership, then independently verify source and connection grants in the API, worker and workspace.

Migration 059 now includes the bilingual team rule workflow. The isolated team scenario passes revocation, source/connection separation, version checks, cross-tenant denial and worker replay. The next CORE-07 slice exposes trends from comparable saved evaluations. Retain topic rules and historical matching in CORE-05.

The CORE-07 trend view uses up to ten comparable private evaluations and clears the series when any selected evaluation is no longer authorized. Next bind matching rules to tenant-scoped topics, preserving source and connection gates before archive facets and historical processing.

Migration 060 adds optional, tenant-bound topics to organization rules. Matching results, archive searches and saved filters can constrain results to a topic while continuing to require current source and connection access. Next implement authorized, bounded historical evaluation with version provenance and replay safety.

Bounded historical matching passed 78 isolated integration tests and a targeted production-build Edge flow alongside organization topics and the archive filter. Next persist version-bound historical execution history, with independent current source and connection checks on history reads. Follow with asynchronous larger scopes and remaining CORE/FC queue.

Migration 061 records completed bounded historical runs with their immutable rule version, dates and counts. API history uses the same current rule edit scope and source and connection gates as execution. Next add cursor paging for history beyond the first 20 records, then durable asynchronous processing for larger authorized windows.

Historical execution history now pages by creation time and run ID with an ACL check on every page. Next implement bounded durable historical replay over the existing BullMQ dispatcher.

Durable historical replay migration 062 passed 79 isolated integration tests and targeted Edge submission. Next add actor-controlled queued/running cancellation and structured retry controls, then larger multi-batch processing. Native Redis/BullMQ and PostgreSQL runtime acceptance remain open.

Migrations 063–064 implement cancellation, frozen-snapshot retries and resumable 100-observation steps. Next close controlled restart/expired-lease stress coverage and native runtime acceptance, then continue CORE-05 personal and team topic governance.

The 064 checkpoint verifies expired lease recovery in isolated PGlite and all 23 authenticated Edge scenarios. Next implement tenant-bound team and personal topic governance, preserving rule audience and independent source/connection access. Native queue acceptance stays open.

The approved continuous implementation directive follows Revision 20. The initial local checkpoint was 5ae894c, with 44 unpublished commits. Read-only GitHub lookup completed without remote branch refs. A combined fetch/push request did not start because automatic review returned HTTP 404. Preserve local history and retry through the authorized review path.

After local commit 0663f59, automatic review blocked the proposed publication of all 45 then-unpublished commits, citing the exact full-history payload approval requirement and potentially sensitive history. This was an approval rejection before command execution. Read-only GitHub lookup had returned no refs. No remote write was attempted.

Topic statistics are implemented in the existing workspace. The next backend slice is audience-compatible personal/team rule bindings with tenant and ownership fences in persistence; keep archive facets and ranking on the same live ACL boundary.

The owner-authorized 46 commits through 2943415eb55faad852f513fbff03b7f33ce90694 were pushed to master and verified at the same remote SHA with 0 ahead/behind. Migration 066 adds owner/team-compatible topic bindings and versioned association history. Next wire authorized bounded frequency analysis.

Bounded topic frequency is verified after c0cd76d, which GitHub confirmed. Next ship UTC day/week/month trend buckets with missing metric coverage preserved.

GitHub verified master at 1acf8a73b041864876b6809471fcb37b59a11a93, with no ahead or behind commits after the topic frequency push. Topic trend uses bounded UTC day/week/month buckets with metric coverage. Next add comparison with previous periods and authorized bucket drill-down, then topic ranking and durable parent historical operations above 1,000 observations.

From d68f01d, topic trends compare equal rolling windows and each UTC bucket opens separately authorized evidence. Topic ranking uses the effective organization policy. Migration 067 increases the frozen replay bound to 2,000 with existing 100-observation checkpoints and atomic publication. Next implement topic-specific policy and durable evaluation history, then relational replay segments, tenant-wide admission limits and bounded final publication. Keep the release and native/live gates open.

The dashboard metric grid and first Edge audit batch are verified. Continue dynamic route workflows with controlled authenticated fixtures, and preserve the screenshot provenance in docs/ui-audit/README.md. Ranking evaluation migration 068 and segmented replay migration 069 are the active implementation workstreams.

Migrations 068–069 implement topic ranking evaluation history with current evidence ACL, versioned topic policy, and historical jobs with tenant-scoped durable segments and configurable concurrency limits. Next add keyword and hashtag ranking, separate popularity and relevance metrics, arbitrary analysis dates and filters, remaining authenticated UI coverage and native queue acceptance.

GitHub verified master at 096e1bc849141db1ccadb5a4df3b261160ea32f5, with no ahead or behind commits after publication of the dashboard audit and migrations 068–069. The next batch binds period evidence pagination to the actor, organization, topic, time bounds and analytical filters.

Filtered trend comparison and both evidence windows share network, source and rule filters. Verification covered 79 isolated integration tests, 23 authenticated Edge scenarios, and the controlled authenticated comparison and quota captures. Next add observation/publication date and term filters, keyword and hashtag rankings, and independently reported popularity metrics. The next visual batch is authenticated populated and revoked source evidence.

Ranking now projects popularity counts separately, with metric coverage and latest-per-post deduplication. The source visual audit captures both populated and revoked states against the real API. Next add keyword and hashtag scoring and date/term analytical filters, then continue remaining module acceptance and native runtime gates.

Keyword and hashtag ranking now compares two equal rolling periods in one authorization snapshot. Both tables include cross-period counts computed before truncation, with network, source and rule filtering. Next implement custom publication and observation dates and term-specific authorized evidence, then recommendation lifecycle and remaining Job Center work.

Topic frequency supports publication-date bounds and paired observation dates (up to 90 UTC days). Current and prior comparisons use the same publication, network, source and rule filters. Each ranked term opens paginated current-authorized observations under those filters. Source profiles now offer deterministic recurring keyword and hashtag suggestions with supporting observations. Next add phrase and content-type filters, archive handoff, match-quality factors and persisted recommendations for more scopes.

Topic frequency and expression evidence support an exact keyword, hashtag or phrase alongside the date and source/rule/network filters. Next extend the archive handoff and distribution projections, then implement persisted recommendation feedback and more suggestion classes. The UI review ZIP was generated outside Git.

GitHub verified 0931bbe4b0d9e2c755fab85b0c683241cf507420. The exact-expression follow-up remains in the working tree. Automatic review timed out on the commit attempt and returned HTTP 404 on retry before any Git write. Retry authorized staging, scan, commit and fast-forward publication when the approval service recovers.

Enterprise checkpoint integrates the previously unpublished exact filters and introduces the shared authorized shell, archive search, localized sign-in controls, dashboard workload composition and Source 360 tabs. Four prior Edge regressions passed on targeted rerun and the full Edge collection passed 23/23. Next implement sectioned administration and reporting, additional analytics workspace controls and cross-domain Job Center. Continue route-level accessibility and localization acceptance.

GitHub verified 0dd6f5c2acfd5846e9c511e5d7a67026bf9dcf80 after automatic review recovered. Management, review and reports now share in-page section navigation. Report configuration keeps one authorized form while grouping scope, saved settings and output actions. Next unify job operations, deepen workflow localization and continue route-level visual acceptance.

The parallel product closure directive starts from local and live GitHub master `4dde08c5019fa348505921fa2eb58f8497170fb4`. The workspace notification shortcut uses a count-only endpoint with the inbox's current visibility rules. The isolated Instagram expiry fixture passed, including anonymous denial and immediate count removal after ownership transfer. Continue integrated Edge verification, additional notification kinds, and authorized delivery acceptance.

Three concurrent agents implemented durable term recommendations, the six-kind Job Center, and analytical archive links. The coordinator integrated notification counts and a responsive archive filter grid. Migration 070 is the latest. The next dependency-ready work is an explicit recommendation-to-rule commit using the authoritative rule mutation inside the same transaction, then server-filtered Job Center history and organization processing-volume budgets. Continue broader recommendation families, automated analysis and supporting route acceptance. Keep native PostgreSQL, actual Redis/BullMQ and authorized live providers separate from controlled verification.

GitHub master verified `7f5b19c5507b946f7bbfdf9756348e938fd8042b` with 0 ahead and 0 behind. The complete isolated authenticated Edge run passed 23/23 after the mobile archive fix. The authenticated visual assertions then passed, but the audit runner exited 1 because the notification refresh route was still in flight at test teardown. Next verify drained audit requests and the real account-recovery route, alongside recommendation acceptance and server-filtered Job Center history.

The migration 071 batch adds transactional application of saved terms to immutable personal rule versions, paginated history and server filters for six job kinds, ranked term archive scope, and hardened account recovery. The audited route now drains in-flight requests. Full PGlite regression passed 80/80 and all 25 authenticated Edge scenarios passed. Job Center cursors also bind to the actor, organization and filters. Next extend historical admission to transactional per-operation and aggregate selected-volume budgets, then add topic/source recommendation acceptance and an automatic-analysis progress view. Keep the unaccepted live infrastructure gates visible.

GitHub master verified `98822f10cde25a8fb17be10abe6fd0a79d82749b` with 0 ahead and 0 behind. Migrations 072 and 073 then implemented selected-volume reservations and explicit saved term adoption into a personal topic. The new automatic-activity projection shares current actor and source/connection access rules. Continue authorized source proposal approval, analysis policy and topic-summary breadth, saved analytical scopes, and workspaces beyond the sampled states. Native release acceptance remains open.

The full integrated suite for migrations 072–073 passed 130 scenarios with no failures or skips. The 189-ID reconciliation retains the original phase mapping. Release remains NOT READY. The next independent workflow is saving and reopening ranked analytical scopes with current topic, rule, source and connection authorization. Continue authorized source proposals and review/report workflows in parallel.

GitHub master verified `8b4d93bdca3f6de5685dd994a1b40451cb92eb46` with 0 ahead and 0 behind. The follow-up reuses saved searches for ranked analytical scopes and adds a dedicated Job Center route using the existing authorized API and workspace. No additional migration is needed. Next add approved source proposals using the existing connection and source registration authority, then extend review and report workflows. Preserve the PostgreSQL, Redis/BullMQ and live-provider acceptance gates.

GitHub master verified product checkpoint `f078fb19f0c54aed4b2da318e09642af9f7d4b11` with 0 ahead and 0 behind. All 130 isolated regression scenarios passed again on this product code. The next implementation starts in the existing source recommendation and registry services. Persist an explicit actor-owned proposal only while the recommendation and the candidate connection/source remain currently authorized. Revalidate at read and approval, use the existing registry mutation for any enrollment, and prove that creation alone schedules no collection. Add Iranian Persian and English UI and revocation tests, then continue review and report scope.

## Operational release priority

Release A now has bilingual installation guides, a one-time initial administrator command, supervised Windows startup, and a consistent protected backup and isolated restore workflow. Reuse these entry points for the next native acceptance run. The current host has no configured .env, rejects the loopback database and Redis connections, and lacks PostgreSQL backup tools. Continue the controlled monitoring journey and remaining owner filtering, proposals, review and reporting work independently of external configuration.

GitHub master verified operational candidate 15b67f0. The candidate passed 133 isolated regression cases. A follow-up permits verified-TLS remote backups and keeps the restore destination local. The next native checkpoint requires configured dedicated PostgreSQL and Redis and the authorized provider accounts from OPERATIONAL-SETUP-CHECKLIST.md. The next independent user-facing work is the authorized Job Center owner filter and the complete reviewer-to-report workflow.

The Job Center now separates the caller's jobs from other actors' collection jobs visible under the same authorization. The targeted registry and Edge checks passed. Continue with the authorized reviewer-to-report workflow and source-registration proposals in parallel with configured native acceptance.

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

Baseline 9a92b1c, migration 076 unchanged. Build the RC.5 source archive from this commit via scripts/windows/package-pilot.ps1 -Destination PATH. Ubuntu, native queue, live providers, restore and release acceptance remain open. Next add versioned membership corrections on current authorized topic snapshots, verify independent revocation before exposing corrected groups, then schedule recalculation.
