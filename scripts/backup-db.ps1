<#
.SYNOPSIS
  Backs up the DCIM PostgreSQL database to backups/ and keeps the newest N files.
.DESCRIPTION
  Runs pg_dump inside the dcim-postgres container (custom format, compressed), copies the file out to
  backups/dcim-<database>-yyyyMMdd-HHmmss.dump and deletes the oldest backups of that database beyond -Keep.
  Restore with scripts/restore-db.ps1. Telemetry history (QuestDB) and files under storage/ are not in this file:
  see docs/BACKUP.md.
.EXAMPLE
  ./scripts/backup-db.ps1
  ./scripts/backup-db.ps1 -Keep 30 -OutDir D:\dcim-backups
#>
[CmdletBinding()]
param(
  [string]$Container = "dcim-postgres",
  [string]$Database = "dcim",
  [string]$OutDir,
  [ValidateRange(1, 1000)][int]$Keep = 14
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
if (-not $OutDir) { $OutDir = Join-Path $root "backups" }
New-Item -ItemType Directory -Force $OutDir | Out-Null

$state = docker inspect -f "{{.State.Health.Status}}" $Container 2>$null
if ($state -ne "healthy") { throw "Container $Container is not healthy (state: $state). Run: docker compose -f docker/compose.dcim-infra.yml up -d --wait" }

$name = "dcim-$Database-$(Get-Date -Format yyyyMMdd-HHmmss).dump"
$inContainer = "/tmp/$name"
$target = Join-Path $OutDir $name

docker exec $Container pg_dump -U dcim -d $Database -Fc -Z 6 -f $inContainer
if ($LASTEXITCODE -ne 0) { throw "pg_dump of $Database failed" }
try {
  docker cp "${Container}:$inContainer" $target | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Copying the backup out of $Container failed" }
}
finally {
  docker exec $Container rm -f $inContainer | Out-Null
}

$size = (Get-Item $target).Length
if ($size -le 0) { throw "Backup file $target is empty" }
Write-Host ("Backup  {0}  {1:N0} KB" -f $target, ($size / 1KB))

$old = Get-ChildItem $OutDir -Filter "dcim-$Database-*.dump" | Sort-Object Name -Descending | Select-Object -Skip $Keep
foreach ($f in $old) {
  Remove-Item $f.FullName -Confirm:$false
  Write-Host "Removed $($f.Name) (keeping $Keep)"
}
