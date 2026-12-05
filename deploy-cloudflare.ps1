# ASCII-only script: safe for Windows PowerShell 5.1 and PowerShell 7.
[CmdletBinding()]
param(
  [switch]$SkipInstall
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Assert-NativeSuccess {
  param([string]$Step)
  if ($LASTEXITCODE -ne 0) {
    throw "$Step failed with exit code $LASTEXITCODE. Review the error above before continuing."
  }
}

if (-not (Test-Path -LiteralPath ".\wrangler.toml") -or -not (Test-Path -LiteralPath ".\setup-database.ps1")) {
  throw "Project files were not found. Open the telecloud-drive folder in VS Code and try again."
}

if (-not (Test-Path -LiteralPath ".\public\telecloud-logo.png") -or -not (Test-Path -LiteralPath ".\public\icons\icon-192.png")) {
  throw "Brand assets are missing. Copy the public folder from telecloud-drive-source.zip into this project (telecloud-logo.png and public/icons/*), then run this script again."
}

if (-not $SkipInstall) {
  Write-Host "[1/5] Installing dependencies..." -ForegroundColor Cyan
  & npm.cmd install --ignore-scripts
  Assert-NativeSuccess "npm install"
} else {
  Write-Host "[1/5] Dependency installation skipped." -ForegroundColor Yellow
}

Write-Host "[2/5] Building the production application..." -ForegroundColor Cyan
& npm.cmd run build
Assert-NativeSuccess "Production build"

Write-Host "[3/5] Running lint checks..." -ForegroundColor Cyan
& npm.cmd run lint
Assert-NativeSuccess "Lint checks"

Write-Host "[4/5] Verifying and repairing the D1 schema..." -ForegroundColor Cyan
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "setup-database.ps1")
Assert-NativeSuccess "D1 setup"

Write-Host "[5/5] Deploying to Cloudflare..." -ForegroundColor Cyan
& npm.cmd run deploy
Assert-NativeSuccess "Cloudflare deploy"

Write-Host "Checking production health..." -ForegroundColor Cyan
$health = Invoke-RestMethod -Uri "https://telecloud-drive.nuruzzaman7171.workers.dev/api/health" -Method Get -TimeoutSec 30
if (-not $health.ok -or $health.service -ne "telecloud" -or $health.database -ne "ready") {
  throw "Deployment finished, but the health check is not ready: $($health | ConvertTo-Json -Compress)"
}

Write-Host "TeleCloud deployment succeeded and D1 is ready. Press Ctrl+F5 in the browser, then test login." -ForegroundColor Green