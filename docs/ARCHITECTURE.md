# Architecture and roadmap

## ADR 001 — Application and storage

Adopt a TypeScript modular monolith with a NestJS REST API and a separate BullMQ worker runtime. Use Next.js for Persian-first management and reviewer workspaces. PostgreSQL with Prisma owns durable application state. Redis handles queue delivery. Native filesystem storage serves local development. S3-compatible storage serves external deployments. Use PostgreSQL full-text and trigram indexes for authorized search. Use HTTPS ingress for deployment. See [ADR 004](adr/004-native-windows.md) for the supported native Windows environment.

## ADR 002 — Ownership and authorization

Identity owns principals, memberships, roles and sessions. Connections own credentials and capability observations. Sources own source access policies and bindings. Collection owns runs, checkpoints and observations. Matching owns versioned rules and matches. Review owns case transitions. Shared infrastructure owns outbox dispatch, audit, file access and delivery. Mutations enter through the owning module.

Actor context includes principal, session, organization, applicable team memberships, effective permissions and correlation ID. Derive permissions server-side. Scope database queries by tenant and object visibility before selecting rows or computing aggregates. Require a separate content grant for operators with platform permissions. Re-resolve access for background jobs and downloads.

| Actor | Intended scope |
|---|---|
| Platform administrator | Platform operations with separate content authorization |
| Organization administrator | Organization configuration and authorized records |
| Team manager | Assigned teams and explicitly authorized records |
| Reviewer | Work and records authorized through ownership, visibility or grants |
| Read-only viewer | Read-only access within applicable visibility and grants |

## ADR 003 — Asynchronous work

Commit mutations and outbox records in one transaction. Workers treat deliveries as repeatable and check current resource access before side effects. Durable idempotency keys and checkpoint transactions protect retries. Keep job state, audit metadata and correlation IDs queryable. Store UTC timestamps and localize at the web boundary.

## Threats and retention

Tenant leakage, session theft, malicious files, stale authorization, credential exposure, webhook replay, untrusted provider content and outbound requests cross trust boundaries. Use tenant and object predicates, short-lived access, CSRF defenses, redacted audit metadata, quarantine, signed webhook verification and restricted outbound networking. Include generated files, caches, indexes and AI derivatives in revocation and deletion workflows.

Retention is organization-scoped and must cover database, object storage, search and AI derivatives. Exact durations and jurisdictional prerequisites are pending. Live collection requires legal and platform review.

## Phase order

| Phase | Delivery |
|---|---|
| 00 | Baseline, architecture, toolchain and reproducible setup |
| 01 | Identity, tenancy and portals |
| 02 | Social connections |
| 03 | Source registry |
| 04 | Collection and evidence |
| 05 | Matching |
| 06 | Archive and profiles |
| 07 | Search |
| 08 | AI and ranking |
| 09 | Review cases |
| 10 | Reports and notifications |
| 11 | Security and privacy closure |
| 12 | Deployment and acceptance |

## Initial permission design

| Operation | Scope predicate | Additional check |
|---|---|---|
| Manage organization settings | Membership in the selected organization | Organization permission |
| Manage team settings | Team belongs to selected organization | Applicable organization or team permission |
| Read an organization-visible object | Object belongs to selected organization | Current membership and object read permission |
| Read a team-visible object | Object belongs to selected organization and assigned team | Current team membership or explicit object grant |
| Read a personal object | Object belongs to selected organization | Ownership or explicit object grant |
| List or revoke sessions | Session belongs to authenticated user | Active session and exact origin on mutations |
| Authorize a queued operation | Record still belongs to original tenant and accessible scope | Current actor, permission, and provider access |
| Run platform operations | Platform operation scope | Explicit platform entitlement and separate content grants |

For the first local development iteration, services bind to loopback and infrastructure uses local credentials. A production-like ingress and release qualification are tracked in Phase 12. Password checks use scrypt, opaque session tokens are stored as SHA-256 digests, and session operations require verified, enabled users. Phase 01 still needs MFA, recovery, provisioning, email workflows and cross-tenant acceptance before use.

