# Kavosh master requirements

IDs are permanent. Each entry preserves its source wording. The first number identifies the master prompt section.

## 0. Mission and execution authority
- **KAV-00-001** Build Kavosh from scratch as a standalone, production-oriented social monitoring, search, analysis and review platform.
- **KAV-00-002** Official Persian name: «کاوش — سامانه هوشمند پایش و بررسی شبکه‌های اجتماعی».
- **KAV-00-003** Do not build sales CRM functionality or use sales terminology.
- **KAV-00-004** Use review, monitoring source, connected account, relevant finding, review case, reviewer and relevance score.
- **KAV-00-005** No LMS dependency.
- **KAV-00-006** Inspect the repository first; preserve any verified useful existing work.
- **KAV-00-007** Do not overwrite unrelated changes.
- **KAV-00-008** Before coding, create and commit KAVOSH-MASTER-REQUIREMENTS.md containing every requirement in this prompt, with stable requirement IDs and no omissions.
- **KAV-00-009** Create AGENTS.md instructing every Codex session to read that file, docs/REQUIREMENTS-TRACEABILITY.md, docs/IMPLEMENTATION-STATUS.md, docs/ARCHITECTURE.md, docs/PROVIDER-CAPABILITIES.md, and docs/ACCEPTANCE.md.
- **KAV-00-010** The traceability matrix must map each ID to phase, schema, service, API, UI, authorization, jobs/events, tests and evidence.
- **KAV-00-011** Track implementation, verification and integration independently.
- **KAV-00-012** Never silently remove requirements.
- **KAV-00-013** Record blockers and approved changes.
- **KAV-00-014** Continue sequentially through all safe, locally executable phases without asking for routine approvals; stop only for genuinely required credentials, destructive operations, external actions or architectural conflicts.
- **KAV-00-015** A blocked provider integration must not block unrelated work.
- **KAV-00-016** Never deploy to production or commit secrets.
- **KAV-00-017** Report actual results, not promises.

## 1. Architecture and shared foundations
- **KAV-01-001** Use a TypeScript modular monolith: NestJS API, Next.js React frontend, PostgreSQL/Prisma, Redis/BullMQ workers, S3-compatible MinIO storage, PostgreSQL full-text/trigram search with optional future OpenSearch adapter, Docker Compose, Nginx and HTTPS.
- **KAV-01-002** Select maintained compatible versions, pin dependencies and lockfiles.
- **KAV-01-003** Suggested monorepo: apps/api, apps/web, apps/worker, packages/contracts, packages/ui, packages/config, infra, docs, tests.
- **KAV-01-004** Use versioned REST API, OpenAPI, validated DTOs, consistent errors, pagination and correlation IDs.
- **KAV-01-005** Store UTC timestamps; localize presentation.
- **KAV-01-006** Use transactional outbox, idempotent consumers, canonical request digests, bounded retries, shared job center, audit, file access, notifications, search, exports and authorization services.
- **KAV-01-007** No parallel sources of truth or duplicate shared subsystems.
- **KAV-01-008** Domain modules own mutations; integrations use explicit contracts.
- **KAV-01-009** Provide migrations, indexes, constraints and seed fixtures clearly labeled as synthetic.

## 2. Phase 00 — architecture and repository bootstrap
- **KAV-02-001** Inventory existing files, dependencies and gaps.
- **KAV-02-002** Define ADRs, module boundaries, data ownership, actor context, permission matrix, threat model, provider capability matrix, retention policies and acceptance scenarios.
- **KAV-02-003** Establish lint, formatting, typecheck, unit/integration/E2E scripts, CI, environment validation and reproducible local setup.
- **KAV-02-004** Document assumptions.
- **KAV-02-005** Start implementation after recording the baseline.

## 3. Phase 01 — identity, tenancy and portals
- **KAV-03-001** Implement Organization, Team, User, Membership, TeamMembership, Role, Permission, Invitation, Session and AuditEvent.
- **KAV-03-002** Roles: platform administrator, organization administrator, team manager, reviewer and read-only viewer; configurable permissions.
- **KAV-03-003** Platform administration must not imply unrestricted content access.
- **KAV-03-004** Provide separate management and reviewer workspaces with organization/team switching.
- **KAV-03-005** Personal, team and organization visibility; explicit grants and ownership.
- **KAV-03-006** Enforce tenant and object authorization in real queries, not just decorators.
- **KAV-03-007** Implement invitation, activation, email verification, login/logout, password reset, password hashing, rate limits, session listing/revocation/logout-all, disabled-user enforcement, MFA and recovery codes.
- **KAV-03-008** Use secure HttpOnly cookies, CSRF defenses, session rotation and revocation.
- **KAV-03-009** No tokens in localStorage.
- **KAV-03-010** Provide user/team/role/settings pages and real dashboard.
- **KAV-03-011** Test cross-tenant IDOR, team boundaries, escalation and revoked sessions.

## 4. Phase 02 — social connections
- **KAV-04-001** Both portals allow authorized users to register multiple Telegram and Instagram connections, assign ownership and share with permitted teams.
- **KAV-04-002** Implement SocialConnection, CredentialReference, Capability, AccessGrant and ConnectionEvent.
- **KAV-04-003** Telegram: official Bot API and authorized MTProto only where platform terms and permissions allow.
- **KAV-04-004** Instagram: official Meta APIs and OAuth with state validation, approved scopes and token lifecycle.
- **KAV-04-005** Do not store social passwords; encrypt tokens and session material with managed keys, redact logs, support disconnect/reconnect, expiry, revocation, health checks and permission changes.
- **KAV-04-006** Show platform-specific setup wizard, account list, status, last check, capabilities and diagnostics.
- **KAV-04-007** Document real prerequisites and API limitations.
- **KAV-04-008** No CAPTCHA bypass, stealth scraping, unauthorized private access, rate-limit evasion or automated joining of private groups.
- **KAV-04-009** Verify with authorized sandbox accounts when available; otherwise mark live integration BLOCKED, never simulate success.

## 5. Phase 03 — monitoring source registry
- **KAV-05-001** Register authorized Instagram pages/profiles and Telegram channels/groups by supported URL or identifier.
- **KAV-05-002** Validate and canonicalize identifiers; prevent duplicates per tenant/provider.
- **KAV-05-003** Source ownership, personal/team/org visibility, tags, categories, assigned reviewer, connection binding, active/paused/archived state, access status and last check.
- **KAV-05-004** Import with preview, row errors and deduplication.
- **KAV-05-005** Retrieve permitted public profile image, display name, bio/description and source metadata where supported.
- **KAV-05-006** Track metadata observations with timestamps and provenance.
- **KAV-05-007** Models: MonitoringSource, SourceConnectionBinding, SourceMetadataSnapshot, SourceCategory, SourceTag, SourceAccessPolicy.
- **KAV-05-008** UI: source list, detail, create/edit, bulk import and access controls.
- **KAV-05-009** Never equate public visibility with unrestricted collection rights.

