param([switch]$Test)
. "$PSScriptRoot/common.ps1"
Require-KavoshEnv
$mode = if ($Test) { 'test' } else { 'development' }
Invoke-KavoshCommand node --env-file=.env scripts/windows/database.mjs $mode
