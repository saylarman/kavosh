#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
source scripts/linux/common.sh
[[ $# == 1 && $1 == --offline-backup-verified ]] || exit 1
for unit in kavosh-api.service kavosh-worker.service kavosh-web.service; do [[ $(systemctl is-active "$unit" || true) == inactive ]] || exit 1; done
bash scripts/linux/setup-dependencies.sh
bash scripts/linux/build.sh
bash scripts/linux/setup-database.sh
