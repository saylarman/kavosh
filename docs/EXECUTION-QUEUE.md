# Persistent execution queue

The [requirements matrix](REQUIREMENTS-TRACEABILITY.md) remains the exhaustive list of requirement IDs and individual statuses. Each work item below links back to that baseline. Run the stated checks, update traceability and evidence, commit locally, and select the next executable item.

| Work item / phase | Requirements and dependencies | Backend, migration and API | Frontend and authorization | Integration, failure handling and tests | Status and next action |
|---|---|---|---|---|---|
| W08-A1 / 08 | KAV-10-001, 002, 009, 010; KAV-17-019. Credential encryption and organization permissions. | Provider config, models, encrypted key rotation and organization settings migration. Provider administration and test endpoints. | Dedicated provider settings. Require organization permission and reauthentication for secrets. | Fixed documented provider hosts, bounded timeout, redacted errors; verify encrypted storage, tenant denial and rotation. | Partial. Migration 015, Claude adapter, encrypted organization settings, reauthenticated writes and model discovery are implemented. Add multiple providers and separate model/policy configuration. Live AI requires authorized credentials. |
| W08-B1 / 08 | KAV-10-001, 003, 009, 011. Authorized observations. | Migration 012 and intelligence snapshot GET/POST. | Observation detail save control, actor-owned result and current source and connection ACL. | Deterministic output, idempotency, audit, retention cascade. Verify reload, duplicate requests and prior access revocation. | Verified for deterministic snapshots in isolated integration and Edge. External queued execution remains W08-B2. |
| W08-B2 / 08 | KAV-10-001, 002, 003, 009, 011. W08-A1, W08-B1. | Versioned prompts, durable execution and result migration; dispatch on current BullMQ queue; manual and automatic request API. | Execution status and history. Revalidate source ACL before work and on reads. | Lease, retry and dedupe; test malformed output, denied actors and deterministic fallback. | Partial. Migration 016 adds deterministic run state on the existing worker, including leases, cancellation, bounded retry and persisted output. Migration 022 adds manually authorized Claude execution via the same worker, a pinned model and prompt digest, preflight quota and guarded writeback. Automatic jobs, configurable prompt history and fallback remain. |
| W08-C1 / 08 | KAV-10-001, 007, 008, 011. W08-B2. | Transactional budget reservation, usage and correction migrations and APIs. | Budget, cost and human correction views. Organization permissions and audit. | Concurrent reservation, reconciliation and correction history tests. | Partial. Migration 018 implements UTC daily and monthly token limits, reservations and exact-once settlement. Worker settlement is wired for the pinned Claude model. Migration 023 preserves separate human summary corrections. Cost pricing, reconciliation tooling, classification and topics remain. |
| W08-D1 / 08 | KAV-10-003 to 006, KAV-15-001 to 007. W08-B1. | Ranking and analysis endpoints; configurable ranking and history remain. | Dedicated ranking, topic trends, analysis and administration views. | Browser tests for ranking, submission, persistence and source revocation. | Partial. Add configurable ranking and browser scenarios. |
| W09-A1 / 09 | KAV-11-001, 002, 005, 008; KAV-17-020. Existing tenant/observation ACL. | Case and source reference migrations; create/list/detail/edit API. | Case workspace. Verify tenant scope and inherited source ACL. | Manual and observation cases, duplicate prevention, audit and tenant tests. | Partial. Owner-private manual and linked cases and migration 013 are implemented. Add metadata editing and shared assignment. |
| W09-B1 / 09 | KAV-11-002, 003, 006, 008. W09-A1. | Task, assignment and status history migrations; mutation APIs with version checks. | Task editor and accessible state controls; validate eligible assignees. | Test concurrent transitions, invalid transitions, assignments and completion. | Partial. Migration 014 and owner-scoped task creation, deadlines and idempotent audited completion are implemented. Migration 017 adds individual case assignment with separate source ACL. Migration 019 adds explicitly assigned task completion. Migration 024 adds owner-selected team read access and reasoned history. Owner task-title and deadline editing is versioned and audited. Granular collaborative actions remain. |
| W09-C1 / 09 | KAV-11-004, 007, 008. W09-A1 and W09-B1. | Reuse review APIs. | Kanban, reviewer and team views; filters and optimistic recovery. | Browser verify reload, concurrent update and permission denial. | Partial. Persian board and persisted accessible transitions are implemented. Personal and current-team filters now also scope totals. Metadata editing, wider filters and optimistic ordering remain. |
| W09-D1 / 09 | KAV-11-002, 005, 006, 008; KAV-13-006. W09-A1. | Decision and evidence migrations and APIs. | Separate evidence and decision views. Protect resources with current source grants. | Test audit, closure/reopen and evidence revocation. | Partial. Migration 020 adds owner decision reasons and history with version-controlled completion, closure and reopening. Migration 024 adds observation evidence with independent case and source checks. Migration 025 adds protected PNG/JPEG evidence, preview and single-use download grants. Read-only storage reconciliation shares the case evidence authorization predicate. Durable repair, retention, deletion and broader evidence remain. |
| W10-A1 / 10 | KAV-12-001 to 004, 008, 009; KAV-17-021. Existing monitoring and review reads. | Authorized aggregate queries and scoped dashboard API. | Personal, team and organization dashboard; audited platform operations. | Test unavailable values and cross-tenant aggregates. | Partial. Case totals use the same ACL as case listing. The review board now displays authorized open, completed and overdue workload by scope and date. Organization and platform operations aggregates remain. |
| W10-B1 / 10 | KAV-12-004, 005, 009. W10-A1 and protected storage. | Saved report and execution migrations, scheduler, export and download APIs. | Report catalog, filters, history and downloads. | Revalidate access on generation and download, test formula safety and revocation. | Partial. The allow-listed workload catalog and Persian live preview reuse current review ACL. Owner-private workload settings persist and preview with live authorization. Scheduling, export generation and protected artifacts remain. |
| W10-C1 / 10 | KAV-12-006, 007, 009. Reusable outbox. | Notification, preferences and delivery migrations; inbox and read APIs. | In-app inbox and preferences. Recipient and source ACL at delivery and read. | Test dedupe, retry, deadline and revocation. | Partial. Migration 021 adds a scoped in-app inbox for assignment and decisions. The inbox supports unread filtering and actor-scoped cursor pagination. Other events, preferences, external delivery and native acceptance remain. |
| W10-D1 / 10 | KAV-12-001 to 009, KAV-14-002. W10-A1 through C1. | Exercise production domain APIs and controlled transports. | Authenticated reporting, download and notification scenarios. | Full operational journey plus actual ACL revocation across derived resources. | Pending. Add browser cases as features land. |
| W00–W07 / 00–07 | Outstanding matrix rows in phases 00–07. Existing Windows stack. | Identity, provider lifecycle, collection, matching, archives, storage and search. | Permission-aware management, reviewer navigation and localized states. | Keep fixtures separate from external acceptance. Reuse existing jobs and audit. | Partial. See [backlog](REMEDIATION-BACKLOG.md); implement dependency-ready gaps after core modules. |
| W11 / 11 | KAV-13-001 to 008, KAV-17-022. All domain boundaries. | Audit cross-domain authorization, data minimization, retention, file and credential paths. | Revoke derived access across all public projections. | Run security regressions and fix release-blocking findings. | Pending. Review each new boundary as implemented. |
| W12 / 12 | KAV-14-001 to 007, KAV-17-023. Supported native runtime. | Verify native migrations, actual queue, recovery and backups. | Browser, responsive and accessibility acceptance. | Record exact exit codes and live versus fixture boundaries. | Blocked for native PostgreSQL, Redis and authorized live config. Independent readiness work remains. |
## Revision 14 functional packages

