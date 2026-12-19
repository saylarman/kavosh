#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd "$(dirname "$0")/../.."
fail(){ echo "$*" >&2; exit 1; }
mode=${1:-check}
[[ $mode =~ ^(check|fresh|existing)$ ]] || fail 'Use check, fresh or existing'
source /etc/os-release
[[ $ID == ubuntu && $VERSION_ID == 24.04 && $(uname -m) == x86_64 ]] || fail 'Require Ubuntu 24.04 amd64'
[[ $(nproc) -ge 2 && $(awk '/MemTotal/{print $2}' /proc/meminfo) -ge 3800000 && $(df -Pk /opt | awk 'END{print $4}') -ge 10485760 ]] || fail 'Require 2 CPUs, 4 GB RAM and 10 GiB available in /opt'
command -v ss >/dev/null || fail 'Install iproute2'
for p in 3000 3001 8080; do
  [[ -z $(ss -H -ltn "sport = :$p") ]] || fail "Busy port $p"
done
for service in redis-server postgresql nginx; do
  echo "$service: $(systemctl is-active "$service" || true)"
done
[[ ! -e /opt/kavosh && ! -e /var/lib/kavosh && ! -e /usr/local/bin/kavoshctl ]] || fail 'Existing deployment. Use upgrade'
! getent passwd kavosh >/dev/null || fail 'Account already exists'
[[ -x /usr/bin/node && $(/usr/bin/node -p 'process.versions.node.split(".")[0]') == 24 ]] && command -v npm >/dev/null || fail 'Install Node 24 and npm under /usr/bin first'
npm ping --fetch-retries=0
[[ $mode != check ]] || exit 0
[[ $EUID == 0 && -t 0 ]] || fail 'Use sudo interactively'
[[ ! -e .env && ! -d .git && ! -d node_modules ]] || fail 'Use clean extracted release'
for path in /etc/systemd/system/kavosh-*.service /etc/nginx/sites-enabled/kavosh /usr/local/sbin/kavosh-*; do
  [[ ! -e $path && ! -L $path ]] || fail "Conflict: $path"
done
packages=(python3 openssl postgresql-client redis-tools curl ca-certificates nginx build-essential fonts-noto-core libnss3 libatk-bridge2.0-0t64 libgbm1 libasound2t64 libcups2t64 libxcomposite1 libxdamage1 libxrandr2 libxkbcommon0 libpango-1.0-0 libcairo2)
if [[ $mode == fresh ]]; then
  [[ ! -e /etc/postgresql && ! -e /etc/redis && -z $(ss -H -ltn '( sport = :5432 or sport = :6379 )') ]] || fail 'Use existing mode for existing services'
  packages+=(postgresql redis-server)
else
  [[ $# == 2 && $2 == /* && -f $2 && ! -L $2 && $(stat -c '%U:%a' "$2") == root:600 ]] || fail 'Supply absolute root:600 connection file'
fi
echo "Install ${packages[*]}, create kavosh, migrate dedicated empty database and start pilot ($mode)"
read -rp 'Type INSTALL to authorize: ' answer
[[ $answer == INSTALL ]] || exit 1
apt-get update -o APT::Update::Error-Mode=any
newproxy=0
if ! dpkg-query -W -f='${Status}' nginx 2>/dev/null | grep -q 'install ok installed'; then
  [[ ! -e /etc/nginx ]] || fail 'Inspect existing Nginx configuration'
  systemctl mask nginx.service
  newproxy=1
fi
(umask 022; apt-get install -y "${packages[@]}")
if ((newproxy)); then
  if [[ -L /etc/nginx/sites-enabled/default ]]; then unlink /etc/nginx/sites-enabled/default; fi
  systemctl unmask nginx.service
fi
useradd --system --user-group --home-dir /var/lib/kavosh --create-home --shell /usr/sbin/nologin kavosh
install -d -m 700 -o kavosh -g kavosh /var/lib/kavosh/storage /opt/kavosh
install -m 700 scripts/ubuntu/ctl.sh /usr/local/bin/kavoshctl
for name in diagnostics upgrade; do install -m 700 "scripts/ubuntu/$name.sh" "/usr/local/sbin/kavosh-$name"; done
install -m 644 scripts/linux/*.service /etc/systemd/system/
install -m 644 scripts/ubuntu/pilot.conf /etc/nginx/sites-enabled/kavosh
nginx -t
cp -R . /opt/kavosh/
chown -R kavosh:kavosh /opt/kavosh
cd /opt/kavosh
app(){ runuser -u kavosh -- "$@"; }
app node scripts/initialize-environment.mjs
sed -i '/^DATABASE_URL=/d;/^REDIS_URL=/d;s|^NODE_ENV=.*|NODE_ENV=production|;s|^PUBLIC_ORIGIN=.*|PUBLIC_ORIGIN=http://localhost:8080|;s|^KAVOSH_STORAGE_ROOT=.*|KAVOSH_STORAGE_ROOT=/var/lib/kavosh/storage|' .env
printf '\nPLAYWRIGHT_BROWSERS_PATH=/var/lib/kavosh/browsers\n' >> .env
if [[ $mode == fresh ]]; then
  systemctl enable --now postgresql redis-server
  dbpass=$(openssl rand -hex 32)
  queuepass=$(openssl rand -hex 32)
  runuser -u postgres -- psql -X -v ON_ERROR_STOP=1 <<SQL
CREATE ROLE kavosh LOGIN PASSWORD '$dbpass';
CREATE DATABASE kavosh OWNER kavosh;
REVOKE ALL ON DATABASE kavosh FROM PUBLIC;
SQL
  printf '\nrequirepass %s\nmaxmemory-policy noeviction\nappendonly yes\n' "$queuepass" >> /etc/redis/redis.conf
  systemctl restart redis-server
  printf 'DATABASE_URL=postgresql://kavosh:%s@127.0.0.1:5432/kavosh\nREDIS_URL=redis://:%s@127.0.0.1:6379\n' "$dbpass" "$queuepass" >> .env
else
  grep -E '^(DATABASE_URL|REDIS_URL)=[a-z]+://[^[:space:]#]+$' "$2" >> .env
fi
app bash scripts/linux/setup-dependencies.sh
app env PLAYWRIGHT_BROWSERS_PATH=/var/lib/kavosh/browsers node_modules/.bin/playwright install chromium
app node --env-file=.env scripts/ubuntu/preflight.mjs
app node --env-file=.env scripts/windows/database.mjs app --check-only
app bash scripts/linux/build.sh
app mkdir -p apps/web/.next/cache
app bash scripts/linux/setup-database.sh
app bash scripts/linux/initialize-admin.sh
systemctl daemon-reload
systemctl enable --now nginx kavosh-{api,worker,web}
systemctl reload nginx
kavoshctl health
echo 'Forward SSH port 8080 and open http://localhost:8080'
