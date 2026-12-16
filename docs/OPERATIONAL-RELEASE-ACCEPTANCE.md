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