| Package | Existing work items | Current checkpoint and next dependency |
|---|---|---|
| FC-01 Storage | W00–W07, W09-D1, W11 | Migration 027 adds versioned detached-evidence policy and administrative history. Add preservation hold creation and release for existing protected evidence before any physical deletion job. |
| FC-02 Reporting | W10-A1, W10-B1, W10-D1 | Migration 028 adds synchronous XLSX generation, bounded history and protected retrieval. Next add durable asynchronous execution, scheduling, PDF and additional report types. |
| FC-03 Review | W09-A1 through W09-D1 | Owner case-title updates, ACL-filtered title search and owner case activity are implemented. Granular collaborator decisions, additional metadata and broader kanban controls remain. |
| FC-04 Dashboards and notifications | W10-A1, W10-C1, W10-D1 | Existing workload and scoped inbox. Organization/platform aggregates, preferences and delivery remain. |
| FC-05 Intelligence | W08-A1 through W08-D1 | Existing deterministic and pinned Claude flows. Provider fallback, corrections beyond summary, ranking configuration and trends remain. |
| FC-06 Connections and collection | W00–W07 | Continue provider lifecycle and authorized collection from the cumulative backlog. |
| FC-07 Matching, archives and search | W00–W07 | Continue archive, search, explainability and revocation requirements from the matrix. |
| FC-08 Identity and cross-cutting | W00–W07, W11 | Continue identity, localization, accessibility and navigation requirements from the matrix. |
| FC-09 Integration | W10-D1, W11 | Targeted workload download and case access regressions exist. Full operational browser journey and cross-domain revocation remain open. |
| FC-10 Native acceptance | W12 | Native PostgreSQL, actual Redis/BullMQ and authorized live configuration remain external acceptance gates. |
### Revision 15 continuation

