. "$PSScriptRoot/common.ps1"
Require-KavoshEnv
Invoke-KavoshCommand npm.cmd run build:services

$email = Read-Host 'Administrator email'
$entered = Read-Host 'Administrator password (minimum 15 characters)' -AsSecureString
$confirmed = Read-Host 'Confirm administrator password' -AsSecureString
$enteredPointer = [IntPtr]::Zero
$confirmedPointer = [IntPtr]::Zero
try {
  $enteredPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($entered)
  $confirmedPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($confirmed)
  $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($enteredPointer)
  if (-not [string]::Equals($password, [Runtime.InteropServices.Marshal]::PtrToStringBSTR($confirmedPointer), [StringComparison]::Ordinal)) {
    throw 'Passwords do not match.'
  }
  $previousOutputEncoding = $OutputEncoding
  try {
    $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    @{ email = $email; password = $password } | ConvertTo-Json -Compress |
      & node --env-file=.env scripts/windows/initialize-admin.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Administrator initialization did not complete.' }
  } finally {
    $OutputEncoding = $previousOutputEncoding
  }
} finally {
  $password = $null
  if ($enteredPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($enteredPointer) }
  if ($confirmedPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($confirmedPointer) }
  $entered.Dispose()
  $confirmed.Dispose()
}
