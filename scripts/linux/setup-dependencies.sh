#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
source scripts/linux/common.sh
npm ci
npm run db:generate