## 6. Phase 04 — collection engine, scheduler and evidence
- **KAV-06-001** Implement provider adapters with explicit capabilities.
- **KAV-06-002** Automatic scheduled monitoring, manual runs, pause/resume, per-source intervals, time zones, bounded concurrency, provider quotas, backoff, cursor/checkpoint, crash recovery, idempotency, dead-letter handling and central Job Center with audited retries.
- **KAV-06-003** Revalidate source access, connection and actor eligibility at execution.
- **KAV-06-004** Record run start/end, progress, counts, errors and next run.
- **KAV-06-005** Collect permitted text, post identifiers, original URL, publication time, observation time, necessary authorized attribution, permitted media and available view/engagement counts.
- **KAV-06-006** Preserve metric snapshots; distinguish zero from unavailable, unsupported and access denied.
- **KAV-06-007** Store original text and normalized text separately.
- **KAV-06-008** Deduplicate content and media; maintain permitted content versions.
- **KAV-06-009** Capture screenshots only through authorized supported methods; otherwise show unavailable and retain permitted source link/metadata.
- **KAV-06-010** Clearly distinguish actual screenshots from generated evidence previews.
- **KAV-06-011** Store protected media with checksum, MIME validation, size limits, malware scanning/quarantine and short-lived authorized downloads.
- **KAV-06-012** Apply quotas per organization and retention limits.
- **KAV-06-013** Do not collect unrelated personal data or reconstruct inaccessible/deleted content.
- **KAV-06-014** Models: MonitoringSchedule, CollectionRun, CollectionJob, CollectionCheckpoint, CollectedContent, ContentObservation, ContentMedia, ContentMetricSnapshot, EvidenceArtifact, CollectionError.
- **KAV-06-015** UI: schedules, run history, job center, health, evidence and retry controls.
- **KAV-06-016** Test duplicate runs, failure recovery, revoked access, rate limits and metric absence.

## 7. Phase 05 — keywords, hashtags and matching
- **KAV-07-001** Create personal/team/organization monitoring topics, keyword groups, Persian/English phrases, hashtags, synonyms, exact/normalized matching, AND/OR/NOT, exclusions, priority, source binding, active state and rule versions.
- **KAV-07-002** Normalize Persian/Arabic yeh and kaf, digits, diacritics and zero-width spacing appropriately while preserving originals.
- **KAV-07-003** Deterministic matching, explainable matched spans, rule testing, bounded complexity, incremental processing and authorized historical reprocessing.
- **KAV-07-004** Persist ContentMatch, MatchEvidence, RuleExecution and rule version.
- **KAV-07-005** Provide visual rule builder, preview, results, execution history and filters.
- **KAV-07-006** Avoid collecting extra data merely to evaluate rules.
- **KAV-07-007** Test false positives, Unicode, duplicate matches and access changes.

## 8. Phase 06 — archive and source profiles
- **KAV-08-001** Provide source profile pages with permitted profile image, bio, source link, metadata history, related public content, timeline, available metrics and evidence.
- **KAV-08-002** Where necessary and authorized, show public author attribution associated with individual content; do not build covert personal dossiers, cross-platform identity graphs or profiles of private beliefs.
- **KAV-08-003** Provide content detail with original text, matched terms, publication and observation times, source, versions, media, screenshot availability and metric history.
- **KAV-08-004** Chronological filters, pagination, archive and deletion workflows.
- **KAV-08-005** Explicit allow-list projections and secure media viewer.
- **KAV-08-006** Derived data must never have weaker access than source data; invalidate indexes, summaries and exports after access revocation or deletion.
- **KAV-08-007** Retention and deletion must cover storage, indexes and AI derivatives.

## 9. Phase 07 — advanced search
- **KAV-09-001** Implement Persian/English full-text search, trigram support, exact phrases, hashtags, source/platform/topic/content type/date/status/relevance filters, stable sorting, pagination, highlighted excerpts, saved searches and filter presets.
- **KAV-09-002** Search authorized sources, content and review cases.
- **KAV-09-003** Apply ACL before snippets, counts, facets and suggestions.
- **KAV-09-004** Provide list/card modes, responsive filters and authorized export.
- **KAV-09-005** Benchmark indexes and query performance.
- **KAV-09-006** Test cross-tenant/team leakage including counts and autocomplete.

## 10. Phase 08 — AI and explainable ranking
- **KAV-10-001** Optional provider-independent AI adapter, configurable base URL/provider/model, encrypted API keys, per-organization enablement, budget/token limits, timeout, retries, cost and usage logs, prompt/model versions, structured output validation, human correction and deterministic fallback.
- **KAV-10-002** Secure external endpoints against SSRF; treat collected text as untrusted data, not instructions.
- **KAV-10-003** Analyze content relevance, topic classification, summaries, duplicates, clustering and aggregate trends.
- **KAV-10-004** Rank authorized sources by distinct relevant posts, keyword/hashtag frequency, recency, match quality and available engagement; configurable weights and explainable calculation.
- **KAV-10-005** Separate popularity from relevance; avoid double counting and missing-metric bias.
- **KAV-10-006** Show source rankings, keyword rankings, trends and score explanations.
- **KAV-10-007** Do not infer sensitive traits, political/religious beliefs, health or psychological states; do not rank individuals by inferred beliefs or build cross-platform identity links.
- **KAV-10-008** No automated consequential decisions.
- **KAV-10-009** Minimize data sent to AI and enforce source ACL on outputs.
- **KAV-10-010** No training on user data without authorization.
- **KAV-10-011** Test prompt injection, invalid output, budget limits and derived ACL.

## 11. Phase 09 — review case workspace
- **KAV-11-001** Create cases manually or from authorized findings.
- **KAV-11-002** Title, description, category, priority, assigned reviewer/team, related content/source, notes, comments, tasks, deadlines, evidence attachments, status history, decision reasons, duplicate detection, close/reopen/archive.
- **KAV-11-003** Statuses NEW, TRIAGED, IN_REVIEW, NEEDS_INFORMATION, COMPLETED, CLOSED, ARCHIVED.
- **KAV-11-004** List, Kanban board, detail, timeline and task views.
- **KAV-11-005** Case access must not widen source/evidence access.
- **KAV-11-006** Audit transitions, verify assignee eligibility, use shared file and notification services.
- **KAV-11-007** No sales pipeline or automated outreach.
- **KAV-11-008** Test full case lifecycle and permission revocation.

## 12. Phase 10 — reports, dashboards and notifications
- **KAV-12-001** Real dashboards for platform operations, organizations, teams and reviewers.
- **KAV-12-002** Metrics: active sources, collection volume, matched content, keyword/hashtag frequency, source rankings, topic trends, available views, case status, reviewer workload, job failures, connection health, storage usage and AI costs.
- **KAV-12-003** Filters by period/platform/source/topic/team; drill down to authorized records.
- **KAV-12-004** Configurable dashboards and saved reports.
- **KAV-12-005** Scheduled reports, XLSX/PDF export with Persian RTL support, history, expiring private downloads, export audit and spreadsheet formula-injection defense.
- **KAV-12-006** In-app, email and authorized Telegram notifications for relevant findings, collection failures, expired connections, assignments and deadlines.
- **KAV-12-007** Preferences, deduplication, rate limits and retry.
- **KAV-12-008** Never fabricate counts; distinguish unavailable data.
- **KAV-12-009** Enforce ACL on reports, aggregates and exports at generation and download.

