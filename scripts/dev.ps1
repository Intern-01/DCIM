<#
.SYNOPSIS
  Starts DCIM for development: databases → API → device simulator → web, each app in its own window.
.NOTES
  API  http://127.0.0.1:5180 (Scalar at /scalar)   Web  http://127.0.0.1:5190
  Close a window (or Ctrl+C in it) to stop that app. Databases keep running; stop them with
  docker compose -f docker/compose.dcim-infra.yml down
#>
[CmdletBinding()]
param(
  [switch]$NoSimulator,
  [switch]$NoWeb
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$shell = if (Get-Command pwsh -ErrorAction SilentlyContinue) { "pwsh" } else { "powershell" }

Write-Host "Starting databases (waits until healthy)..."
docker compose -f (Join-Path $root "docker/compose.dcim-infra.yml") up -d --wait
if ($LASTEXITCODE -ne 0) { throw "Docker compose failed. Is Docker Desktop running?" }

function Start-Window([string]$Title, [string]$WorkDir, [string]$Command) {
  $cmd = "`$Host.UI.RawUI.WindowTitle = '$Title'; Set-Location '$WorkDir'; $Command"
  Start-Process $shell -ArgumentList @("-NoExit", "-Command", $cmd) | Out-Null
  Write-Host "  started: $Title"
}

Start-Window "DCIM API :5180" $root "dotnet run --project backend/Dcim.Api"
if (-not $NoSimulator) { Start-Window "DCIM device simulator" $root "dotnet run --project backend/Dcim.DeviceSimulator" }
if (-not $NoWeb) {
  $web = Join-Path $root "web"
  if (-not (Test-Path (Join-Path $web "node_modules"))) { Push-Location $web; pnpm install; Pop-Location }
  Start-Window "DCIM web :5190" $web "pnpm dev"
}
Write-Host "API http://127.0.0.1:5180   Web http://127.0.0.1:5190" -ForegroundColor Green
