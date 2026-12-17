#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
source scripts/linux/common.sh
[[ $# == 3 && $1 == --confirmed && $2 != *.dump ]] || { echo 'Supply --confirmed TRUSTED_BUNDLE NEW_STORAGE_PATH'; exit 1; }
node --env-file=.env scripts/windows/archive.mjs restore "$(command -v pg_restore)" "$2" --confirmed "$3"
