param([switch]$Authenticated)
. "$PSScriptRoot/common.ps1"
if (Test-Path -LiteralPath (Join-Path ${env:ProgramFiles(x86)} 'Microsoft/Edge/Application/msedge.exe')) {
  $env:PLAYWRIGHT_BROWSER_CHANNEL = 'msedge'
}
if ($Authenticated) {
  & "$PSScriptRoot/setup-database.ps1" -Test
  Invoke-KavoshCommand npm.cmd run build:services
  $env:KAVOSH_AUTH_E2E = '1'
  Invoke-KavoshCommand node --env-file=.env node_modules/playwright/cli.js test
} else {
  Invoke-KavoshCommand npm.cmd run test:e2e
}