## Revision 05 monitoring integration

The Telegram webhook (only channel text posts and edits) validates the provider header and checks the bot's current access before writing new observations. Credential rotation and disconnect invalidate local webhook authentication. The owner has to opt in to provider webhook configuration. A public HTTPS ingress and authorized credentials are still required for live acceptance. [Telegram Bot API webhook contract](https://core.telegram.org/bots/api#setwebhook)

Observation and matching outbox entries commit together. The existing BullMQ worker republishes pending outbox IDs, deduplicates jobs with that stable ID, and completes an event only after the authorized matching transaction completes. The database is the durable reference across process restarts. The current capability is push intake and automatic matching. Scheduler, pull collection jobs, cursor recording and native Redis recovery acceptance are outstanding.


## Telegram metadata collection

CollectionSchedule stores the next due slot for each source. CollectionRun is the durable dispatch record. The scheduler coalesces missed slots, the dispatcher republishes eligible work, and the worker obtains a bounded lease before contacting Telegram. Lease tokens fence completion writes. The worker revalidates source, connection and actor eligibility before obtaining metadata and before persisting it. Existing webhook ingestion handles new channel posts.


## Archive pagination

Clients opt into paged archive results with `paged=true`. The cursor binds the next boundary to the actor, organization and normalized query. The database reapplies source and connection access for each page and sorts by rank, observation time and observation ID. Existing archive consumers can keep the original first-page array response.

Phase 08 relevance counts distinct content IDs and personal rule matches with a bounded recency contribution. Current source and connection visibility are required for every ranking request.

Revision 08 saves deterministic results transactionally with a unique observation, actor and algorithm key. Snapshot reads re-apply observation access. Private review cases with an observation reference inherit the same source and connection grant. Reviewed state changes require the last observed version and write the audit event in the same transaction. Case counts apply the same SQL scope as listing.

Migration 015 persists one Claude configuration per organization. Provider settings use the existing credential envelope bound to the tenant and provider. Password confirmation, current organization permission, a live session and an audit record protect changes. Catalogue discovery uses a fixed Anthropic HTTPS host and rejects redirects.

Deterministic analysis runs use the existing kavosh job queue and database-backed leased dispatch. Job generations and lease tokens fence duplicate or stale work. Scope is checked on submission, execution, writeback and read. Assigned case visibility adds an assignment predicate in addition to the current source and connection ACL, while the owner retains mutation authority.

AI token accounting serializes reservation and start on the tenant policy row. Unstarted expired holds cease counting. Started or uncertain holds remain charged against the reservation period until reconciled. The current ledger tracks tokens, with monetary cost projected as unavailable.

Review assignment and decision events write minimal in-app notification references in the domain transaction. Inbox reads, counts and mutations apply the same live case ACL before projecting rows.

Claude mode uses the existing leased analysis queue. A durable reservation keyed by analysis run fences external dispatch; started or uncertain work cannot be sent again on lease recovery. Successful usage settles before authorized result publication. Human summary corrections are appended to a separate table.

Team case access adds an explicit current membership branch beside owner and individual assignment, with the original source and connection predicate applied to every branch. Only owner actions manage team grants and evidence. Observation evidence links are independently filtered on every read.

Protected evidence stores opaque native keys and separate case and observation references. Every metadata projection and grant redemption composes the existing case scope and provenance source/connection ACL. Files are staged and verified by the storage adapter. Grants carry a digest, actor, file, operation, used marker and minute expiry. Failed database writes are compensated only when absence is confirmed.

Detachment is a version-independent guarded file lifecycle transition. It leaves the object and audit history available for future retention processing, and denies prior grants through the current file scope.

Storage reconciliation inspects an existing root without creating directories. It scans at most 250 tenant-directory entries and checks at most 20 authorized file records per page. Untracked objects are candidates because a write may be in flight. File-level findings apply the review source/connection predicate and omit names, keys and content.

Workload reports use a creation-time cohort from now minus the selected 7, 30 or 90 days through now. Open and completed counts reflect current completion state for that cohort. Overdue is the open subset with a due date before the current UTC day. Task visibility is checked before all three counts.
## Revision 14 storage and workload exports

