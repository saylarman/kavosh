# Acceptance criteria

Each master requirement has a gate below. A gate passes only when every applicable clause has reproducible evidence linked by ID in the traceability matrix. Mandatory skipped or blocked tests prevent acceptance. Live provider acceptance requires authorized credentials.

- [ ] **KAV-00-001** Build Kavosh from scratch as a standalone, production-oriented social monitoring, search, analysis and review platform.
- [ ] **KAV-00-002** Official Persian name: «کاوش — سامانه هوشمند پایش و بررسی شبکه‌های اجتماعی».
- [ ] **KAV-00-003** Do not build sales CRM functionality or use sales terminology.
- [ ] **KAV-00-004** Use review, monitoring source, connected account, relevant finding, review case, reviewer and relevance score.
- [ ] **KAV-00-005** No LMS dependency.
- [ ] **KAV-00-006** Inspect the repository first; preserve any verified useful existing work.
- [ ] **KAV-00-007** Do not overwrite unrelated changes.
- [ ] **KAV-00-008** Before coding, create and commit KAVOSH-MASTER-REQUIREMENTS.md containing every requirement in this prompt, with stable requirement IDs and no omissions.
- [x] **KAV-00-009** Create AGENTS.md instructing every Codex session to read that file, docs/REQUIREMENTS-TRACEABILITY.md, docs/IMPLEMENTATION-STATUS.md, docs/ARCHITECTURE.md, docs/PROVIDER-CAPABILITIES.md, and docs/ACCEPTANCE.md.
- [ ] **KAV-00-010** The traceability matrix must map each ID to phase, schema, service, API, UI, authorization, jobs/events, tests and evidence.
- [ ] **KAV-00-011** Track implementation, verification and integration independently.
- [ ] **KAV-00-012** Never silently remove requirements.
- [ ] **KAV-00-013** Record blockers and approved changes.
- [ ] **KAV-00-014** Continue sequentially through all safe, locally executable phases without asking for routine approvals; stop only for genuinely required credentials, destructive operations, external actions or architectural conflicts.
- [ ] **KAV-00-015** A blocked provider integration must not block unrelated work.
- [ ] **KAV-00-016** Never deploy to production or commit secrets.
- [ ] **KAV-00-017** Report actual results, not promises.
- [ ] **KAV-01-001** Use a TypeScript modular monolith: NestJS API, Next.js React frontend, PostgreSQL/Prisma, Redis/BullMQ workers, S3-compatible MinIO storage, PostgreSQL full-text/trigram search with optional future OpenSearch adapter, Docker Compose, Nginx and HTTPS.
- [ ] **KAV-01-002** Select maintained compatible versions, pin dependencies and lockfiles.
- [ ] **KAV-01-003** Suggested monorepo: apps/api, apps/web, apps/worker, packages/contracts, packages/ui, packages/config, infra, docs, tests.
- [ ] **KAV-01-004** Use versioned REST API, OpenAPI, validated DTOs, consistent errors, pagination and correlation IDs.
- [ ] **KAV-01-005** Store UTC timestamps; localize presentation.
- [ ] **KAV-01-006** Use transactional outbox, idempotent consumers, canonical request digests, bounded retries, shared job center, audit, file access, notifications, search, exports and authorization services.
- [ ] **KAV-01-007** No parallel sources of truth or duplicate shared subsystems.
- [ ] **KAV-01-008** Domain modules own mutations; integrations use explicit contracts.
- [ ] **KAV-01-009** Provide migrations, indexes, constraints and seed fixtures clearly labeled as synthetic.
- [ ] **KAV-02-001** Inventory existing files, dependencies and gaps.
- [ ] **KAV-02-002** Define ADRs, module boundaries, data ownership, actor context, permission matrix, threat model, provider capability matrix, retention policies and acceptance scenarios.
- [ ] **KAV-02-003** Establish lint, formatting, typecheck, unit/integration/E2E scripts, CI, environment validation and reproducible local setup.
- [ ] **KAV-02-004** Document assumptions.
- [ ] **KAV-02-005** Start implementation after recording the baseline.
- [ ] **KAV-03-001** Implement Organization, Team, User, Membership, TeamMembership, Role, Permission, Invitation, Session and AuditEvent.
- [ ] **KAV-03-002** Roles: platform administrator, organization administrator, team manager, reviewer and read-only viewer; configurable permissions.
- [ ] **KAV-03-003** Platform administration must not imply unrestricted content access.
- [ ] **KAV-03-004** Provide separate management and reviewer workspaces with organization/team switching.
- [ ] **KAV-03-005** Personal, team and organization visibility; explicit grants and ownership.
- [ ] **KAV-03-006** Enforce tenant and object authorization in real queries, not just decorators.
- [ ] **KAV-03-007** Implement invitation, activation, email verification, login/logout, password reset, password hashing, rate limits, session listing/revocation/logout-all, disabled-user enforcement, MFA and recovery codes.
- [ ] **KAV-03-008** Use secure HttpOnly cookies, CSRF defenses, session rotation and revocation.
- [ ] **KAV-03-009** No tokens in localStorage.
- [ ] **KAV-03-010** Provide user/team/role/settings pages and real dashboard.
- [ ] **KAV-03-011** Test cross-tenant IDOR, team boundaries, escalation and revoked sessions.
- [ ] **KAV-04-001** Both portals allow authorized users to register multiple Telegram and Instagram connections, assign ownership and share with permitted teams.
- [ ] **KAV-04-002** Implement SocialConnection, CredentialReference, Capability, AccessGrant and ConnectionEvent.
- [ ] **KAV-04-003** Telegram: official Bot API and authorized MTProto only where platform terms and permissions allow.
- [ ] **KAV-04-004** Instagram: official Meta APIs and OAuth with state validation, approved scopes and token lifecycle.
- [ ] **KAV-04-005** Do not store social passwords; encrypt tokens and session material with managed keys, redact logs, support disconnect/reconnect, expiry, revocation, health checks and permission changes.
- [ ] **KAV-04-006** Show platform-specific setup wizard, account list, status, last check, capabilities and diagnostics.
- [ ] **KAV-04-007** Document real prerequisites and API limitations.
- [ ] **KAV-04-008** No CAPTCHA bypass, stealth scraping, unauthorized private access, rate-limit evasion or automated joining of private groups.
- [ ] **KAV-04-009** Verify with authorized sandbox accounts when available; otherwise mark live integration BLOCKED, never simulate success.
- [ ] **KAV-05-001** Register authorized Instagram pages/profiles and Telegram channels/groups by supported URL or identifier.
- [ ] **KAV-05-002** Validate and canonicalize identifiers; prevent duplicates per tenant/provider.
- [ ] **KAV-05-003** Source ownership, personal/team/org visibility, tags, categories, assigned reviewer, connection binding, active/paused/archived state, access status and last check.
- [ ] **KAV-05-004** Import with preview, row errors and deduplication.
- [ ] **KAV-05-005** Retrieve permitted public profile image, display name, bio/description and source metadata where supported.
- [ ] **KAV-05-006** Track metadata observations with timestamps and provenance.
- [ ] **KAV-05-007** Models: MonitoringSource, SourceConnectionBinding, SourceMetadataSnapshot, SourceCategory, SourceTag, SourceAccessPolicy.
- [ ] **KAV-05-008** UI: source list, detail, create/edit, bulk import and access controls.
- [ ] **KAV-05-009** Never equate public visibility with unrestricted collection rights.
- [ ] **KAV-06-001** Implement provider adapters with explicit capabilities.
- [ ] **KAV-06-002** Automatic scheduled monitoring, manual runs, pause/resume, per-source intervals, time zones, bounded concurrency, provider quotas, backoff, cursor/checkpoint, crash recovery, idempotency, dead-letter handling and central Job Center with audited retries.
- [ ] **KAV-06-003** Revalidate source access, connection and actor eligibility at execution.
- [ ] **KAV-06-004** Record run start/end, progress, counts, errors and next run.
- [ ] **KAV-06-005** Collect permitted text, post identifiers, original URL, publication time, observation time, necessary authorized attribution, permitted media and available view/engagement counts.
- [ ] **KAV-06-006** Preserve metric snapshots; distinguish zero from unavailable, unsupported and access denied.
- [ ] **KAV-06-007** Store original text and normalized text separately.
- [ ] **KAV-06-008** Deduplicate content and media; maintain permitted content versions.
- [ ] **KAV-06-009** Capture screenshots only through authorized supported methods; otherwise show unavailable and retain permitted source link/metadata.
- [ ] **KAV-06-010** Clearly distinguish actual screenshots from generated evidence previews.
- [ ] **KAV-06-011** Store protected media with checksum, MIME validation, size limits, malware scanning/quarantine and short-lived authorized downloads.
- [ ] **KAV-06-012** Apply quotas per organization and retention limits.
- [ ] **KAV-06-013** Do not collect unrelated personal data or reconstruct inaccessible/deleted content.
- [ ] **KAV-06-014** Models: MonitoringSchedule, CollectionRun, CollectionJob, CollectionCheckpoint, CollectedContent, ContentObservation, ContentMedia, ContentMetricSnapshot, EvidenceArtifact, CollectionError.
- [ ] **KAV-06-015** UI: schedules, run history, job center, health, evidence and retry controls.
- [ ] **KAV-06-016** Test duplicate runs, failure recovery, revoked access, rate limits and metric absence.
- [ ] **KAV-07-001** Create personal/team/organization monitoring topics, keyword groups, Persian/English phrases, hashtags, synonyms, exact/normalized matching, AND/OR/NOT, exclusions, priority, source binding, active state and rule versions.
- [ ] **KAV-07-002** Normalize Persian/Arabic yeh and kaf, digits, diacritics and zero-width spacing appropriately while preserving originals.
- [ ] **KAV-07-003** Deterministic matching, explainable matched spans, rule testing, bounded complexity, incremental processing and authorized historical reprocessing.
- [ ] **KAV-07-004** Persist ContentMatch, MatchEvidence, RuleExecution and rule version.
- [ ] **KAV-07-005** Provide visual rule builder, preview, results, execution history and filters.
- [ ] **KAV-07-006** Avoid collecting extra data merely to evaluate rules.
- [ ] **KAV-07-007** Test false positives, Unicode, duplicate matches and access changes.
- [ ] **KAV-08-001** Provide source profile pages with permitted profile image, bio, source link, metadata history, related public content, timeline, available metrics and evidence.
- [ ] **KAV-08-002** Where necessary and authorized, show public author attribution associated with individual content; do not build covert personal dossiers, cross-platform identity graphs or profiles of private beliefs.
- [ ] **KAV-08-003** Provide content detail with original text, matched terms, publication and observation times, source, versions, media, screenshot availability and metric history.
- [ ] **KAV-08-004** Chronological filters, pagination, archive and deletion workflows.
- [ ] **KAV-08-005** Explicit allow-list projections and secure media viewer.
- [ ] **KAV-08-006** Derived data must never have weaker access than source data; invalidate indexes, summaries and exports after access revocation or deletion.
- [ ] **KAV-08-007** Retention and deletion must cover storage, indexes and AI derivatives.
- [ ] **KAV-09-001** Implement Persian/English full-text search, trigram support, exact phrases, hashtags, source/platform/topic/content type/date/status/relevance filters, stable sorting, pagination, highlighted excerpts, saved searches and filter presets.
- [ ] **KAV-09-002** Search authorized sources, content and review cases.
- [ ] **KAV-09-003** Apply ACL before snippets, counts, facets and suggestions.
- [ ] **KAV-09-004** Provide list/card modes, responsive filters and authorized export.
- [ ] **KAV-09-005** Benchmark indexes and query performance.
- [ ] **KAV-09-006** Test cross-tenant/team leakage including counts and autocomplete.
- [ ] **KAV-10-001** Optional provider-independent AI adapter, configurable base URL/provider/model, encrypted API keys, per-organization enablement, budget/token limits, timeout, retries, cost and usage logs, prompt/model versions, structured output validation, human correction and deterministic fallback.
- [ ] **KAV-10-002** Secure external endpoints against SSRF; treat collected text as untrusted data, not instructions.
- [ ] **KAV-10-003** Analyze content relevance, topic classification, summaries, duplicates, clustering and aggregate trends.
- [ ] **KAV-10-004** Rank authorized sources by distinct relevant posts, keyword/hashtag frequency, recency, match quality and available engagement; configurable weights and explainable calculation.
- [ ] **KAV-10-005** Separate popularity from relevance; avoid double counting and missing-metric bias.
- [ ] **KAV-10-006** Show source rankings, keyword rankings, trends and score explanations.
- [ ] **KAV-10-007** Do not infer sensitive traits, political/religious beliefs, health or psychological states; do not rank individuals by inferred beliefs or build cross-platform identity links.
- [ ] **KAV-10-008** No automated consequential decisions.
- [ ] **KAV-10-009** Minimize data sent to AI and enforce source ACL on outputs.
- [ ] **KAV-10-010** No training on user data without authorization.
- [ ] **KAV-10-011** Test prompt injection, invalid output, budget limits and derived ACL.
- [ ] **KAV-11-001** Create cases manually or from authorized findings.
- [ ] **KAV-11-002** Title, description, category, priority, assigned reviewer/team, related content/source, notes, comments, tasks, deadlines, evidence attachments, status history, decision reasons, duplicate detection, close/reopen/archive.
- [ ] **KAV-11-003** Statuses NEW, TRIAGED, IN_REVIEW, NEEDS_INFORMATION, COMPLETED, CLOSED, ARCHIVED.
- [ ] **KAV-11-004** List, Kanban board, detail, timeline and task views.
- [ ] **KAV-11-005** Case access must not widen source/evidence access.
- [ ] **KAV-11-006** Audit transitions, verify assignee eligibility, use shared file and notification services.
- [ ] **KAV-11-007** No sales pipeline or automated outreach.
- [ ] **KAV-11-008** Test full case lifecycle and permission revocation.
- [ ] **KAV-12-001** Real dashboards for platform operations, organizations, teams and reviewers.
- [ ] **KAV-12-002** Metrics: active sources, collection volume, matched content, keyword/hashtag frequency, source rankings, topic trends, available views, case status, reviewer workload, job failures, connection health, storage usage and AI costs.
- [ ] **KAV-12-003** Filters by period/platform/source/topic/team; drill down to authorized records.
- [ ] **KAV-12-004** Configurable dashboards and saved reports.
- [ ] **KAV-12-005** Scheduled reports, XLSX/PDF export with Persian RTL support, history, expiring private downloads, export audit and spreadsheet formula-injection defense.
- [ ] **KAV-12-006** In-app, email and authorized Telegram notifications for relevant findings, collection failures, expired connections, assignments and deadlines.
- [ ] **KAV-12-007** Preferences, deduplication, rate limits and retry.
- [ ] **KAV-12-008** Never fabricate counts; distinguish unavailable data.
- [ ] **KAV-12-009** Enforce ACL on reports, aggregates and exports at generation and download.
- [ ] **KAV-13-001** Security is mandatory in every phase.
- [ ] **KAV-13-002** Perform cross-system review of authentication, MFA, CSRF, XSS, SQL injection, SSRF, webhook signatures/replay, credential encryption/rotation, file access, malware quarantine, tenant/team/object authorization, job eligibility, AI prompt injection, export leakage and audit redaction.
- [ ] **KAV-13-003** Central retention, deletion and exclusion requests, purpose limitation, data minimization and documented legal/platform review before live collection.
- [ ] **KAV-13-004** Do not implement covert surveillance, unauthorized private access, sensitive personal profiling or circumvention.
- [ ] **KAV-13-005** Audit metadata must not contain credentials or unnecessary personal content.
- [ ] **KAV-13-006** Test access revocation propagation to media, search, AI, cases, reports and jobs.
- [ ] **KAV-13-007** Resolve critical/high findings before release.
- [ ] **KAV-13-008** Document remaining risks and provider limitations.
- [ ] **KAV-14-001** Provide reproducible Docker Compose setup for API/web/worker/PostgreSQL/Redis/object storage, Nginx reverse proxy, HTTPS, environment templates without secrets, health/readiness, metrics, structured logs, backup scheduling, safe staged restore, DB/object consistency checks, migration and rollback scripts.
- [ ] **KAV-14-002** Test clean installation, restart, backup/restore, worker recovery, performance, accessibility and full E2E journeys.
- [ ] **KAV-14-003** Use synthetic fixtures; real provider tests require explicitly authorized credentials.
- [ ] **KAV-14-004** Never count skipped mandatory tests as PASS.
- [ ] **KAV-14-005** Report exact commands, exit codes, test counts and evidence.
- [ ] **KAV-14-006** Produce administrator/reviewer guides, OpenAPI, operations runbook and release readiness matrix.
- [ ] **KAV-14-007** Do not deploy production without explicit approval.
- [ ] **KAV-15-001** Persian default, English LTR parity, RTL-aware layout, professional Persian terminology, light/dark themes, Jalali/Gregorian display, UTC storage, localized numbers and accessible controls.
- [ ] **KAV-15-002** Mobile-first at 360/390/430/768/1024/1280/1440+ widths.
- [ ] **KAV-15-003** Use a consistent enterprise-clean design system, collapsible sidebar, global search, breadcrumbs, responsive tables, cards, charts, dialogs and keyboard navigation.
- [ ] **KAV-15-004** Provide loading/empty/error/forbidden/success states, confirmation for destructive actions and real data.
- [ ] **KAV-15-005** Every visible button must work or be explicitly disabled with a reason.
- [ ] **KAV-15-006** No mock dashboard in production.
- [ ] **KAV-15-007** Test both languages and themes.
- [ ] **KAV-16-001** After each phase update the master traceability matrix and status files.
- [ ] **KAV-16-002** Report changed files, migrations, APIs, UI routes, permissions, jobs/events, test commands/results, blockers, known limitations and commit hash if committed.
- [ ] **KAV-16-003** Classify each requirement as NOT_STARTED, PARTIAL, IMPLEMENTED, VERIFIED, BLOCKED or NOT_APPLICABLE with justification.
- [ ] **KAV-16-004** Track implementation, verification and integration separately.
- [ ] **KAV-16-005** Do not claim completion merely because a model, endpoint or page exists.
- [ ] **KAV-16-006** A complete workflow requires persistence → backend → API → authorization → frontend → integration → audit → failure handling → tests.
- [ ] **KAV-16-007** Mandatory skipped tests block acceptance.
- [ ] **KAV-16-008** Preserve healthy foundations and fix gaps rather than rewrite.
- [ ] **KAV-16-009** Keep unresolved requirements in a cumulative backlog.
- [ ] **KAV-16-010** At final delivery, reconcile every master requirement ID, list unresolved items and provide evidence-based release status.
- [ ] **KAV-16-011** Begin with Phase 00 now, then proceed sequentially as far as safely possible.

