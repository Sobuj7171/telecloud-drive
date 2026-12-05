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
    throw "$Step ব্যর্থ হয়েছে (exit code $LASTEXITCODE)। সমাধান না করে পরের ধাপে যাবেন না।"
  }
}

if (-not (Test-Path -LiteralPath ".\wrangler.toml") -or -not (Test-Path -LiteralPath ".\setup-database.ps1")) {
  throw "Project file পাওয়া যায়নি। VS Code-এ telecloud-drive folderটি খুলে আবার চালান।"
}

if (-not $SkipInstall) {
  Write-Host "[1/5] Dependencies install..." -ForegroundColor Cyan
  & npm.cmd install --ignore-scripts
  Assert-NativeSuccess "npm install"
} else {
  Write-Host "[1/5] Dependencies install skipped." -ForegroundColor Yellow
}

Write-Host "[2/5] Production build..." -ForegroundColor Cyan
& npm.cmd run build
Assert-NativeSuccess "Production build"

Write-Host "[3/5] Lint checks..." -ForegroundColor Cyan
& npm.cmd run lint
Assert-NativeSuccess "Lint checks"

Write-Host "[4/5] Idempotent D1 setup ও verification..." -ForegroundColor Cyan
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "setup-database.ps1")
Assert-NativeSuccess "D1 setup"

Write-Host "[5/5] Cloudflare deployment..." -ForegroundColor Cyan
& npm.cmd run deploy
Assert-NativeSuccess "Cloudflare deploy"

Write-Host "Production health check..." -ForegroundColor Cyan
$health = Invoke-RestMethod -Uri "https://telecloud-drive.nuruzzaman7171.workers.dev/api/health" -Method Get -TimeoutSec 30
if (-not $health.ok -or $health.service -ne "telecloud" -or $health.database -ne "ready") {
  throw "Deploy হয়েছে, কিন্তু health check ready নয়: $($health | ConvertTo-Json -Compress)"
}

Write-Host "TeleCloud deploy সফল এবং D1 ready. Browser-এ Ctrl+F5 করে login test করুন।" -ForegroundColor Green
