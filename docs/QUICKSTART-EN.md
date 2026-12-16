# Kavosh operational quickstart

Use Windows PowerShell 7, Node.js 24 LTS, PostgreSQL 16–18 and an authorized Redis-compatible server. Use dedicated application and test databases with separate restricted roles. Follow [Native Windows setup](NATIVE-WINDOWS-SETUP.md) and the [configuration checklist](OPERATIONAL-SETUP-CHECKLIST.md).

From the repository or extracted source archive, check prerequisites and create the local environment file:

```powershell
pwsh -NoProfile -File scripts/windows/check-environment.ps1
if (-not (Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
```

Set the database URL, Redis URL, public origin, API origin, encryption key and protected storage in .env. Keep the environment file private. With those values configured, install dependencies and migrate the application database, then initialize the first administrator interactively:

```powershell
npm.cmd ci
pwsh -NoProfile -File scripts/windows/setup-database.ps1
pwsh -NoProfile -File scripts/windows/initialize-admin.ps1
pwsh -NoProfile -File scripts/windows/start-dev.ps1 -Operational
```

Open the URL printed by the supervisor. The example origin is http://localhost:3000. Use the exact configured origin for authentication. In another terminal:

```powershell
pwsh -NoProfile -File scripts/windows/status.ps1
pwsh -NoProfile -File scripts/windows/stop-dev.ps1
```

Sign in with the administrator you created. Create an organization and team in Management. Invite a reviewer after configuring SMTP. Register an authorized connection and source, check its access, then create a topic and matching rule. Set the supported collection schedule or start collection manually where the provider allows it. Open the Job Center for execution history and the archive for observations. Deterministic analysis is available without an external AI provider.

For a startup failure, verify the dedicated PostgreSQL database and configuration, Redis connectivity, and write permissions to protected storage. Check the component logs under .kavosh/logs without publishing their contents. For provider failures, check the account and permissions against [provider capabilities](PROVIDER-CAPABILITIES.md). Check [operational acceptance](OPERATIONAL-RELEASE-ACCEPTANCE.md) for the actual release status.

For a consistent bundle, stop the supervisor and any other writers before backup. Configure a separate empty local kavosh_restore database before restoring, and choose a storage path that does not exist.

```powershell
pwsh -NoProfile -File scripts/windows/backup.ps1 -ConfirmQuiesced -Path .kavosh/backups/owner-checkpoint
pwsh -NoProfile -File scripts/windows/restore.ps1 -Path .kavosh/backups/owner-checkpoint -StoragePath .kavosh/restore-storage -ConfirmRestore
```

See [backup and restore](BACKUP-RESTORE.md) for integrity verification and post-restore checks.
