# DCIM
Data Centre Infrastructure Management — internal tool for white space and grey space
(UPS, generator, CRAC, PDUs, racks), with 2D/3D floor plans, heatmap and live values.

Spec: `DCIM_Baseline_Modules_v0.1.md` · Build plan: `DCIM_Build_Plan.md` · Progress: `docs/BUILD_LOG.md`

## Prerequisites
- Docker Desktop (running)
- .NET SDK 11.0.100+
- Node 24 and pnpm 11

## Ports
| Service | Address |
|---|---|
| API | http://localhost:5180 (Scalar UI at `/scalar`) |
| Web | http://localhost:5190 |
| PostgreSQL | 127.0.0.1:5442 — user `dcim` / `dcim-dev`, databases `dcim`, `dcim_test` |
| QuestDB | PG wire 127.0.0.1:8822 · console http://127.0.0.1:9010 — `admin` / `quest` |

## Run (development)
```powershell
docker compose -f docker/compose.dcim-infra.yml up -d   # databases
./scripts/reset-db.ps1                                  # create dcim + dcim_test, load schema and demo data
./scripts/dev.ps1                                       # databases → API → simulator → web
```
Stop the databases with `docker compose -f docker/compose.dcim-infra.yml down` (keeps data; add `-v` to wipe it).

Until phase 15 the app has **no login**: everything listens on 127.0.0.1 only. Do not expose it on a network.
