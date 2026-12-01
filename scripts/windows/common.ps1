$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Resolve-Path (Join-Path $PSScriptRoot '../..'))
function Invoke-KavoshCommand {
  param([string]$Command, [Parameter(ValueFromRemainingArguments)][string[]]$Arguments)
  & $Command @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$Command exited with code $LASTEXITCODE." }
}
function Require-KavoshEnv {
  if (-not (Test-Path -LiteralPath .env -PathType Leaf)) {
    throw 'Copy .env.example to .env and configure the required service URLs.'
  }
}
function Find-KavoshPgTool {
  param([string]$Name)
  $command = Get-Command $Name -ErrorAction SilentlyContinue
  if ($command) { return $command.Source }
  foreach ($base in @($env:ProgramFiles, ${env:ProgramFiles(x86)}) | Where-Object { $_ }) {
    $tools = Get-ChildItem (Join-Path $base "PostgreSQL/*/bin/$Name.exe") -ErrorAction SilentlyContinue |
      Sort-Object { [int]$_.Directory.Parent.Name } -Descending
    if ($tools) { return @($tools)[0].FullName }
  }
  throw "$Name was not found. See docs/NATIVE-WINDOWS-SETUP.md."
}