Detached-evidence retention policies are append-only per organization and take effect at publication. Future lifecycle evaluation must use the policy active at detachment. An object detached before any policy has no automatic cleanup eligibility. The current policy interface publishes and displays history. Physical lifecycle transitions and holds remain open.

Manual workload exports run synchronously through the current scoped task query. Migration 028 stores the small XLSX and its SHA-256 digest in PostgreSQL. History shows up to 30 unexpired exports to their current organization member and owner. Downloads have a 24-hour availability window and use a 60-second grant sent in a request header. Grant issuance and redemption rerun the original cutoff and compare authorized task/source provenance and aggregate values. An atomic digest claim prevents replay. The availability window does not purge the bytes.
### Revision 15 holds and expiration

Evidence preservation is scoped through the protected file's current case and observation access plus workspace management permission. Creation and release serialize on the same protected file row and append separate records. The historical retention window in inspection is read-only. An elapsed minimum is a diagnostic state. A future deletion lease must recheck references, object version, grace and every active hold within the shared lock.

Workload history includes expired metadata for an authenticated current owning member. Expiration denies new grants and redemption, including already-issued grants. Artifact bytes remain stored pending a retention and purge workflow.
### Revision 16 physical evidence deletion and report execution

Protected evidence has unique storage keys and one authoritative case evidence attachment per physical object. Detached objects can be manually submitted with reauthentication. The service uses a Postgres row lock shared with detachment and preservation holds, a durable operation lease and historical retention plus a one-day grace. An ambiguous missing object after interruption stays reconciliation-required. Confirmed metadata is retained. Automatic destructive cleanup is disabled. Wider resource associations need their own authoritative reference checks before reusing this lifecycle.

The existing BullMQ queue dispatches report execution rows. An organization-and-requester request key deduplicates submissions. The configuration is immutable, expired leases can be reclaimed, and the final transaction attaches at most one protected artifact. PDF uses Playwright Core on Windows Edge with local Vazirmatn and no external content requests during rendering. XLSX and PDF use the same tenant, ownership, provenance, expiration, checksum and grant redemption rules. On Windows, the PDF worker requires an installed Microsoft Edge runtime.
### Revision 17 scans, recurrence and dashboards

Protected evidence scans save a per-run checkpoint and generation. The shared worker reads bounded pages and fences stale generations. Findings remain scoped to the requester and current object grants. Reauthenticated acknowledgement records a reason without changing the physical deletion result.

Workload schedules store local time and IANA timezone. The worker claims a due slot with compare-and-swap before atomically inserting an immutable execution. A late poll coalesces missed slots. Nonexistent local times are skipped, and the earlier occurrence of a repeated local time is used. Schedules pause when their owner can no longer execute them.

Workspace dashboards use case, source and connection predicates before aggregating. Platform operations requires a platform administrator and serves service health without tenant content. Unavailable instrumentation is represented as null.
### Revision 18 monitoring and provider boundaries

Instagram Business Login uses the existing session and connection authorities. A hashed, expiring state is bound to the initiating session and organization. The callback consumes it before external calls, verifies the minimal professional-account grant, then encrypts the credential and persists expiry alongside the connection. Source verification resolves only the identity associated with that token. Instagram worker collection remains unimplemented.

Telegram metadata retains exact provider-reported member counts, with unavailable represented as null. The worker checks that authorization and source identity have not changed during the provider call. Archive filtering and request-time ranking tuning continue to use current source and connection grants.
### Revision 19 ingestion and source profiles

An eligible Instagram run retrieves one bounded page from the fixed Graph host. A transaction checks actor, lease, credential, source identity and expected cursor before writing observations and the matching outbox through the shared writer. Duplicate observations use an identifier derived from the observed content and metric. Only metadata and caption data are persisted by this path.

The matching transaction can queue opt-in deterministic analysis with the configured policy version. The worker rechecks current actor, source and policy authorization before analysis and writeback. Saved searches persist filters per actor and use the normal archive authorization when applied. Source profile projections select a limited set of metadata and case fields under current source and case access.

