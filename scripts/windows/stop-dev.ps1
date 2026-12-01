. "$PSScriptRoot/common.ps1"
if (-not (Test-Path -LiteralPath .kavosh/dev.json)) { Write-Output 'Kavosh is not running.'; return }
$state = Get-Content -Raw -LiteralPath .kavosh/dev.json | ConvertFrom-Json
if ($state.token -notmatch '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') { throw 'Invalid Kavosh state file.' }
Set-Content -NoNewline -Encoding utf8 -LiteralPath ".kavosh/stop-$($state.token)" -Value $state.token
for ($index=0; $index -lt 40; $index++) {
  if (-not (Test-Path -LiteralPath .kavosh/dev.json)) { Write-Output 'Kavosh stopped.'; return }
  Start-Sleep -Milliseconds 250
}
throw 'Kavosh did not acknowledge shutdown. Inspect the owning start-dev terminal and .kavosh/logs.'
