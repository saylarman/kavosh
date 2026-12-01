. "$PSScriptRoot/common.ps1"
"Windows: $([Environment]::OSVersion.VersionString), $([Runtime.InteropServices.RuntimeInformation]::OSArchitecture)"
"PowerShell: $($PSVersionTable.PSVersion)"
foreach ($tool in 'node','npm.cmd','git') {
  if (Get-Command $tool -ErrorAction SilentlyContinue) { Invoke-KavoshCommand $tool --version }
  else { Write-Warning "$tool is missing." }
}
foreach ($tool in 'psql','pg_isready','pg_dump','pg_restore') {
  try { Invoke-KavoshCommand (Find-KavoshPgTool $tool) --version }
  catch { Write-Warning $_.Exception.Message }
}
try {
  Get-Service -ErrorAction Stop | Where-Object Name -Match 'postgres|redis|memurai' | Select-Object Name,Status
} catch { Write-Warning 'Windows services could not be enumerated in this session.' }
try {
  Get-NetTCPConnection -State Listen -ErrorAction Stop |
    Where-Object LocalPort -in 3000,3001,5432,6379 | Select-Object LocalPort,OwningProcess
} catch { Write-Warning 'TCP listeners could not be enumerated in this session.' }
Get-ChildItem -Force .env* | Select-Object Name
"Workspace path exists: $(Test-Path -LiteralPath .)"
"Edge binary detected: $(Test-Path -LiteralPath (Join-Path ${env:ProgramFiles(x86)} 'Microsoft/Edge/Application/msedge.exe'))"
