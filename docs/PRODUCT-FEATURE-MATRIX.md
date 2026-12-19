# Product feature status

Release status is NOT READY. Controlled tests on Windows and PGlite do not satisfy native PostgreSQL, Redis/BullMQ or authorized live-provider acceptance. The requirement matrix retains all 189 original IDs and their individual disposition.

| Capability | Backend and authorization | Frontend | Integration and verification | Remaining / evidence |
|---|---|---|---|---|
| Foundation and native development | Native tooling and project baselines | Application entry | Controlled boot/build checks | Native dependency runtime; KAV-00–02 |
| Identity and organization | Sessions, MFA, audit, member and team scopes | Bilingual organization and account workflows | Controlled authorization and browser checks | Remaining identity and runtime cases; KAV-03, KAV-17 |
| Social connections | Official Telegram and Instagram adapter slices, rotation and current ACL | Connection and health controls | Controlled transports | Live provider qualification and remaining provider scope; KAV-04 |
| Sources and schedules | Scoped sources, metadata and incremental collection | Source profiles, schedules, cursor recovery | Controlled provider and queue integration | Native dispatch and provider coverage; KAV-05, KAV-06 |
| Protected media and retention | Protected grants, media provenance, quarantine and lifecycle slices | Protected preview, storage administration | Controlled access and revocation tests | Broader retention, providers and native reconciliation; KAV-06, KAV-08, KAV-13 |
| Topics and matching | Scoped topics, compatible rule associations, immutable versions, 5,000-observation segmented replay and configurable volume reservations | Bilingual management, history, quota and daily usage controls | Controlled ACL, concurrency and version regressions | Wider analytical scopes and native replay acceptance; KAV-07 |
| Topic statistics and intelligence | Source/connection-filtered counts and bounded normalized frequencies | Statistics, frequency, comparative UTC trend tables and paged evidence | Controlled frequency and revocation fixtures | Exact phrase frequencies, filtered comparisons, topic AI and recommendations; KAV-07, KAV-10 |
| Archive and search | Current ACL, content history and saved filters | Bilingual archive and source history | Controlled cursor and archive projection tests | Wider topic facets, exports and runtime; KAV-08, KAV-09 |
| AI and ranking | Budgeted Claude adapter, deterministic results, authorized activity, recommendation acceptance and ranking history | Bilingual analysis activity, topic policy versions, rankings, separate popularity metrics, private evaluations and archive links | Controlled provider and authorization tests, Edge acceptance of term adoption | Live AI, topic summaries, broader recommendations and additional relevance factors; KAV-10 |
| Collaborative review | Case and task ACL, assignment, protected evidence | Persian-first review board | Controlled integration and Edge | Remaining review and native acceptance; KAV-11 |
| Dashboard, reports and notifications | Authorized counts, scheduled recipient-specific exports and in-app notices | Dashboards, reports, notification preferences and current-organization unread shortcut | Controlled export and browser workflows, isolated count ownership transfer | More catalogs, external delivery and reporting drill-downs; KAV-12 |
| Operations and release | Security, storage recovery, release controls | Operations and storage workflows | Controlled application verification | Native services, live availability and release gates; KAV-13 and cross-cutting |

See [requirement traceability](REQUIREMENTS-TRACEABILITY.md), [test evidence](TEST-EVIDENCE.md) and [the execution queue](EXECUTION-QUEUE.md) for precise obligations, tests and remaining work.

Topic frequency supports rolling or explicit observation windows, publication date bounds, network/source/rule filters, exact expression filters and paginated evidence. The archive can open a specific authorized observation or the ranked term scope. Source term suggestions can be saved as private, evidence-bound snapshots, reviewed and explicitly applied as required conditions in eligible personal rules. The Job Center filters and paginates six job families using current access. Broader recommendation families, additional job ownership and attempt details, and native acceptance remain open.

## Release A operational path

| Capability | API, authorization and persistence | Interface | Verified evidence | Native or live blocker |
|---|---|---|---|---|
| Startup and initial administrator | Readiness gating and atomic one-time account plus audit record | Native PowerShell and bilingual quickstart | Controlled process and bootstrap checks | Dedicated actual PostgreSQL and Redis are unavailable |
| Monitoring and media | Existing independently scoped sources, connections, collection jobs, observations and protected grants | Connection, source, timeline and archive views | Controlled transport and authenticated browser | Authorized live Telegram and Instagram environment |
| Review and reporting | Scoped cases, tasks, decisions, exports and notifications | Review board, reports and Job Center | Controlled integration and Edge | SMTP delivery and native worker execution |
| Backup and recovery | Local quiesced bundle stores database and protected files, with integrity checks | Native backup and restore commands | Controlled file integrity and restore-target safeguards | Actual pg_dump, pg_restore and isolated restore infrastructure |

Release B retains advanced collaboration, provider breadth, organization administration and UI closure. Release C retains final production verification. See [the release roadmap](RELEASE-ROADMAP.md) and [operational acceptance](OPERATIONAL-RELEASE-ACCEPTANCE.md).

### Post-RC.4 • 2026-12-19 • migration 076

KAV-06-001 now passes implementation and verification for explicit provider adapters and capabilities. The controlled Telegram Bot and authorized-account Instagram journeys exercise collection, protected media, matching, archive, analysis, topic grouping, source proposals, case evidence, decisions, exports and revocation. Live runtime remains blocked. MTProto is not enabled. The fixtures invoke handlers without proving Redis dispatch or worker recovery.

KAV-10-003 remains partial. Actor-private topic snapshots use the latest authorized observation per post in 7/30/90 days. The maximum is 250 observations. Exact normalized duplicates and representative-based near matches use normalized-jaccard-v1 (at least three common tokens, Jaccard >= 0.75, first 4096 characters and 256 eligible tokens). Statistical highlights count distinct posts and sources. The newest ten snapshots are checked against current topic, rule, connection, source and observation evidence before display or review. No external inference. Next add human membership corrections and scheduled recalculation with the same evidence checks.

KAV-11-005 and KAV-12-005/006 reuse the owner case projection and existing queue, artifact, grant and notice services. Migration 076 binds the execution to the case and projection digest. Changed or revoked evidence invalidates download. Formats are Persian/English PDF and XLSX. The preview and files show up to 100 recent entries per section and observation references. Binary evidence is not embedded. Case-specific notification wording, broader collaboration and native delivery remain open. No new release archive. Release A NOT READY pending OPERATIONAL-SETUP-CHECKLIST.md.
