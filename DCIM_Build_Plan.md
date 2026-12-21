# DCIM — Build Plan (v1.3)

**Date:** 21-Dec-2026 (v1.3: edit layout on the Visualization screen, free-orbit 3D; last three phases are dashboards → alarms → users & login) · **Builds:** the 14-module baseline in `DCIM_Baseline_Modules_v0.1.md` (v0.5)
**Team:** one developer + Claude executing step by step (overnight runs)
**Stack:** same as NexVision (see section 2). NexVision is the reference for packages and patterns, **not** for architecture size: DCIM is one API + one web app, not 30 microservices.

---

## 1. How this plan is executed

- Work **phase by phase, step by step, in order.** Each step ends with a **Done when** check. A step is not done until its check passes.
- After every phase: build backend, run backend tests, typecheck and build the frontend, and (from phase 6) open the app in the browser and screenshot the new screens.
- **Stop and leave a note** in `docs/BUILD_LOG.md` instead of guessing when: a check fails three times in a row, a decision is not covered by this plan, a package will not install, or something would touch anything outside `C:\Github\DCIM`.
- `docs/BUILD_LOG.md` gets one entry per finished step: what was built, how it was checked, anything skipped.
- **Never touch NexVision** (`C:\Github\NexVision`) or its Docker containers. Read it for reference only.
- Commits: one local git commit per finished phase **only if the developer approves it before the run**. Never push.
- For an unattended overnight run, the app's permission mode must allow file edits and commands without prompts, and Docker Desktop must be running; otherwise the run stops at the first prompt.

---

## 2. Fixed technical decisions

### 2.1 Versions (match NexVision)
| Area | Choice |
|---|---|
| .NET | SDK 11.0.100 (`global.json`, rollForward latestFeature), `net11.0` |
| Web API | ASP.NET Core minimal hosting + controllers, OpenAPI + Scalar UI (`Scalar.AspNetCore` 3.5.0) |
| ORM | EF Core 11.0.1 + `Npgsql.EntityFrameworkCore.PostgreSQL` 11.0.0 — **schema from a SQL script, no EF migrations** (NexVision pattern: `DcimDb_pg.sql` holds schema + seed) |
| Validation | FluentValidation 12.2.0 |
| Auth | JWT bearer (`Microsoft.AspNetCore.Authentication.JwtBearer` 11.0.1), passwords hashed with ASP.NET Core `PasswordHasher<T>` |
| SNMP | `Lextm.SharpSnmpLib` 12.5.9 |
| Modbus TCP | `NModbus` 3.0.83 |
| BACnet/IP | `BACnet` 4.0.0 |
| QuestDB | `net-questdb-client` 4.0.1 (ILP write) + `Npgsql` 11.0.0 (read over PG wire). Reference: `NexVision/nex-vision-engine/HistorianApi/Services/QuestDb/*` |
| Excel / CSV | `ClosedXML` (MIT) for import/export; CSV by hand |
| DXF drawings | `netDxf` (MIT) — DXF → SVG on the server |
| Tests | xUnit v3, `Microsoft.AspNetCore.Mvc.Testing`, Testcontainers not used (tests use the dev Docker DB, database `dcim_test`) |
| Frontend | React 19, Vite 8, TypeScript, Tailwind CSS v4 (CSS-first `@theme`), TanStack Query 5, TanStack Table, React Router 8, ECharts 6, react-hook-form + yup, lucide-react, @mdi/js, dayjs, sonner (toasts), xlsx |
| 3D | three 0.184, @react-three/fiber 9, @react-three/drei 10 |
| PDF background | `pdfjs-dist` — renders page 1 of an uploaded PDF to PNG in the browser before upload |
| Package manager | pnpm (installed 11.21), Node 24 (installed) — do **not** copy NexVision's `engines` pin (Node 26) |

### 2.2 Ports (chosen to avoid every NexVision port)
| Service | Port |
|---|---|
| DCIM API | `http://localhost:5180` (Scalar UI at `/scalar`) |
| DCIM web (Vite dev) | `http://localhost:5190` |
| PostgreSQL (Docker `dcim-postgres`) | `127.0.0.1:5442` → 5432, user `dcim` / `dcim-dev`, databases `dcim`, `dcim_test` |
| QuestDB (Docker `dcim-questdb`) | PG wire `127.0.0.1:8822` → 8812, HTTP/ILP + console `127.0.0.1:9010` → 9000, user `admin` / `quest` |
| Device simulator — Modbus TCP | `127.0.0.1:1502` |
| Device simulator — SNMP agent | `127.0.0.1:16100` (UDP) |
| Device simulator — BACnet/IP | `127.0.0.1:47809` (UDP) |

Connection strings use `127.0.0.1`, never `localhost` (NexVision found a 2 s IPv6 delay per connection on Windows).

