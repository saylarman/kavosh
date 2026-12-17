#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
systemctl start kavosh-api.service kavosh-worker.service kavosh-web.service
bash scripts/linux/status.sh
