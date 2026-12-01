. "$PSScriptRoot/common.ps1"
if (-not (Test-Path -LiteralPath .kavosh/dev.json)) { throw 'Kavosh development supervisor is not running.' }
$state = Get-Content -Raw -LiteralPath .kavosh/dev.json | ConvertFrom-Json
$address = [uri]$state.apiOrigin
if ($address.Scheme -ne 'http' -or $address.Host -ne '127.0.0.1') { throw 'Invalid local API address.' }
Invoke-RestMethod -Uri "$($address.GetLeftPart('Authority'))/api/v1/health/ready" -TimeoutSec 5