## Revision 20 observation media and collection state

Eligible Telegram deliveries write media references alongside the authoritative observation. The existing worker dispatches leased jobs with bounded attempts. The worker verifies source ownership and provider access, revalidates the active credential after transfer, and uses protected storage with a generated key and checksum. Observation attachments use the same short-lived, actor-bound grants as case evidence. Instagram commits a pending watermark with each cursor and promotes it at the end of traversal. Selected-source automatic Claude shares the existing runs, lease and budget ledger. The source profile projects adapter states through current source and connection grants.

Telegram profile media reuses the same queue and grant routes with explicit source provenance. Database constraints distinguish source images from observation and case files. Instagram refresh uses a time-limited claim on the current encrypted credential and rechecks the owner and session before rotation. Ranking policies are append-only organization versions that supply defaults to the actor's current calculations. Related-source recommendations derive only from recent matches on the actor's active rules with current authorization on both sources and their evidence.

Scheduled credential maintenance uses the same rotation fence and provisions at most two eligible connections per worker minute. Persisted ranking evaluations carry the policy version, parameters, evaluation window, factor contributions and positions. The evaluation is withheld if any included source becomes inaccessible so that gaps cannot expose hidden ranks or totals. Recommendation decisions are keyed by actor and authorized source pair. Current archive grants cover media-type filtering and historical version projections.

Workload completion emits an owner notice in the same transaction that publishes the artifact. The inbox reuses the artifact scope check for reads, counts, pagination and mutations. Instagram carousel enumeration and child fetches share the existing media queue. Child records keep parent provenance and ordering and use the same protected file grants as standalone posts.

Workload schedule delegation requires the recipient to accept the current schedule version. A due slot creates one immutable execution per accepted grant and selects report rows using that recipient's current workload access. State or schedule changes invalidate future jobs, notices and redemption through the shared artifact authorization checks.

Notification preferences append audited per-member revisions and default to enabled for all existing supported notice kinds. Publishers apply settings inside their domain transaction. Organization matching rules bind their version history to one tenant source, and readers also need independent current source and connection access. The existing matcher and outbox process new observations. Manual provider-file quarantine keeps bytes and holds in place, fences read and grant operations, and voids previously issued grants.

Organization topics store names independently of source content. Only workspace managers can create topics or bind them to new organization rules. The composite foreign key requires the same tenant, and the binding stays stable across rule versions. Archive topic membership requires an active organization rule bound to the exact authorized observation source.

Historical matching runs in a serializable transaction. It selects the editable active rule and independently rechecks source and connected credential eligibility before reading observations. Requests use the current rule version, an inclusive UTC date interval of up to 31 days and at most 100 observations. The existing match key deduplicates replay. This path does not enqueue collection or AI.

Topic ranking reuses the source relevance engine and private evaluation store. A topic evaluation stores a bounded selection and a digest over exact observation, rule and version tuples. Each historical read rechecks the topic, source, connection and rule on the selected inputs in the same database snapshot. Any lost input withholds the evaluation including rank positions and comparison data.

A historical replay job remains the only queue and lease identity. New admissions freeze the selection in tenant-keyed 100-observation segments. Quota decisions serialize on a tenant admission row, and expired running leases free concurrent capacity while still counting as active until recovered or terminal. The worker rechecks authority and the entire selection before atomically publishing final matches, history and audit. Legacy jobs retain their existing progress and frozen input format.

The Job Center reads domain records under a repeatable-read snapshot and merges the latest authorized rows into one projection. It uses the owning domain's mutation endpoints for operational actions. The archive accepts analytical entry filters and composes them with the current observation, topic and rule scopes before pagination. A browser link carries scoped filters only. The destination independently authorizes access.

Saved term recommendations fingerprint the algorithm version, term and complete supporting observation set. They remain private to the generating actor. Feedback uses a revision guard and appends an event and audit record in the same transaction. Reads recheck the complete evidence set under current access before returning term, counts or history.