FC-01/W09-D1 now has case evidence preservation holds and historical retention window inspection. Next use the same ProtectedFile lock for guarded deletion and verify worker recovery and filesystem failure. FC-02/W10-B1 now surfaces and enforces artifact expiration and still needs queued execution, scheduling, PDF and physical retention. Remaining work stays assigned to the existing rows above.
### Revision 16 continuation

FC-01/W09-D1 now has manual execution and history for physical deletion of eligible detached case evidence. Add durable reconciliation and authorized resolution before enabling cleanup automation. FC-02/W10-B1 adds persistent manual report executions and protected PDF alongside XLSX. Scheduling, remaining catalog and artifact cleanup remain. FC-03/W09-C1 adds drag-and-drop status transitions and keeps the existing accessible controls. Card ordering and saved views remain.
### Revision 17 continuation

FC-01/W09-D1 persists evidence scan batches, finding history and authorized acknowledgement. Quarantine, repair and other artifact categories remain. FC-02/W10-B1 schedules owner-private workload exports on the shared queue. Add delegated recipients and report notices. FC-03/W09-C1 adds atomic within-column order changes. Granular collaboration and saved views remain. FC-04/W10-A1 now has scoped workspace metrics and platform API/database checks. Queue health, AI costs, advanced filters and full drill-down remain.
### Revision 18 core priority

Execute authorized Telegram and Instagram collection, source profiles/history, matching and automated intelligence, ranking and archive search ahead of additional supporting reporting and storage work. Continue existing FC and W items; this section changes ordering only.

- CORE-01 and CORE-03 / W00–W07: Telegram metadata includes authorized member-count snapshots. Content polling beyond supported delivery, authorized media, and MTProto remain.
- CORE-02 / W00–W07: Professional-account OAuth onboarding and registered account source verification are implemented. Next wire token-backed metadata/media pagination, incremental checkpoints and provider failure handling.
- CORE-07 / W08-D1: Request-time ranking filters and factor explanations are implemented. Persist versioned ranking policies and build authorized recommendations.
- CORE-08 / W00–W07: Archive combines bounded scope and date filters under current ACL. Add saved searches, media filters and authorized content detail.
### Revision 19 continuation

