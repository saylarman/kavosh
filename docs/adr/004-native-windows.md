# ADR 004 — Native Windows development and acceptance

Revision 02 supersedes the local runtime and acceptance portions of KAV-01-001 and KAV-14-001. Their historical wording and IDs remain in the catalog. Run Node.js and PowerShell directly, use Windows-native PostgreSQL for acceptance, and use an authorized Redis-compatible server for BullMQ. PGlite remains suitable for isolated checks. Local storage uses an application-owned directory. S3-compatible production storage remains an adapter requirement.

Optional deployment assets remain under a separate deployment workflow. Development, migrations, tests, CI and release acceptance must run without a container engine, WSL or a Linux VM. Production deployment remains subject to explicit approval.
