param([Parameter(Mandatory)][string]$Path, [switch]$ConfirmRestore)
. "$PSScriptRoot/common.ps1"
Require-KavoshEnv
if (-not $ConfirmRestore) { throw 'Use -ConfirmRestore to restore a trusted archive into an empty kavosh_restore database.' }
Invoke-KavoshCommand node --env-file=.env scripts/windows/archive.mjs restore (Find-KavoshPgTool pg_restore) $Path