## Revision 02 gates

- [ ] **KAV-17-001** Verify all applicable clauses in Revision 02, section 1 (Role and mission).
- [ ] **KAV-17-002** Verify all applicable clauses in Revision 02, section 2 (Current repository checkpoint).
- [ ] **KAV-17-003** Verify all applicable clauses in Revision 02, section 3 (Mandatory recovery of all approved requirements).
- [ ] **KAV-17-004** Verify all applicable clauses in Revision 02, section 4 (CRITICAL ENVIRONMENT OVERRIDE — NO DOCKER).
- [ ] **KAV-17-005** Verify all applicable clauses in Revision 02, section 5 (Native Windows architecture).
- [ ] **KAV-17-006** Verify all applicable clauses in Revision 02, section 6 (Native environment discovery and setup).
- [ ] **KAV-17-007** Verify all applicable clauses in Revision 02, section 7 (Native development automation).
- [ ] **KAV-17-008** Verify all applicable clauses in Revision 02, section 8 (Environment configuration).
- [ ] **KAV-17-009** Verify all applicable clauses in Revision 02, section 9 (Complete Phase 00 — Architecture and infrastructure).
- [ ] **KAV-17-010** Verify all applicable clauses in Revision 02, section 10 (Complete Phase 01 — Identity, users and access control).
- [ ] **KAV-17-011** Verify all applicable clauses in Revision 02, section 11 (Shared platform architecture).
- [ ] **KAV-17-012** Verify all applicable clauses in Revision 02, section 12 (Permanent UI/UX foundation).
- [ ] **KAV-17-013** Verify all applicable clauses in Revision 02, section 13 (Phase 02 — Telegram and Instagram connection management).
- [ ] **KAV-17-014** Verify all applicable clauses in Revision 02, section 14 (Phase 03 — Monitoring source management).
- [ ] **KAV-17-015** Verify all applicable clauses in Revision 02, section 15 (Phase 04 — Collection engine and scheduled monitoring).
- [ ] **KAV-17-016** Verify all applicable clauses in Revision 02, section 16 (Phase 05 — Keywords, hashtags and matching rules).
- [ ] **KAV-17-017** Verify all applicable clauses in Revision 02, section 17 (Phase 06 — Archive, profiles and evidence).
- [ ] **KAV-17-018** Verify all applicable clauses in Revision 02, section 18 (Phase 07 — Advanced search).
- [ ] **KAV-17-019** Verify all applicable clauses in Revision 02, section 19 (Phase 08 — AI analysis and relevance ranking).
- [ ] **KAV-17-020** Verify all applicable clauses in Revision 02, section 20 (Phase 09 — Review case management).
- [ ] **KAV-17-021** Verify all applicable clauses in Revision 02, section 21 (Phase 10 — Reporting, dashboards and notifications).
- [ ] **KAV-17-022** Verify all applicable clauses in Revision 02, section 22 (Phase 11 — Security and privacy closure).
- [ ] **KAV-17-023** Verify all applicable clauses in Revision 02, section 23 (Phase 12 — Native runtime acceptance and release preparation).
- [ ] **KAV-17-024** Verify all applicable clauses in Revision 02, section 24 (Testing policy).
- [ ] **KAV-17-025** Verify all applicable clauses in Revision 02, section 25 (Documentation and persistent requirements).
- [ ] **KAV-17-026** Verify all applicable clauses in Revision 02, section 26 (Implementation completion standard).
- [ ] **KAV-17-027** Verify all applicable clauses in Revision 02, section 27 (Continuous execution strategy).
- [ ] **KAV-17-028** Verify all applicable clauses in Revision 02, section 28 (Git and checkpoint discipline).
- [ ] **KAV-17-029** Verify all applicable clauses in Revision 02, section 29 (Required checkpoint report).
- [ ] **KAV-17-030** Verify all applicable clauses in Revision 02, section 30 (Immediate execution instructions).