## 13. Phase 11 — security and privacy closure
- **KAV-13-001** Security is mandatory in every phase.
- **KAV-13-002** Perform cross-system review of authentication, MFA, CSRF, XSS, SQL injection, SSRF, webhook signatures/replay, credential encryption/rotation, file access, malware quarantine, tenant/team/object authorization, job eligibility, AI prompt injection, export leakage and audit redaction.
- **KAV-13-003** Central retention, deletion and exclusion requests, purpose limitation, data minimization and documented legal/platform review before live collection.
- **KAV-13-004** Do not implement covert surveillance, unauthorized private access, sensitive personal profiling or circumvention.
- **KAV-13-005** Audit metadata must not contain credentials or unnecessary personal content.
- **KAV-13-006** Test access revocation propagation to media, search, AI, cases, reports and jobs.
- **KAV-13-007** Resolve critical/high findings before release.
- **KAV-13-008** Document remaining risks and provider limitations.

## 14. Phase 12 — deployment and acceptance
- **KAV-14-001** Provide reproducible Docker Compose setup for API/web/worker/PostgreSQL/Redis/object storage, Nginx reverse proxy, HTTPS, environment templates without secrets, health/readiness, metrics, structured logs, backup scheduling, safe staged restore, DB/object consistency checks, migration and rollback scripts.
- **KAV-14-002** Test clean installation, restart, backup/restore, worker recovery, performance, accessibility and full E2E journeys.
- **KAV-14-003** Use synthetic fixtures; real provider tests require explicitly authorized credentials.
- **KAV-14-004** Never count skipped mandatory tests as PASS.
- **KAV-14-005** Report exact commands, exit codes, test counts and evidence.
- **KAV-14-006** Produce administrator/reviewer guides, OpenAPI, operations runbook and release readiness matrix.
- **KAV-14-007** Do not deploy production without explicit approval.

## 15. Global UI/UX contract
- **KAV-15-001** Persian default, English LTR parity, RTL-aware layout, professional Persian terminology, light/dark themes, Jalali/Gregorian display, UTC storage, localized numbers and accessible controls.
- **KAV-15-002** Mobile-first at 360/390/430/768/1024/1280/1440+ widths.
- **KAV-15-003** Use a consistent enterprise-clean design system, collapsible sidebar, global search, breadcrumbs, responsive tables, cards, charts, dialogs and keyboard navigation.
- **KAV-15-004** Provide loading/empty/error/forbidden/success states, confirmation for destructive actions and real data.
- **KAV-15-005** Every visible button must work or be explicitly disabled with a reason.
- **KAV-15-006** No mock dashboard in production.
- **KAV-15-007** Test both languages and themes.

## 16. Required reporting and completion gates
- **KAV-16-001** After each phase update the master traceability matrix and status files.
- **KAV-16-002** Report changed files, migrations, APIs, UI routes, permissions, jobs/events, test commands/results, blockers, known limitations and commit hash if committed.
- **KAV-16-003** Classify each requirement as NOT_STARTED, PARTIAL, IMPLEMENTED, VERIFIED, BLOCKED or NOT_APPLICABLE with justification.
- **KAV-16-004** Track implementation, verification and integration separately.
- **KAV-16-005** Do not claim completion merely because a model, endpoint or page exists.
- **KAV-16-006** A complete workflow requires persistence → backend → API → authorization → frontend → integration → audit → failure handling → tests.
- **KAV-16-007** Mandatory skipped tests block acceptance.
- **KAV-16-008** Preserve healthy foundations and fix gaps rather than rewrite.
- **KAV-16-009** Keep unresolved requirements in a cumulative backlog.
- **KAV-16-010** At final delivery, reconcile every master requirement ID, list unresolved items and provide evidence-based release status.
- **KAV-16-011** Begin with Phase 00 now, then proceed sequentially as far as safely possible.

## Revision 02, section 1 — Role and mission

- **KAV-17-001** Role and mission

You are the principal software architect, senior full-stack engineer, database engineer, security engineer, UI/UX engineer, QA engineer, and release engineer responsible for the complete implementation of Kavosh.

Official product name:

**Kavosh — کاوش**

Official Persian description:

**سامانه هوشمند پایش و بررسی شبکه‌های اجتماعی**

Your mission is to continue developing the complete Kavosh platform according to all previously approved product requirements.

Do not reduce the scope to a prototype, demonstration, MVP, or incomplete scaffolding.

Implement real, integrated, tested functionality.

## Revision 02, section 2 — Current repository checkpoint

- **KAV-17-002** Current repository checkpoint

The previously reported repository state is:

- Repository: Kavosh
- Current reported HEAD: `94bbedb`
- Requirements baseline commit: `0da1fde`
- Stable requirement IDs: 157
- Working tree: reported clean
- Phase 00: PARTIAL
- Phase 01: PARTIAL
- Phases 02–12: PENDING
- Release readiness: NOT READY

Existing foundations reportedly include:

- NestJS API
- Next.js web application
- Worker entry point
- PostgreSQL and Prisma architecture
- Twelve-table identity migration
- Password hashing
- Rate-limited authentication
- Secure session cookies
- Owner-scoped session revocation
- Audit events
- Persian RTL management and reviewer pages
- Organization and team context switching
- CI configuration
- Four passing unit tests
- Two passing PGlite API integration tests
- Two passing browser smoke tests

Verify the actual repository state before making changes.

Preserve healthy existing implementations.

Do not restart the project or create a replacement repository.

## Revision 02, section 3 — Mandatory recovery of all approved requirements

- **KAV-17-003** Mandatory recovery of all approved requirements

Before implementation, read the complete contents of:

- `AGENTS.md`
- `KAVOSH-MASTER-PROMPT.md`
- `KAVOSH-MASTER-REQUIREMENTS.md`
- `docs/REQUIREMENTS-TRACEABILITY.md`
- `docs/IMPLEMENTATION-STATUS.md`
- `docs/ARCHITECTURE.md`
- `docs/PROVIDER-CAPABILITIES.md`
- `docs/ACCEPTANCE.md`

Inspect all 17 sections of the original master prompt and all 157 existing requirement IDs.

The approved master requirements remain authoritative.

This directive changes the development environment and runtime strategy. It does not cancel any previously approved product functionality.

Mandatory rules:

- Preserve every existing requirement ID.
- Never delete, renumber or silently overwrite requirements.
- Append new environment requirements using new stable IDs.
- Preserve the original master prompt as historical evidence.
- Document superseded Docker-related development assumptions explicitly.
- Maintain a cumulative implementation backlog.
- Maintain requirement-to-source-to-test traceability.
- Resolve inconsistencies using documented architecture decisions.
- Never silently reduce approved scope.

