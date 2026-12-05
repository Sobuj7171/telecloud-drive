# ASCII-only script: safe for Windows PowerShell 5.1 and PowerShell 7.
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
    throw "$Step failed with exit code $LASTEXITCODE. Review the Wrangler error above."
  }
}

function Get-UserColumns {
  $output = @(& npx.cmd wrangler d1 execute $Database --remote --command "PRAGMA table_info(users)" --json)
  Assert-NativeSuccess "D1 users table inspection"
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
  throw "schema.sql was not found. Open the telecloud-drive project folder in VS Code and try again."
}

Write-Host "[1/3] Creating missing D1 tables and indexes..." -ForegroundColor Cyan
& npx.cmd wrangler d1 execute $Database --remote --file=./schema.sql
Assert-NativeSuccess "D1 schema setup"

Write-Host "[2/3] Verifying Telegram columns..." -ForegroundColor Cyan
$requiredColumns = @("tg_api_id", "tg_api_hash", "tg_phone", "tg_session")
$existingColumns = @(Get-UserColumns)

foreach ($column in $requiredColumns) {
  if ($existingColumns -notcontains $column) {
    Write-Host "  Adding users.$column" -ForegroundColor Yellow
    & npx.cmd wrangler d1 execute $Database --remote --command "ALTER TABLE users ADD COLUMN $column TEXT"
    Assert-NativeSuccess "Adding users.$column"
    $existingColumns += $column
  }
}

Write-Host "[3/3] Running final database verification..." -ForegroundColor Cyan
$finalColumns = @(Get-UserColumns)
$missingColumns = @($requiredColumns | Where-Object { $finalColumns -notcontains $_ })
if ($missingColumns.Count -gt 0) {
  throw "These required columns are still missing: $($missingColumns -join ', ')"
}

Write-Host "D1 database is ready. This script is safe to run again." -ForegroundColor Green