CORE-02/03 adds bounded Instagram page collection with shared observation, matching and job infrastructure. Continue automated credential refresh, forward-watermark optimization and protected media. CORE-06 adds opt-in deterministic analysis through the existing analysis worker. CORE-04/08 adds metadata comparison and saved archive searches. Prioritize authorized Telegram media and the shared protected lifecycle before media bytes are collected.

### Revision 20 continuation

- CORE-01/03 adds bounded authorized Telegram media jobs and protected observation file grants. Continue profile images, orphan recovery, source galleries and retention.
- CORE-02 adds a pending Instagram publication watermark promoted when the provider traversal completes. Next add cursor invalidation recovery, automatic bounded continuation, credential refresh and media.
- CORE-06 adds an opt-in automatic Claude binding to one owned Instagram source through the existing durable AI worker. Continue prompt administration, broader policy scopes and authorized live acceptance.
- CORE-04 exposes provider capability states in the authorized source profile. CORE-07 still needs versioned ranking policies, historical comparisons and recommendations.

Scheduled Instagram runs now queue the next page transactionally under the existing schedule and one-in-flight constraint, up to five pages per slot. The cursor is retained when the cap is reached. Disabling the schedule cancels pending scheduled runs. A repeated immediate cursor is classified as a stalled provider cursor. Manual runs remain one page each.

- CORE-01/03/04 adds the current protected Telegram profile image and paginated observed image history. Continue provider media retention, reconciliation recovery and MTProto.
- CORE-02 adds fenced, encrypted manual credential rotation for eligible Instagram owners. Continue scheduled rotation, credential notices and Instagram media.
- CORE-07 adds published organization weight versions and authorized related-source recommendations. Topic policies, persisted evaluations and trend history, more recommendation kinds and private reviewer feedback remain independently executable.
- CORE-04 adds index-backed paging for older source metadata. FC-02 report catalog loading distinguishes forbidden access and allows retry after a transient failure.
- CORE-02 adds an audited owner-only restart from the first Instagram page after an eligible failure. Continue automatic provider-specific invalidation recovery where the official response permits reliable identification.
- CORE-02 adds bounded scheduled credential rotation with persistent retry information. Expiration and provider failure notifications remain.
- CORE-07 adds scoped ranking evaluation history and current actor recommendation feedback. Continue ranking comparisons, trend views, topic policies and more recommendation types.
- CORE-08 includes media-type faceting in saved filters and protected paginated content-version history. Full topic/match facets, suggestions and export remain.
- CORE-02/03 adds protected JPEG attachments from owned Instagram IMAGE posts. Next cover supported album/video/profile-image variants, provider-specific retention and broader live media acceptance.
- CORE-02 and W10 notification work add deduplicated Instagram expiry notices through the existing inbox. Rotation archives the previous notice. Additional notification kinds, preferences and authorized delivery channels remain.
- CORE-07 compares two saved evaluations after reading both under current authorization. Continue trend history, topic policy scope and keyword rankings.
- CORE-02/03 adds bounded MP4 on official owned Instagram VIDEO posts. Carousel children, profile photos and wider provider acceptance remain.
- CORE-02/03 adds up to 20 authorized carousel child positions across two provider pages and protects eligible JPEG and MP4 under the parent observation. Continue provider qualification, profile images and lifecycle policies.
- FC-02 adds owner-only report completion notices with current artifact authorization on every inbox operation. Delegated recipients and differing access scopes still need separate artifacts and revalidation.
- CORE-04 adds owned Instagram professional profile metadata and protected photo capture through the shared queue. Continue live qualification, broader profile metrics and media retention.

- FC-02 adds accepted schedule-level delegation with recipient-specific artifacts. Continue notification preferences, broader report catalogs, lifecycle and approved delivery.

