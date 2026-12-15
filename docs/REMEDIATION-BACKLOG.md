# Cumulative remediation backlog

The [requirements traceability matrix](REQUIREMENTS-TRACEABILITY.md) records all outstanding requirements by stable ID. The Native Windows prerequisite blockers are a configured native PostgreSQL service with dedicated databases and an authorized compatible Redis endpoint. Phase 00 also needs native stack and restart acceptance plus remaining storage access, quotas, retention, S3 and consistent backup integration. Phase 01 needs account lifecycle, roles and permission administration, MFA, and authenticated acceptance. Live provider integration remains blocked on authorized accounts. Every later phase remains in the master backlog.

Revision 04 adds durable identity tokens, MFA and the fixture-backed monitoring workflows. The live SMTP gate includes delivery retry durability. Public recovery responds uniformly before processing email. Deploy a durable outbox before production use. Configure the credential key before using MFA or the provider registry. The exact follow-up files and tests are listed in [next execution state](NEXT-EXECUTION-STATE.md).

Revision 05 added authorized channel push intake, observation matching, processing statuses and source history. Remaining Phase 04 work includes durable scheduled/manual collection, run and cursor handling, queue reconciliation, remote webhook deactivation and actual Redis recovery. Remaining access work includes identity lifecycle, role revocation beyond existing checks, source profiles and protected evidence. See [next work](NEXT-EXECUTION-STATE.md).


## Revision 06 collection follow-up

Complete organization-wide Job Center health and matching-job recovery controls, collection cursors and quotas, and native Redis and Telegram acceptance.

Revision 07 priority is remaining Phase 08 (KAV-10-001 through KAV-10-011), Phase 09 (KAV-11-001 through KAV-11-008), then Phase 10 (KAV-12-001 through KAV-12-009). Earlier outstanding requirements remain in the traceability matrix.

Revision 08 follows the [persistent execution queue](EXECUTION-QUEUE.md). Pending work includes provider configuration and transport, worker execution, usage and correction, case assignment and tasks, decisions, reports and delivery.

Revision 09 verifies deterministic queued execution and individual case assignment. Remaining core gaps include provider-worker dispatch and budget reservation, prompt binding, team and task assignments, decisions, notifications, dashboards, reports and protected exports.

Revision 10 verified local token, review and inbox foundations. Provider-run settlement, pricing, correction, team review, evidence, external delivery, full dashboards and exports remain under the existing execution queue.

Manual Claude inference now has a fixture-verified worker path. Live Redis and Claude, configurable prompts, automatic execution, pricing and uncertain-reservation administration are open. Summary correction is append-only; broader correction approval and classification remain open.

Revision 11 adds read-only team assignment, reason history, scoped case totals and currently authorized observation evidence. File evidence, comparative reports, exports, broader collaborative permissions and runtime acceptance are open.

Revision 12 adds protected PNG/JPEG evidence, owner task metadata editing and inbox navigation. Broader file derivatives and lifecycle, physical deletion after detachment, orphan reconciliation, delegated review, dashboards and report exports remain open.

Revision 13 leaves physical deletion, reconciliation jobs and complete collaborative review open. The next reporting slice is a saved workload definition with guarded requester execution, followed by artifact generation and grant redemption.

Saved workload configuration is available. The next reporting slice is a guarded durable run and protected file resource binding before XLSX/PDF export.
## Revision 14 additions to existing work

- FC-01/W09-D1 and W11. Add preservation hold creation and authorized release before leased deletion. Finish category policies, durable reconciliation/repair, shared file authorization and native lifecycle tests. Existing detached and expired bytes are preserved.
- FC-02/W10-B1 and W10-D1. Add durable queued runs, schedule execution, Persian PDF, remaining catalog entries and artifact purging. Verify end-to-end source revocation and retries for each report type.
- FC-03/W09-A1 through W09-D1. Finish granular collaboration grants, task and evidence activity, metadata and kanban controls. The case activity endpoint currently shows case-object audit entries to the owner.
## Revision 15 checkpoint

- FC-01/W09-D1: case evidence now supports multiple object holds, authorized release and read-only retention window projection. Remaining criteria include additional categories, durable reconciliation and repair, shared file authorization and physical deletion with guarded failure recovery.
- FC-02/W10-B1: expiry is enforced and surfaced in history. Durable execution, scheduled reports, PDF and retention-driven purging remain.
## Revision 16 checkpoint

- FC-01/W09-D1: durable reconciliation runs, authorized resolution of ambiguous absence, generalized references, quarantine, and native coordination acceptance remain. Automatic destructive cleanup stays disabled.
- FC-02/W10-B1: schedules, authorized recipients, completion notification, expanded catalog, retention-driven cleanup, and native BullMQ acceptance remain. Persian visual output is readable. Extraction of Persian logical word order varies by PDF reader.
- FC-03/W09-C1: persisted within-column card ordering, saved views, additional filters and complete collaborative permissions remain.
## Revision 17 checkpoint

