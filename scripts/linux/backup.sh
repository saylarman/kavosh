#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
source scripts/linux/common.sh
[[ $# == 2 && $1 == --quiesced && $2 != *.dump ]] || { echo 'Stop all writers. Supply --quiesced NEW_BUNDLE_PATH'; exit 1; }
node --env-file=.env scripts/windows/archive.mjs backup "$(command -v pg_dump)" "$2" --quiesced
