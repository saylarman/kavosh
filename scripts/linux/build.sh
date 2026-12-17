#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
source scripts/linux/common.sh
npm run build:services
node scripts/windows/build-web.mjs
