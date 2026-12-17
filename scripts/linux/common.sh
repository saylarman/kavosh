[[ $(id -un) == kavosh ]] || { echo 'Run as unprivileged kavosh account' >&2; exit 1; }
[[ -f .env && ! -L .env && $(stat -c '%U:%a' .env) == kavosh:600 ]] || { echo 'Require kavosh-owned .env mode 600' >&2; exit 1; }
node -e 'if(process.versions.node.split(".")[0]!=="24") throw Error("Require Node 24")'
