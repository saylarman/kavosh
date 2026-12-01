. "$PSScriptRoot/common.ps1"
& "$PSScriptRoot/setup-database.ps1" -Test
Invoke-KavoshCommand npm.cmd run build:services
Invoke-KavoshCommand node --env-file=.env --test 'tests/integration/*.test.mjs'