### 2.3 Architecture
```
C:\Github\DCIM
├─ DCIM_Baseline_Modules_v0.1.md      module spec (v0.5)
├─ DCIM_Build_Plan.md                 this file
├─ docs/  BUILD_LOG.md · ui-references/ · API.md (generated list of endpoints)
├─ docker/compose.dcim-infra.yml      postgres + questdb
├─ scripts/  reset-db.ps1 · dev.ps1 · backup-db.ps1
├─ global.json                       .NET SDK pin + test runner
├─ backend/
│  ├─ Directory.Build.props · Dcim.slnx
│  ├─ Dcim.Api/                       ONE web API, modules as folders
│  │  ├─ Program.cs
│  │  ├─ Database/  DcimDbContext.cs · Entities/*.cs · DcimDb_pg.sql (schema) · DcimSeed_pg.sql (demo data)
│  │  ├─ Common/    paging, errors (ProblemDetails), current-user, audit interceptor, file storage
│  │  └─ Modules/
│  │     ├─ Auth/ Users/ Locations/ Models/ Assets/ Racks/ Power/ FloorPlans/
│  │     ├─ Collection/  (M09: drivers + polling service)
│  │     ├─ Telemetry/   (QuestDB writer/reader, latest-value cache)  (M10, M11)
│  │     ├─ Alarms/      (M13)
│  │     ├─ Dashboard/   (M15)   Reports/ (M21)   Admin/ (M25)
│  │     each module: <X>Controller.cs · <X>Service.cs · <X>Dtos.cs · <X>Validators.cs
│  ├─ Dcim.Api.Tests/                 xUnit v3
│  └─ Dcim.DeviceSimulator/           console app: fake UPS, generator, CRACs, PDUs, sensors
└─ web/                               React app
   └─ src/
      ├─ app/        router, layout (top tabs), providers (Query, Auth)
      ├─ shared/     api/ (apiFetch + JWT) · ui/ · table/ (DataTable) · charts/ (EChart) · three/ · format.ts · thresholds.ts
      └─ modules/<name>/  api.ts · hooks.ts · pages/*.tsx · components/*.tsx
```
- **Responses:** bare JSON payloads (camelCase); errors as RFC 7807 ProblemDetails; lists as `{ items, total, page, pageSize }`.
- **Live values:** the browser polls `GET /api/telemetry/latest` every 5 s (TanStack Query `refetchInterval`). No SignalR in the baseline.
- **Files** (images, attachments, backgrounds): stored on disk under `backend/Dcim.Api/storage/` (git-ignored), path in the database.
- **Time:** stored in UTC; shown in the site's timezone.

---

## 3. Data model (PostgreSQL, `DcimDb_pg.sql`)

All tables: `id bigint generated always as identity primary key`, `created_at timestamptz default now()`, `updated_at timestamptz` unless stated. snake_case names. Enums stored as `text` with a `check` constraint.

| Table | Columns (besides id / timestamps) |
|---|---|
| `users` | username (unique), full_name, email, mobile, password_hash, role (`admin`/`editor`/`viewer`), is_active, last_login_at |
| `user_location_scopes` | user_id → users, location_id → locations (no rows = all sites) |
| `locations` | code, name (unique), level (`site`/`building`/`floor`/`room`), parent_id → locations, space_type (`white`/`grey`/`other`), can_contain_assets, timezone (IANA, default `Asia/Singapore`), status (`active`/`inactive`), country, street, city, state, postal_code, latitude, longitude, area_m2, length_m, width_m, raised_floor_height_m, power_capacity_kw, cooling_capacity_kw · unique(parent_id, code) |
| `rows` | room_id → locations, name, aisle_type (`hot`/`cold`/`none`) |
| `makes` | name (unique) |
| `models` | make_id → makes, name, item_class, mounting (`rackable`/`zero_u`/`shelf`/`free_standing`/`none`), ru_height, height_mm, width_mm, depth_mm, weight_kg, nameplate_w, typical_w, psu_count, total_u (cabinets), front_image_path, rear_image_path, is_company_standard · unique(make_id, name) |
| `model_point_templates` | model_id → models, name, role (section 3.1), address, data_type (`int16`/`uint16`/`int32`/`uint32`/`float32`/`counter`/`gauge`/`real`/`enum`), scale, offset, unit, default_low, default_high, default_severity |
| `model_power_port_templates` | model_id → models, name, port_index, kind (`inlet`/`outlet`), connector |
| `items` | name, alias, item_class (section 3.2), model_id → models, location_id → locations (room), cabinet_id → items (null if not in a rack), u_position, face (`front`/`back`), rails (`front`/`back`/`both`), zero_u_side (`left`/`right`), sensor_position (`front_top`/`front_mid`/`front_bottom`/`rear_top`/`rear_mid`/`rear_bottom`/`room`), grid_col, grid_row, rotation_deg (0/90/180/270), serial_no, asset_tag, function, owner, department, customer, hostname, mgmt_ip, budgeted_w, status (`planned`/`installed`/`powered_off`/`storage`/`archived`), po_no, purchase_date, install_date, warranty_expiry, vendor, custom_fields jsonb |
| `cabinet_details` | item_id (PK → items), total_u (default 42), max_weight_kg, power_limit_kw, row_id → rows |
| `power_equipment_details` | item_id (PK → items), rating_kva, rating_kw, input_voltage, output_voltage, phase (1/3), redundancy_group, fuel_tank_l, rating_a, metered |
| `power_ports` | item_id → items, name, port_index, kind (`inlet`/`outlet`), connector, budgeted_w |
| `power_links` | source_item_id → items, source_port_id → power_ports (null), load_item_id → items, load_port_id → power_ports (null), feed (`A`/`B`), status (`planned`/`installed`) |
| `reservations` | cabinet_id → items, u_from, u_to, face, reserved_for, requested_by, expires_at |
| `attachments` | owner_type (`item`/`location`), owner_id, file_name, stored_path, content_type, size_bytes, kind (`photo`/`datasheet`/`manual`/`warranty`/`other`), description, uploaded_by |
| `custom_field_defs` | label, field_type (`text`/`textarea`/`number`/`date`/`checkbox`/`select`/`multiselect`), options jsonb, item_classes text[], is_required, is_unique, display_order |
| `picklists` | list_type (`function`, `department`, `customer`, `vendor`, …), value, sort_order |
| `required_fields` | item_class, field_name |
| `floor_plans` | room_id (unique → locations), length_m, width_m, tile_size_m (default 0.6), origin_corner (`top_left`…), background_path, background_type (`png`/`jpg`/`pdf`/`dxf`/`dwg`), background_png_path, calib_x1, calib_y1, calib_x2, calib_y2, calib_distance_m, background_opacity, show_background |
| `device_connections` | item_id → items, protocol (`snmp`/`modbus`/`bacnet`), host, port, snmp_version (`v1`/`v2c`/`v3`), community, v3_user, v3_auth_proto, v3_auth_secret, v3_priv_proto, v3_priv_secret, modbus_unit_id, bacnet_device_instance, poll_interval_s (default 30), timeout_ms (3000), retries (1), enabled, comm_status (`unknown`/`online`/`offline`), last_success_at, last_error |
| `points` | device_connection_id → device_connections, item_id → items, name, role, address, data_type, scale (1), offset (0), unit, log_interval_s (60), enabled, last_value double, last_text, last_ts, quality (`good`/`bad`/`stale`) |
| `alarm_rules` | point_id → points, condition (`above`/`below`/`equals`/`not_equals`), threshold, delay_s (default 60), severity (`critical`/`warning`), message, enabled |
| `alarms` | rule_id → alarm_rules (null), point_id → points (null), device_connection_id (null), kind (`threshold`/`comm_loss`), severity, message, value, raised_at, acknowledged_at, acknowledged_by, cleared_at, state (`active`/`cleared`), comment |
| `notification_recipients` | location_id → locations (site), name, email, mobile, min_severity, email_enabled, sms_enabled |
| `settings` | key (PK), value — smtp_*, sms_*, retention_raw_days (90), thresholds for colour modes |
| `audit_log` | ts, user_id, username, entity_type, entity_id, action (`create`/`update`/`delete`/`login`), field, old_value, new_value, ip |

