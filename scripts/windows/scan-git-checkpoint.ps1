$ErrorActionPreference = 'Stop'

$repositoryRoot = git rev-parse --show-toplevel
if ($LASTEXITCODE -ne 0) { throw 'Run this check inside the Kavosh repository.' }

$credentialPattern = @(
  '-----BEGIN ([A-Z]+ )*PRIVATE KEY-----'
  'github_pat_[A-Za-z0-9_]{30,}'
  'gh[pousr]_[A-Za-z0-9]{25,}'
  'sk-(ant-)?[A-Za-z0-9_-]{30,}'
  'AKIA[A-Z0-9]{16}'
  'eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{20,}'
  '[0-9]{7,12}:[A-Za-z0-9_-]{30,}'
  'xox[baprs]-[A-Za-z0-9-]{25,}'
) -join '|'
$sensitivePathPattern = '(?i)(\.env($|\.)|\.pem$|\.key$|\.dump$|\.sqlite($|[.-])|\.bak$|\.backup$|\.pfx$|(?:^|/)(?:\.kavosh|protected-storage|playwright-report|test-results)(?:/|$))'

Push-Location -LiteralPath $repositoryRoot
try {
  $unpublishedRevisions = @(git rev-list HEAD --not --remotes=origin)
  if ($LASTEXITCODE -ne 0) { throw 'Could not enumerate unpublished commits.' }

  $historyCredentialHits = 0
  foreach ($revision in $unpublishedRevisions) {
    $matchedFiles = @(git grep -Il -E -e $credentialPattern $revision --)
    if ($LASTEXITCODE -gt 1) { throw 'Could not read unpublished history.' }
    $historyCredentialHits += $matchedFiles.Count
  }

  $stagedDiff = @(git diff --cached --no-ext-diff --unified=0)
  if ($LASTEXITCODE -ne 0) { throw 'Could not read staged changes.' }
  $stagedCredentialHits = @($stagedDiff |
    Where-Object { $_ -like '+*' -and $_ -notlike '+++*' -and $_ -match $credentialPattern }).Count

  $stagedPaths = @(git -c core.quotepath=false diff --cached --name-only --diff-filter=ACMRT)
  if ($LASTEXITCODE -ne 0) { throw 'Could not read staged filenames.' }
  $unpublishedPaths = if ($unpublishedRevisions.Count) {
    git -c core.quotepath=false log --format= --name-only HEAD --not --remotes=origin
    if ($LASTEXITCODE -ne 0) { throw 'Could not read unpublished filenames.' }
  }
  $restrictedPaths = @(($stagedPaths + @($unpublishedPaths)) |
    Where-Object { $_ -match $sensitivePathPattern -and $_ -notmatch '(?i)(^|/)\.env\.example$' } |
    Sort-Object -Unique).Count

  Write-Output "Unpublished commits checked: $($unpublishedRevisions.Count)"
  Write-Output "History files matching credential patterns: $historyCredentialHits"
  Write-Output "Staged lines matching credential patterns: $stagedCredentialHits"
  Write-Output "Potentially sensitive paths: $restrictedPaths"
  if ($historyCredentialHits -or $stagedCredentialHits -or $restrictedPaths) {
    throw 'Review the matches locally before publishing.'
  }
} finally {
  Pop-Location
}