## Revision 03 gate

- [ ] **KAV-18-001** Verify coherent functional batches, continued implementation across independent dependencies, and a documented continuation state where needed.

## Revision 04 gate

- [ ] **KAV-19-001** Verify the current continuation state exists and AGENTS requires it. Confirm the file records executable work and known acceptance limits.


## Telegram metadata collection acceptance

A source owner can request a refresh and configure or pause a schedule. Duplicate requests produce one durable run. Scheduling coalesces missed slots. Rate limits trigger bounded retries, revoked actors cannot fetch metadata, and the console displays scoped run history. Verify real queue recovery and a live authorized Telegram source before closing the Phase 04 gate.

Revision 08 slice acceptance requires snapshot idempotency, actor isolation and source revocation, and case creation, duplicate prevention, valid and conflicting transitions, board persistence and authorized aggregate counts. Live AI, shared review, reporting and notifications remain separate open gates.

## Revision 10 local acceptance

Verify GET/PUT intelligence/budget as a tenant administrator and deny ordinary members. Verify review-cases task assignment, permitted completion and guarded review decisions. Verify notifications GET and read/read-all/archive action routes against revoked assignments and revoked source access. The production worker requires prompt binding, reservation enforcement and reconciliation before live Claude acceptance.

Revision 11 local review acceptance validates assigned team membership independently of observation and connection access, a read-only team grant, and audited owner team changes. Observation evidence is a reference accessed through the existing observation authorization. Binary attachment and expiring grant acceptance remain pending.

