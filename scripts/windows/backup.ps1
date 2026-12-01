param([string]$Path = ('.kavosh/backups/kavosh-' + [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ') + '.dump'))
. "$PSScriptRoot/common.ps1"
Require-KavoshEnv
Invoke-KavoshCommand node --env-file=.env scripts/windows/archive.mjs backup (Find-KavoshPgTool pg_dump) $Path
