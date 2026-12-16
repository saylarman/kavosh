param(
  [Parameter(Mandatory)][string]$Path,
  [string]$StoragePath,
  [switch]$ConfirmRestore
)
. "$PSScriptRoot/common.ps1"
Require-KavoshEnv
if (-not $ConfirmRestore) { throw 'Use -ConfirmRestore to restore a trusted archive into an empty kavosh_restore database.' }
if ([IO.Path]::GetExtension($Path) -ine '.dump' -and -not $StoragePath) {
  throw 'Supply -StoragePath for a new isolated storage directory with an existing parent directory.'
}
$archiveArguments = @('--env-file=.env', 'scripts/windows/archive.mjs', 'restore', (Find-KavoshPgTool pg_restore), $Path, '--confirmed')
if ($StoragePath) { $archiveArguments += $StoragePath }
Invoke-KavoshCommand node @archiveArguments