- FC-01, CORE-03 and CORE-05 now have provider-file quarantine and source-bound organization rule slices in verification. Continue team rule authorization, topic associations, historical matching, broader lifecycle and repair. FC-02 includes an in-app preference slice. Continue per-channel delivery policy, durable retries and authorized destinations.

- CORE-05 extends shared matching to selected teams. Topic associations and authorized historical matching remain dependency-ready. CORE-07 ranking trends can reuse private ranking evaluations.

- CORE-05/08 adds organization topics and source/connection-scoped match and archive filters. Next add authorized historical matching, then broader topic scopes and related ranking.

- CORE-05 now persists bounded historical rule executions and reauthorizes history. Continue history pagination and durable asynchronous replay for larger approved workloads.

- CORE-05 now queues bounded durable historical replay. Remaining execution work includes cancellation, retry controls, larger windows through resumable batches and native Redis/BullMQ acceptance.

- CORE-05 can now cancel, retry and resume bounded historical replay. Continue native queue fault recovery and team/personal topic governance.

- CORE-05 extends topic management to three scopes. Next add authorized topic statistics and bind team and personal rules to topics with compatible audiences. Preserve independent source and connection gates.

- Topic statistics now expose protected observation and source counts. Next bind personal/team rules to audience-compatible topics, then add term/hashtag frequencies, trends, ranking and authorized recommendations.

- CORE-05 now binds matching audiences across all topic scopes. Continue authorized frequency and trend analysis, topic ranking and quota-aware larger historical operations.

- Topic frequency and basic UTC trends use current topic, rule, source and connection ACLs. Next add previous-period comparison, authorized evidence drill-down, topic ranking and larger historical parent operations.

- CORE-05 now supports replay of up to 2,000 authorized observations under one frozen job. Continue segmented persistence and tenant-level quotas. CORE-07 adds current topic ranking and score explanations. Continue topic-specific policy, historical ranking and comparisons. Topic trend windows now compare with the preceding period and reauthorize both evidence lists at each read.

- CORE-07 / W08-D1 adds topic-scoped immutable ranking policies, scheduled policy activation, actor-private evaluation history and current evidence reauthorization. Continue keyword and hashtag rankings, separate popularity metrics, match-quality scoring, and broader analytic filters. CORE-05 increases replay to 5,000 observations across bounded segments, adds administrative quota configuration, and preserves atomic publication. Continue the unified Job Center view, configurable processing volume and native BullMQ acceptance.

- Topic trend comparisons and evidence now share network, source and rule filters. Period evidence revalidates the pivot under current ACL and binds continuation to the same actor and filters. Next extend the same analysis to publication/observation date and term filters, then add keyword and hashtag scoring and separate popularity metrics.

- CORE-07 / KAV-10-005 separates popularity from relevance. Only the latest authorized observation for each distinct post supplies view and engagement values. The UI shows coverage and preserves unavailable values. Continue keyword/hashtag rankings and configurable match-quality factors under KAV-10-004 and KAV-10-006.

- CORE-07 / KAV-10-006 adds comparative keyword and hashtag frequency over equal rolling windows. Each table ranks up to 20 terms after authorized aggregation. Continue exact phrase, date and media filters, recency/distribution/evidence, and related-keyword, hashtag and topic recommendations.

- CORE-07 / KAV-10-006 adds explicit observation and publication date controls and keyword/hashtag evidence pagination. Remaining work includes exact phrase filtering, distribution, complete archive handoff and match quality. Source profiles can request deterministic recurring term suggestions under existing permissions. Continue topic and content suggestions and the persisted term feedback lifecycle.

- Topic frequency and term evidence now accept exact keyword, hashtag and phrase filters with identical period and authorization scope. Continue media type, metric availability, source/network distribution and archive handoff. Recommendation feedback persistence and broader suggestion kinds remain open.

