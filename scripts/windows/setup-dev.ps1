. "$PSScriptRoot/common.ps1"
& "$PSScriptRoot/check-environment.ps1"
if (-not (Test-Path -LiteralPath .env)) { Copy-Item -LiteralPath .env.example -Destination .env }
Invoke-KavoshCommand npm.cmd ci
& "$PSScriptRoot/setup-database.ps1"
