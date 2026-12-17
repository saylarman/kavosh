#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
source scripts/linux/common.sh
node --env-file=.env scripts/windows/dev.mjs --check-operational
for tool in npm pg_dump pg_restore curl; do command -v "$tool"; done
node --env-file=.env scripts/windows/database.mjs app --check-only
node --env-file=.env scripts/windows/check-redis.mjs
