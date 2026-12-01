. "$PSScriptRoot/common.ps1"
foreach ($target in 'lint','format:check','typecheck','test:unit') { Invoke-KavoshCommand npm.cmd run $target }
& "$PSScriptRoot/test-integration.ps1"
& "$PSScriptRoot/test-e2e.ps1"
& "$PSScriptRoot/test-e2e.ps1" -Authenticated
Invoke-KavoshCommand npm.cmd run test:redis
