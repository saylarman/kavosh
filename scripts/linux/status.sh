#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
for unit in kavosh-api.service kavosh-worker.service kavosh-web.service; do systemctl is-active "$unit"; done
curl -fsS --max-time 5 http://127.0.0.1:3001/api/v1/health/ready
curl -fsS --max-time 5 http://127.0.0.1:3000/ -o /dev/null
