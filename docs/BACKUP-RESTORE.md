# Backup and restore

Keep the backup directory in a private Windows ACL-protected location. Provision a separate means of recovering the ignored application configuration and encryption key. The bundle contains the database and protected files, and the original encryption key is needed to read encrypted data after restore.

## Back up on native Windows

1. Stop Kavosh with `pwsh -File scripts/windows/stop-dev.ps1` and stop any other writers to the database or protected storage. Keep them stopped until the command finishes.
2. With the dedicated `kavosh` database and filesystem storage configured, choose a new private destination and run the backup. For an authorized remote database, set `sslmode=verify-full` in the URL and configure certificate trust for Node.js and the PostgreSQL utilities on the Windows host. The restore destination is local.

   ```powershell
   pwsh -File scripts/windows/backup.ps1 -ConfirmQuiesced -Path .kavosh/backups/owner-checkpoint
   ```

The resulting directory contains `database.dump`, `storage` and `manifest.json`. The manifest records SHA-256 digests and sizes. The script verifies the finished bundle and refuses to replace an existing destination. An incomplete bundle has no valid manifest. Keep the bundle together and restrict read access.

## Restore to isolated targets

1. Provision an empty local `kavosh_restore` database with a limited restore role. Set its URL in the ignored environment file as `KAVOSH_RESTORE_DATABASE_URL`. Choose a new storage directory with an existing private parent and keep the restore environment isolated from provider traffic.
2. Restore the trusted bundle.

   ```powershell
   pwsh -File scripts/windows/restore.ps1 -Path .kavosh/backups/owner-checkpoint -StoragePath .kavosh/restore-storage -ConfirmRestore
   ```

Restore verifies both the dump and protected files before writing, rejects an occupied database and uses `pg_restore` in a single transaction. Backup and restore each match attached protected-file records against the backed-up bytes before reporting success. If a failure follows copying or restoring data, discard the isolated copy and provision fresh isolated targets before retrying. Verify a protected file through the application in a controlled environment with production workers and provider access disabled. Keep production credentials and the original storage out of the restore exercise.

An explicit `-Path` ending in `.dump` retains the separate database-only export and restore commands for older archives. An operational recovery exercise requires the protected storage bundle. The automated synthetic bundle tests check integrity, non-overwriting and link rejection. A native PostgreSQL backup and isolated application restore still need runtime verification.
