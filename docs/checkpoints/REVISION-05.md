# Next execution state

Current Git reference is the checked-out `HEAD`. Resolve its exact hash with `git rev-parse HEAD`. Revision 04 started from clean checkpoint `e2a65fb`. The first integrated checkpoint is `b9ea754`. The subsequent matching and search checkpoint is the current Git reference.

## Last integrated work

- Phase 01, KAV-03-007, KAV-03-008, KAV-17-010. Invitation creation, list, resend, revoke and acceptance, verified account activation, email actions, password resets and MFA with QR provisioning, recovery codes and a session gate.
- Phases 02–03, KAV-04-003, KAV-04-005, KAV-05-001, KAV-05-002, KAV-17-013 and KAV-17-014. Telegram registry, encrypted credentials, scoped source registry, reauthorization and confirmed-bot access probe.
- Phases 04–06, KAV-06-005 through KAV-06-008, KAV-07-002, KAV-07-003 and KAV-08-003. Added idempotent internal observation writer, bounded Persian/English rule preview and recent authorized observation archive. Scheduled collection and incremental matching remain open.

- Phases 05 and 07, KAV-07-001, KAV-07-005 and KAV-09-001 through KAV-09-003. Added personal saved rules, activation and immutable definitions, optimistic edit versioning, and normalized PostgreSQL text search on authorized observations.

## Next dependency-ready work

1. In `apps/api/src/identity` and the management UI, finish organization/team lifecycle, explicit membership management and final-administrator protection. Add independently identifiable permission-revocation and team-switch tests. Protect remaining sensitive administrative actions through reusable reauthentication.
2. In `apps/api/src/monitoring/providers.ts` and the registry, implement Meta OAuth with short-lived single-use state, verified scopes and token lifecycle. Add fixture transport tests and keep live credentials out of Git. Complete provider capability evidence.
3. Build the production BullMQ dispatcher and worker entry points with lease, retry and durable outbox. Call `ObservationWriter` only after a fresh authorized provider check and scope revalidation. Add scheduler and Job Center UI.
4. Add topics, team and organization rule visibility, incremental executions and derived matches. Reuse `matching/saved-rules.ts` for rule versions and `matching/rules.ts` for deterministic evaluation.
5. Expand `content-archive.ts` into source profiles and history with pagination and access-revocation tests. Expand the existing full-text search into stable pagination, filters, saved searches and safely rendered excerpts.

## Migrations and tests

Migrations 002–007 cover account actions, MFA, monitoring, observations, saved rule versions and a GIN search index. Apply all six to dedicated native development and test databases when provisioned. The isolated test harness applies the full ordered migration directory. Run `npm run test:isolated`, `npm run test:e2e:isolated`, `npm run test:unit`, `npm run lint`, `npm run typecheck`, `npm run format:check` and `npm run build` on changes.

Native PostgreSQL, authorized Redis, live SMTP and live Telegram/Instagram remain unverified. There was no additional host discovery for unchanged blockers. See the [setup guide](NATIVE-WINDOWS-SETUP.md) and [remediation backlog](REMEDIATION-BACKLOG.md).

Remaining security work includes protected storage endpoints, outbox durability for account email, key rotation, complete role/team/user administration, event retention, collection-worker permission checks and cross-system reviews. The frontend still needs full English parity, portal shell and domain detail pages, persistent rule management, advanced filters and full responsive acceptance.

### Revision 05 handoff

Starting HEAD was `fcf7fb8`. All 189 existing requirement IDs were preserved. Migrations 008–010 add the observation outbox, version-bound match results, Telegram webhook authentication and standalone source visibility. Dedicated native databases still need those migrations.

- `apps/api/src/monitoring/telegram-delivery.ts` registers Telegram Bot API delivery for owned connections via `POST /api/v1/organizations/:organizationId/connections/:connectionId/delivery` and accepts channel text through `POST /api/v1/webhooks/telegram/:connectionId`. The app checks source scope and the bot's current access before persisting new text.
- `observation-writer.ts` writes the observation and matching event atomically. `apps/worker/src/main.ts` dispatches and processes matching events through the existing BullMQ queue. `apps/api/src/matching/pipeline.ts` computes personal rule matches and serves `GET /api/v1/organizations/:organizationId/matches`.
- `apps/api/src/monitoring/jobs.ts` serves the owner-scoped durable processing statuses at `GET /api/v1/organizations/:organizationId/monitoring-jobs`. Portal components display results, match evidence and statuses. Archive and search require both source and connection visibility.

Next work is to implement the durable collection request and scheduler, run/lease/checkpoint and cursor handling, provider-specific collection contracts, queue reconciliation and the full Job Center. Start in `apps/api/src/monitoring` and `apps/worker/src/main.ts`, reuse stable IDs and never reintroduce a duplicate production queue. Then finish Meta OAuth, membership lifecycle and final-administrator protections, and expand matching to team and organization scopes and safe historical reprocessing.

Essential checks are `npm run test:isolated`, `npm run test:e2e:isolated`, `npm run test:unit` and `npm run build`. Native PostgreSQL, actual Redis/BullMQ or recovery, live Telegram, Instagram, SMTP and AI configuration remain separate acceptance gates. Protect Telegram enrollment against external/local configuration drift and add webhook deactivation and reconciliation. The automated test file `tests/integration/monitoring-registry.test.mjs` uses controlled provider fixtures. It does not establish a live provider or broker result.

Source details are at `GET /api/v1/organizations/:organizationId/sources/:id` and `/sources/[organizationId]/[sourceId]`. The detail page combines independently authorized source and connection visibility with an allow-listed recent observation history. Metadata snapshots, evidence, pagination, sorting and lifetime collection status are still pending.

The follow-up checkpoint adds `PATCH /api/v1/organizations/:organizationId/sources/:id/visibility` and the corresponding source-detail form. Source owners can change personal, team and organization scope while retaining the separate connection authorization gate. Changing scope writes an audit event in the same transaction. Read-time filters remove historical search results, details and personal rule matches from someone who loses source visibility even when the shared connection remains visible.
