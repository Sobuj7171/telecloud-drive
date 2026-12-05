[CmdletBinding()]
param(
  [string]$Database = "telecloud_db"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Assert-NativeSuccess {
  param([string]$Step)
  if ($LASTEXITCODE -ne 0) {
    throw "$Step ব্যর্থ হয়েছে (exit code $LASTEXITCODE)। উপরের Wrangler errorটি দেখুন।"
  }
}

function Get-UserColumns {
  $output = @(& npx.cmd wrangler d1 execute $Database --remote --command "PRAGMA table_info(users)" --json)
  Assert-NativeSuccess "D1 users table পরীক্ষা"
  $parsed = ($output -join [Environment]::NewLine) | ConvertFrom-Json
  $names = New-Object System.Collections.Generic.List[string]
  foreach ($entry in @($parsed)) {
    if ($entry.PSObject.Properties.Name -contains "results") {
      foreach ($row in @($entry.results)) {
        if ($null -ne $row -and $row.PSObject.Properties.Name -contains "name") {
          $names.Add([string]$row.name)
        }
      }
    }
  }
  return $names.ToArray()
}

if (-not (Test-Path -LiteralPath ".\schema.sql")) {
  throw "schema.sql পাওয়া যায়নি। VS Code-এ telecloud-drive project folderটি খুলে আবার চালান।"
}

Write-Host "[1/3] D1-এর missing table/index তৈরি করা হচ্ছে..." -ForegroundColor Cyan
& npx.cmd wrangler d1 execute $Database --remote --file=./schema.sql
Assert-NativeSuccess "D1 schema setup"

Write-Host "[2/3] Telegram columns যাচাই করা হচ্ছে..." -ForegroundColor Cyan
$requiredColumns = @("tg_api_id", "tg_api_hash", "tg_phone", "tg_session")
$existingColumns = @(Get-UserColumns)

foreach ($column in $requiredColumns) {
  if ($existingColumns -notcontains $column) {
    Write-Host "  Adding users.$column" -ForegroundColor Yellow
    & npx.cmd wrangler d1 execute $Database --remote --command "ALTER TABLE users ADD COLUMN $column TEXT"
    Assert-NativeSuccess "users.$column যোগ করা"
    $existingColumns += $column
  }
}

Write-Host "[3/3] Final database verification..." -ForegroundColor Cyan
$finalColumns = @(Get-UserColumns)
$missingColumns = @($requiredColumns | Where-Object { $finalColumns -notcontains $_ })
if ($missingColumns.Count -gt 0) {
  throw "এই columnগুলো এখনো missing: $($missingColumns -join ', ')"
}

Write-Host "D1 database ready. এই script নিরাপদে পরেও আবার চালানো যাবে।" -ForegroundColor Green
