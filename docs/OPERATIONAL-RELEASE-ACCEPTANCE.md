# Operational release acceptance

Release A status is **NOT READY**. The previously verified 130-case isolated regression is baseline evidence. This checkpoint tracks readiness by workflow and evidence class.

| Journey | Existing controlled evidence | Required operational evidence |
|---|---|---|
| Install, migrate, start API/Web/Worker, restart | Native scripts and isolated migration/build | Live dedicated PostgreSQL and Redis, supervised process readiness and post-restart persistence |
| Initial administrator, sign-in, organization, team, reviewer | Identity, role, invitation and recovery fixtures and Edge | Fresh native database bootstrap and live SMTP delivery |
| Telegram connection, Instagram OAuth, source, schedule, collection | Provider fixtures, configured OAuth and collection tests | Authorize each provider and receive actual content on the native worker |
| Observation, exact matching, topics, archive, media and source details | Edge and controlled protected-media fixtures | Complete same-runtime journey with independently revoked source and connection access |
| Trends, ranking, recommendations and analysis | Authenticated Edge and integration, deterministic analysis and fixture provider | Persist and reopen in the restarted native application |
| Review case, task, evidence, decision and closure | Controlled API and Edge workflows | Complete one reviewer journey with current assignment and evidence grants |
| Report, notification and Job Center | Edge reports and job projection, recipient and unread-count verification | Native scheduled delivery, protected export and visible worker history |
| Backup and isolated restore | Controlled command and integrity verification when recorded | Native pg_dump/pg_restore and protected storage round trip to a fresh destination |

Record database and queue readiness, process state, command exit codes, provider scope and post-restore checks in TEST-EVIDENCE.md. Use a disposable restore database and storage root. Release B and C acceptance remain independent of packaging these instructions.

## Release A capabilities

| Capability | Remaining acceptance or implementation |
|---|---|
| Native installation and startup | Run clean installation and supervised restart with actual services |
| Database initialization and migrations | Validate dedicated application and test databases with real PostgreSQL |
| Initial administrator | Verify the interactive first-run command on a clean native database |
| Authentication and account management | Check native restart persistence and real mail delivery |
| Organizations and teams | Verify creation, role assignment and revocation in the same native journey |
| Telegram connection | Qualify the authorized bot and supported delivery mode |
| Instagram connection | Qualify official OAuth and the authorized professional account |
| Monitoring sources | Register and verify both provider source types in the application |
| Manual collection | Run and inspect provider-supported collection from the source page |
| Scheduled collection | Verify a real worker run and the next scheduled occurrence |
| Collection history and operations | Check live progress and recovery from a controlled worker restart |
| Source metadata | Confirm provider-authorized profile metadata and its provenance |
| Content collection | Confirm persisted authorized observations and checkpoint behavior |
| Protected media | Verify native persistence, scoped download and grant revocation |
| Keyword, hashtag and phrase matching | Inspect persisted matches from actual authorized collection |
| Topic management | Verify real source and rule links in the operational journey |
| Searchable archive | Verify native search and current visibility after revocation |
| Source profiles | Inspect actual authorized metadata, timeline and metrics |
| Trends | Check authorized period evidence after restart |
| Rankings | Compare authorized source, keyword and hashtag rankings with evidence |
| Recommendations | Confirm stored term feedback and explicit adoption; source proposals remain open |
| Deterministic analysis | Generate and reopen a result after native restart |
| Optional external AI | Verify approved provider, budget and minimized input when configured |
| Review cases and tasks | Complete an evidence-scoped case, assignment, decision and closure |
| Unified Job Center | Verify worker history and permissions; authorized owner filtering remains open |
| Reports and protected exports | Generate a native XLSX and PDF, verify access, expiration and delivery |
| Essential notifications | Confirm required native events and authorized relay delivery |
| Authenticated shell | Verify navigation and forbidden states with operating roles |
| Persian RTL and English LTR | Walk Release A workflows in both languages on mobile and desktop |
| Backup and restore | Exercise pg_dump, filesystem integrity, isolated pg_restore and restored application checks |
