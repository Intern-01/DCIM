# DCIM
Data Centre Infrastructure Management: internal tool for white space and grey space
(UPS, generator, CRAC, PDUs, racks), with 2D/3D floor plans, heatmap, live values, dashboards and alarms.

| Document | Content |
|---|---|
| `DCIM_Baseline_Modules_v0.1.md` | Scope |
| `DCIM_Build_Plan.md` | Build plan, phases 0–15 |
| `docs/BUILD_LOG.md` | What each phase built and checked; known limits at the end |
| `docs/API.md` | Sign-in, roles, every endpoint |
| `docs/BACKUP.md` | Backup and restore |
| `docs/SIMULATOR.md` | Device simulator (Modbus, SNMP, BACnet) |

## Prerequisites
- Windows with PowerShell 7 (Windows PowerShell 5.1 works too)
- Docker Desktop, running
- .NET SDK 11.0.100+ (`global.json`)
- Node 24 and pnpm 11

## Ports
All services listen on 127.0.0.1 only.

| Service | Address |
|---|---|
| Web | http://127.0.0.1:5190 |
| API | http://127.0.0.1:5180 (Scalar reference at `/scalar`) |
| PostgreSQL | 127.0.0.1:5442, user `dcim` / `dcim-dev`, databases `dcim` and `dcim_test` |
| QuestDB | PG wire 127.0.0.1:8822, console http://127.0.0.1:9010, `admin` / `quest` |
| Device simulator | Modbus TCP 127.0.0.1:1502, SNMP 127.0.0.1:16100/udp, BACnet/IP 127.0.0.1:47809/udp |

## First run
```powershell
docker compose -f docker/compose.dcim-infra.yml up -d --wait   # databases
./scripts/reset-db.ps1                                         # drops and recreates dcim + dcim_test, loads schema and demo data
./scripts/dev.ps1                                              # databases, API, simulator, web: each in its own window
```
Open http://127.0.0.1:5190 and sign in. `reset-db.ps1` **deletes all data** in both databases: run it once, or when you want the demo data back.

Daily: `./scripts/dev.ps1` (`-NoSimulator` / `-NoWeb` to leave one out). Close a window to stop that app. Stop the databases with `docker compose -f docker/compose.dcim-infra.yml down` (keeps data; `-v` wipes it).

## Logins
| User | Role | First password |
|---|---|---|
| `admin` | Administrator | `ChangeMe!123`, or the value of `DCIM_ADMIN_PASSWORD` when the API first starts |
| `editor` | Editor | `ChangeMe!123` |
| `viewer` | Viewer | `ChangeMe!123` |

Each must choose a new password at the first sign-in (10+ characters, a letter and a digit, not the user name). These passwords are for development only.
- `admin` is created by the API at start-up when the database has no administrator.
- `editor` and `viewer` come with the demo data.
- Users, roles and location scopes: Settings › Users. Session timeout, password length, lock-out and the login banner: Settings › System.
- Locked out of every admin account: stop the API, delete the `admin` row from `users`, start the API again. A new `admin` is created with the first password.

## Tests
```powershell
dotnet test --solution backend/Dcim.slnx                  # API, against dcim_test (schema rebuilt on each run)
Set-Location web; pnpm typecheck; pnpm lint; pnpm test; pnpm build
```

## Layout
| Folder | Content |
|---|---|
| `backend/Dcim.Api` | ASP.NET Core API; `Database/DcimDb_pg.sql` (schema) `DcimSeed_pg.sql` (demo data) and `DcimDemoFloor_pg.sql` (the 200-rack demo floor, loaded after it) |
| `backend/Dcim.DeviceSimulator` | Simulated UPS, generator, CRAC, PDUs and sensors |
| `backend/Dcim.Api.Tests` | Integration tests |
| `web` | React 19 + Vite + TypeScript; Three.js through react-three-fiber |
| `docker` | PostgreSQL and QuestDB for development |
| `scripts` | `dev.ps1`, `reset-db.ps1`, `backup-db.ps1`, `restore-db.ps1` |