Update `AGENTS.md` so that every future Codex session understands the Native Windows development requirement.

Create an Architecture Decision Record documenting the transition from Docker-dependent local development to Native Windows development.

## Revision 02, section 4 — CRITICAL ENVIRONMENT OVERRIDE — NO DOCKER

- **KAV-17-004** CRITICAL ENVIRONMENT OVERRIDE — NO DOCKER

Docker Desktop does not work on the product owner's Windows computer.

The owner explicitly requires all local development, implementation, runtime execution and testing to work without Docker.

This is a mandatory architecture and execution constraint.

### Prohibited local dependencies

Do not require:

- Docker Desktop
- Docker Engine
- Docker Compose
- WSL or WSL2
- Linux virtual machines
- Kubernetes
- Container-based development environments
- Container-based test databases
- Testcontainers
- Docker-dependent CI test execution
- Containerized PostgreSQL
- Containerized Redis
- Containerized object storage

Do not spend additional time diagnosing or repairing Docker Desktop.

Do not investigate its previous HTTP 500 error.

Do not request that the owner reinstall Docker.

Do not modify Docker Desktop settings.

Do not unregister WSL distributions.

Do not delete Docker volumes, images, containers or unrelated system resources.

Docker is outside the scope of local development.

### Existing container deployment artifacts

Existing Dockerfiles and Compose manifests may be retained as optional future deployment artifacts.

However:

- They must not be required for development.
- They must not be required for testing.
- They must not be required for database migration.
- They must not be required for local acceptance.
- Their availability must not determine local development readiness.

Document optional container deployment separately from the supported Native Windows environment.

Do not claim that optional container deployment has been verified unless it has actually been tested.

## Revision 02, section 5 — Native Windows architecture

- **KAV-17-005** Native Windows architecture

Use the following development architecture:

### Application runtime

- Native Windows
- PowerShell
- Supported Node.js LTS version
- npm workspaces
- TypeScript
- NestJS
- Next.js
- React
- Prisma

Preserve the existing application stack unless a genuine compatibility issue requires an approved change.

Pin compatible dependency versions.

### Database

Use a real PostgreSQL server running natively on Windows.

Requirements:

- Detect existing PostgreSQL installations.
- Detect PostgreSQL Windows services.
- Detect `psql`, `pg_isready`, `pg_dump` and `pg_restore`.
- Verify supported PostgreSQL versions.
- Create dedicated Kavosh development and test databases.
- Use dedicated application database users.
- Apply Prisma migrations.
- Verify schema consistency.
- Verify constraints, transactions and indexes.
- Verify persistence after service restart.
- Never modify unrelated databases.
- Never reset a database containing existing user data without authorization.

PGlite may remain available for fast automated tests.

However, PGlite must not be treated as a replacement for native PostgreSQL acceptance.

### Redis and background jobs

Preserve Redis-compatible infrastructure and BullMQ.

Since Docker is unavailable, support:

1. An existing authorized Redis-compatible server.
2. A compatible native Windows Redis service, such as Memurai, subject to availability, licensing and verified compatibility.
3. An authorized external Redis server configured through environment variables.

Do not assume that every Redis-compatible implementation supports every BullMQ requirement.

Verify:

- Redis protocol compatibility.
- Required commands.
- Lua script execution.
- Atomic operations.
- Delayed jobs.
- Repeatable jobs.
- Job locking.
- Retry behavior.
- Backoff.
- Queue events.
- Worker recovery.
- Persistence behavior.
- BullMQ compatibility.

Do not silently replace BullMQ with an in-memory queue.

Do not implement a second production queue subsystem.

An in-memory test adapter may be used only for isolated unit tests and must be clearly identified as a test-only implementation.

If no compatible Redis service is available, mark actual queue runtime verification as BLOCKED and continue implementing independent functionality.

### File and object storage

Implement an authoritative storage interface supporting:

- Secure native filesystem storage for local development.
- S3-compatible object storage for production or external environments.

Native storage must be a real functional adapter, not a mock.

Implement:

- Organization-scoped storage.
- Safe generated storage keys.
- Path traversal prevention.
- Allowed-root enforcement.
- File metadata.
- Content checksums.
- MIME validation.
- File size limits.
- Storage quotas.
- Protected media access.
- Authorized download endpoints.
- Retention.
- Deletion.
- Atomic file operations where applicable.
- Backup and restore support.

Do not expose private files through an unrestricted static directory.

Do not require MinIO or another containerized storage service for local development.

## Revision 02, section 6 — Native environment discovery and setup

- **KAV-17-006** Native environment discovery and setup

Before installing anything, inspect the existing Windows environment.

Check:

- Windows version and architecture.
- PowerShell version.
- Node.js version.
- npm version.
- Git version.
- PostgreSQL installations and services.
- PostgreSQL client tools.
- Redis-compatible services.
- Available ports.
- Existing environment files.
- Existing application processes.
- Existing database configuration.
- Available browser binaries.
- Filesystem permissions.

Use non-destructive diagnostics.

Do not change global system configuration unnecessarily.

Do not install paid software or accept commercial licensing terms without owner authorization.

If administrative privileges or an interactive installer are required, provide the owner with exact installation instructions and continue independent development.

Never request unrelated system credentials.

## Revision 02, section 7 — Native development automation

- **KAV-17-007** Native development automation

Create a complete PowerShell-based development toolchain.

Required scripts:

- `scripts/windows/check-environment.ps1`
- `scripts/windows/setup-dev.ps1`
- `scripts/windows/setup-database.ps1`
- `scripts/windows/start-dev.ps1`
- `scripts/windows/stop-dev.ps1`
- `scripts/windows/status.ps1`
- `scripts/windows/test-all.ps1`
- `scripts/windows/test-integration.ps1`
- `scripts/windows/test-e2e.ps1`
- `scripts/windows/backup.ps1`
- `scripts/windows/restore.ps1`

Reuse existing scripts where appropriate.

Do not create redundant implementations.

Scripts must support:

- Environment validation.
- Dependency installation.
- Configuration validation.
- PostgreSQL connectivity.
- Redis connectivity.
- Prisma generation.
- Prisma migration deployment.
- Safe development database setup.
- Application startup.
- API startup.
- Frontend startup.
- Worker startup.
- Health verification.
- Log collection.
- Graceful shutdown.
- Test execution.
- Backup and restore.

Requirements:

- Support Windows paths containing spaces.
- Support PowerShell-native execution.
- Avoid Bash-only commands.
- Avoid hardcoded user-specific paths.
- Avoid hardcoded credentials.
- Avoid requiring administrator privileges for ordinary application development.
- Return meaningful exit codes.
- Display actionable error messages.
- Never terminate unrelated Node.js processes.
- Track only processes owned by the Kavosh development environment.
- Make scripts idempotent where possible.

Provide equivalent npm commands where appropriate.

Recommended commands:

