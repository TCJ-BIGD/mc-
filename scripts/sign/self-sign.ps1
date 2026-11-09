<#
.SYNOPSIS
  SDCL Windows code signing helper (self-signed; testing / internal use only).

.DESCRIPTION
  - Creates a self-signed code-signing certificate in CurrentUser\My if none exists.
  - Exports sdcl-selfsigned.pfx / .cer next to this script.
  - Signs every .exe under src-tauri\target\release\bundle.

  IMPORTANT: A self-signed certificate is NOT trusted on other people's machines.
  Distributed apps still show "Unknown publisher" / SmartScreen warnings.
  Only a CA-issued (OV/EV), SignPath, or Azure Trusted Signing certificate removes it.

.PARAMETER Trust
  Also install the public cert into CurrentUser\Root on THIS machine (local trust only).

.PARAMETER NoSign
  Only create/export the certificate; do not sign any binaries.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/sign/self-sign.ps1
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/sign/self-sign.ps1 -NoSign
#>
param(
  [string]$Subject = "CN=SDCL Self-Signed, O=SDCL, C=CN",
  [string]$OutDir  = $PSScriptRoot,
  [string]$BundleDir = (Resolve-Path (Join-Path $PSScriptRoot "..\..\src-tauri\target\release\bundle") -ErrorAction SilentlyContinue),
  [switch]$Trust,
  [switch]$NoSign
)

$ErrorActionPreference = 'Stop'

# 1) find or create the code-signing certificate
$cert = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert -ErrorAction SilentlyContinue |
        Where-Object { $_.Subject -eq $Subject } |
        Sort-Object NotAfter -Descending |
        Select-Object -First 1

if (-not $cert) {
  Write-Host "[sign] Creating self-signed code-signing certificate..." -ForegroundColor Cyan
  $cert = New-SelfSignedCertificate `
    -Type CodeSigningCert `
    -Subject $Subject `
    -KeyUsage DigitalSignature `
    -FriendlyName "SDCL Self-Signed Code Signing" `
    -CertStoreLocation Cert:\CurrentUser\My `
    -NotAfter (Get-Date).AddYears(5)
}

Write-Host ("[sign] Thumbprint: " + $cert.Thumbprint) -ForegroundColor Green

# 2) export pfx + cer
$pfx = Join-Path $OutDir "sdcl-selfsigned.pfx"
$cer = Join-Path $OutDir "sdcl-selfsigned.cer"
$pwd = ConvertTo-SecureString -String "sdcl-selfsigned" -Force -AsPlainText
Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $pwd -Force | Out-Null
Export-Certificate   -Cert $cert -FilePath $cer -Force | Out-Null
Write-Host "[sign] Exported $pfx" -ForegroundColor Green
Write-Host "[sign] Exported $cer" -ForegroundColor Green

# 3) optional: trust on this machine only
if ($Trust) {
  Import-Certificate -FilePath $cer -CertStoreLocation Cert:\CurrentUser\Root | Out-Null
  Write-Host "[sign] Installed into CurrentUser Trusted Root (this machine only)." -ForegroundColor Yellow
}

if ($NoSign) {
  Write-Host "[sign] -NoSign set; skipping binary signing." -ForegroundColor Yellow
  return
}

# 4) sign exes under bundle dir
if (-not $BundleDir -or -not (Test-Path $BundleDir)) {
  Write-Host "[sign] Bundle dir not found. Run 'pnpm tauri build' first, then re-run." -ForegroundColor Yellow
  return
}
$exes = Get-ChildItem $BundleDir -Recurse -Filter *.exe -ErrorAction SilentlyContinue
if (-not $exes) {
  Write-Host "[sign] No .exe found under $BundleDir" -ForegroundColor Yellow
  return
}
foreach ($exe in $exes) {
  Write-Host "[sign] Signing $($exe.FullName) ..." -ForegroundColor Cyan
  $sig = Set-AuthenticodeSignature -FilePath $exe.FullName -Certificate $cert -HashAlgorithm SHA256
  Write-Host ("[sign]   status: " + $sig.Status) -ForegroundColor Green
}
Write-Host "[sign] Done." -ForegroundColor Green
