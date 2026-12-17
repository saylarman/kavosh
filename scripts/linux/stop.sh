#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
systemctl stop kavosh-api.service kavosh-worker.service kavosh-web.service
