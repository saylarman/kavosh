. "$PSScriptRoot/common.ps1"
if (-not (Test-Path -LiteralPath .kavosh/dev.json)) { throw 'Kavosh supervisor is not running.' }
$state = Get-Content -Raw -LiteralPath .kavosh/dev.json | ConvertFrom-Json
if ($state.token -notmatch '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') { throw 'Invalid Kavosh state file.' }
$path = ".kavosh/health-$($state.token).json"
if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw 'Kavosh has not reported runtime readiness yet.' }
$health = Get-Content -Raw -LiteralPath $path | ConvertFrom-Json
$health
$now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
if ($now - $health.checkedAt -gt 10000 -or $health.checkedAt -gt $now) {
  throw 'Kavosh runtime health data is stale.'
}
if (-not $health.ready) { throw 'Kavosh runtime is not ready.' }
