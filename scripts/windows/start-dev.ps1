param([switch]$WithoutWorker, [switch]$Operational)
. "$PSScriptRoot/common.ps1"
Require-KavoshEnv
if ($Operational -and $WithoutWorker) { throw 'Operational startup requires the worker.' }
if ($Operational) {
  Invoke-KavoshCommand node --env-file=.env scripts/windows/dev.mjs --check-operational
  Invoke-KavoshCommand node --env-file=.env scripts/windows/database.mjs --check-only
  Invoke-KavoshCommand node --env-file=.env node_modules/prisma/build/cli.js migrate status
  Invoke-KavoshCommand npm.cmd run build:services
  Invoke-KavoshCommand node scripts/windows/build-web.mjs
} else {
  Invoke-KavoshCommand npm.cmd run build:services
}
$arguments = @('--env-file=.env','scripts/windows/dev.mjs')
if ($WithoutWorker) { $arguments += '--without-worker' }
if ($Operational) { $arguments += '--operational' }
Invoke-KavoshCommand node @arguments
