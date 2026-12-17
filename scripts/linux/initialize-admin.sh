#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
source scripts/linux/common.sh
read -rp 'Administrator email: ' email
read -rsp 'Password: ' password; echo
read -rsp 'Repeat password: ' confirmation; echo
[[ -n "$password" && "$password" == "$confirmation" ]] || exit 1
printf '%s\n%s' "$email" "$password" | node -e 'const [email,password]=require("fs").readFileSync(0,"utf8").split("\n");process.stdout.write(JSON.stringify({email,password}))' | node --env-file=.env scripts/windows/initialize-admin.mjs
