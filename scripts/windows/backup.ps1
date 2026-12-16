param(
  [string]$Path = ('.kavosh/backups/kavosh-' + [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ')),
  [switch]$ConfirmQuiesced
)
. "$PSScriptRoot/common.ps1"
Require-KavoshEnv
if ([IO.Path]::GetExtension($Path) -ine '.dump' -and -not $ConfirmQuiesced) {
  throw 'Stop Kavosh and all other writers, then use -ConfirmQuiesced to back up database and protected storage.'
}
$archiveArguments = @('--env-file=.env', 'scripts/windows/archive.mjs', 'backup', (Find-KavoshPgTool pg_dump), $Path)
if ($ConfirmQuiesced) { $archiveArguments += '--quiesced' }
Invoke-KavoshCommand node @archiveArguments