- KUI-01/02/03/07 adds the shell, scoped archive search, sign-in appearance and locale controls, workload composition, and Source 360 navigation. Continue remaining design families in docs/ui-design/MASTER-INDEX.md. Exact analytical filters now pass isolated regression. Keep runtime/provider acceptance separate.

- KUI-04/KUI-16 adds navigable workspace sections and grouped report configuration, execution, artifacts and schedules. Existing server permissions and request flows are unchanged. Remaining redesign includes secure detail views, Job Center and full localization.
- KUI-17 / KAV-12-006 adds a workspace inbox shortcut and recipient-scoped unread count. The isolated expiry-notification test verifies anonymous rejection, no-store responses, recipient isolation and removal from the count after connection ownership changes. Additional approved events, external delivery and live acceptance remain.
- CORE-07 / KAV-09-002 / KAV-10-006 adds authorized archive navigation for trend buckets, ranked expression evidence, source rankings and recommendation evidence. The isolated organization-matching file passed 4/4. It covers exact scope, separate source and connection revocation, inactive rules, tenant isolation and current team membership. Continue whole-term result handoff and saved analytical scopes.
- CORE-07 / KUI-12 adds persistent keyword and hashtag recommendation history and feedback in migration 070. The final targeted monitoring registry suite passed 31/31, including independent rule, topic, source and connection revocation. Next invoke the existing rule mutation from an explicit recommendation acceptance action in the same transaction, with version and idempotency checks. Then extend recommendation types and correction.
- KUI-15 adds six job kinds to the existing current-authorized job projection with domain cancel and retry actions where supported. Continue server-side filtering and cursor pagination beyond the latest 50, real owner and attempt details, processing-volume reservations and native BullMQ acceptance.
- CORE-07 / KUI-12 adds explicit adoption of saved terms into immutable personal rule versions (migration 071). Controlled verification exercises keyword and hashtag changes, concurrent replay and revocations separately for supporting and target ACL. Continue topic association and source proposal actions, more recommendation kinds and complete production evidence.
- KUI-15 adds server filtering and cursor pagination for the six job kinds. Controlled verification walks 53 same-timestamp rows without duplicates and rechecks independent access on each page. Next add authorized owner and attempt history, a dedicated operations route, and volume budgets.
- CORE-07 / KUI-09 opens the ranked term's eligible result set in the archive with canonical exact matching, preserving period, publication, topic, rule, source and network scope. A distinct limit response prevents a bounded sample being shown as complete. Saved analytical scopes and broader relevance factors remain.
- CORE-05 / KAV-07-003 adds configured per-operation and aggregate selected-volume budgets in migration 072. The same durable job holds and releases capacity. Controlled coverage includes concurrent admission, stale leases, legacy selections and authorized daily usage. Continue native dispatch and a release-scale load benchmark.
- CORE-07 / KUI-12 adds explicit adoption into an authorized personal topic through the established rule mutation in migration 073. Continue source proposals, more recommendation kinds and topic-specific analyses.
- CORE-06 / KUI-12 adds an actor-private automatic analysis activity view for eligible managers. It distinguishes local deterministic and Claude jobs, has current source/connection filtering, and shows real counts and attempts without exposing results. Broader policy coverage and actual provider/worker acceptance remain.
- KUI-09 / KAV-09-002 adds saved ranked analytical scopes through the existing private saved-search store. Creation, listing and opening recheck current evidence. KUI-15 adds a dedicated organization Job Center route that reuses the established projection, filters and actions. Broader recommendations, owner filters and native acceptance remain open.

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

KAV-14-001/002 pilot packaging and operational controls are implemented for Ubuntu with runtime acceptance pending. Next run the isolated pilot checklist in PILOT.md on an authorized host. Independent priority KAV-10-003 membership corrections and scheduled recalculation, then Source 360 recommendations and job owner selection.
