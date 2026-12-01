# Backup and restore

Run `pwsh -File scripts/windows/backup.ps1` to create a custom-format archive of the dedicated local development database. The script refuses to overwrite an existing archive. Keep archives in a private Windows ACL-protected directory.

Provision an empty dedicated `kavosh_restore` database separately and configure `KAVOSH_RESTORE_DATABASE_URL`. Restore a trusted archive with `pwsh -File scripts/windows/restore.ps1 -Path <archive> -ConfirmRestore`. The script rejects a nonempty public schema and uses one transaction with error checking. Verify restored data before considering a staged cutover. Native execution, file snapshots, database-to-file consistency, and scheduled backup remain unverified or pending.