- FC-01: Add quarantine, dry-run cleanup, repair workflows and cross-category lifecycle support to durable evidence scans.
- FC-02: Add delegated recipient authorization, recipient-specific artifacts, report notifications, cleanup and better Persian PDF extraction.
- FC-03 and FC-04: Complete action-level collaboration grants, saved Kanban views, deeper operational telemetry, and notification preferences and delivery.
## Revision 18 core priority gaps

- CORE-02: add credential refresh, authorized media and incremental collection for verified account sources. Validate approved Meta live configuration separately.
- CORE-01/03: expand Telegram source history and authorized media and preserve current grant fencing. MTProto and live acceptance remain.
- CORE-06/07/08: add automated AI policies, persistent ranking configuration, historical rankings, recommendations and saved searches.
## Revision 19 remaining core work

- Protected Telegram and Instagram media ingest, previews, lifecycle, quotas and retention.
- Instagram credential refresh, cross-run high-water marks and deeper provider health.
- Source-level automatic analysis policy, external provider opt-in and approval, prompt versions, ranking history and recommendations.
- Saved views, media and topic facets, export authorization, and complete operational acceptance.

## Revision 20 remaining core work

- Add Telegram profile image snapshots, protected media lifecycle reconciliation and authorized MTProto capabilities.
- Add Instagram token rotation, invalid-cursor recovery, follow-up dispatch and protected media.
- Complete automatic AI prompt administration, policy scope, budgets and controlled failure and live acceptance coverage.
- Persist ranking policy versions and historical explanations. Implement authorized recommendations and shared rules. Continue the existing FC packages.
- GitHub write synchronization awaits approval for publishing the unpublished history to the authorized repository.

Scheduled page continuation, owner-triggered refresh, Telegram current and historical profile images, organization ranking policy versions and related-source suggestions have narrowed those gaps. Continue scheduled refresh, expiration and failure notifications, invalid cursor recovery, retention for observation and profile files, topic-level policies, ranking evaluations, suggestion types and explicit feedback. Preserve the existing scope of storage lifecycle and collaborative review obligations.

The later batches implement scheduled refresh with sanitised retry state, owner-triggered recovery of stalled traversal, actor-private ranking evaluations, recommendation acceptance/dismissal, archive media filters and content-version history. Continue Instagram protected media, provider-specific automatic cursor recovery, expiration and failure notices, ranking comparison and trends, retention and quarantine, broader recommendation types and authorized exports.

Protected Instagram JPEG, in-app owner expiration notices and side-by-side evaluation comparison now have implementations. Instagram media breadth, live CDN eligibility, report recipients and notifications, topic and shared matching controls, ranking trends, protected media lifecycle and release gates remain open.

Bounded Instagram MP4 and carousel attachments and owner-only report completion notices narrow the provider and reporting gaps. Continue account profile images, other supported media, live CDN verification, report recipient delegation, notification preferences and broader event types, protected media retention, and shared rules.

Professional-account metadata and eligible profile JPEG are implemented for the currently authorized account. Broader profile metrics, operational media readiness, delegated reports and the remaining cross-cutting acceptance gates stay open.

Revision 20 migration 055 covers accepted scheduled workload delegates with current authorization at execution, publication and file access. Retain FC-02 follow-up for ad hoc delegation, broader catalogs, artifact lifecycle, authorized delivery and native acceptance.

The 056–058 batch adds notification preferences, source-bound organization rules, and auditable manual provider-file quarantine. Retain all follow-up work for external notification delivery, team rules and topics, historical processing, automated detection, generalized retention and physical lifecycle, and native/live verification.

The bounded historical matching path covers active shared rules and UTC date ranges. Keep persistent execution history, asynchronous workloads and personal/topic scope expansion open.

- CORE-05 historical replay beyond the 2,000-observation bound still requires private durable segments, a tenant-wide reservation and bounded atomic publication. CORE-07 still needs topic-specific policy, saved evaluations and comparisons. Topic analytics still needs arbitrary windows, shared source/network filters and frequency comparisons.

- CORE-07 remaining after topic history: coexisting relevance and popularity measures, keyword/hashtag rankings, match quality and engagement/view factor semantics, broader evidence filters. CORE-05 remaining after segmented replay: dedicated Job Center view, configurable per-operation and aggregate selected-volume budgets, and native concurrent dispatcher/lease acceptance. UI audit must extend to authenticated screens beyond the sampled states.

- Parallel closure checkpoint. CORE-07 now has scoped archive links and actor-private durable term recommendations. Remaining work includes transactionally applying accepted suggestions to rule versions, supporting more suggestion kinds, matching-quality factors, and whole-term archive scopes. CORE-05 has recent-job operations across six domains. Remaining work includes cursor pagination, server-side owner/date/status filtering, selected-volume budgets and native concurrency acceptance. KUI-09, KUI-12, KUI-15 and KUI-17 remain partial.