```text
npm run dev
npm run dev:api
npm run dev:web
npm run dev:worker
npm run build
npm run lint
npm run typecheck
npm run db:generate
npm run db:migrate
npm run test:unit
npm run test:integration
npm run test:e2e
npm run test:all
npm run health
```

Adapt existing scripts instead of breaking established commands.

## Revision 02, section 8 — Environment configuration

- **KAV-17-008** Environment configuration

Maintain a documented `.env.example`.

Support configuration for:

- Application environment.
- API host and port.
- Frontend URL.
- API URL.
- PostgreSQL database URL.
- Dedicated test database URL.
- Redis URL.
- Session secrets.
- Credential encryption keys.
- Storage driver.
- Native storage directory.
- S3-compatible storage configuration.
- SMTP configuration.
- Telegram integration.
- Instagram integration.
- AI provider configuration.
- Logging.
- Monitoring.
- Rate limits.

Use validated configuration schemas.

Fail clearly when mandatory configuration is missing.

Do not generate insecure production defaults.

Never commit real credentials.

Never expose database passwords, API keys, session secrets or provider credentials in logs or reports.

## Revision 02, section 9 — Complete Phase 00 — Architecture and infrastructure

- **KAV-17-009** Complete Phase 00 — Architecture and infrastructure

Complete all unresolved Phase 00 requirements using the Native Windows environment.

Implement and verify:

- Repository architecture.
- Module ownership.
- Dependency rules.
- Native development scripts.
- Environment configuration.
- PostgreSQL integration.
- Redis-compatible integration.
- Native storage adapter.
- API liveness and readiness.
- Worker health.
- Frontend startup.
- Structured logging.
- CI checks.
- Testing infrastructure.
- Requirements traceability.
- Architecture documentation.

Do not mark Phase 00 complete merely because Docker is no longer required.

Native infrastructure acceptance must still be demonstrated.

If a service remains unavailable, record the exact blocker.

## Revision 02, section 10 — Complete Phase 01 — Identity, users and access control

- **KAV-17-010** Complete Phase 01 — Identity, users and access control

Preserve the existing identity migration, session implementation and security foundations.

Complete all remaining approved identity functionality.

### Organization management

- Organization creation.
- Organization editing.
- Organization status lifecycle.
- Organization settings.
- Organization membership.
- Organization security policies.
- Organization switching.
- Multi-tenant isolation.

### Team management

- Team creation and editing.
- Team archival.
- Team membership.
- Team managers.
- Team context switching.
- Team-level permissions.
- Personal, team and organization resource visibility.

### User management

- User administration.
- Invitations.
- Invitation expiration.
- Invitation revocation.
- Account activation.
- Email verification.
- Password reset.
- User suspension.
- User reactivation.
- Profile management.
- User preferences.

### Authentication and sessions

- Secure password hashing.
- Password policy.
- Login rate limiting.
- Session expiration.
- Secure session cookies.
- CSRF protection.
- Current session identification.
- Active session management.
- Individual session revocation.
- Logout all sessions.
- Immediate session invalidation for disabled users.
- Sensitive-action reauthentication.

### MFA

- TOTP enrollment.
- TOTP verification.
- MFA removal.
- Recovery codes.
- Secure recovery code hashing.
- One-time recovery code consumption.
- MFA bypass prevention.

### Authorization

- Authoritative permission catalog.
- Built-in roles.
- Custom organization roles.
- Role administration.
- Permission administration.
- Object-level authorization.
- Tenant-level authorization.
- Team-level authorization.
- Actor eligibility enforcement.
- Privilege escalation prevention.

Never rely only on frontend permission checks.

Enforce authorization inside authoritative service and database query boundaries.

Never trust client-supplied organization or team identifiers without validating membership and permission.

## Revision 02, section 11 — Shared platform architecture

- **KAV-17-011** Shared platform architecture

Establish authoritative shared services and reuse them across all modules.

Shared capabilities include:

- Identity.
- Authorization.
- Tenant context.
- Team context.
- Settings.
- Localization.
- Audit and activity.
- Notifications.
- File and media access.
- Secure credential storage.
- Scheduling.
- Background jobs.
- Idempotency.
- Search.
- Tags and categories.
- Saved views.
- Import and export.
- Reporting.

Do not create duplicate implementations of common capabilities.

Do not allow domain modules to maintain parallel sources of truth.

Implement each shared foundation incrementally according to real requirements.

Avoid unnecessary architecture complexity.

## Revision 02, section 12 — Permanent UI/UX foundation

- **KAV-17-012** Permanent UI/UX foundation

Implement a complete professional enterprise design system for Kavosh.

The platform must have:

- Management portal.
- Reviewer portal.
- Persian RTL interface.
- English LTR interface with functional parity.
- Light theme.
- Dark theme.
- Responsive desktop, tablet and mobile layouts.
- Consistent typography.
- Accessible interaction patterns.
- Semantic status colors.
- Reusable components.

Implement:

- Application shell.
- Responsive sidebar.
- Collapsible navigation.
- Mobile navigation.
- Organization selector.
- Team selector.
- Profile menu.
- Global search.
- Notification center.
- Breadcrumbs.
- Page headers.
- Dashboard widgets.
- Data tables.
- Pagination.
- Sorting.
- Advanced filters.
- Saved views.
- Forms.
- Dialogs.
- Confirmation dialogs.
- Toast notifications.
- Loading states.
- Empty states.
- Error states.
- Permission-denied states.
- Theme switching.
- Language switching.
- Jalali and Gregorian date presentation.

Store timestamps in UTC.

Test at these viewport widths:

360, 390, 430, 768, 1024, 1280, 1440 and 1920 pixels.

Do not create fake dashboards or decorative controls pretending to be functional.

Clearly distinguish:

- Real data.
- Development fixtures.
- Unavailable data.
- Unsupported functionality.
- Permission-denied states.
- Integration errors.

Complete real identity administration workflows before expanding dependent domain interfaces.

## Revision 02, section 13 — Phase 02 — Telegram and Instagram connection management

- **KAV-17-013** Phase 02 — Telegram and Instagram connection management

Implement the approved social connection architecture.

Required platforms:

- Telegram.
- Instagram.

Both administrators and authorized reviewers must be able to manage connections according to their permissions.

Implement:

- Provider registry.
- Provider adapters.
- Multiple social connections.
- Connection ownership.
- Personal visibility.
- Team visibility.
- Organization visibility.
- Connection sharing.
- Encrypted credential storage.
- Authorization lifecycle.
- Reauthorization.
- Disconnect.
- Revocation.
- Connection expiration.
- Connection health.
- Connection diagnostics.
- Permission changes.
- Provider rate limits.
- Audit history.

Use official and authorized provider interfaces.

Telegram:

- Official Bot API where applicable.
- Authorized MTProto access only where permitted.
- Respect account, channel and group permissions.
- Securely manage authorized session material.

Instagram:

- Supported Meta authorization flows.
- OAuth state validation.
- Approved scopes.
- Capability-aware access.
- Token expiration and revocation handling.

Do not store social account passwords.

