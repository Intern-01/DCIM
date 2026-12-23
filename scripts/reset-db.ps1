<#
.SYNOPSIS
  Drops and re-creates the DCIM databases (dcim and dcim_test), then loads the schema and demo data.
.DESCRIPTION
  Uses psql inside the dcim-postgres container, so nothing needs installing on the PC.
  Schema:    backend/Dcim.Api/Database/DcimDb_pg.sql    (phase 1)
  Demo data: backend/Dcim.Api/Database/DcimSeed_pg.sql  (phase 3, loaded into dcim only)
             backend/Dcim.Api/Database/DcimDemoFloor_pg.sql  (one floor with 200 racks, after the seed)
  A file that does not exist yet is skipped with a note.
#>
[CmdletBinding()]
param(
  [string]$Container = "dcim-postgres",
  [switch]$NoSeed
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$schema = Join-Path $root "backend/Dcim.Api/Database/DcimDb_pg.sql"
$seed = Join-Path $root "backend/Dcim.Api/Database/DcimSeed_pg.sql"
$floor = Join-Path $root "backend/Dcim.Api/Database/DcimDemoFloor_pg.sql"

function Invoke-Psql([string]$Database, [string]$Sql) {
  $Sql | docker exec -i $Container psql -v ON_ERROR_STOP=1 -q -U dcim -d $Database | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "psql failed on database $Database" }
}

function Import-SqlFile([string]$Database, [string]$Path) {
  if (-not (Test-Path $Path)) { Write-Host "  skip (not created yet): $Path" -ForegroundColor Yellow; return }
  Get-Content -Raw -Encoding utf8 $Path | docker exec -i $Container psql -v ON_ERROR_STOP=1 -q -U dcim -d $Database
  if ($LASTEXITCODE -ne 0) { throw "Loading $Path into $Database failed" }
  Write-Host "  loaded $(Split-Path -Leaf $Path) into $Database"
}

$state = docker inspect -f "{{.State.Health.Status}}" $Container 2>$null
if ($state -ne "healthy") { throw "Container $Container is not healthy (state: $state). Run: docker compose -f docker/compose.dcim-infra.yml up -d --wait" }

foreach ($db in @("dcim", "dcim_test")) {
  Write-Host "Re-creating $db"
  Invoke-Psql "postgres" @"
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$db' AND pid <> pg_backend_pid();
DROP DATABASE IF EXISTS $db;
CREATE DATABASE $db OWNER dcim;
"@
  Import-SqlFile $db $schema
}
if (-not $NoSeed) { Import-SqlFile "dcim" $seed; Import-SqlFile "dcim" $floor }
Write-Host "Done." -ForegroundColor Green
