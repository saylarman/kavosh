param([Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference = 'Stop'
if (git status --porcelain) { throw 'Require clean checkout' }
$revision = git rev-parse HEAD
if ($revision -notmatch '^[a-f0-9]{40}$') { throw 'Unknown commit' }
$archive = Join-Path (Resolve-Path $Destination) "KAVOSH-RELEASE-A-rc.5-UBUNTU-PILOT-$revision.tar.gz"
if ((Test-Path $archive) -or (Test-Path "$archive.sha256")) { throw 'Use an empty destination' }
git archive --format=tar.gz -o $archive HEAD
if ($LASTEXITCODE) { throw 'Archive failed' }
node -e 'require("zlib").gunzipSync(require("fs").readFileSync(process.argv[1]))' $archive
if ($LASTEXITCODE) { throw 'Invalid gzip stream' }
$paths = tar.exe -tf $archive
if ($LASTEXITCODE -or ($paths -match '(^/|(^|/)\.\.(/|$)|(^|/)(\.git/|\.kavosh|node_modules|test-results|\.env(?!\.example$))|\.(dump|pem|key|bak|sqlite|pfx|zip)$)')) { throw 'Unexpected release member' }
foreach ($path in @('package-lock.json','.env.example','scripts/ubuntu/install.sh','scripts/ubuntu/upgrade.sh','docs/PILOT.md','prisma/schema.prisma')) {
  if ($paths -notcontains $path) { throw "Missing $path" }
}
$manifest = tar.exe -xOf $archive RELEASE-MANIFEST.json | ConvertFrom-Json
if ($manifest.commit -ne $revision -or $manifest.release -ne 'A-rc.5' -or !($paths -match "^prisma/migrations/[0-9]+$($manifest.migration)_[^/]*/migration.sql$")) { throw 'Manifest mismatch' }
$hash = (Get-FileHash $archive -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $(Split-Path $archive -Leaf)" | Set-Content -Encoding ascii "$archive.sha256"
Write-Output $archive,$hash,$paths.Count