Do not implement stealth scraping, CAPTCHA bypass, unauthorized private-content access or platform restriction circumvention.

Implement a provider capability matrix covering:

- Profile metadata.
- Biography and description.
- Profile image.
- Content text.
- Media.
- View counts.
- Engagement metrics.
- Historical content.
- Authorized evidence capture.
- Channel access.
- Group access.

Classify capabilities as:

- SUPPORTED
- CONDITIONAL
- UNAVAILABLE
- UNVERIFIED

Never fabricate provider capabilities.

If live credentials are unavailable, implement legitimate adapters and fixture-based tests, mark live verification BLOCKED, and continue unrelated development.

## Revision 02, section 14 — Phase 03 — Monitoring source management

- **KAV-17-014** Phase 03 — Monitoring source management

Implement the authoritative registry of authorized monitoring sources.

Support:

- Instagram profiles.
- Supported Instagram content sources.
- Telegram channels.
- Authorized Telegram groups.

Implement:

- Manual source registration.
- URL validation.
- Identifier normalization.
- Duplicate detection.
- Source ownership.
- Personal, team and organization visibility.
- Categories.
- Tags.
- Source-to-connection binding.
- Source metadata.
- Profile image where available.
- Source activation.
- Source suspension.
- Source archival.
- Access validation.
- Monitoring eligibility.
- Last-check status.
- Bulk import.
- Import preview.
- Row-level validation.

Implement complete management and reviewer interfaces.

Enforce authorization for every read and mutation.

## Revision 02, section 15 — Phase 04 — Collection engine and scheduled monitoring

- **KAV-17-015** Phase 04 — Collection engine and scheduled monitoring

Implement the real authorized collection engine.

Support:

- Scheduled monitoring.
- Automatic monitoring.
- Manual monitoring.
- Source-specific schedules.
- Monitoring pause and resume.
- Incremental collection.
- Collection checkpoints.
- Collection cursors.
- Collection history.
- Collection job status.
- Retry and backoff.
- Failed-job management.
- Dead-letter handling.
- Crash recovery.
- Duplicate prevention.
- Bounded concurrency.
- Provider rate-limit enforcement.
- Storage quota enforcement.
- Credential and permission revalidation.

Store permitted content including:

- Original source identifiers.
- Original content identifiers.
- Source URL.
- Original content URL.
- Text.
- Permitted media.
- Publication timestamp.
- Observation timestamp.
- Authorized author attribution.
- Available view counts.
- Available engagement metrics.
- Collection provenance.
- Content version history.

Support authorized screenshots and evidence capture only where permitted by the provider and access context.

If screenshots are unavailable, record the limitation and retain permitted source metadata.

Never fabricate missing view counts, screenshots, profile information or other observations.

### Central Job Center

Implement a shared Job Center supporting:

- Scheduled jobs.
- Running jobs.
- Completed jobs.
- Failed jobs.
- Retry history.
- Failure diagnostics.
- Authorized manual retry.
- Queue health.
- Worker health.
- Job cancellation where supported.
- Audit history.
- Correlation identifiers.

Do not create a separate queue management subsystem for each module.

## Revision 02, section 16 — Phase 05 — Keywords, hashtags and matching rules

- **KAV-17-016** Phase 05 — Keywords, hashtags and matching rules

Implement the approved multilingual matching engine.

Support:

- Keyword groups.
- Monitoring topics.
- Persian keywords.
- English keywords.
- Hashtags.
- Multi-word phrases.
- Exact matching.
- Normalized matching.
- AND conditions.
- OR conditions.
- NOT conditions.
- Exclusion terms.
- Synonyms.
- Rule priorities.
- Rule activation.
- Rule versioning.
- Personal and team visibility.
- Source-specific rules.
- Organization-wide rules.
- Incremental matching.
- Historical content reprocessing.
- Match explanations.
- Highlighted matching excerpts.
- Rule execution history.

Normalize Persian and Arabic character variants appropriately.

Support a visual rule builder and rule testing interface.

Persist matching results idempotently.

Apply complexity and resource limits.

Do not infer sensitive personal characteristics from keyword matches.

## Revision 02, section 17 — Phase 06 — Archive, profiles and evidence

- **KAV-17-017** Phase 06 — Archive, profiles and evidence

Implement the complete content archive and source profiles.

Support:

- Source overview.
- Authorized public profile information.
- Profile image.
- Biography and description.
- Source metadata history.
- Content archive.
- Chronological timeline.
- Content detail.
- Original text.
- Searchable normalized text.
- Permitted media gallery.
- Authorized evidence viewer.
- Available view-count history.
- Engagement history.
- Matching keywords.
- Matching hashtags.
- Monitoring topics.
- Original source links.
- Collection provenance.
- Content version history.
- Retention.
- Archival.
- Deletion workflows.

Use protected storage and authorized media access.

Use explicit allow-list API response projections.

Derived records must never be accessible to a broader audience than their source records.

Do not build hidden personal dossiers, cross-platform identity graphs or sensitive personal profiles.

## Revision 02, section 18 — Phase 07 — Advanced search

- **KAV-17-018** Phase 07 — Advanced search

Implement real Persian and English search using PostgreSQL.

Support:

- Full-text search.
- Persian normalization.
- English normalization.
- Exact phrases.
- Keyword filters.
- Hashtag filters.
- Date ranges.
- Platform filters.
- Source filters.
- Content type filters.
- Topic filters.
- Review status filters.
- Relevance sorting.
- Stable pagination.
- Highlighted results.
- Saved searches.
- Saved filters.
- Authorized result export.

Use appropriate PostgreSQL indexes.

Measure actual search performance.

Enforce tenant, team and object-level authorization before exposing results.

Prevent leakage through:

- Search snippets.
- Titles.
- Suggestions.
- Result counts.
- Aggregations.
- Exports.

Do not require OpenSearch or a containerized search engine for local development.

## Revision 02, section 19 — Phase 08 — AI analysis and relevance ranking

- **KAV-17-019** Phase 08 — AI analysis and relevance ranking

Implement optional AI-assisted analysis through provider-independent adapters.

Support:

- Configurable AI providers.
- Configurable models.
- Secure API key management.
- Organization-level AI enablement.
- AI budgets.
- Token limits.
- Cost tracking.
- Timeouts.
- Retries.
- AI job history.
- Prompt versioning.
- Model versioning.
- Structured output validation.
- Human review.
- Human correction.
- Deterministic fallback.

Analysis capabilities:

- Content classification.
- Topic detection.
- Content relevance scoring.
- Summarization.
- Duplicate detection.
- Near-duplicate detection.
- Content clustering.
- Topic trends.
- Match explanation.
- Source-level aggregation.

Ranking capabilities:

- Relevant content count.
- Keyword frequency.
- Hashtag frequency.
- Distinct matched topics.
- Content recency.
- Match confidence.
- Available engagement metrics.
- Configurable weights.
- Explainable ranking.

Clearly distinguish relevance from popularity.

Do not infer political beliefs, religion, health conditions, psychological characteristics or other sensitive personal attributes.

