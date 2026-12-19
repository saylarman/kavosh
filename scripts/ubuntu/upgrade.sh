#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $EUID == 0 && $# == 3 && $2 =~ ^[0-9a-f]{64}$ && $3 =~ ^[0-9a-f]{40}$ && -f $1 ]] ||
  { echo "Expected trusted archive SHA256 full_target_commit" >&2; exit 2; }
exec 9>/run/kavosh-upgrade.lock
flock -n 9
app=/opt/kavosh
[[ -d $app && ! -L $app && -f $app/.env && ! -L $app/.env ]]
node -e 'process.exit(process.versions.node.startsWith("24.") ? 0 : 1)'
version() {
  python3 -c 'import json,sys,re
v=json.load(open(sys.argv[1]))["commit"]
if not re.fullmatch("[0-9a-f]{40}",v): sys.exit(1)
print(v)' "$1/RELEASE-MANIFEST.json"
}
target=$3
old=$(version "$app")
echo "Installed $old, requested $3"
[[ $old != "$3" ]]
for path in /opt /var/backups; do
  (( $(df -Pk "$path" | awk 'END{print $4}') >= 5242880 ))
done
stamp=$(date -u +%Y%m%dT%H%M%SZ)
previous=/opt/kavosh.previous-$stamp
bundle=/var/backups/kavosh/$stamp
[[ ! -e $previous && ! -L $previous ]]
stage=$(mktemp -d /opt/kavosh-stage.XXXXXXXX)
cp -- "$1" "$stage/package"
echo "$2  $stage/package" | sha256sum --check -
python3 - "$stage" <<'PY'
import sys,tarfile,pathlib
base=pathlib.Path(sys.argv[1])
with tarfile.open(base/"package", "r:gz") as src:
    seen=set()
    size=0
    for m in src:
        p=pathlib.PurePosixPath(m.name)
        size+=m.size
        if not (m.isfile() or m.isdir()) or p.is_absolute() or ".." in p.parts or ".env" in p.parts or p in seen or size>1024**3:
            sys.exit("Unexpected archive member")
        seen.add(p)
        src.extract(m,base/"app",filter="data")
PY
next=$stage/app
[[ $(version "$next") == "$3" ]]
# No removed or rewritten migrations.

for file in "$app"/prisma/migrations/*/migration.sql; do
  cmp "$file" "$next/${file#"$app/"}"
done
install -m 600 -o kavosh -g kavosh "$app/.env" "$next/.env"
chown -R kavosh:kavosh "$next"
chmod 700 "$next"
chmod 711 "$stage"
as_app() { runuser -u kavosh -- bash "$1/scripts/linux/$2.sh" "${@:3}"; }
as_app "$next" setup-dependencies
as_app "$next" build
runuser -u kavosh -- mkdir -p "$next/apps/web/.next/cache"
runuser -u kavosh -- env PLAYWRIGHT_BROWSERS_PATH=/var/lib/kavosh/browsers "$next/node_modules/.bin/playwright" install chromium
install -d -m 700 -o kavosh -g kavosh /var/backups/kavosh
units=(kavosh-api kavosh-web kavosh-worker)
record() { printf '%s %s %s %s %s\n' "$stamp" "$old" "$target" "$bundle" "$1" >>/var/log/kavosh-upgrades.log; }
phase=stopping
failed() {
  record "failed-$phase" "$@"
  echo "Upgrade interrupted ($phase). See docs/UPGRADE.md. Backup path $bundle. Previous tree $previous" >&2
  if [[ $phase == backup ]]; then systemctl start "${units[@]}"; fi
}
trap 'failed "$@"' ERR
record stopping "$@"
systemctl stop "${units[@]}"
phase=backup
as_app "$app" backup --quiesced "$bundle"
[[ -s $bundle.metadata.json ]]
cmp "$app/.env" "$next/.env"
phase=migration
record migrating "$@"
as_app "$next" setup-database
phase=switch
cd /opt
mv -T "$app" "$previous"
mv -T "$next" "$app"
phase=readiness
systemctl start "${units[@]}"
/usr/local/bin/kavoshctl health
[[ $(version "$app") == "$3" ]]
record ready "$@"
echo "Verified $3. Retain $previous and $bundle privately."
