<#
.SYNOPSIS
  Restores a backup made by scripts/backup-db.ps1 into a database (re-created first).
.DESCRIPTION
  The target database is dropped and re-created, then pg_restore loads the file inside the dcim-postgres container.
  Default target is dcim_test, so a backup can be checked without touching the live data.
  Restoring into dcim needs -Force; stop the API first so nothing is connected.
.EXAMPLE
  ./scripts/restore-db.ps1 -File backups/dcim-dcim-20261222-010000.dump
  ./scripts/restore-db.ps1 -File backups/dcim-dcim-20261222-010000.dump -Database dcim -Force
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$File,
  [string]$Database = "dcim_test",
  [string]$Container = "dcim-postgres",
  [switch]$Force
)
$ErrorActionPreference = "Stop"
if (-not (Test-Path $File)) { throw "Backup file not found: $File" }
if ($Database -notmatch '^[a-z_][a-z0-9_]*$') { throw "Database name '$Database' is not allowed" }
if ($Database -eq "dcim" -and -not $Force) { throw "Restoring into dcim replaces the live data. Stop the API and add -Force." }

$state = docker inspect -f "{{.State.Health.Status}}" $Container 2>$null
if ($state -ne "healthy") { throw "Container $Container is not healthy (state: $state)." }

$inContainer = "/tmp/restore-$([guid]::NewGuid().ToString('N')).dump"
docker cp (Resolve-Path $File).Path "${Container}:$inContainer" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Copying the backup into $Container failed" }
try {
  Write-Host "Re-creating $Database"
  @"
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$Database' AND pid <> pg_backend_pid();
DROP DATABASE IF EXISTS $Database;
CREATE DATABASE $Database OWNER dcim;
"@ | docker exec -i $Container psql -v ON_ERROR_STOP=1 -q -U dcim -d postgres | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Re-creating $Database failed" }

  docker exec $Container pg_restore -U dcim -d $Database --no-owner --exit-on-error $inContainer
  if ($LASTEXITCODE -ne 0) { throw "pg_restore into $Database failed" }
}
finally {
  docker exec $Container rm -f $inContainer | Out-Null
}
$items = (docker exec $Container psql -U dcim -d $Database -tAc "SELECT count(*) FROM items").Trim()
Write-Host "Restored $(Split-Path -Leaf $File) into $Database ($items items)" -ForegroundColor Green