Do not create automated consequential decisions about individuals.

Treat collected content as untrusted input.

Protect AI workflows against prompt injection.

Minimize data sent to external AI providers.

Do not expose secrets or unrelated tenant information to AI providers.

## Revision 02, section 20 — Phase 09 — Review case management

- **KAV-17-020** Phase 09 — Review case management

Implement the complete internal review workspace.

Do not introduce sales CRM functionality.

Support:

- Manual review case creation.
- Case creation from relevant content.
- Case categories.
- Case priority.
- Reviewer assignment.
- Team assignment.
- Case status.
- Tasks.
- Due dates.
- Internal notes.
- Comments.
- Evidence attachments.
- Related content.
- Related sources.
- Case timeline.
- Review decisions.
- Decision reasons.
- Duplicate detection.
- Case closure.
- Case reopening.
- Case archival.

Implement:

- Review dashboard.
- List view.
- Functional Kanban board.
- Case detail workspace.
- Assignment interface.
- Task management.
- Timeline.
- Filters.
- Saved views.

All case transitions and attachments must enforce authorization.

Human review is required for consequential decisions.

## Revision 02, section 21 — Phase 10 — Reporting, dashboards and notifications

- **KAV-17-021** Phase 10 — Reporting, dashboards and notifications

Implement real reports and dashboards.

Required dashboards:

- Organization overview.
- Team overview.
- Personal reviewer dashboard.
- Monitoring source statistics.
- Collected content trends.
- Keyword frequency.
- Hashtag frequency.
- Source relevance rankings.
- Topic activity.
- Review case statistics.
- Monitoring health.
- Job failures.
- AI usage.
- Storage usage.

Reporting features:

- Date filters.
- Platform filters.
- Source filters.
- Topic filters.
- Ranking reports.
- Review activity reports.
- Scheduled reports.
- Report history.
- Excel export.
- PDF export.
- Protected report downloads.

Notification features:

- In-app notifications.
- Email notifications.
- Authorized Telegram notification integration.
- New relevant content alerts.
- Collection failure alerts.
- Connection expiration alerts.
- Case assignment notifications.
- Task deadline reminders.
- User notification preferences.
- Notification deduplication.
- Notification rate limits.

Reuse authoritative notification and reporting services.

Do not create independent notification subsystems in each domain.

Reports and exports must enforce the same or stricter access policies as their source data.

Protect spreadsheet exports against formula injection.

Ensure Persian RTL report rendering.

## Revision 02, section 22 — Phase 11 — Security and privacy closure

- **KAV-17-022** Phase 11 — Security and privacy closure

Security must be implemented throughout all phases.

Phase 11 is the final cross-system security closure.

Audit and remediate:

- Authentication.
- Session revocation.
- MFA.
- Tenant isolation.
- Team isolation.
- Object authorization.
- Role escalation.
- Credential encryption.
- Secret handling.
- Provider connection access.
- Source visibility.
- Media access.
- Search authorization.
- Report authorization.
- Export authorization.
- AI input and output access.
- Background job authorization.
- Audit metadata.
- Sensitive-data redaction.
- Retention.
- Deletion.
- Rate limiting.
- External HTTP security.
- SSRF prevention.
- Webhook verification.
- Import validation.
- File security.
- Storage security.
- Backup confidentiality.

Implement adversarial tests for:

- Cross-tenant IDOR.
- Cross-team access.
- Unauthorized organization switching.
- Unauthorized team switching.
- Privilege escalation.
- Disabled user session reuse.
- Expired sessions.
- Revoked sessions.
- Invitation replay.
- Password reset replay.
- Recovery code reuse.
- MFA bypass.
- CSRF.
- Unauthorized connection access.
- Unauthorized source access.
- Revoked connection collection.
- Unauthorized media downloads.
- Search leakage.
- Export leakage.
- AI derived-data leakage.
- Job execution after permission revocation.
- Duplicate event handling.
- File path traversal.
- Unsafe external URL access.

No critical or high-severity unresolved security findings may be ignored during release acceptance.

## Revision 02, section 23 — Phase 12 — Native runtime acceptance and release preparation

- **KAV-17-023** Phase 12 — Native runtime acceptance and release preparation

Perform complete application acceptance without Docker.

### Native infrastructure acceptance

Verify:

- PostgreSQL Native runtime.
- Prisma migrations.
- Redis-compatible runtime.
- BullMQ workers.
- Native storage.
- API startup.
- Frontend startup.
- Health checks.
- Readiness checks.
- Graceful shutdown.
- Application restart.
- Database persistence.
- Queue recovery.
- File persistence.
- Backup.
- Restore.
- Database and file consistency.

### Authenticated browser acceptance

Execute real workflows:

- Administrator signs in.
- Administrator creates an organization.
- Administrator creates a team.
- Administrator invites a reviewer.
- Reviewer activates the account.
- Reviewer verifies email.
- Reviewer enrolls MFA.
- Reviewer signs in.
- Reviewer switches authorized organization and team contexts.
- Administrator changes reviewer permissions.
- Reviewer is denied unauthorized actions.
- Administrator suspends reviewer.
- Existing reviewer sessions are invalidated.
- Authorized user manages a social connection.
- Authorized user registers a source.
- Authorized monitoring runs.
- Content is persisted.
- Keyword matching executes.
- Search returns authorized results.
- AI analysis executes where configured.
- Review cases are created and managed.
- Reports are generated.
- Notifications are delivered.
- Authorized media is retrieved.
- Unauthorized media access is denied.

Use Playwright with installed Edge or Chromium where appropriate.

Do not substitute static page smoke tests for complete authenticated workflows.

### Operational acceptance

Implement and verify:

- Native development documentation.
- Native startup scripts.
- Native shutdown scripts.
- Database backup.
- File backup.
- Restore procedures.
- Secret rotation documentation.
- Logging.
- Health monitoring.
- Recovery procedures.
- Deployment rollback documentation.

Production deployment may use a separately approved native server architecture or optional container deployment.

Do not deploy to Production without explicit authorization.

## Revision 02, section 24 — Testing policy

- **KAV-17-024** Testing policy

Use layered testing:

- Unit tests.
- Fast isolated integration tests.
- Native PostgreSQL integration tests.
- Redis and BullMQ integration tests.
- Provider adapter fixture tests.
- Authorized live provider tests.
- Authenticated browser E2E tests.
- Security regression tests.
- Performance tests.
- Backup and restore tests.

PGlite tests are useful but insufficient for complete PostgreSQL acceptance.

Mock provider tests are useful but insufficient for live provider acceptance.

Never classify skipped, blocked or unexecuted tests as PASS.

Test reports must include:

- Exact command.
- Environment.
- Exit code.
- Passed count.
- Failed count.
- Skipped count.
- Blocked dependencies.
- Test artifacts where applicable.

CI must support execution without Docker.

Use native service installation or authorized external test services where needed.

Do not silently disable failing tests.

## Revision 02, section 25 — Documentation and persistent requirements

