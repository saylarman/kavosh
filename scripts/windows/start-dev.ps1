param([switch]$WithoutWorker)
. "$PSScriptRoot/common.ps1"
Require-KavoshEnv
Invoke-KavoshCommand npm.cmd run build:services
$arguments = @('--env-file=.env','scripts/windows/dev.mjs')
if ($WithoutWorker) { $arguments += '--without-worker' }
Invoke-KavoshCommand node @arguments
