# RC.5 offline upgrade and recovery

For a single pilot host, use only a reviewed, forward release with unchanged systemd, proxy, Redis and controller contracts. Review migration compatibility, system dependencies, the manifest and signed or independently authenticated digest before granting root access. Never run a service-writable controller as root. Keep an encrypted, separate copy of the original .env and provider keys. Ensure the backup volume can hold the entire database and protected storage plus headroom. Restrict access to all old trees and bundles. Drain jobs, pause schedules and stop external writers first. Preserve Redis persistence separately while quiescent.

```bash
read -rp 'Trusted package path: ' package
read -rp 'Verified SHA256: ' digest
read -rp 'Full target commit: ' commit
sudo /usr/local/bin/kavoshctl upgrade "$package" "$digest" "$commit"
sudo /usr/local/bin/kavoshctl health
sudo tail /var/log/kavosh-upgrades.log
```

The installer stages and builds before downtime. After stopping the three application services, it checks the backup, applies migrations and switches trees. Preserve the sibling .metadata.json with each bundle. It records release commit, latest applied migration, timestamp and manifest checksum. The backup includes confidential application data. Encrypt it before transfer. Store the trusted digest independently.

Before migration, correct preflight errors and retain the original installation. If backup fails, services attempt to restart. Inspect status before retrying. Once migration starts, stop services on failure. Never downgrade the database. Prefer a reviewed forward fix. Only when schema, writes and queued jobs remain compatible and the previous directory exists, select the exact UTC stamp in the upgrade log and run as root:

```bash
set -eu
read -rp 'Verified former tree UTC stamp: ' stamp
[[ $stamp =~ ^[0-9]{8}T[0-9]{6}Z$ ]]
test -d "/opt/kavosh.previous-$stamp"
test ! -e "/opt/kavosh.failed-$stamp"
systemctl stop kavosh-worker kavosh-api kavosh-web
if test -d /opt/kavosh; then mv -T /opt/kavosh "/opt/kavosh.failed-$stamp"; fi
mv -T "/opt/kavosh.previous-$stamp" /opt/kavosh
systemctl start kavosh-api kavosh-web kavosh-worker
/usr/local/bin/kavoshctl health
```

For incompatible changes, on an isolated recovery host with the old release and original encryption keys, configure KAVOSH_RESTORE_DATABASE_URL in its private .env for an empty local kavosh_restore owned by a dedicated restricted role. Keep KAVOSH_STORAGE_ROOT separate from both recovery paths. Supply a trusted bundle readable by kavosh and a fresh location in a writable private parent.

```bash
cd /opt/kavosh
read -rp 'Absolute backup bundle directory: ' bundle
sudo -u kavosh bash scripts/linux/restore.sh --confirmed "$bundle" /var/lib/kavosh/recovered-storage
```

Validate record counts, migration history and protected media checksums in isolation. Keep workers offline. Reconcile post-backup writes and pending jobs before a separately approved cutover to a fresh operational database and storage. Never overwrite the original installation during recovery testing.