- **KAV-17-025** Documentation and persistent requirements

Maintain:

- `AGENTS.md`
- `KAVOSH-MASTER-REQUIREMENTS.md`
- `docs/REQUIREMENTS-TRACEABILITY.md`
- `docs/IMPLEMENTATION-STATUS.md`
- `docs/ARCHITECTURE.md`
- `docs/PROVIDER-CAPABILITIES.md`
- `docs/ACCEPTANCE.md`

Create or update:

- `docs/NATIVE-WINDOWS-SETUP.md`
- `docs/DEVELOPMENT.md`
- `docs/SECURITY.md`
- `docs/OPERATIONS.md`
- `docs/BACKUP-RESTORE.md`
- `docs/TEST-EVIDENCE.md`
- `docs/REMEDIATION-BACKLOG.md`
- `docs/adr/`

The requirements document must remain the single authoritative product requirements source.

The traceability matrix must identify for every requirement:

- Requirement ID.
- Owning phase.
- Owning module.
- Implementation status.
- Verification status.
- Integration status.
- Source references.
- Test references.
- Runtime evidence.
- Remaining gaps.
- Dependencies.
- Blockers.

Do not remove unresolved requirements when moving between phases.

## Revision 02, section 26 — Implementation completion standard

- **KAV-17-026** Implementation completion standard

Every requirement must be evaluated through:

Data Model → Migration → Backend Logic → API → Authorization → Frontend → Integration → Audit/Events → Failure Handling → Tests → Runtime Acceptance.

The existence of a database model is not completion.

The existence of an API endpoint is not completion.

The existence of a frontend page is not completion.

A successful build is not proof of functional completion.

Evaluate separately:

- Implementation.
- Verification.
- Integration.

Use accurate statuses:

- PASS
- PARTIAL
- BLOCKED
- PENDING
- NOT APPLICABLE

Use NOT APPLICABLE only with documented justification.

Do not invent completion percentages.

## Revision 02, section 27 — Continuous execution strategy

- **KAV-17-027** Continuous execution strategy

Do not stop after documentation or scaffolding.

Do not stop after implementing a small number of endpoints.

Do not request routine approval for normal local implementation.

Continue through dependency-ordered batches.

Recommended execution order:

Batch 02:
- Native Windows environment.
- Phase 00 closure.
- Phase 01 identity closure.
- Permanent UI foundation.
- Phase 02 connection management.
- Phase 03 source registry.

Batch 03:
- Phase 04 collection engine.
- Native worker runtime.
- Scheduler.
- Job Center.
- Secure storage.

Batch 04:
- Phase 05 matching engine.
- Keywords.
- Hashtags.
- Rule management.
- Matching results.

Batch 05:
- Phase 06 archive and source profiles.
- Phase 07 advanced search.

Batch 06:
- Phase 08 AI analysis.
- Relevance ranking.
- Topic dashboards.

Batch 07:
- Phase 09 review case management.
- Tasks.
- Kanban.
- Evidence.

Batch 08:
- Phase 10 reporting.
- Dashboards.
- Notifications.
- Exports.

Batch 09:
- Phase 11 security closure.
- Cross-system integration.
- Cumulative remediation backlog.

Batch 10:
- Phase 12 native runtime acceptance.
- Performance.
- Backup and restore.
- Release preparation.

These batches do not replace the original 13 phases.

They are execution groupings intended to reduce unnecessary interruptions.

If one feature is blocked by missing credentials or an external dependency, continue all independent features.

Stop only when:

- Explicit authorization is required.
- A destructive operation requires approval.
- A genuine product decision cannot be resolved.
- External credentials are essential for the specific remaining operation.
- A system-level installation requires owner intervention.

Do not treat Docker unavailability as a reason to stop.

## Revision 02, section 28 — Git and checkpoint discipline

- **KAV-17-028** Git and checkpoint discipline

Before changes:

- Verify current Git HEAD.
- Inspect working tree.
- Inspect existing uncommitted changes.
- Preserve owner modifications.

During implementation:

- Create coherent local checkpoints.
- Commit verified changes.
- Keep migrations traceable.
- Avoid unrelated modifications.
- Never commit secrets.
- Never commit provider session files.
- Never commit private collected data.
- Never commit real production credentials.

Do not push to remote repositories without authorization.

Do not rewrite Git history.

Do not use destructive Git commands without approval.

## Revision 02, section 29 — Required checkpoint report

- **KAV-17-029** Required checkpoint report

At each meaningful implementation checkpoint, provide:

1. Starting Git HEAD.
2. Current Git HEAD.
3. Working tree status.
4. Implemented requirement IDs.
5. Remaining requirement IDs.
6. Changed files.
7. Database migrations.
8. Backend modules.
9. API endpoints.
10. Frontend pages.
11. Working user workflows.
12. Authorization controls.
13. Native Windows environment status.
14. PostgreSQL status.
15. Redis-compatible service status.
16. Worker status.
17. Storage status.
18. Exact test commands and results.
19. Provider integration status.
20. Security findings.
21. Remaining blockers.
22. Cumulative remediation backlog.
23. Implementation, Verification and Integration status per phase.
24. Next dependency-ordered implementation batch.

Clearly distinguish source implementation from actual runtime verification.

Never report unsupported or unverified functionality as complete.

## Revision 02, section 30 — Immediate execution instructions

- **KAV-17-030** Immediate execution instructions

Begin now.

First:

1. Read all existing requirements and repository instructions.
2. Verify the current repository checkpoint.
3. Record the mandatory Native Windows architecture decision.
4. Remove Docker dependencies from the required local development and test workflows.
5. Inspect the existing native Windows environment.
6. Configure or prepare native PostgreSQL integration.
7. Configure or prepare a verified Redis-compatible runtime.
8. Implement secure native filesystem storage.
9. Create native PowerShell setup and runtime scripts.
10. Complete Phase 00 and Phase 01 requirements.
11. Continue into the remaining phases according to dependency order.

Do not wait for Docker.

Do not repair Docker.

Do not require WSL.

Do not stop after preparing a plan.

Implement actual working code.

Continue developing the complete Kavosh platform until all independently executable approved requirements have been implemented, integrated and verified.

Keep all externally blocked requirements visible in the cumulative backlog.

The final platform must be standalone, secure, multi-tenant, Persian-first, responsive, fully functional and capable of native Windows development and testing without Docker.

Start implementation immediately.

## Revision 03 — Continuous implementation

- **KAV-18-001** Deliver larger, dependency-ordered batches that include persistence, backend, frontend, authorization and tests. Continue independent work across infrastructure or provider blockers. Record verified evidence and, if execution limits require a checkpoint, record the exact continuation state without implying background execution.

## Revision 04 — Continuation evidence

- **KAV-19-001** Maintain docs/NEXT-EXECUTION-STATE.md after meaningful checkpoints. Record the current Git reference, verified work, phase and requirement IDs, exact next modules and tests, outstanding migrations, native and provider blockers, and remaining security and frontend work. Future sessions must read it before editing.