Secrets (`community`, `v3_*_secret`, SMTP password) are encrypted with ASP.NET Core Data Protection before saving.

**QuestDB** (created at API start-up over PG wire, because auto-create is off):
```sql
CREATE TABLE IF NOT EXISTS point_values (point_id INT, value DOUBLE, ts TIMESTAMP)
  TIMESTAMP(ts) PARTITION BY DAY WAL;
```
Trend query: `SELECT ts, avg(value), min(value), max(value) FROM point_values WHERE point_id = $1 AND ts BETWEEN $2 AND $3 SAMPLE BY <bucket> ALIGN TO CALENDAR`. A daily job drops partitions older than `retention_raw_days`.

### 3.1 Point roles (drive icons, colours and dashboards)
`temperature` · `humidity` · `leak` ·
`crac_status` · `crac_supply_temp` · `crac_return_temp` · `crac_alarm` ·
`ups_mode` · `ups_load_pct` · `ups_battery_pct` · `ups_runtime_min` · `ups_input_v` · `ups_output_v` · `ups_output_a` · `ups_frequency` · `ups_output_kw` · `ups_alarm` ·
`gen_status` · `gen_mode` · `gen_fuel_pct` · `gen_battery_v` · `gen_run_hours` · `gen_output_v` · `gen_output_a` · `gen_output_kw` · `gen_frequency` · `gen_engine_temp` · `gen_oil_pressure` · `gen_alarm` ·
`pdu_inlet_a` · `pdu_voltage` · `pdu_kw` · `pdu_kva` · `pdu_pf` · `pdu_kwh` · `other`

Enum meanings (stored as numbers, shown as text): `ups_mode` 1 Online · 2 On battery · 3 Bypass · 4 Fault · `gen_status` 0 Stopped · 1 Running · 2 Fault · `gen_mode` 0 Off · 1 Manual · 2 Auto · `crac_status` 0 Off · 1 On · `leak` 0 Normal · 1 Leak.

### 3.2 Item classes
`cabinet` · `server` · `network` · `storage` · `rack_pdu` · `floor_pdu` · `ups` · `generator` · `crac` · `sensor` · `passive` (blanking panel, cable manager, shelf, patch panel)

---

## 4. API (all under `/api`; open on 127.0.0.1 until phase 15, then JWT required except login)

Roles: **viewer** = GET only · **editor** = viewer + create/update/delete assets, placement, power links, acknowledge alarms · **admin** = everything incl. users, settings, devices, alarm rules. Location scope filters every list.