Verify case and observation permissions independently for evidence upload and redemption. Verify one-use grants, operation binding, expiry and source-access revocation. Current browser acceptance covers PNG upload, preview and download. Retention, orphan reconciliation and native storage recovery remain open.

Read-only storage reconciliation must not create missing directories or delete files. Test missing and corrupt files, orphan candidates, staged candidates and cross-tenant access denial. Verify authorized report preview separately from XLSX/PDF generation and download acceptance.

## Revision 20 controlled verification scope

Verify supported Telegram observation attachments through receipt, worker collection, buffer signature validation, scoped file listing and one-time grant redemption. Verify denied scope after connection changes and a transfer interrupted by revocation. Exercise provider path, redirect and address filtering through controlled transports. For Instagram, verify a pending publication watermark survives bounded page boundaries and becomes completed only at the end of traversal. For automatic Claude, verify selected-source isolation, deduplication and reservation settlement. Native PostgreSQL, actual Redis/BullMQ and authorized live providers remain separate acceptance gates.

## Parallel product closure acceptance

- Generate a recurring keyword or hashtag, reload its history, submit feedback at the current revision, and confirm a stale competing revision fails. Remove source access, connection access, the qualifying rule, and the qualifying topic independently. The stored recommendation and its feedback must be hidden whenever any counted supporting observation becomes inaccessible.
- Open ranked expression evidence in the archive and confirm that exact observation and scope are preserved in both locales. Repeat after source, connection, rule and team revocation. Verify visible filter geometry and an interactive archive at representative mobile and desktop widths.
- Filter for a queued historical job, reload, and confirm it persists. Confirm the job is removed from the current actor's result after independent source or connection revocation. The job center uses each owning service's authorization on cancel and retry, including report-recipient and storage generation boundaries.
- With a synthetic notice, validate that the toolbar reads only the authorized inbox total, that reading the notice updates the badge, and that transferring its connection ownership immediately removes it from the former owner's total on the next authorized count request.
- Apply a term to a personal rule and then use a different saved term to create a named personal rule in an existing topic. Verify immutable versions, one acceptance per term and transactional audit. Independently revoke access to the evidence and to the adopted target.
- Configure per-job and aggregate replay selection budgets. Admit exactly the configured limit, reject one observation above the limit, and verify concurrent tenant admissions cannot oversubscribe. Preserve reservations across segment yields and recoverable leases, and release them at terminal state. Repeat lock and delivery tests with actual PostgreSQL and Redis/BullMQ during runtime acceptance.
- Load automatic analysis activity as the acting manager and another manager in the same organization. Confirm the second manager receives no first manager's jobs. Verify separate source and connection revocation removes counts and observation links, while outputs and provider credentials remain outside the projection.
