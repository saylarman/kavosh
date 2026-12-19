#!/usr/bin/env bash
# Only fixed labels, validated version fields and aggregate counts cross this boundary.
set -euo pipefail
umask 077
[[ $EUID == 0 && $# -le 1 && ${1:-health} == health ]] || exit 2
cd /opt/kavosh
failed=0
check() {
  local label=$1
  shift
  if "$@" >/dev/null 2>&1; then
    printf '%s OK\n' "$label"
  else
    printf '%s FAILED\n' "$label"
    failed=1
  fi
}
app() {
  timeout -k 2 20 runuser -u kavosh -- env -i HOME=/var/lib/kavosh PATH=/usr/bin:/bin "$@"
}
probe() {
  local status
  status=$(curl -q --noproxy '*' -s --max-time 5 -o /dev/null -w '%{http_code}' "$1")
  [[ $status == 200 ]]
}
if [[ $# == 0 ]]; then
  . /etc/os-release
  printf 'OS %s %s\nArchitecture %s\n' "$ID" "$VERSION_ID" "$(uname -m)"
  printf 'Node %s\n' "$(app node -v 2>/dev/null || echo missing)"
  commit=$(app node -p 'require("./RELEASE-MANIFEST.json").commit' 2>/dev/null || :)
  [[ $commit =~ ^[0-9a-f]{40}$ ]] || commit=unknown
  printf 'Kavosh %s\n' "$commit"
fi
for unit in kavosh-api kavosh-web kavosh-worker nginx; do
  check "$unit" systemctl is-active --quiet "$unit.service"
  if [[ $# == 0 ]]; then
    # Never print journal messages, even after pattern-based redaction.
    if count=$(journalctl -q -u "$unit.service" --since '1 hour ago' -p err -o json --no-pager 2>/dev/null | wc -l); then
      printf '%s errors_last_hour %d\n' "$unit" "$count"
    else
      printf '%s journal unavailable\n' "$unit"
    fi
  fi
done
check configuration app bash -c 'source scripts/linux/common.sh'
check PostgreSQL app node --env-file=.env --input-type=module -e '
  import pg from "pg";
  const db = new pg.Client({connectionString:process.env.DATABASE_URL});
  await db.connect();
  await db.query("SELECT 1");
  await db.end();'
check migrations app node_modules/.bin/prisma migrate status
check storage app node --env-file=.env --input-type=module -e '
  import {open, unlink, realpath, stat} from "node:fs/promises";
  const root=process.env.KAVOSH_STORAGE_ROOT;
  if(await realpath(root)!==root || ((await stat(root)).mode & 0o077)) process.exit(1);
  const path=root+"/.probe-"+crypto.randomUUID();
  const handle=await open(path,"wx",0o600);
  try { await handle.writeFile("ok"); } finally { await handle.close(); await unlink(path); }'
queue='import { Queue } from "bullmq";
  import { readRedisConnection } from "./packages/config/redis.ts";
  const q = new Queue("kavosh",{connection:readRedisConnection(process.env.REDIS_URL),skipMetasUpdate:true});
  q.on("error",()=>{});'
check Redis app node --env-file=.env --input-type=module -e "$queue"'
  if(await (await q.client).ping()!=="PONG") process.exit(1);
  await q.close();'
check BullMQ-worker app node --env-file=.env --input-type=module -e "$queue"'
  await q.getJobCounts("waiting","active");
  if(await q.isPaused() || !(await q.getWorkers()).length) process.exit(1);
  await q.close();'
check API-ready probe http://127.0.0.1:3001/api/v1/health/ready
check Web probe http://127.0.0.1:3000/
check proxy probe http://localhost:8080/
exit "$failed"