| Module | Endpoints |
|---|---|
| Auth (M24) | `POST /auth/login` → `{token, user}` · `GET /auth/me` · `POST /auth/change-password` |
| Users (M24) | `GET/POST /users` · `PUT/DELETE /users/{id}` · `PUT /users/{id}/scopes` |
| Locations (M01) | `GET /locations/tree` · `GET/POST /locations` · `GET/PUT/DELETE /locations/{id}` · `GET/POST /locations/{roomId}/rows` · `PUT/DELETE /rows/{id}` |
| Models (M03) | `GET/POST /makes` · `GET /models?class&search&page&pageSize` · `POST /models` · `GET/PUT/DELETE /models/{id}` · `POST /models/{id}/image?face=front|rear` · `GET/PUT /models/{id}/point-templates` · `GET/PUT /models/{id}/power-port-templates` |
| Assets (M02) | `GET /items?search&class&status&locationId&cabinetId&page&pageSize&sort` · `POST /items` · `GET/PUT/DELETE /items/{id}` · `POST /items/{id}/clone` `{count, withContents}` · `PATCH /items/bulk` `{ids, changes}` · `GET /items/import-template` · `POST /items/import` (xlsx/csv, dry-run flag) · `GET /items/export?…` (xlsx/csv) · `GET /items/{id}/history` · `GET/POST /items/{id}/attachments` · `GET/DELETE /attachments/{id}` |
| Racks (M04) | `GET /racks/{id}/elevation` (items by U and face, zero-U, reservations, summary) · `PUT /items/{id}/rack-position` `{cabinetId, uPosition, face}` (rejects overlaps) · `GET /racks/{id}/summary` · `GET/POST /racks/{id}/reservations` · `DELETE /reservations/{id}` |
| Power (M05) | `GET /power/links?itemId` · `POST /power/links` · `DELETE /power/links/{id}` · `GET /power/trace/{itemId}` (path up to generator) · `GET /power/downstream/{itemId}` (racks/items fed) · `GET /power/warnings?locationId` (A and B on same UPS, missing feed) · `GET /power/tree?locationId` |
| Floor plan (M14) | `GET/PUT /floorplans/{roomId}` · `GET /floorplans/{roomId}/unplaced` (cabinets/equipment in this room's location with no tile) · `POST /floorplans/{roomId}/placements` (`{itemId}` or `{newItem:{name, modelId, rowName, status, customer, powerLimitKw}}` + tile, rotation, front) · `PATCH/DELETE /floorplans/{roomId}/placements/{itemId}` (move/rotate/remove from plan, the asset stays) · `POST /floorplans/{roomId}/background` (png/jpg/pdf+png/dxf/dwg) · `GET /floorplans/{roomId}/background` · `GET /floorplans/{roomId}/scene` (grid + every placed object with live values, colours inputs, alarm state) · `PUT /items/{id}/placement` `{gridCol, gridRow, rotationDeg}` |
| Collection (M09) | `GET/POST /devices` · `GET/PUT/DELETE /devices/{id}` · `POST /devices/{id}/test` (one read of every point, returns values or errors) · `POST /devices/{id}/apply-template` (creates points from the model) · `GET /points?deviceId&itemId&role` · `POST/PUT/DELETE /points/{id}` |
| Telemetry (M10, M11) | `GET /telemetry/latest?locationId | itemIds` · `GET /telemetry/trend?pointIds&from&to&bucket` · `GET /telemetry/export?pointIds&from&to` (csv) |
| Alarms (M13) | `GET /alarms/active?locationId` · `GET /alarms/history?locationId&from&to&severity&page` · `POST /alarms/{id}/ack` `{comment}` · `GET/POST /alarm-rules` · `PUT/DELETE /alarm-rules/{id}` · `GET/POST /notification-recipients` · `PUT/DELETE /notification-recipients/{id}` · `POST /notifications/test` |
| Dashboard (M15) | `GET /dashboard/overview` · `/inventory` · `/space` · `/power` · `/environment` · `/alarms` — each `?locationId` |
| Reports (M21) | `GET /reports/assets.xlsx|.csv?…` · `GET /reports/alarms.csv?…` · rack elevation print = browser print page |
| Admin (M25) | `GET/POST/PUT/DELETE /picklists` · `/custom-fields` · `GET/PUT /required-fields/{class}` · `GET/PUT /settings` · `GET /audit?entityType&entityId&user&from&to&page` · `GET /health` (no auth) |

---

## 5. Screens (web, dcTrack-style top tabs)

Top bar: logo · tabs **Dashboard · Visualization · Assets · Power · Monitoring · Events · Reports · Settings** · location picker · quick search (name, serial, asset tag, IP) · user menu. Light theme for pages; the 3D scene keeps its own light look (reference 2) with heatmap colours (reference 4).

| Route | Screen |
|---|---|
| `/login` | Login page |
| `/dashboard/:page` | Overview · Inventory · Space · Power (UPS, generator, rack kW) · Environment · Alarms. `/dashboard/noc` = full-screen rotating pages |
| `/visualization` | **Floor map** (reference 3 layout): left panel = colour-mode legend with draggable thresholds + per-rack data table; centre = 3D scene (toggle 2D); right panel = elevation of the selected rack. Toolbar: room picker, 3D/2D, Home, zoom, Isolate row, Colour mode (Status · Temperature · Power · U used), Heatmap (Off · Temperature · Humidity), Layers (Racks · Power · Sensors · Background), Refresh. Click a rack → **Rack pop-up** (reference 1). Click a sensor → trend chart. Click UPS/PDU → highlight racks it feeds | **Edit layout** mode (Admin/Editor): palette + unplaced cabinets list, click a tile to place, link to an existing asset or create a new one, collision check; see phase 7.
| `/assets` | Items list: search, filters (class, status, location), sortable columns, column chooser, paging, bulk edit, export, import |
| `/assets/new`, `/assets/:id` | Item page (dcTrack layout): header actions (Edit, Save, Clone, Delete, Status); panels **Hardware · Identity · Placement · Status**; tabs **Power · Monitoring · Asset info · Custom fields · Attachments · History**; right side = rack elevation with this item highlighted |
| `/power` | Power chain tree (Generator → UPS → Floor PDU → Rack PDU → loads), link editor, warnings list |
| `/monitoring` | Devices list with comm status; device page = connection settings, Test button, points table with live values; per-point trend |
| `/events` | Active alarms (ack) and alarm history with filters and CSV export |
| `/reports` | Asset export, alarm export, trend export, rack elevation print |
| `/settings/*` | Locations tree editor · **Floor plan room setup** (size, tile, background, calibration; placing equipment is done on Visualization) · Models library · Users · Custom fields & pick-lists & required fields · Alarm rules · Notification recipients & SMTP/SMS · Data retention · Audit log |

---

## 6. Phases and steps

Order agreed 21-Dec-2026: **visualization first** (2D floor map with Edit layout, 3D view, heatmap, rack pop-up, grey space), then configuration, assets, power, monitoring and reports. The last three phases are **dashboards (third last) → alarms (second last) → users, roles and login (last)**. The clickable mockup (canvas "DCIM wireframes") is the UI reference for every screen.

### Phase 0 — Repository and infrastructure
- **0.1** `git init`; `.gitignore` (bin, obj, node_modules, dist, storage, `.env*`, `*.user`, `.vs`). `README.md` with how to run.
  **Done when:** `git status` shows only intended files.
- **0.2** `docker/compose.dcim-infra.yml`: `postgres:18-alpine` (`dcim-postgres`, 5442) and `questdb/questdb:9.4.3` (`dcim-questdb`, 8822/9010) with health checks, json-file log cap (20m × 5), named volumes `dcim-dev-*`, network `dcim-dev`, ports bound to 127.0.0.1. QuestDB env copied from NexVision (auto-create off, log level ERROR).
  **Done when:** `docker compose -f docker/compose.dcim-infra.yml up -d` → both containers healthy; `psql` connects on 5442; QuestDB console answers on 9010.
- **0.3** `global.json` (repo root, so `dotnet build`/`dotnet test` work from the root; test runner = Microsoft.Testing.Platform), `backend/Directory.Build.props` (net11.0, nullable, implicit usings, LangVersion latest), `Dcim.slnx` with `Dcim.Api`, `Dcim.Api.Tests`, `Dcim.DeviceSimulator`.
  **Done when:** `dotnet build backend/Dcim.slnx` succeeds with 0 errors; `dotnet test --solution backend/Dcim.slnx` passes.
- **0.4** `web/` scaffold: Vite React TS, Tailwind v4, all packages from 2.1, path alias `@/` → `src/`, dev port 5190, `.env.development` `VITE_API_URL=http://localhost:5180`. Scripts: `dev`, `build`, `typecheck`, `lint` (oxlint), `test` (vitest).
  **Done when:** `pnpm build` and `pnpm typecheck` pass; dev server serves a blank page on 5190.
- **0.5** `scripts/reset-db.ps1` (drop/create `dcim` and `dcim_test`, run `DcimDb_pg.sql` then `DcimSeed_pg.sql`), `scripts/dev.ps1` (infra up → API → simulator → web).

### Phase 1 — Backend foundation (M25 core, no login yet)
- **1.1** `Program.cs`: controllers, ProblemDetails, CORS for 5190, OpenAPI + Scalar, Data Protection (keys in `storage/keys`), health check (Postgres + QuestDB), request logging.
- **1.2** `DcimDb_pg.sql` with **every table in section 3**, foreign keys, indexes (items: location_id, cabinet_id, status, item_class, name; points: device_connection_id, item_id, role; alarms: state, raised_at). EF entities + `DcimDbContext` mapping (snake_case).
- **1.3** Audit: EF `SaveChangesInterceptor` writes one `audit_log` row per changed field (create/update/delete) with user and IP. Until logins exist (phase 15) the user is recorded as `system`.
- **1.4** Paging/sorting helper; file storage service.
- **1.5** No login yet: the API has no authentication until phase 15 and listens on 127.0.0.1 only. Every controller still gets an `[Authorize(Policy = …)]` placeholder attribute wired to an "allow all" policy, so phase 15 only has to switch the policies on.
  **Done when (phase):** tests pass for audit row on item create/update; `/scalar` lists the endpoints; `/api/health` returns Healthy.

### Phase 2 — Locations, models, assets, racks (M01, M02, M03, M04)
- **2.1** Locations CRUD + tree + rows; rules: code unique within parent, name unique, a location with children cannot contain assets, delete blocked if it has items (except planned).
- **2.2** Makes/models CRUD, image upload (png/jpg ≤ 2 MB), point templates, power-port templates; `total_u` for cabinet models (default 42).
- **2.3** Items CRUD: required fields (name, model, class, location) + admin-defined required fields; custom fields validated by type; status rules (installed item cannot be deleted → archive first). Creating an item copies the model's power-port templates into `power_ports`; a cabinet creates `cabinet_details`; UPS/generator/PDU create `power_equipment_details`.
- **2.4** Rack placement rules: item must fit (`u_position + ru_height - 1 ≤ total_u`), no overlap on the same face (`both` rails block both faces), zero-U and shelf items exempt from U overlap; blanking panels/cable managers are normal 1U passive items.
- **2.5** Elevation + summary: U capacity, used/free U, largest contiguous free U, item count, budgeted W vs power limit, measured kW (from telemetry, filled in phase 5), weight vs max, amps capacity vs actual, BTU/h (= W × 3.412) capacity vs actual; reservations.
- **2.6** Clone (single, ×N, cabinet with contents → new names `<name>-copy-n`), bulk patch, history (from audit), attachments (≤ 20 MB, kinds).
- **2.7** Import/export: xlsx template with one sheet per class group; dry-run returns row-level errors; real run is all-or-nothing in one transaction.
  **Done when:** tests cover overlap rejection, fit check, clone with contents, import dry-run errors, required custom field; elevation of a seeded rack returns correct used/free U.

### Phase 3 — Floor plan data + demo data (M14 backend)
- **3.1** Floor plan GET/PUT; grid = `ceil(length/tile)` columns × `ceil(width/tile)` rows; labels A…Z, AA… for columns, 1…n for rows.
- **3.2** Background upload: png/jpg stored as is; pdf → stored + browser-rendered PNG uploaded alongside; dxf → converted to SVG with netDxf and stored; dwg → stored and marked "convert to DXF/PDF to display" (no free .NET DWG reader; recorded as a known limit).
- **3.3** Placement endpoint with collision check (two free-standing objects or racks may not share a tile; footprint in tiles = ceil(width/tile) × ceil(depth/tile), swapped at 90°/270°).
- **3.4** Scene endpoint: grid, background info, every placed item with class, footprint, rotation, height (racks: total_u × 44.45 mm + 100 mm), status, alarm state, and for racks: U used %, budgeted kW, measured kW, power limit, max inlet temperature; for sensors: position, latest temperature/humidity; for UPS/generator/CRAC: key live values.
- **3.x Built in phase 3 (21-Dec-2026):** all floor plan endpoints in section 4 (including placements and `PUT /items/{id}/placement`, which phase 7 only puts a UI on). Conventions: grid_col/grid_row = top-left tile of the rotated footprint; rotation 0 = front faces higher rows; sensors are pins (no tiles) and may also sit in racks (mounting `none`, sensor position, no U). The seed header holds the simulator address map phase 4 must answer (SNMP 16100, enterprise 1.3.6.1.4.1.55555; Modbus 1502 units 1–4; BACnet 47809 device 1002).
- **3.5** Demo seed `DcimSeed_pg.sql`: site "HQ Data Centre" → Building "Main" → Floor "L1" → rooms **Data Hall 1** (white, 12 × 9 m, 2 rows × 10 racks of 42U, 2 CRACs, 1 temperature/humidity sensor per rack front + 4 room sensors), **UPS Room** (grey, 6 × 6 m, 2 UPS, 2 floor PDUs), **Generator Yard** (grey, 8 × 5 m, 1 generator); ~15 models; 5–10 items per rack incl. blanking panels and cable managers; 2 metered rack PDUs per rack (A/B) wired to the floor PDUs and UPS; one deliberately mis-wired rack; devices pointing at the simulator. (Users `admin`, `editor`, `viewer` are seeded in phase 15.)
  **Done when:** `scripts/reset-db.ps1` loads the demo data; scene for the seeded data hall returns all racks with values; placement collision returns 409.

### Phase 4 — Device simulator and data collection (M09)
- **4.1** `Dcim.DeviceSimulator`: Modbus TCP slave on 1502 (NModbus) with unit IDs 1–2 = UPS, 3 = generator, 4–5 = CRAC; SNMP agent on 16100 (SharpSnmpLib) answering OIDs for every seeded temperature/humidity sensor and rack PDU (kW, A, V, kWh); BACnet/IP device on 47809 with a few analog values (one CRAC). Values move realistically (slow drift + noise, daily cycle; rack temps 20–30 °C with two deliberate hot spots; UPS goes on battery for 2 minutes every 30 minutes; generator runs while UPS is on battery). Register/OID map in `docs/SIMULATOR.md`.
- **4.2** Driver interface `IProtocolDriver.ReadAsync(connection, points) → values/errors`; implementations: SNMP (v1/v2c/v3 GET, batching up to 20 OIDs), Modbus TCP (holding/input registers, data types and word order, batching contiguous registers), BACnet/IP (ReadProperty present-value). Pattern references: `NexVision/.../ModbusApi/Services/ModbusPollingClient.cs`, `SnmpApi/Services/SnmpAgentClient.cs`, `BacnetApi`.
- **4.3** `PollingService` (BackgroundService): one loop per device on its interval, max 16 concurrent, timeout + retries; applies scale/offset; updates `points.last_*` and an in-memory latest-value cache; marks device online/offline (offline after 3 failed polls).
- **4.4** QuestDB writer: buffered ILP sender, flush every 5 s or 1,000 rows; table created at start-up; writes a value when it changes or every `log_interval_s`.
- **4.5** Device endpoints + `test` + `apply-template`.
  **Done when:** with the simulator running, all seeded devices are online, `points.last_value` changes every poll, QuestDB `SELECT count() FROM point_values` grows, stopping the simulator turns devices offline within 3 polls.

### Phase 5 — Telemetry: UPS, generator, environment (M10, M11)
- **5.1** `latest` endpoint (from cache, by location or items), `trend` (SAMPLE BY bucket chosen from range: ≤ 6 h → 1 m, ≤ 3 d → 10 m, ≤ 31 d → 1 h, else 1 d), `export` CSV.
- **5.2** Derived values: rack measured kW = sum of its rack PDUs' `pdu_kw`; rack max inlet temp = max of its front sensors; room average/max temperature and humidity; feed these into elevation summary (2.5) and scene (3.4).
- **5.3** Retention job (daily): drop QuestDB partitions older than `retention_raw_days`.
  **Done when:** trend for one sensor over the last hour returns ~60 buckets; rack measured kW appears in the scene.

### Phase 6 — Frontend shell
- **6.1** `apiFetch` (base URL, ProblemDetails → toast), TanStack Query provider. JWT header, 401 handling and protected routes are added in phase 15.
- **6.2** Layout with top tabs, location picker, quick search, user menu. **Look and feel follows E3MS v1** (developer's request 21-Dec-2026; reference `docs/reference/e3ms-v1-chart-dialog.png`) so it reads as established commercial software, not a startup app: near-black logo block and dark charcoal navigation (#1f2a33 / #2b3640) with the active item in solid blue (#2f7fb8); white page header with a large dark page title (e.g. FLOOR MAP) and the toolbar controls at the right (refresh interval select, layout buttons, "Logged in as Admin" with avatar); grey sub-tab strip under the header (active tab = bold, underlined blue link text); light grey (#e9ecef) workspace with white cards that have a 3 px blue top border, bold title and small grey icon buttons (download, full screen, pop-out, settings) at top right; forms in two label/field columns with **bold right-aligned labels**, red `*` for required, square-ish 2 px radius inputs and selects with a thin grey border, fixed widths; modal dialogs large and white with a close × at top right and a right-hand panel for trees (e.g. point tree with folder icons and +/− expanders); grid tables with bold header row and a thin rule; small "Add New" tile buttons with a + icon; "Powered by" mark bottom right. Navigation stays a **top bar** (decided 21-Dec-2026), styled in the same dark charcoal with the active tab in solid blue. Keep: 13 px base font (Segoe UI / system), white breadcrumb bar, status bar at the bottom (API, devices online, site time, version); status colours green/amber/red; temperature scale blue → green → yellow → red.
- **6.3** Shared kit: `DataTable` (TanStack Table: server paging, sort, column chooser saved in localStorage), form controls, `Drawer`, `Modal`, `StatusBadge`, `Led`, `EChart` wrapper, `ThresholdLegend`.
  **Done when:** tabs navigate, screenshot taken of the empty Visualization tab (the landing page until the dashboard exists).

### Phase 7 — Edit layout on the Visualization screen (M14, 2D) — first screen built
The floor map **is** the editor: there is no separate editor page. Mockup: the "Visualization · 2D floor map" artboard, button **Edit layout**.
- **7.1** Settings › Floor plan = room setup only: length, width, tile size → grid preview; background upload (image, PDF rendered with pdfjs, DXF/DWG), two-point calibration, opacity.
- **7.2** Visualization 2D floor map (SVG): grid with column letters / row numbers, racks and equipment drawn from the scene API, colour mode + heatmap overlay, click rack → elevation panel.
- **7.3** **Edit layout** toggle (Admin/Editor only; hidden for viewers once roles exist in phase 15): amber edit bar (Undo, Redo, Save layout, Cancel); left panel switches to a **palette** (New rack, UPS, Floor PDU, CRAC, Sensor, Generator) and **Cabinets not on the floor plan** list (assets with this location and no tile, each with a Place button).
- **7.4** Placing: pick from the palette → ghost outline follows the clicked tile with the footprint from the model (e.g. 600 × 1200 mm = 1 × 2 tiles at 0.6 m), rotated 0/90/180/270; red dashed + "Taken" if it overlaps or leaves the room.
- **7.5** Link panel (right): **Pick existing asset** (drop-down of unplaced assets of that class) or **Create new asset** (name, model, row, status, customer, power limit). Place → `POST /placements` creates the item if new, sets location + tile + rotation + front, writes audit rows. Rack appears in 2D at once and in 3D on the next scene load.
- **7.6** Edit placed objects: click → Move (click new tile), Rotate, Remove from plan (asset kept, goes back to the unplaced list); keyboard R = rotate, Esc = cancel, Del = remove.
- **7.7** From the asset side: Item page › Placement panel has **Place on floor plan**, which opens Visualization in edit mode with that item ready to drop.
- **7.8** Rules (server-side): no overlaps, one placement per item, footprint inside the room, only racks/floor equipment can be placed; every change audited.
  **Done when:** in the seeded room, place an unplaced cabinet from the list and create a new rack from the palette; both appear in the asset list with the right tile; overlap is refused with a clear message; move, rotate and remove work; reload shows the same layout; screenshot of edit mode.

### Phase 8 — 3D visualization, heatmap, rack pop-up (M14 3D, M11, M04)
- **8.1** Scene: floor plane sized from the grid with tile lines (reference 2), optional background texture, soft lighting, north arrow. **Fully interactive camera** (drei `OrbitControls`): left-drag orbits 360°, tilt from straight-down top view to eye level (polar 0–88°), right-drag / Shift-drag pans, wheel and +/− zoom, damping on. On-screen nav pad (▲▼◀▶ ⌂ + −) and view presets Top (2D) · Isometric · Front · Back · Left · Right; ⟳ 360° auto-spin toggle; touch: one finger orbit, two finger pan/pinch zoom.
- **8.2** Objects: racks as boxes (width/depth from model, height from U), labelled tops; UPS/generator/CRAC/floor PDU as boxes with class colours; sensors as pins (reference 4) with value labels (drei `Html`); alarm state → red pulsing pin/outline (wired up in phase 12).
- **8.3** Colour modes: Status · Temperature · Power % · U used % with `ThresholdLegend` (draggable low/high, reference 3) and per-rack value badges (`Actual x of y kW`, temperature).
- **8.4** Heatmap: inverse-distance-weighted interpolation (power 2) of sensor values over the grid at tile resolution, smoothed into a canvas texture on the floor (blue 18 °C → green → yellow → red 32 °C); humidity variant; updates with live values.
- **8.5** Interaction: hover tooltip; click rack → Rack pop-up (8.6) and right-panel elevation; click sensor → trend modal; Isolate row; 2D toggle (the phase 7 floor map with the same colours/heatmap); **Edit layout** in 3D switches to 2D edit mode.
- **8.6** Rack pop-up (mockup: Viz3D artboard) (reference 1): left = item list (name, type, U) + rack summary table with LEDs; right = 3D rack (frame, items as slabs at their U, model front image as texture if present, colour by class) that the user can drag to turn to any angle, with Front / Back buttons.
- **8.7** Grey-space rooms: UPS room and generator yard in 2D and 3D with live values on the icons (UPS mode/load/battery/runtime, generator status/mode/fuel), click → live panel.
  **Done when:** screenshots show the data hall in 3D with heatmap on, rack colour by temperature with the two simulator hot spots visible, the rack pop-up open, and the grey-space rooms (UPS room, generator yard) with live UPS/generator values.

### Phase 9 — Settings screens (dcTrack-style configuration)
- **9.1** Locations tree editor (add/edit/delete site, building, floor, room; space type; rows).
- **9.2** Models library (list + editor with image upload, point templates, power-port templates).
- **9.3** Custom fields, pick-lists, required fields; SMTP/SMS gateway settings; retention; audit log viewer. (Alarm rules and recipients come in phase 14; users and roles in phase 15.)
  **Done when:** every settings page loads seeded data, a new room and model can be created and appear in pickers.

### Phase 10 — Assets screens (M02, M04)
- **10.1** Items list (filters, sort, columns, paging, bulk status/field edit, export, import wizard with dry-run report).
- **10.2** Item page: panels Hardware/Identity/Placement/Status; tabs Power (ports + links), Monitoring (points + live values + trend), Asset info, Custom fields, Attachments, History.
- **10.3** Rack elevation component (SVG): front/back, U numbers, items coloured by class, planned items with red outline, zero-U strips at the sides, reservations hatched, drag-and-drop to a new U with server validation, image view when model images exist; rack summary panel with LEDs (green < 80 %, amber 80–95 %, red > 95 % — thresholds in settings).
  **Done when:** create a server in a seeded rack via the UI, drag it to another U, see the history entry, export the list to xlsx.

### Phase 11 — Power chain: backend and screens (M05)
- **11.1** Power links CRUD; validation: no self-link, no cycles, source must be generator/ups/floor_pdu/rack_pdu, load port must belong to load item, a port has at most one upstream link.
- **11.2** Trace (walk upstream to the top), downstream (walk down; return affected racks and items), tree for a location.
- **11.3** Warnings: server/rack whose A and B feeds trace to the same UPS; rack with only one feed; rack PDU with no upstream.
  **Done when:** tests for cycle rejection, trace of a seeded server returns `Server → RackPDU-A → FloorPDU-1 → UPS-1 → Generator-1`, warning raised for a deliberately mis-wired seed rack.
- **11.4** Power tree view; link editor (pick source item/port → load item/port, feed A/B); warnings list with links to items.
- **11.5** Floor plan: click a UPS or PDU in 2D/3D → highlight the racks it feeds.
  **Done when:** trace of a server shows the full path; a mis-wired seed rack appears in warnings.

### Phase 12 — Monitoring screens, reports, backup (M09/M10/M11 UI, M21, M25)
- **12.1** Monitoring pages: device connections (list + form with SNMP / Modbus / BACnet fields), points with live values, test read, apply model template, trend charts.
- **12.2** Reports page: asset export, trend export, rack elevation print (print CSS). Alarm export is added in phase 14.
- **12.3** `scripts/backup-db.ps1` (pg_dump from the container to `backups/` with date, keep last N) and restore instructions.
  **Done when:** every seeded device shows online with live values; a trend chart and an asset export download; a backup file is written and restores into `dcim_test`.

### Phase 13 — Dashboards (third last) (M15)
- **13.1** Dashboard API aggregates (counts by class/status, U used/free per room and rack, UPS load/battery/mode, generator status/fuel, rack budget vs measured kW, room temp/RH trends, hottest racks). Alarm widgets show "No alarms yet" until phase 14.
- **13.2** Pages Overview, Inventory, Space, Power, Environment, Alarms with ECharts (line, bar, pie, gauge, value tiles); location filter + time range; click a rack bar → rack pop-up. **Grey-space first:** Overview leads with UPS and generator tiles.
- **13.3** NOC mode (full screen, auto-refresh, rotate pages every 30 s).
  **Done when:** every dashboard page renders with simulator data; screenshot of Overview and NOC mode; Dashboard becomes the landing page.

### Phase 14 — Alarms and events (second last) (M13)
- **14.1** Rule evaluator runs after each poll: condition true for `delay_s` → raise; false → clear; one active alarm per rule; comm loss raises `comm_loss` alarm per device. Default rules created by `apply-template` from template limits (e.g. temperature > 27 warning, > 32 critical; UPS mode = On battery critical; generator fault critical; generator mode ≠ Auto warning; fuel < 30 % warning).
- **14.2** Ack endpoint, history, active list by location.
- **14.3** Email via SMTP (`System.Net.Mail` or MailKit) on raise and clear; SMS through a configurable HTTP gateway (URL template + API key in settings), off by default; test endpoint.
- **14.4** Screens: Events page (active + history, ack, comment, export), Settings › Alarm rules, Settings › Notification recipients; alarm count in the top bar; alarm export on the Reports page.
- **14.5** Alarm state everywhere: alarming items turn red in 2D/3D and sensor pins pulse; dashboard alarm widgets and the Overview "Active alarms" tile go live.
  **Done when:** simulator hot spot raises a temperature alarm, UPS battery cycle raises and clears a critical alarm, ack records the time (user is `system` until phase 15), test email logs the SMTP response (or a clear error if SMTP is not configured).

### Phase 15 — Users, roles and login (last) (M24) + hand-over
- **15.1** Switch on JWT auth (`Microsoft.AspNetCore.Authentication.JwtBearer`); seed admin user (`admin` / password from env `DCIM_ADMIN_PASSWORD`, default `ChangeMe!123` for dev only, must change on first login).
- **15.2** Auth + Users + groups endpoints; turn on the role policies `viewer`, `editor`, `admin` (placeholders from 1.5); location scope filter applied to every list query; password policy, lock-out, session timeout.
- **15.3** Web: Login page (with login banner), `apiFetch` JWT header + 401 → login, protected routes, user menu (change password, units, log out); Settings › Users & roles screen.
- **15.4** Audit records the real user and writes a `login` row per sign-in; alarm acknowledgements record the user.
- **15.5** Hand-over: `README.md` (prerequisites, ports, `scripts/dev.ps1`, logins), `docs/API.md`, final `docs/BUILD_LOG.md` summary with known limits.
  **Done when:** tests pass for login OK/wrong password and role 403s; a viewer cannot edit, an editor cannot open Settings › Users; from a clean clone: `reset-db` → `dev.ps1` → log in → every tab works with demo data; full backend tests and `pnpm build` pass.

---

## 7. Order, cut line and estimates

| Phase | Content | Est. effort |
|---|---|---|
| 0–1 | Infra + backend foundation (no login yet) | 1 session |
| 2–3 | Locations, assets, racks, floor plan data, demo data | 1 session |
| 4–5 | Simulator, data collection, telemetry | 1 session |
| 6–8 | Web shell, **2D floor map with Edit layout, free-orbit 3D view, heatmap, rack pop-up, grey space** | 1–2 sessions |
| 9–10 | Settings screens, assets screens | 1 session |
| 11–12 | Power chain, monitoring screens, reports, backup | 1 session |
| 13 | Dashboards (third last) | ½–1 session |
| 14 | Alarms and events (second last) | ½ session |
| 15 | Users, roles and login (last) + hand-over | ½ session |

**If time runs short**, the minimum demo is phases 0–8: demo data, live values from the simulator, 2D floor map with Edit layout (place racks and link them to assets), free-orbit 3D floor plan with heatmap, rack pop-up and grey-space rooms. Cut from the end: users/login first, then alarms, then dashboards. Until phase 15 the app has no login, so it must only run on this PC (everything listens on 127.0.0.1).

## 8. Known limits (accepted for the baseline)
- DWG files are stored but not drawn; users upload DXF or PDF for display.
- SMS needs an HTTP SMS gateway account; email needs SMTP settings.
- One API instance (no redundant collectors); live values refresh every 5 s by polling.
- Tested with the device simulator, not real equipment; real devices need their register/OID maps entered as model point templates.
