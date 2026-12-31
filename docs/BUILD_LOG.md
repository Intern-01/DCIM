# DCIM — Build log

One entry per finished step: what was built, how it was checked, anything skipped.

## Phase 0 — Repository and infrastructure (21-Dec-2026)

- **0.1 Repo** — repo was already cloned (`origin` = GitHub `Intern-01/DCIM`, branch `main`), so no `git init`. Added `.gitignore` (bin, obj, node_modules, dist, storage, backups, `.env*` except `web/.env.development`, `*.user`, `.vs`) and `README.md` (prerequisites, ports, how to run).
  Check: `git add -A --dry-run` lists 42 intended files only (no bin/obj/node_modules/dist). ✅
- **0.2 Docker** — `docker/compose.dcim-infra.yml`: `dcim-postgres` (postgres:18-alpine, 127.0.0.1:5442) and `dcim-questdb` (questdb 9.4.3, PG 127.0.0.1:8822, HTTP/console 127.0.0.1:9010), health checks, log cap 20m × 5, volumes `dcim-dev-*`, network `dcim-dev`. QuestDB env as NexVision (no auto-create tables/columns, log level ERROR). `docker/postgres-init/01-create-test-db.sql` creates `dcim_test` on first start.
  Check: both containers `healthy`; `psql` lists `dcim` and `dcim_test`; QuestDB `/exec?query=select 1` on 9010 returns 1. NexVision containers not touched. ✅
- **0.3 Backend** — `global.json` (SDK 11.0.100, rollForward latestFeature, test runner Microsoft.Testing.Platform) **moved to the repo root** instead of `backend/` so `dotnet test` works from the root (plan updated). `backend/Directory.Build.props` (net11.0, nullable, implicit usings, LangVersion latest), `Dcim.slnx` with `Dcim.Api` (minimal API, `/api/ping`, port 5180 on 127.0.0.1, dev connection strings), `Dcim.Api.Tests` (xUnit v3 4.0.4 + Mvc.Testing 11.0.1, one ping test), `Dcim.DeviceSimulator` (placeholder console app).
  Check: `dotnet build backend/Dcim.slnx` 0 warnings 0 errors; `dotnet test --solution backend/Dcim.slnx` 1/1 passed; `dotnet run` answers `GET http://127.0.0.1:5180/api/ping`. ✅
  Note: first test run failed ("VSTest no longer supported") until the test runner line was added to global.json, as NexVision does.
- **0.4 Web** — `web/`: Vite 8.4, React 19.3, TypeScript 6.0, Tailwind 4.3 (`@theme` tokens from the mockup colours), React Router 8.5, TanStack Query 5 + Table 9, ECharts 6.1, react-hook-form + yup, lucide-react, @mdi/js, dayjs, sonner, xlsx 0.20.3 (SheetJS CDN, as NexVision), three 0.184 + @react-three/fiber 9 + drei 10, pdfjs-dist 6.5; dev tools oxlint, vitest 5 + jsdom + Testing Library. Alias `@/` → `src/`, dev port 5190 (strict, 127.0.0.1), `.env.development` `VITE_API_URL=http://localhost:5180`. Placeholder page with the navy DCIM header.
  Check: `pnpm typecheck` ✅, `pnpm build` ✅ (219 kB JS), `pnpm lint` ✅ 0 problems, `pnpm test` 1/1 ✅, `pnpm dev` serves the page on 127.0.0.1:5190 ✅.
- **0.5 Scripts** — `scripts/reset-db.ps1` (drop/re-create `dcim` + `dcim_test` via psql inside the container, load `DcimDb_pg.sql` into both and `DcimSeed_pg.sql` into `dcim`; files not written yet are skipped with a note; `-NoSeed` switch). `scripts/dev.ps1` (compose up `--wait` → API, simulator, web each in its own window; `-NoSimulator`, `-NoWeb`).
  Check: `reset-db.ps1` ran OK and re-created both databases (schema/seed skipped until phases 1 and 3). `dev.ps1` not run as a whole (it opens windows); each part was started and checked separately above.
- **Not done:** no git commit (waiting for the developer's OK). Databases left running.
- **Commit:** Phase 0 committed locally on `main` as `cce4c24` (not pushed).

## Mockup — enterprise look (21-Dec-2026)
- Every screen of the "DCIM wireframes" canvas: 52 px near-black top bar with logo mark, tabs, site picker, search with Ctrl K, red/amber alarm count pills, help, user avatar; white breadcrumb bar; status bar at the bottom; white panels with light borders and shadow, uppercase panel titles; tables with uppercase sticky headers, zebra rows and hover. Login redesigned as a split screen (brand panel + sign-in card). Plan step 6.2 updated to describe this theme.

## Phase 1 — Backend foundation (21-Dec-2026)
- **1.1 API setup** — `Program.cs`: controllers, ProblemDetails (+ status-code pages), CORS for the web dev server (5190), OpenAPI (`/openapi/v1.json`) + Scalar (`/scalar`), Data Protection keys in `storage/keys`, health checks `postgres` + `questdb` at `/api/health` (JSON), request logging (method, path, status, duration). Listens on `http://127.0.0.1:5180` only (`Urls` in appsettings). `GET /api/system/info` added so the API has one controller using the policy placeholders.
- **1.2 Schema + EF** — `Database/DcimDb_pg.sql`: all 26 tables of section 3 with foreign keys, CHECK constraints for every text enum, the indexes listed in 1.2 plus FK/lookup indexes, and default `settings` rows (retention 90 days, colour-mode thresholds). EF entities in `Database/Entities/` and `DcimDbContext` (table names from `[Table]`, every column snake_case by a converter; jsonb for `custom_fields` and `options`). Deviations: `user_location_scopes` has its own id + unique (user, location); `items.model_id` is nullable in the DB (the API will require it in phase 2); `offset` columns are quoted because `offset` is a reserved word.
- **1.3 Audit** — `Common/Audit/AuditInterceptor.cs`: sets `created_at`/`updated_at`, writes one `audit_log` row per field (create = fields with a value, update = changed fields with old/new, delete = old values) with user `system`, user id and IP. Rows for new records are written after the first save so they carry the real id.
- **1.4 Paging + files** — `PageRequest` (page, pageSize ≤ 500, sort `name` / `-name`) and `PagedResult<T>` `{ items, total, page, pageSize }`; `IFileStorage` saves under `storage/<category>/<year>/<guid><ext>`, refuses paths outside the storage folder and unknown categories.
- **1.5 Policies** — `viewer` / `editor` / `admin` policies registered as allow-all; controllers use `[Authorize(Policy = Policies.Viewer)]`; `ICurrentUser` returns `system` until phase 15.
- **Checks (phase Done when):**
  - `dotnet build` 0 warnings 0 errors.
  - `dotnet test --solution backend/Dcim.slnx`: **23/23 passed** — audit rows on item create (per field, real id, user `system`), update (only changed fields, old/new), delete; no rows when nothing changed; health Healthy with both checks; OpenAPI lists the endpoints and `/scalar` loads; ProblemDetails on 404; CORS header for 5190; snake_case converter; paging/sorting; file storage save/read/delete and path refusal. Tests rebuild the `dcim_test` schema from `DcimDb_pg.sql` on each run.
  - Live: `reset-db.ps1` loads the schema into `dcim` and `dcim_test`; `dotnet run` → `/api/health` = Healthy (postgres + questdb), `/scalar` = 200, `/api/system/info` OK, listening on 127.0.0.1:5180 only.
- **Not done:** no commit yet (waiting for the developer's OK). QuestDB `point_values` table is created in phase 5 (telemetry), not here.
- **Commit:** Phase 1 committed locally on `main` as `f1d9d9e` (not pushed).

## Phase 2 — Locations, models, assets, racks (21-Dec-2026)
- **Shared:** `ApiException` + `ApiExceptionHandler` → ProblemDetails (400 with per-field `errors`, 404, 409; Postgres unique/FK/check violations → 409/400). FluentValidation 12.2.0 validators for every write DTO. `LocationIndex` (paths "KL1 › Building A › …", subtree lookups). Module namespace `Modules/System` renamed to `Modules/Admin` (it hid the .NET `System` namespace).
- **2.1 Locations** — `GET /locations/tree`, list/get/create/update/delete, rows per room. Rules: code unique within parent, name unique, levels must go downwards (site › building › floor › room), a location that can contain assets cannot get children (and vice versa), no moving under itself, delete blocked by children or any non-planned item (planned items are removed with it).
- **2.2 Models** — makes, models list (filter class/make/text, paged, sortable), CRUD, front/rear image upload (PNG/JPEG checked by file signature, ≤ 2 MB) and download, point templates and power-port templates (replace whole list, duplicates refused). Cabinet models default to 42U; rack-mounted models need a U height; class or U height of a model in use cannot change; a model in use cannot be deleted.
- **2.3 Items** — list (search name/alias/serial/asset tag/hostname/IP, class, status, location subtree, cabinet; paged; sort by any column), get (with model, make, path, cabinet, details, ports, counts), create/update/delete. Required: name, model, class, location; model class must match; location must be able to contain assets; admin required fields (by column name) and custom fields (text, number, date, checkbox, select, multiselect; required; unique). Creating copies the model's power-port templates; cabinets get `cabinet_details` (total U from the model); UPS/generator/PDUs get `power_equipment_details`. Installed items cannot be deleted (archive first); cabinets must be empty to delete.
  Extra rules chosen (not in the plan): item names are unique per location; an item's class cannot change after creation; status storage/archived takes an item out of its rack; a cabinet's contents follow it when it moves location.
- **2.4 Placement** — `PUT /items/{id}/rack-position` and on create/update: must fit (U + height − 1 ≤ total U), no overlap on the same face, `both` rails block both faces, zero-U and shelf items exempt from overlap, free-standing equipment cannot go in a rack, reserved U blocks placement (extra rule).
- **2.5 Elevation + summary** — `GET /racks/{id}/elevation` and `/summary`: total/used/free/reserved U, largest contiguous free block, item and device count, budgeted W (item budget, else model typical, else nameplate) vs power limit and %, weight, amps (capacity = limit ÷ 230 V, budgeted = W ÷ 230 V), BTU/h (W × 3.412). Measured kW/amps/BTU are null until phase 5. Reservations list/create (no overlap with items or live reservations)/delete.
- **2.6** Clone ×N (`<name>-copy-n`, status planned, serial/asset tag/hostname/IP and unique custom fields cleared; copy of a mounted item is unmounted; cabinet with contents keeps their U positions), bulk patch (status/owner/department/customer/function/vendor, all-or-nothing), history (audit rows for the item and its details, newest first), attachments (≤ 20 MB, kinds photo/datasheet/manual/warranty/other; content type from the file name if the browser gives none).
- **2.7 Import/export** — ClosedXML 0.105.1. Template: Read me + Cabinets / IT equipment / Power / Cooling and sensors sheets (drop-downs for class, status, face) + Lists sheet (makes/models, rooms). Import .xlsx or .csv: rows resolve make+model, location name, cabinet by name in that location (can be created earlier in the same file), row; every row runs through the same create rules inside one transaction with a savepoint per row; dry run always rolls back and lists `{sheet, row, field, message}`; a real run commits only if every row is valid. Export .xlsx/.csv with the same columns (+ Id, location path), so it can be re-imported.
- **Checks (Done when):**
  - Build 0 warnings 0 errors.
  - `dotnet test`: **54/54 passed** (31 new): overlap rejection (same face, both rails, other face allowed, moves ignore themselves), fit check (2U at U42 of 42U refused, U41 fits), zero-U/shelf exemption, reserved U, clone with contents (names, U positions, planned, serial cleared), import dry-run row errors (overlap, unknown model, missing name, does not fit; nothing saved), all-or-nothing import, CSV round trip with quotes, required admin field and required/select/number/unique custom fields, elevation summary numbers (used 5 / free 37 / largest block 21 / 1450 W / 24.2 % / 70 kg / BTU / amps).
  - Live on `dcim`: created site › building › floor › room, makes, models, rack A05 and a server via curl; overlap returned 409 "U21–U22 overlaps SRV-A05-01 (U20–U21)"; summary, tree, history and template download OK; OpenAPI lists 28 paths. Database reset afterwards.
  - Found and fixed during testing: an attachment uploaded without a content type could not be downloaded (500).
- **Not done:** "elevation of a seeded rack" is checked on a rack the test builds, because the demo seed is phase 3.5. No commit yet (waiting for the developer's OK).
- **Commit:** Phase 2 committed locally on `main` as `d9e01ef` (not pushed).

## Look and feel decision (21-Dec-2026)
- Developer asked for the UI to feel like **E3MS v1** ("legitimate software"). Screenshot saved as `docs/reference/e3ms-v1-chart-dialog.png`; plan step 6.2 rewritten with the E3MS traits (dark charcoal nav with solid-blue active item, white header with large page title, grey sub-tab strip, white cards with blue top border, bold right-aligned form labels with red `*`, square inputs, large modals with a right-hand tree panel). Navigation stays a **top bar** (earlier decision), in E3MS colours. Applies from phase 6. The mockup canvas was restyled the same day (all 18 boards): charcoal top bar with a black logo block and solid-blue active tab, white page header with a large uppercase page title, breadcrumb, live indicator and refresh-interval select, "Logged in as Admin", cards with a 3 px blue top rule and bold titles, bold right-aligned form labels with a red * for required fields, bold table headers with a rule, solid-blue active item in the Settings menu; primary blue #2b75ad (white text passes 4.5:1). The theme CSS lives with the mockup (copied to `docs/reference/e3ms-theme.css`) and is the reference for the web theme in phase 6.

## Phase 3 — Floor plan data + demo data (21-Dec-2026)
- **3.1 Floor plan** — `GET/PUT /floorplans/{roomId}`: length, width, tile (0.3–1.5 m, ≤ 400 tiles a side), origin corner, calibration (all five values or none), background opacity/show. Grid = ceil(length/tile) × ceil(width/tile) (with a tiny tolerance so 12 m / 0.6 m is 20, not 21); labels A…Z, AA… and 1…n counted from the origin corner. 404 "has no floor plan yet" until set up; only `room` locations. Changing size or tile is refused (409) if a placed object would end up outside the room or overlapping. Room length/width/area are kept in step on the location.
- **3.2 Background** — `POST/GET/DELETE /floorplans/{roomId}/background` (≤ 50 MB). Type from the file signature: PNG/JPG shown as is; PDF must come with `png` (the browser-rendered first page, done in phase 7); **DXF → SVG** on the server with **netDxf 2023.11.10** (lines, polylines, circles, arcs, ellipses, splines, text; blocks exploded; y flipped; text escaped; ≤ 200,000 objects); DWG stored, `displayable: false`, GET returns 409 "save it as DXF or PDF". `?original=true` downloads the uploaded file. The display file path is kept in `background_png_path` (it can be PNG, JPG or SVG).
- **3.3 Placement** — `GET …/unplaced`, `POST …/placements` (`itemId` or `newItem` {name, modelId, rowName, status, customer, powerLimitKw}; a new rack gets its row created if needed; tiles are checked before the asset is created so a refused placement leaves nothing behind), `PATCH …/placements/{itemId}` (move/rotate), `DELETE …/placements/{itemId}` (asset kept), `PUT /items/{id}/placement` (null = remove). Footprint = ceil(width/tile) × ceil(depth/tile) from the model, swapped at 90°/270°; defaults when the model has no size: rack 600 × 1200, UPS 1200 × 850, floor PDU 800 × 900, CRAC 1800 × 900, generator 5000 × 1800 mm. Clear 409 messages with tile names, e.g. "G5–G6 is taken: it overlaps A02 (G4–G5)."
  Rules chosen (not spelled out in the plan): only cabinets, UPS, floor PDUs, CRACs, generators and room sensors go on the plan; **sensors are pins and take no tiles**; the item must already be in that room (409 "change its location first"), not mounted in a rack, not in storage/archived; grid_col/grid_row = top-left tile of the rotated footprint; **rotation 0 = front faces towards higher rows**. An item leaves the plan when it is mounted in a rack, set to storage/archived (also by bulk edit) or moved to another room; changing a placed item's model re-checks its footprint.
  Rack rule added: **sensors (mounting `none`) may sit in a rack** with a sensor position and no U.
- **3.4 Scene** — `GET /floorplans/{roomId}/scene`: grid + labels, background info, every placed object (class, status, make/model, customer, tile range, footprint, rotation, width/depth/height mm — racks total U × 44.45 + 100 mm, device comm status, alarm state from active alarms on the item or anything inside the rack), racks: total/used U and %, budgeted kW and %, measured kW (sum of the rack PDUs' `pdu_kw` points), power limit, max front inlet temperature, row and aisle, item and sensor count; sensors (also those mounted in racks, positioned on the rack's front/rear face in tile units with a height from their sensor position) with latest temperature/humidity; UPS/generator/CRAC/floor PDU key live values by role. Live values are empty until phase 4/5 polls the simulator.
- **3.5 Demo seed** `backend/Dcim.Api/Database/DcimSeed_pg.sql` (PL/pgSQL with temporary helper functions): HQ Data Centre › Main › L1 › Data Hall 1 (12 × 9 m, rows A/B, 20 racks of 42U with 7–15 items each incl. switch, patch panel, cable manager, 2–7 servers, blanking panels, storage in every fifth rack; 2 metered rack PDUs and 1 front sensor per rack; 2 CRACs; 4 room sensors; 2 planned cabinets C01/C02 not on the plan), UPS Room (2 UPS, 2 floor PDUs, 1 room sensor), Generator Yard (GEN-1). 16 models with power-port and point templates, 277 items, 1,272 power ports, 250 power links (GEN → UPS → floor PDU → rack PDU A/B → device PSUs; **B05-PDU-B deliberately fed from FPDU-1**), hot spots A04 and B07 (budget > 80 %), 72 devices and 260 points aimed at the simulator, pick-lists.
  **Simulator contract for phase 4** (in the seed header and the model templates): SNMP v2c on 127.0.0.1:16100, fictional enterprise OID 1.3.6.1.4.1.55555 (`.1.<n>.1/2` sensors, `.2.<n>.1–4` rack PDUs, `.3.<n>.1–4` floor PDUs); Modbus TCP 1502 units 1–2 UPS, 3 generator, 4 CRAC-1 (4xxxx registers per model template); BACnet/IP 47809 device 1002 = CRAC-2 (unit 5 is not used). SNMP `community` is NULL in the seed because secrets are encrypted by the API: **phase 4 must treat NULL as "public"**.
- **Checks (Done when):**
  - Build 0 warnings 0 errors. `dotnet test`: **77/77 passed** (23 new): grid/labels/footprint maths, plan 404 → set up, overlap and outside-the-room refusals, move/rotate/remove/unplaced, new rack from the palette (asset + row created; refused placement creates nothing), only floor objects of this room, sensors take no tiles, shrinking/re-tiling checked, sensor in a rack, archived item leaves the plan, background PNG/DXF→SVG/DWG/PDF+PNG/delete, scene values; **seed tests** load `DcimSeed_pg.sql` into `dcim_test` and check: scene of Data Hall 1 returns all 20 racks with values, 2 CRACs, 24 sensors; every seeded placement is inside its room with no overlaps; every rack-mounted seeded item passes the API's rack rules; placing C01 on A01's tiles returns 409; elevation of seeded rack A01 = 10 used / 32 free / largest block 24U.
  - `scripts/reset-db.ps1` loads schema + demo data into `dcim` (schema only into `dcim_test`).
  - Live on `dcim`: scene 200 with 46 objects (grid 20 × 15, 2 unplaced); A04/B07 at 82 % of budget; placing C01 on G5 → 409 "G5–G6 is taken: it overlaps A02 (G4–G5)."; placing at Q4 → 200; remove → 204; OpenAPI lists 35 paths. Database reset afterwards.
- **Watch:** the scene takes ~300 ms warm for 20 racks because it asks for each rack's summary separately (~5 queries per rack). Fine now; batch it in phase 8 if the 3D view polls it often.
- No commit yet (waiting for the developer's OK).

## 2026-12-21 · Mockup theme v2 (quieter finish)

The user said the E3MS-styled mockup still looked cartoonish. Rendered screenshots showed why: every grey caption had become bold, the status colours were saturated pastels outlined in black, every button and card was boxed (blue stripe on every card), and the nav used solid colour blocks. Theme v2 keeps the E3MS layout (dark top bar, white page header, bold right-aligned form labels) and changes the finish: flat charcoal bar with a thin blue underline on the active tab, alarm counts as coloured dots on neutral chips, sentence-case 18 px page title, hairline cards without stripes, grey regular secondary text, white secondary buttons with one blue primary, joined segmented controls for toggles, quiet table headers, and muted status fills (green #c8e4cf, amber #f0d58a, red #c8423b kept strong for critical). `docs/reference/e3ms-theme.css` is the v2 theme and the reference for phase 6.

## 2026-12-21 · Mockup wording: data, not sentences

The user said the navbar still looked cartoonish (the logo icon) and that panels like "Redundancy check" read as ChatGPT/AI output: no real enterprise product shows "WARN SRV-B07-02: PSU1 and PSU2 both on …". Changes across all 18 boards:
- Logo icon removed; brand is the plain word DCIM.
- Status lists are tables with a severity tag (`.sev crit|warn|ok|info`) and columns (item, rack, check, PSU1, PSU2, UPS…), never prose lines.
- Facts joined with "·" became label/value strips (`.meta`: "Size 12.0 × 9.0 m | Grid 20 × 15, 0.6 m") or property grids (`.pg`).
- Colour legends written in words ("blue = budgeted · orange = measured") became swatch legends (`.lgd`).
- On-page instructions, numbered how-to steps, scope notes and bracketed asides ("(line)", "(per baseline scope)", "Drag to turn the rack…") removed; help belongs in tooltips or docs.
- Login page: marketing hero (gradient, tagline, KPI cards) replaced by a plain sign-in form.
- Equipment tiles (grey space, power chain) are white with a thin status edge instead of thick green borders on mint.
Rule for phase 6+: UI text is labels, values, tables and short validation messages; no explanatory sentences on screen.

## 2026-12-21 · Phase 4 — Device simulator and polling

- **4.1 Simulator** `backend/Dcim.DeviceSimulator` (map and behaviour in `docs/SIMULATOR.md`): one `World` computes every value from the clock so the three servers agree. Modbus TCP 1502 (hand-rolled, functions 3/4, units 1–2 UPS, 3 GEN-1, 4 CRAC-1), SNMP v1/v2c 16100 (SharpSnmpLib message parsing, enterprise tree `.55555`), BACnet/IP 47809 device 1002 = CRAC-2 (BACnet 4.0.0, Who-Is + ReadProperty). Drift (7/23/61 min) + noise (new every 5 s) + daily cycle; A04/B07 inlet above 27 °C; utility fails at minute 10 and 40 of every hour for 2 minutes (UPS on battery, battery −0.08 %/s, generator runs from +10 s until 60 s after); floor PDU 1 carries B05's B feed. `--outage on|off` holds the failure state. Entry point is a named class (`SimulatorProgram`) so the test project can reference it next to the API.
  **Enum codes chosen** (not in the plan): `ups_mode` 1 Online / 2 On battery / 3 Bypass, `gen_status` 0 Stopped / 1 Running, `gen_mode` 0 Off / 1 Manual / 2 Auto, `crac_status` 0 Off / 1 On, `*_alarm` 0 Normal / 1 Alarm. The API writes these labels to `last_text`.
- **4.2 Drivers** `Modules/Collection/Drivers`: `IProtocolDriver.ReadAsync(target, points)` returning raw numbers or per-point errors; `DeviceUnreachableException` when the device does not answer at all. SNMP v1/v2c/v3 GET in batches of 20 (noSuchName retried without the bad OID, NULL community = "public", v3 MD5/SHA*/DES/AES*). Modbus TCP via NModbus 3.0.83: `4xxxx`/`3xxxx` (six digits accepted), int16/uint16/int32/uint32/float32/enum, high word first or `:lw`, contiguous registers merged up to 125 per request, slave exceptions are point errors. BACnet ReadProperty present-value via one shared client bound to `Collection:Bacnet:LocalAddress`/`LocalPort` (127.0.0.1, any port), reads serialised; error replies are point errors.
- **4.3 Poller** `PollingService` (hosted): one schedule per enabled device on its own interval, first polls spread over 1 s, at most 16 at once, device list re-read every 10 s so API edits apply. Scale/offset → `points.last_value/last_text/last_ts/quality` in one `UPDATE … FROM unnest(...)` per device and the device's `comm_status/last_success_at/last_error` via `ExecuteUpdate` (both bypass the audit interceptor so polling does not fill `audit_log`). In-memory `LatestValueCache` (preloaded from `points` at start). Offline after 3 failed polls in a row (`Collection:OfflineAfterFailures`); then every point turns `stale`, last good value kept. A point error leaves the device online with quality `bad` and the error in `last_error` ("2 of 10 points: …").
- **4.4 QuestDB writer** `Modules/Telemetry/TelemetryWriter`: bounded queue → ILP/HTTP (net-questdb-client 4.0.1, auto-flush off) every 5 s or 1,000 rows; `point_values (point_id INT, value DOUBLE, ts TIMESTAMP) TIMESTAMP(ts) PARTITION BY DAY WAL` created over PG wire before the first write; a value is queued when it changes or when `log_interval_s` has passed; rows are kept (≤ 100,000) and retried while QuestDB is down. Table name from `Telemetry:Table` (tests use `point_values_test`).
- **4.5 Endpoints** (`DevicesController`, tag Collection): `GET/POST /devices`, `GET/PUT/DELETE /devices/{id}`, `POST /devices/{id}/test` (one read, nothing stored), `POST /devices/{id}/apply-template?index=n` (model templates → points, `{n}` filled from `index`, existing addresses skipped), `GET /points?deviceId&itemId&role`, `GET/POST/PUT/DELETE /points/{id}`. Secrets (community, v3 passphrases) are encrypted with Data Protection (`DeviceSecrets`), never returned (`hasCommunity` etc.); on PUT null keeps, "" clears. The audit log records `***` for those columns. Addresses are checked by the device's driver; one address once per device (409); the protocol cannot change while a device has points (409).
- **Checks (Done when):**
  - Build 0 warnings 0 errors. `dotnet test`: **90/90 passed** (13 new): outage schedule / generator / battery, hot spots over a day, B05 feed, Modbus decoding and address parsing, each driver against the in-process simulator (UPS block, generator uint32 run hours, CRAC int16, unknown unit, closed port, 26 SNMP OIDs in two batches with one missing, SNMP v1, closed UDP port, BACnet present-values and unknown object), API: Modbus template → test → poll → online/good/"Online"; SNMP community encrypted, masked in audit, kept/cleared on PUT, `{n}` needs index; validation 400/409s; offline after exactly 3 failed polls with stale points and the last value kept; delete removes points.
  - Live (fresh `reset-db`, simulator + API started and stopped by PID): **72/72 devices online** within the first poll (SNMP 67, Modbus 4, BACnet 1), **260/260 points good**; every point gets a new `last_ts` each poll and 163 of 260 values differ between two polls (the rest are status/enum/alarm codes, the stopped generator, a full battery and 0.1 kWh counters); QuestDB `point_values` 2,075 → 2,492 → 2,693 rows over 71 s; `POST /devices/{UPS-1}/test` answered in 3 ms (Mode 1 Online, load 23 %, 41.1 kW, 49.99 Hz). Simulator stopped: all 72 devices **offline after 3 failed polls (82–102 s at a 30 s interval)**, all points `stale`.
- **Watch:** `reset-db.ps1` recreates Postgres ids but leaves QuestDB rows, so old dev rows reuse the same point ids after a reset. Fine for development; phase 5's retention job or a manual `DROP TABLE point_values` clears them.

## 2026-12-21 · Phase 5 — Telemetry reads, derived values, retention

- **5.1 Endpoints** (`Modules/Telemetry/TelemetryController`, tag Telemetry):
  - `GET /telemetry/latest?locationId | itemIds=1,2` — point values from the poller's in-memory cache (falls back to the stored last value), plus `racks` (measured kW / A, % of power limit, max inlet) and `rooms` (avg/max temperature and humidity, sensor count) for what is under the location.
  - `GET /telemetry/trend?pointIds=…&from&to&bucket` — avg/min/max per bucket from QuestDB `SAMPLE BY … ALIGN TO CALENDAR`; default range = last hour; bucket from the range (≤ 6 h 1m, ≤ 3 d 10m, ≤ 31 d 1h, else 1d) or one of 1m 5m 10m 15m 30m 1h 6h 1d; max 20 points and 10,000 buckets.
  - `GET /telemetry/export?pointIds=…&from&to` — raw rows as CSV (UTC, invariant numbers, UTF-8 BOM, formula guard on text cells), streamed; max 100 points.
  - QuestDB timestamps are bound as `timestamp` with an Unspecified-kind `DateTime` (Npgsql refuses UTC kind for that type).
- **5.2 Derived values** (`DerivedValues`): rack measured kW = sum of `pdu_kw` of everything in the rack, measured A = sum of `pdu_inlet_a`, max inlet = hottest front sensor (`front_*`, default front_mid); room = every sensor item in the room (room and rack sensors). Values with quality `bad` are left out; stale ones still count. Fed into the rack summary / elevation (`measuredKw`, `measuredAmps`, `measuredBtu`, new `maxInletC`) and the scene (`rack.measuredKw`, new `rack.measuredPct`, `rack.maxInletTempC`, new `environment` for the room). The scene computes all racks in one batch instead of per rack.
- **5.3 Retention** (`RetentionService`, hosted): first run 1 minute after start, then daily; drops whole day partitions older than `retention_raw_days` (setting, default 90, minimum 1) with `ALTER TABLE … DROP PARTITION WHERE ts < …`; skips the call when nothing is due.
- **Checks (Done when):**
  - Build 0 warnings 0 errors. `dotnet test`: **101/101 passed** (11 new): bucket choice by range; one backfilled hour (120 rows every 30 s) → **exactly 60 one-minute buckets** with the right avg/max, 6 ten-minute buckets, CSV of 120 rows with the formula guard; trend/latest validation (400/404); latest for a room with two metered PDUs, a front and a rear sensor and a room sensor → rack kW, % of limit, max inlet from the front sensor only, room environment over 3 sensors, rack summary kW/A/BTU match; retention drops a 400-day-old partition with the setting at 200 days and keeps today.
  - Live (simulator + API from published copies, started by PID): Data Hall 1 scene shows **rack measured kW** (A04 6.55 kW = 81.9 % of 8 kW, inlet 28.3 °C; A01 4.15 kW) and room environment (avg 23.9 °C, max 28.3 °C, 24 sensors); `GET /racks/{A04}/summary` 6.55 kW / 28.4 A / 22,349 BTU/h; latest for the hall: 218 points, 22 racks, 1 room; trend and CSV export answer for A04-TH.

## 2026-12-21 · Phase 6 — Frontend shell

- **Look.** The earlier mockup themes (v1 bold, v2 quiet) were both judged "cartoon" / "looks AI". The shell now follows the era of the reference itself (`docs/reference/e3ms-v1-chart-dialog.png` = AdminLTE 2 / Bootstrap 3): dark `#222d32` top bar with a black wordmark block (text only, no icon), text-only tabs with the active one in solid blue, white page header with an upper-case title, grey `#ecf0f5` workspace, white boxes with a 3 px top border, bordered 2–3 px-radius controls, native selects, solid status labels, bold right-aligned form labels with a red `*`, bold table headers with a 2 px rule, joined pagination buttons, modal with × at top right and a right-hand panel. Segoe UI 13 px. Icons are solid MDI glyphs (`@mdi/js`), not outline icons. No sentences on screen. **Everything visual is in `web/src/index.css`** (tokens in `@theme`, component classes in `@layer components`); components only use those classes, so a restyle is one file.
- **6.1 API client** `shared/api`: `apiFetch<T>(path, { method, query, body, signal, toastError })` (base URL from `VITE_API_URL`, now `http://127.0.0.1:5180`; ProblemDetails → `ApiError` with `status`, `problem`, `fieldErrors`; toast for failed changes, none for GET; "API not reachable" on network failure), `Paged<T>`, `apiUrl`. `createQueryClient()` (TanStack Query: one toast per failing query that has no data yet, `meta.silent` to opt out, no retry on 4xx, `LIVE_REFETCH_MS = 5000`). Phase 15 adds the JWT header in `apiFetch`.
- **6.2 Layout** `app/`: `App` (Query provider, location scope, router, toasts), `routes.tsx` (plan §5 routes; `/` → `/visualization`; Dashboard, Events, Reports, Settings have routed sub-tabs), `layout/TopBar` (wordmark, 8 tabs, location picker from `/api/locations/tree` saved in localStorage, quick search over `/api/items?search=` with keyboard selection → `/assets/:id`, user menu = "Admin" until phase 15), `layout/StatusBar` (API / PostgreSQL / QuestDB from `/api/health`, devices online from `/api/devices`, clock with UTC offset, version from package.json), `ui/PageHeader` (title, breadcrumb, controls at the right), `ui/SubTabs`. Minimum width 1200 px (desktop tool).
- **6.3 Shared kit** `shared/`: `table/DataTable` (TanStack Table 9: server paging and sorting, column chooser saved in localStorage per `storageKey`, row select, loading / error / empty rows), `ui/Field` (`Field`, `TextInput`, `TextArea`, `Select`, `Checkbox` for `.form-horizontal`), `ui/Button` (`Button`, `ToolButton`, `ButtonGroup`), `ui/Box`, `ui/Modal` (native `<dialog>`), `ui/Drawer`, `ui/Status` (`StatusBadge`, `Led`, `statusLevel`), `ui/ThresholdLegend` (`Legend`, `ThresholdLegend`, `TemperatureScale`), `ui/Icon`, `charts/EChart` (tree-shaken ECharts, house style, resize, `AXIS`, `CHART_COLORS`), `format.ts`, `thresholds.ts` (`levelFor`, `tempColor`, defaults 25/27 °C, 80/95 %, 70/90 %).
- **Development page** `/dev/kit` (only in `pnpm dev`, lazy-loaded, not in the production bundle): every kit component against the running API (items table with paging/sort/columns, A04-TH trend, form in a modal, drawer).
- **Decisions not in the plan:** tabs are text-only (with icons the eighth tab was clipped at 1440 px, and icons were part of the "cartoon" feedback); the location picker and status-bar clock use browser time until the site timezone setting exists (phase 9); the favicon is a plain "D" on black; `.claude/launch.json` starts the web dev server for the in-app preview.
- **Checks (Done when):** `pnpm typecheck`, `pnpm lint` (0 warnings), `pnpm build` (407 kB JS / 21 kB CSS) clean; `pnpm test` **15/15** (landing page is the floor map; the eight tabs navigate and mark the active one; settings sub-tabs; room picker from the location tree; status bar device count; `apiFetch` success / 204 / ProblemDetails + toast / silent GET / network failure; formatting, thresholds, page window). In the browser at 1440 × 860 against the live API: all tabs navigate, the empty Visualization tab shows the frame (room picker Data Hall 1 / Generator Yard / UPS Room, 3D/2D, colour legend, empty scene box, rack box), status bar "API Online · PostgreSQL · QuestDB · Devices 72 / 72 online"; kit page: 271 items paged and sorted by the server, column chooser, quick search "SRV-A0" → 8 of 36 matches, modal and drawer open and close with Esc.
- **Design detector** (`impeccable detect`): one finding, "3 px top border on a rounded box" — kept, it is the reference's box style named in the plan.

## 2026-12-21 · Phase 7 — Floor map (2D) and Edit layout

- **7.1 Room setup** `Settings › Floor plans` (`modules/settings/pages/FloorPlanSetupPage`): room picker; length, width, tile size, origin corner with a live grid preview (labels follow the origin corner, placed objects drawn on it); drawing upload (PNG/JPG, PDF = page 1 rendered in the browser with pdfjs and sent as PNG beside the original, DXF, DWG stored only), remove, show on the map, opacity; two-point calibration (pick 2 points on the preview, enter the real distance → scale in px/m). `PUT /floorplans/{room}` errors show under the fields / beside Save. A room without a plan starts from 12 × 9 m, 0.6 m tiles.
  **Calibration convention (was not defined):** the two points are stored in **image pixels**; the drawing's top-left corner sits on the room's top-left corner; calibrated = scaled so the two points are the entered distance apart, not calibrated = stretched over the whole room (`visualization/background.ts`).
- **7.2 Floor map** (`modules/visualization`): `FloorMap2D` (SVG) draws the tile grid with column letters / row numbers, the drawing, the heatmap, objects with their front edge marked and name + value, sensor pins, zoom / fit / full screen. Colour modes Status · Inlet temperature · Power used · U used with editable warning / critical limits (saved in the browser) and the matching legend; heatmap Off · Temperature · Humidity = inverse-distance-weighted (power 2) interpolation of the sensor values at tile resolution, smoothed by the browser (`heatmap.ts`, reused for the 3D floor texture in phase 8). Left panel: display settings, legend, per-rack table sorted by the chosen value. Right panel: room summary; click a rack → values + front / back **elevation** (`GET /racks/{id}/elevation`, items link to `/assets/{id}`); click other equipment or a sensor → identity and live point values. Scene refresh Off / 5 s / 10 s / 30 s / 1 min. Room and display choices are remembered (`?room=` in the URL, the rest in localStorage). A room without a plan shows the API's message and a **Floor plan setup** button.
- **7.3–7.6 Edit layout** (same screen): amber edit bar (change count, Undo, Redo, Save layout, Cancel, the last error); left panel → palette (Rack, UPS, Floor PDU, CRAC, Sensor, Generator) and **Not on the plan** list with Place buttons; a dashed outline with the model's footprint follows the pointer, click pins it, red + "Taken" / "Outside" when it overlaps or leaves the room (client copy of the server rules in `geometry.ts`; the server checks again); right panel → **Place** form: existing asset (drop-down of unplaced assets of the class) or new asset (name, model, row, status, customer, power limit), rotation 0/90/180/270, tile; `POST /floorplans/{room}/placements`. Selecting a placed object gives Move (click the new tile), Rotate, Remove from plan; keys **R** rotate, **Esc** cancel / deselect, **Del** remove.
- **7.7 From the asset side:** `/visualization?room={id}&edit=1&place={itemId}` opens edit mode with that asset ready to drop. The button on the item page comes with that page (phase 10).
- **7.8 Rules** are the phase 3 server rules (409 with the tiles and the blocking object's name); the client only mirrors them for the outline.
- **Decisions not in the plan:**
  - **Changes are stored as they are made** (plan 7.5: "Place → POST"), so other screens see them at once. **Undo / Redo** call the inverse API operation (place ↔ remove, move/rotate ↔ previous position, new asset ↔ delete it and create it again; later steps follow the new id). **Cancel** takes back every change of the edit session, newest first; **Save layout** keeps them and leaves edit mode.
  - Thresholds are number boxes, not draggable handles (exact values, keyboard friendly).
  - The 3D/2D switch is added with the 3D view (phase 8).
- **Checks (Done when):** `pnpm typecheck`, `pnpm lint`, `pnpm build` clean (pdfjs in its own lazy chunks); `pnpm test` **25/25** (10 new: footprints and rotation, grid labels by origin corner, Taken / Outside / sensors never block / an object does not block itself, colour by mode and thresholds, IDW grid, calibrated drawing size, undo / redo / cancel order, and two page tests: place an unplaced cabinet → POST body → 1 change → Undo → DELETE; server refusal shown in the edit bar; `?edit=1&place=` preselects the asset). In the browser against the live API (Data Hall 1):
  - placed unplaced cabinet **C01** from the list at F11–F12; created new rack **C03** from the palette (APC NetShelter, row C, 6 kW, planned) at G11–G12; `GET /items?search=C0` lists both in Data Hall 1 and the scene reports their tiles (the asset list screen itself is phase 10);
  - occupied tile: outline red "Taken", panel "Overlaps A04", Place disabled; server: `POST …/placements` onto A04 → **409 "I4–I5 is taken: it overlaps A04 (I4–I5)."**, outside → 409 "C02 needs 1 × 2 tiles and would leave the room at that position (the grid is 20 × 15).";
  - rotate (button and R), move (N12–N13), remove (Del, back in the unplaced list), undo, redo, and Cancel (took the session's changes back: C03 returned to G11–H11 at 90°) all work; reload shows the same layout; `GET /items/{C03}/history` has an audit row per change;
  - map with the temperature heatmap over a calibrated test drawing, hot spots A04 28.4 °C / B07 28.1 °C red, A04 elevation panel (17 / 42 U, 6.60 / 8.0 kW, 213 / 1,000 kg); room setup with a PNG (calibration 99.7 px/m) and a PDF (rendered and shown). The test drawings were removed again; C01 placed and C03 created stay in the dev database (`reset-db.ps1` restores the seed).
- **Found and fixed while checking:** the default model of a new asset was set by an effect and a fast click could overwrite it (Place stayed disabled) → the model is now derived from the form; dropping a moved object used the hover state, which a click without a preceding pointer move does not have → the drop target is computed from the clicked tile.

## 2026-12-21 · Phase 5 follow-up — one hour of live data

- Simulator + API ran from 18:56 to past 20:06 local with all 72 devices online. `GET /api/telemetry/trend?pointIds=99` (A04-TH temperature, default range = last hour) returned bucket `1m`, **53 buckets**, 11:07–12:06 UTC, average 28.0–29.2 °C (the A04 hot spot). The raw export for the same hour has 67 rows with gaps of 30, 60 and 90 s and one of 270 s: a value is stored when it changes or when the point's log interval has passed (phase 4 rule), so a minute in which the reading did not change has no bucket. 53 of 60 is that rule, not lost polls.

## 2026-12-21 · Phase 8 — 3D view, heatmap, rack pop-up, grey-space rooms

- **8.1 Scene** (`components/Floor3D`, `three/OrbitRig`): floor slab sized from the grid with tile lines, column letters and row numbers along the edges, north arrow at the corner, the room drawing as a floor texture (same calibration as 2D), soft light with shadows. Camera: left-drag turns 360°, tilt from straight down to 88°, right-drag / Shift-drag pans, wheel zooms, damping on; touch = one finger turn, two fingers pan / pinch. View buttons **Top · Iso · Front · Back · Left · Right**, **360°** spin toggle, camera pad (tilt, turn, home, + −), keys ← → ↑ ↓ + − Home; button and key moves are eased. The box-header zoom / fit buttons drive the camera in 3D. The canvas redraws only when something changes (no idle GPU load on a wall screen).
- **8.2 Objects** (`scene3d.ts`): racks and floor equipment as boxes of the model's width × depth × height on their tiles, turned like on the floor map, front face marked, name (+ value) on top; planned assets see-through; sensors as balls at their mounting height (room sensors on a stem with their reading).
- **8.3 Colour modes**: the same Status · Inlet temperature · Power used · U used modes, limits and legend as 2D (one Display panel for both views); value on each rack top; hover tooltip with `Inlet`, `Power Actual x of y kW`, `U used x of y`.
- **8.4 Heatmap**: the phase 7 IDW grid as a smoothed floor texture, temperature or humidity, refreshed with the live values.
- **8.5 Interaction**: hover tooltip; click rack → rack pop-up + elevation in the right panel; click sensor → trend dialog (`SensorTrendModal`: temperature and humidity, 1 h / 6 h / 24 h / 7 d, warning / critical lines, last / min / avg / max table); **Row** filter leaves the other rows as outlines; **2D | 3D** switch in the box header (remembered); **Edit layout** in 3D switches to the 2D editor and returns to 3D afterwards. In 2D the right panel has the same pop-up and trend as header buttons.
- **8.6 Rack pop-up** (`components/RackPopup`): left = summary table with LEDs (U used / free, power actual of limit / current, inlet / heat, weight / largest gap) and the item list (name → asset, type, U; zero-U at the end); right = the rack in 3D: frame, rails, items as slabs at their U (depth by class, front- or back-mounted), zero-U PDUs at the rear, names on the mounting face; drag turns it to any angle, buttons Front / Back / Side / Angle. Hovering a row or a slab highlights the other.
- **8.7 Grey-space rooms**: UPS room and generator yard in 2D and 3D. Live values on the icons (2D) and on tags above the boxes (3D): UPS mode / load / battery / runtime, generator status / mode / fuel / output, CRAC status / supply / return, floor PDU load / current / voltage; an abnormal mode or an active alarm is red and bold. Rooms without racks list their equipment in the left panel; click → live point table in the right panel.
- **Decisions not in the plan:**
  - Value tags are ordinary page elements positioned from the camera each frame, not drei `Html`: under React 19 dev mode one `Html` label stayed empty (it mounts a second React root per label).
  - Rack-mounted sensors show their reading in the tooltip only (20 labels in one aisle hid the racks); room sensors are labelled.
  - No model front images yet (phase 9 adds the upload), so slabs are coloured by class with the item name.
  - Alarm pulsing is left to the alarm phase, as the plan says. Thresholds stay number boxes (phase 7 decision).
  - North = the top of the plan (rooms have no orientation field).
  - 3D is the default view; without WebGL the page stays on 2D and the 3D button does nothing. three.js (935 kB) and the chart library (619 kB) load on first use; the main bundle stays at 469 kB.
- **Found and fixed while checking:** a rack switching to see-through at runtime kept solid faces (three.js compiles "opaque" into the shader) → the material is recreated when that changes; faded rows piled up into a solid block → faded racks keep only their outline; the trend dialog pulled the chart library into the main bundle → loaded on demand.
- **Checks (Done when):** `pnpm typecheck`, `pnpm lint`, `pnpm build` clean; `pnpm test` **28/28** (3 new: box position / size / rotation and sensor points, camera presets + fit distance + shortest turn, live values per equipment class incl. the alarm flags). In the browser against the live API — captures in `docs/screenshots/phase8/` (3D canvas with the value tags drawn in; the in-app browser pane could only capture at 485 px):
  - `p8-1-data-hall-3d-heatmap.png` — Data Hall 1 in 3D, temperature heatmap on, racks coloured by inlet temperature, **A04 and B07 red** (the two simulator hot spots), CRAC tags, room sensor readings;
  - `p8-2-data-hall-top-view.png` — Top preset, heat visible in the aisle at A04 and B07;
  - `p8-3-rack-popup-3d-rack.png` — the 3D rack of A04 from the pop-up (15 mounted items, 2 zero-U PDUs; list of 17 rows and summary beside it);
  - `p8-4-ups-room.png` — UPS-1 Online / 23 % / 100 % / 55 min, UPS-2, FPDU-1 39.5 kW, FPDU-2;
  - `p8-5-generator-yard.png` — GEN-1 Stopped / Auto / Fuel 82 % / 0 kW; click → live point table (status, mode, fuel, output, starter battery, alarm).
  - Also exercised: all six view presets, camera pad, 360° spin, Row filter, hover tooltip (`A06 … Power Actual 2.18 of 6.0 kW`), sensor trend (DH1-TH-1, 1 m buckets), 2D ↔ 3D, Edit layout from 3D → 2D editor → Cancel → 3D, and the same live values on the 2D icons of both grey-space rooms.

## 2026-12-21 · Phase 9 — Settings screens

- **API added (plan §API, Admin):** `GET/POST /api/picklists`, `PUT/DELETE /api/picklists/{id}`; `GET/POST /api/custom-fields`, `GET/PUT/DELETE /api/custom-fields/{id}`; `GET /api/required-fields`, `GET/PUT /api/required-fields/{itemClass}`; `GET/PUT /api/settings`; `GET /api/settings/display`; `GET /api/audit`, `GET /api/audit/facets`; `DELETE /api/models/{id}/image`. Code in `backend/Dcim.Api/Modules/Admin/`.
- **9.1 Locations** (`/settings/locations`): tree table (site › building › floor › room, collapsible) with level, code, space type and item count; buttons Site / next child level / Delete; form for level, parent, code, name, status, space type, can-contain-assets, time zone, size and capacity, address (site and building); Rows box for rooms (add, rename, aisle containment, delete); links to the room's floor plan and floor map.
- **9.2 Models** (`/settings/models`, `/settings/models/{id}`): list with Class, Make and search filters, paged by the server; editor with make (new make inline), class, mounting, RU / total U, dimensions, weight, power, PSU count, company standard; front and rear image upload and removal; monitoring-point and power-port templates as editable tables (server errors shown on the cell).
- **9.3 Custom fields** (`/settings/custom-fields`): custom field list and dialog (type, options, item classes, required, unique, order); pick-lists (customer, department, function, vendor: add, rename, move, delete); required fields as a field × class tick matrix (only changed classes are saved).
- **9.3 Notifications** (`/settings/notifications`): Email (SMTP) and SMS gateway settings with an On / Off badge. Password and API key are write-only: the box shows `Stored`, **Clear** removes it.
- **9.3 System** (`/settings/system`): raw-reading retention (days), server facts, status thresholds table (rack inlet temperature, rack power, rack U used: warning / critical).
- **9.3 Audit log** (`/settings/audit`): newest first, paged by the server; filters Table, Record, User, Action, From, To, search; record ids link to the location, model or asset.
- **Settings rules (server):** known keys only (`SettingCatalog`); a value sent as empty goes back to its default; warning must be below critical; email on needs host and From address; SMS on needs the gateway URL. `smtp_password` and `sms_api_key` are encrypted with Data Protection (`Dcim.Settings.v1`), never returned (`isSet` only) and written to the audit log as `***`.
- **Custom field rules (server):** label unique; list types need options; a field already used on items keeps its type (text ↔ long text allowed) and its used options; unique only for text and number; a tick box cannot be required.
- **Decisions not in the plan:**
  - The **Data retention** tab is now **System** and also holds the status thresholds and server facts (the plan lists thresholds as settings but names no screen). `/settings/retention` redirects.
  - `GET /api/settings/display` (Viewer) returns only the colour limits, so the floor map does not need the admin-only settings list. The floor map now starts from these limits; values typed in the Display panel are kept per browser and **System limits** goes back.
  - Notifications holds gateway settings only. Recipients and test-send come with alarms (phase 14). **Users** and **Alarm rules** tabs stay empty (phases 15 and 14).
  - Pick-list values are suggestions: renaming or deleting one does not change items that already use it.
  - Deleting a custom field strips its value from every item in one SQL statement; those item changes are not written to the audit log (the field's own delete is).
  - Settings pages load on demand; the main bundle stays at 472 kB.
- **Found and fixed while checking:** validation errors were shown twice (under the field and again beside Save) → the line beside Save now shows only errors that have no field on the form; "Zero u" → "Zero U"; an image upload would have reset unsaved edits in the model form → the form is keyed by model id only.
- **Checks (Done when):** `dotnet test --solution backend/Dcim.slnx` **108/108** (7 new in `AdminTests`); `pnpm typecheck`, `pnpm lint`, `pnpm build` clean; `pnpm test` **34/34** (6 new in `settings.test.tsx`). In the browser against the live API — full-size captures in `docs/screenshots/phase9/`:
  - every settings page loads the seeded data (7 locations, 16 models, 4 pick-lists, the settings catalogue, the audit trail);
  - **new room**: Battery Room (BAT, grey space, 8 × 6 m) created under L1 with row B1 → appears in the top-bar location picker, the Floor plans room picker and the Visualization room picker;
  - **new model**: make Rittal + model TS IT 47U (cabinet, 47 U) created, front image uploaded, 1 monitoring point and 2 power ports saved → appears in the models list and in the **Edit layout › Rack › Model** picker next to APC NetShelter SX 42U;
  - an empty point row is refused with the two cells marked; warning 28 / critical 27 is refused with "Warning must be below critical."; email on without host is refused under both fields;
  - threshold 25 → 24 on System showed on the floor map legend (`Warning ≥ 24 °C`, no browser override stored); set back to 25;
  - email settings saved with a password → API returns `isSet: true` and no value, audit row shows `***`; then cleared again (email off, no host, no password);
  - audit filter Table = locations + Action = Create → the 10 field rows of the new room.
- **Test data left in the dev database** (`scripts/reset-db.ps1` restores the seed): location Battery Room (id 7) with row B1; make Rittal and model TS IT 47U (id 17) with a drawn test image; custom field Service tier (Gold / Silver / Bronze; server, storage); customer pick-list value Treasury. Settings are back at their defaults.

## 2026-12-22 · Phase 10 — Assets: items list, item page, rack elevation

- **10.1 Items list** (`/assets`): server-side paging, sorting and filters (Class, Status, search, and the top-bar location, which includes child locations); filters and page live in the URL. Column chooser (Face, Hostname, Department, Owner, Budget, Updated, Serial, Asset tag, Management IP, Customer). Row tick boxes with select-all on the page → **Bulk edit** (status, owner, department, customer, function, vendor; blank = unchanged). **Export** ▾ Excel / CSV with the current filters. **Import**: file + template link → **Check file** (dry run: result badge, rows, valid, errors table by sheet / row / field) → **Import n rows** only when the dry run has no errors.
- **10.2 Item page** (`/assets/{id}`, `/assets/new`): header Edit / Save / Cancel, Clone (copies 1–50, cabinets with or without contents), Status ▾, Delete (confirm with class, location, cabinet, status). Panels Hardware (class, make filter, model, mounting from the model, serial; row and limits for cabinets; ratings for UPS / generator / PDUs), Identity, Placement (location, cabinet, U / face / rails, zero-U side or sensor position, by what the model's mounting allows), Status. View mode is the same form with the fields read as text. Tabs Power (ports), Monitoring (devices with comms LED; points with live value, quality, time; a row opens the trend), Asset info, Custom fields (input by field type, for the item's class), Attachments (upload with kind and description, download, delete), History (audit rows of the item, its cabinet and power details). Right side: the rack elevation with the item outlined.
- **10.3 Rack elevation** (SVG, `RackElevation.tsx`): front / back, U numbers both sides, rail holes, items coloured by class (other face faded), planned items with a red outline, zero-U strips at the sides, reservations hatched with "Reserved  for", **Blocks / Pictures** (model images where the model has one). Drag an item to a new U (ghost green, red on a local conflict); the server checks and saves, its error is the toast. ↑ / ↓ move one U from the keyboard. A click on a free U opens a new item at that cabinet, U and face (on the item page in edit mode it sets the U instead). Rack summary table with LEDs: U used, free / largest block, reserved, power actual and budget, current, heat, weight, inlet max, items. Zero-U / unmounted table; reservations table with add (from, to, face, for) and remove.
- **API change:** elevation rows now carry `modelId`, `hasFrontImage`, `hasRearImage` for the picture view (`RackDtos.cs`, `RackService.cs`, new test `Elevation_items_say_which_model_images_exist`). Everything else uses the phase 2 asset API.
- **Decisions not in the plan:**
  - Power tab lists ports only; power links come with Power chain (phase 11) — there is no links API yet.
  - Drag sends the move to the server even when the local check shows a conflict, so the server's rule decides and its message is shown.
  - LED limits come from Settings › System: power % for power actual, budget and weight; U used % for space; inlet temperature for inlet max (the plan's 80 / 95 % are the power defaults).
  - Before a model is chosen, servers, network, storage and passive items show rack placement and rack PDUs zero-U placement, so a new item opened from a rack keeps its cabinet and U.
  - History shows field names in words ("U position", "Cabinet: power limit kw").
  - Asset pages load on demand; the main bundle stays at 472 kB.
- **Found and fixed while checking:** cabinet and U were hidden on a new item until a model was picked (now shown by class); empty dates in view mode showed the browser's `dd/mm/yyyy` → dates are text in view mode and empty fields show `—`.
- **Checks (Done when):** `dotnet test --solution backend/Dcim.slnx` **109/109**; `pnpm typecheck`, `pnpm lint`, `pnpm build` clean; `pnpm test` **40/40** (6 new in `assets.test.tsx`: elevation geometry and conflicts, item body rules, summary LEDs, list + bulk edit, item page edit + save). In the browser against the live API — full-size captures in `docs/screenshots/phase10/`:
  - **create**: free U30 in seeded rack A04 clicked → new item with Data Hall 1 / A04 / U30 filled in → model Dell PowerEdge R750, name SRV-A04-08 → saved as id 279, outlined at U30–31;
  - **drag**: SRV-A04-08 dragged to U36 → "SRV-A04-08 moved to U36", the Placement panel shows 36; dragged onto U20 → refused with "U20–U21 overlaps SRV-A04-07 (U20–U21)." and left at U36;
  - **history**: History tab shows `Update  U position  30 → 36` above the create rows;
  - **export**: Export › Excel with Class = Server, search A04 → `dcim-items-….xlsx` (sheet Items, 8 rows, SRV-A04-08 at U36);
  - bulk edit of 2 servers (Department = Infrastructure) → "2 items updated"; import dry run of a 2-row CSV → both rows refused (U40 taken by CM-A04, U20 by SRV-A04-07), Import stays disabled; A04-PDU-A Monitoring shows 4 live points from the simulator and the power trend; Pictures shows the R750 image on its three servers; reservation U26–28 "Project Orion" added and hatched; a photo attached to SRV-A04-08.
- **Test data left in the dev database** (`scripts/reset-db.ps1` restores the seed): item SRV-A04-08 (id 279, planned, A04 U36, photo attached); department Infrastructure on SRV-A04-07 and SRV-A04-08; reservation A04 U26–28 front "Project Orion"; a drawn front image on model Dell PowerEdge R750 (id 2). Phase 9 data is still there.

## 2026-12-22 · Phase 11 — Power chain: links, trace, warnings

- **11.1 Links API** (`Modules/Power`): `GET /power/links?itemId|locationId`, `POST /power/links`, `PUT /power/links/{id}`, `DELETE /power/links/{id}` (Editor). Checks: ids, feed A/B, status planned/installed; no self-link; source must be a generator, UPS, floor PDU or rack PDU; a cabinet or generator cannot be a load; each port must belong to its item and be the right kind (outlet on the source, inlet on the load); a load port has at most one upstream link and a source port feeds one load (409 with both names); no loop ("X is fed from Y: the link would make a loop"). Extra reads for the editor: `GET /power/ports?itemId` (ports with what each is plugged into) and `GET /power/sources?locationId&search` (sources with free outlets).
- **11.2 Graph reads** (`PowerGraph.cs`, loaded once per request): `GET /power/trace/{itemId}` (one path per feed up to the top, with the UPS on the path), `GET /power/downstream/{itemId}` (items below with depth and feed, racks fed with room, budget, and what loses power if the source fails), `GET /power/tree?locationId` (roots = sources with nothing upstream; per node loads, budget, capacity, measured kW).
- **11.3 Warnings** (`GET /power/warnings?locationId`): `same_ups` (critical: rack, or a load outside a reported rack, whose A and B feeds reach the same UPS), `single_feed` (rack with one feed letter), `no_feed` (rack with powered contents and no feed), `no_upstream` (rack PDU with no link above it).
- **11.4 Screens**: `/power` — Warnings box (severity, problem, item link, class, location, detail); Power chain tree table (Find, Expand all / Collapse all, + Link; columns Item, Class, Feed, Outlet → inlet, Loads, Budget, Capacity, Budget % with LED, Measured), rack PDUs closed by default; a row opens the side panel with tabs Trace / Feeds / Ports (`?item=`). Item page Power tab: ports table with Connected to, Feed, Link status and edit / remove / connect, then the trace, then (for sources) what it feeds. Link dialog: source item grouped by class with free outlets, outlet (taken ones disabled, blank = first free), load search, inlet, feed (defaults to the source's own feed), status.
- **11.5 Floor map**: selecting a UPS, PDU or generator on the 2D or 3D map shows a Feeds box (rooms, racks, feed, "If it fails" Down / Other feed) and outlines the racks it feeds in the room on screen; other racks are dimmed. The racks fed by a UPS are in another room, so the room name links to that room with `?feeds=<id>`, which keeps the highlight and shows a "Fed from X" box with a close button. Power links from the Power page's Feeds tab go to the floor map the same way.
- **Decisions not in the plan:**
  - Links can be updated (PUT); the plan lists POST and DELETE but says CRUD.
  - A source outlet feeds one load, like a load inlet has one source.
  - Links without ports are allowed (equipment with no port template); a second port-less link between the same two items on the same feed is refused.
  - Warnings check planned items too (new items default to planned); storage and archived are skipped.
  - A same-UPS rack is reported once on the rack, not again for each server in it.
  - Budgets: each load counted once per node, at its full budget on each feed it uses (worst case: one feed carries everything). Load budget = item budget, else model typical, else nameplate.
  - Capacity = rating kW, else kVA, else amps × volts (× √3 for three-phase). Measured kW = the live point with role `pdu_kw`, `ups_output_kw` or `gen_output_kw`.
  - Power link changes are audited but not shown in item History.
  - The read-only power tables (trace, feeds) load on demand on the floor map; main bundle 475 kB (472 before).
- **Found and fixed while checking:** load rows in the tree showed capacity "0.0 kW" and measured "0.00 kW" → the API returns null where there is no rating or point and the table shows `—`; server rows repeated the cabinet name → removed; the Feeds table was too wide for the floor map side panel → compact layout (rooms list, then Rack / Feed / If it fails).
- **Checks (Done when):** `dotnet test --solution backend/Dcim.slnx` **117/117** (new `PowerTests`: bad input, loop refused on POST and PUT, trace, downstream, mis-wire warning and no-upstream / single-feed after a delete, tree, ports, sources; new seed tests `Seeded_server_traces_up_to_the_generator` and `Seeded_miswired_rack_is_the_only_power_warning`); `pnpm typecheck`, `pnpm lint`, `pnpm build` clean; `pnpm test` **44/44** (4 new in `power.test.tsx`: tree default open and search, power page warnings + tree + trace, link dialog picks free ports and POSTs the body). In the browser against the live API — captures in `docs/screenshots/phase11/`:
  - **trace** of SRV-A01-01: A `SRV-A01-01 → A01-PDU-A → FPDU-1 → UPS-1 → GEN-1`, B `… → A01-PDU-B → FPDU-2 → UPS-2 → GEN-1` (Power page panel and item Power tab);
  - **mis-wired seed rack**: B05 is the only warning, "A and B both on UPS-1"; UPS-1's Feeds tab shows B05 **Down** and every other rack **Other feed**;
  - **link editor** on SRV-A04-08: PSU1 ← A04-PDU-A (Outlet 9 and feed A filled in) saved and traced to GEN-1; PSU2 ← A04-PDU-A feed B raised `same_ups SRV-A04-08`; edited to A04-PDU-B → warning gone; removed with the confirm dialog; then all its links deleted again;
  - **floor map**: UPS-1 clicked in the UPS Room → Feeds box with Data Hall 1 (20 racks); Data Hall 1 with `feeds` = FPDU-2 → 19 racks outlined, B05 dimmed (2D and 3D).
- **Test data left in the dev database:** none from this phase (SRV-A04-08 has no power links again). Phase 9 and 10 data is still there.

## 2026-12-22 · Phase 12 — Monitoring screens, reports, backup

- **12.1 Monitoring** (`/monitoring`): device list with comm LED and status, last good read, last error; counts online / offline / unknown / disabled in the box title; search (item, class, host), protocol and status filters in the URL; refresh every 10 s. Device page (`/monitoring/devices/{id}`, `/monitoring/devices/new?itemId=`): connection form in two columns (Device: item, protocol, host, port, enabled; Polling: interval, timeout, retries; protocol fields: SNMP version, community or v3 user / auth / privacy with stored-secret boxes (blank keeps, Clear clears); Modbus unit id; BACnet device instance), Edit / Save / Cancel, Test, Delete. Points table with live value, quality, time; **Test read** adds a column with the read value per point and an error table; **Apply template** (index for `{n}` addresses); point add / edit / delete dialog (role list, address format per protocol, data types the driver accepts); trend per point (the item page's trend modal).
- **12.2 Reports**: `/reports/assets` — location, class, status, search → row count, first 25 rows, **Excel** / **CSV** (new `GET /api/reports/assets.xlsx|.csv`, same filters and file as the items export). `/reports/trends` — pick points of any items (up to 20), range 1 h – 30 d → chart (one y axis per unit, two at most), statistics table (last, min, avg, max, buckets), **CSV** of the raw values (`/telemetry/export`). `/reports/elevation` — room, cabinets (all or some), faces, model pictures → one sheet per rack (elevation, summary, zero-U / unmounted) and **Print**; print CSS hides the app frame and puts one rack on each A4 landscape page. Alarms tab stays empty until phase 14.
- **12.3 Backup**: `scripts/backup-db.ps1` (pg_dump in the container → `backups/dcim-<db>-yyyyMMdd-HHmmss.dump`, keeps the newest `-Keep` files, default 14), `scripts/restore-db.ps1` (re-creates the target, default `dcim_test`; `dcim` needs `-Force`), `docs/BACKUP.md` (what is and is not in the dump, scheduled task, check, restore).
- **Decisions not in the plan:**
  - The asset report reuses the items export (one file format for both).
  - Saving a device clears the secrets its protocol does not use (community on Modbus / BACnet / SNMPv3, v3 passwords on v1 / v2c); the server already did the same.
  - The trend report has no free from / to dates, only the fixed ranges.
  - The rack elevation report opens on the top-bar room, else the room with the most items.
  - QuestDB telemetry and `storage/` are outside the database backup; BACKUP.md says to copy `storage/` (keys) with it.
  - Main bundle 478 kB (475 before); the new screens load on demand.
- **Found and fixed while checking:** the Modbus / BACnet field sat lower than its section heading (grid rows stretched) → the form columns align to the top; the trend chart's % axis title ran into the legend → chart moved down; the trend item list showed "Type to search" for an item opened from the URL → the item is shown; the elevation report opened on the empty Battery Room → busiest room.
- **Checks (Done when):** `dotnet test --solution backend/Dcim.slnx` **118/118** (new `Asset_report_downloads_match_the_items_export`); `pnpm typecheck`, `pnpm lint`, `pnpm build` clean; `pnpm test` **51/51** (7 new: device filter and body, monitoring list counts and filter, device page test read + edit/save body, report URL, trend statistics, unit axes). In the browser against the live API — captures in `docs/screenshots/phase12/`:
  - **every seeded device online with live values**: 72 / 72 online (67 SNMP, 4 Modbus, 1 BACnet); UPS-1 test read 10 / 10 points in 13 ms;
  - **device CRUD**: new SNMP device on SRV-A04-08 → Save without host refused under Host → saved as #73; Apply template → "The model has no point templates." in the dialog; point "Inlet temperature" (OID of A04-TH) added, test read 28.30 °C; device deleted with the confirm dialog;
  - **trend chart and asset export download**: trend of UPS-1 load, output power, battery charge over 24 h with CSV (817 rows); asset report Class = Server → 80 rows, Excel 12.7 kB and CSV (80 rows + header);
  - **rack elevation print**: print-to-PDF of Data Hall 1 → 23 pages, one rack each, no app frame (`elevation-print-preview.png`);
  - **backup**: `backup-db.ps1` wrote `backups/dcim-dcim-20261222-011253.dump` (100 kB). **Restore into `dcim_test` not run yet:** the run was stopped by the permission check because it drops and re-creates a database; it needs the developer's approval.
- **Test data left in the dev database:** none from this phase (device #73 deleted). Phase 9 and 10 data is still there.
- **Restore check (done after phase 15):** `./scripts/restore-db.ps1 -File backups/dcim-dcim-20261222-011253.dump` into `dcim_test` → 279 items, 250 power links, 260 points, the same as `dcim`.

## 2026-12-22 · Phase 13 — Dashboards

- **13.1 API** (`/api/dashboard/overview|inventory|space|power|environment|alarms`, each `?locationId` = that location and everything below; none = all): UPS tiles (mode, load, battery, runtime, output, alarm, rating), generator tiles (status, mode, fuel, output, starter battery, run hours, alarm, rating), cooling units (status, supply, return, alarm), floor PDUs (kW, A, V, kWh, rating); per rack U used / reserved / free / largest block, budget vs measured vs limit kW, hottest inlet; per room U totals, temperature / humidity now and as a trend (average of the room's sensors, new grouped QuestDB query); item counts by class, status, room, make and class × status; device counts by protocol and comm status; active alarm counts (no alarms are raised until phase 14). Live values come from the poller cache, falling back to the stored last value.
- **13.2 Pages** `/dashboard/overview|inventory|space|power|environment|alarms` for the top-bar location. Overview opens with the UPS and generator boxes (gauges for load, battery, fuel), then value tiles (racks, space used, IT load measured / budget, devices online, active alarms), rooms, cooling units and the five hottest racks. Charts: gauges, bars, donuts, lines. Clicking a rack bar (hottest racks, U per rack, budget vs measured kW, inlet per rack) opens the rack pop-up from the floor map. Power and Environment have the trend range (1 h – 30 d). Alarm widgets show "No alarms yet".
- **13.3 NOC mode** `/dashboard/noc`: no app frame; Overview → Power → Environment → Space → Alarms every 30 s with a countdown bar; Pause / Resume (Space), arrows step, Full screen (browser), Exit (Escape); data refreshes every 15 s.
- **Landing page:** `/` and the DCIM logo now open Dashboard › Overview.
- **Decisions not in the plan:**
  - The location filter is the top-bar location picker, as on every other page; no second picker on the dashboard.
  - The trend range applies to the UPS load trend (Power) and room trends (Environment); it is kept for the browser session so it carries between the two tabs.
  - Battery and fuel use fixed low-is-bad levels (≤ 20 % critical, ≤ 50 % warning); load, inlet and space use the Settings › System thresholds.
  - The rack pop-up is reused as is (lazy); the dashboard passes it the rack figures it already has.
  - NOC mode leaves out Inventory (no live values).
  - The shared chart component got an `onClick(dataIndex)` prop.
- **Found and fixed while checking:** the gauge needle ran over the value → filled arc coloured by level, no needle; the generator output wrapped and the device boxes left an empty fourth column → boxes fill the row; the trend charts' unit label ran into the legend → legend moved right; Space used showed "0.0 %" for a location with no racks → "—"; "1 rooms" → singular; U axis ran to 50 for 42U racks; changing tab dropped the trend range.
- **Checks (Done when):** `dotnet test` **120/120** (2 new on the seed data: overview leads with UPS-1, UPS-2 and GEN-1 with rating and trend point, space totals add up per rack and room, no alarms; inventory, power and environment totals add up, B05 is the one power warning, room trends per room, bad hours 400 and unknown location 404). `pnpm typecheck`, `pnpm lint`, `pnpm build` clean (main bundle 479 kB; dashboard pages 30 kB lazy); `pnpm test` **56/56** (5 new: helpers, rack pop-up object, landing page and overview content, location and range in the requests, NOC keys and frame). In the browser against the live API and simulator, captures in `docs/screenshots/phase13/`:
  - **every dashboard page renders with simulator data:** Overview, Inventory (279 items), Space (250 / 966 U), Power (UPS 75.5 kW of 400 kW, rack 72 kW measured vs 49.9 kW budget), Environment (Data Hall 1 and UPS Room trends over 24 h, A04 28 °C critical), Alarms ("No alarms yet");
  - top-bar location UPS Room → only UPS-1 / UPS-2, 5 items, 5 devices;
  - clicking the A04 bar opens the A04 rack pop-up with its 3D view;
  - **NOC mode** (`noc-overview.png`, `noc-environment.png`): no app frame, moved from Overview to Power after 30 s, Space paused, → stepped to Environment, Escape returned to the dashboard;
  - **Dashboard is the landing page.**
- **Test data left:** none.

## 2026-12-22 · Phase 14 — Alarms and events

- **14.1 Rule evaluator** (`Modules/Alarms/AlarmEngine.cs`) runs after every poll of a device: a rule's condition (above / below / equals / not equal) must hold for `delay_s` before the alarm is raised; it clears on the first poll where the condition is false; one active alarm per rule. A device that goes offline raises one `comm_loss` alarm (critical); the next good poll clears it. **Default rules** come from `apply-template` (and `POST /api/alarm-rules/defaults` for points that have none), from the template limits: temperature > limit (27 °C) warning and > limit + 5 (32 °C) critical, UPS mode = On battery critical, generator mode ≠ Auto warning, every other template high / low limit with its severity (fuel < 30 % warning, `*_alarm` flags critical), delay 60 s. The seed creates the same rules; the generator fuel limit in the seed is now 30 % as in the plan (was 25 %).
- **14.2 API:** `GET /api/alarms/active?locationId` (critical first), `/alarms/counts`, `/alarms/history?locationId&from&to&severity&kind&state&search&page&pageSize`, `/alarms/{id}`, `POST /alarms/{id}/ack {comment}` (time and user; `system` until phase 15; 409 when already acknowledged), `PUT /alarms/{id}/comment`, `GET/POST /alarm-rules`, `PUT/DELETE /alarm-rules/{id}`, `POST /alarm-rules/defaults?deviceId`, `GET/POST /notification-recipients`, `PUT/DELETE /notification-recipients/{id}`, `POST /notifications/test {email, mobile}`, `GET /reports/alarms.csv` (history filters).
- **14.3 Notifications** (`AlarmNotifier.cs`): raise and clear go through a queue to a background sender, so a slow mail server never holds up polling. Email through MailKit (STARTTLS / SSL / none, optional login); SMS through the HTTP gateway in Settings (GET on the URL template with `{to}`, `{text}`, `{sender}`, `{key}`; API key as `X-API-Key` when the template has no `{key}`), off by default. A recipient gets an alarm when it is at or above their minimum severity and inside their location (none = all). Every send and test is logged with the server's answer; the test endpoint returns it (`127.0.0.1:2525 250 2.0.0 Ok: queued as …`) or a clear error (`SMTP is not configured: no SMTP host in Settings › Notifications.`).
- **14.4 Screens:** Events › Active alarms (severity, raised, item, location, point, value, alarm, Ack with comment, comment edit; counts in the box title; refresh every 15 s), Events › Alarm history (severity, type, state, from / to, search, paging, column chooser, CSV), Settings › Alarm rules (rule as one line, delay, severity, last value, Normal / In alarm / Disabled; add / edit with device → point picker; Create default rules; filters), Settings › Notifications (recipients table and dialog; Test box showing each channel's answer), Reports › Alarms (filters, row count, first 25 rows, CSV), alarm count in the top bar (bell with the active count for the top-bar location: red with any critical, amber with warnings only; opens Active alarms).
- **14.5 Alarm state everywhere:** floor map 2D — an alarming object gets a pulsing outline in every colour mode, its sensor pin a growing ring and the alarm colour; 3D — a pulsing see-through shell with coloured edges around the equipment, a growing sphere around the sensor ball (the 3D view renders on demand; an alarm asks for ~15 frames/s while it is shown). Dashboard alarm widgets and the Overview "Active alarms" tile now show the live alarms (their API already read the alarm table).
- **Decisions not in the plan:**
  - Comm loss alarms are critical.
  - Editing or disabling a rule clears its active alarm (the evaluator raises it again if the new condition still holds); deleting a rule clears it too.
  - The evaluator and poller write alarms with plain SQL, so raise / clear are not in the audit log; ack and comment go through EF and are audited (`acknowledged_by = system`).
  - Alarm colours follow severity: warning alarms are amber, critical red (the plan says "red"); in temperature colour mode a rack can be red for its inlet and carry an amber warning halo.
  - Delay timers are kept in memory: after an API restart a broken condition waits one more delay before it raises.
  - MailKit 5.1.1 is the only new package.
- **Found and fixed while checking:** the SMTP answer was logged as the type name (`MailKit.Net.Smtp.SmtpSendResult`) → status code and response text; a rule message equal to the value repeated itself (`On battery (On battery)`); the test answer broke inside a word.
  Also: cleared alarms showed "Cleared" in place of their severity in the history → severity in grey; enum values showed as "2.0" → "2".
- **Checks (Done when):** `dotnet test --solution backend/Dcim.slnx` **133/133** (13 new: condition and default-rule logic; `AlarmTests` — UPS on battery raises one critical alarm after the delay, ack records time and `system` and is audited, re-ack 409, it clears and keeps the ack; editing / disabling / deleting a rule; comm loss raise and clear; hot inlet warning with history filters and the CSV; test email "not configured" errors, then a local SMTP sink: `250 2.0.0 Ok: queued as SINK1` and a raised alarm mailed to the recipient; validation). `pnpm typecheck`, `pnpm lint`, `pnpm build` clean (main bundle 484 kB; the new screens load on demand); `pnpm test` **61/61** (5 new: helpers and CSV URL, active alarms with top-bar count and ack body, history with CSV filters, rules filter, notification test). Against the live API and simulator (default rules created with `POST /api/alarm-rules/defaults`: 167 rules on 115 points), captures in `docs/screenshots/phase14/`:
  - **simulator hot spot raises a temperature alarm:** A04-TH 27.7 °C and B07-TH 27.8 °C warnings 60 s after the rules existed (`events-active-hotspots.png`); A04 and B07 outlined in 2D (`floor-2d-alarms.png`) and haloed in 3D (`floor-3d-alarms.png`);
  - **UPS battery cycle raises and clears a critical alarm:** outage at 18:10 UTC → "UPS-1 Mode: On battery" and "UPS-2 Mode: On battery" (plus both UPS alarm flags) raised 18:11:03, top-bar bell red with 6 (`events-active-outage.png`); outage over at 18:12 → all four cleared 18:12:03, 1 min (`events-history.png`);
  - **ack records the time:** UPS-1 On battery acknowledged 18:11:42 UTC by `system` with comment while active; second ack → 409; the ack stays on the cleared alarm;
  - **test email logs the SMTP response or a clear error:** `SMTP is not configured: no SMTP host in Settings › Notifications.` in the Test box and the API log (`settings-notifications-test.png`); the SMTP answer path is covered by the SMTP sink test;
  - Reports › Alarms (`reports-alarms.png`, CSV 6 rows + header), Settings › Alarm rules (`settings-alarm-rules.png`), Dashboard › Alarms live (`dashboard-alarms.png`).
- **Test data left in the dev database:** the six alarms above (two still active while the hot spots last) and the 167 default rules; no recipients.

## 2026-12-22 · Phase 15 — Users, roles, login

- **15.1 JWT sign-in** (`Microsoft.AspNetCore.Authentication.JwtBearer` 11.0.1, the only new package): HMAC-SHA256 tokens, issuer and audience `dcim`, claims user id / name / role / must-change. Signing key from `Auth:JwtKey`, else a random key created once in `storage/keys/jwt-signing.key`. Token lifetime = Settings › System `Session timeout` (30 min); `POST /api/auth/refresh` issues a new one and re-reads the user (disabled or deleted → 401). `admin` is created at start-up when the database has no administrator (password `DCIM_ADMIN_PASSWORD`, default `ChangeMe!123`, must change); `editor` and `viewer` are in the demo seed (`ChangeMe!123`, PasswordHasher v3 hashes, must change).
- **15.2 API:** `GET /api/auth/login-page` (banner, minimum length; anonymous), `POST /auth/login`, `GET /auth/me`, `POST /auth/refresh`, `POST /auth/change-password`, `GET/POST /users`, `GET/PUT/DELETE /users/{id}`, `PUT /users/{id}/scopes`, `POST /users/{id}/unlock`. Every endpoint needs a signed-in user except health, ping, OpenAPI / Scalar and the two sign-in calls. Role policies on every controller: viewer = GET, editor = assets, placement, layout, power links, attachments, alarm ack / comment, admin = the rest (a reflection test fails if a POST / PUT / DELETE lacks editor or admin). While `must_change_password` is set, everything outside `/api/auth` answers 403 `Password change required`.
  - Password policy (Settings › System): minimum length (10), at most 128, a letter and a digit, not containing the user name, different from the current one.
  - Lock-out: `Lockout attempts` (5) wrong passwords in a row lock the account for `Lockout minutes` (15), 423; an admin can unlock, and a password reset unlocks. Unknown users get the same 401 text and the same hashing time as a wrong password.
  - Location scope (`Common/Security/LocationScope.cs`): a user's scope roots and everything below them filter the location tree, item list / export / page, device list, dashboards, active / history alarms and the floor plan scene; outside the scope = 404. No scopes = all locations.
  - New columns on `users`: `must_change_password`, `failed_logins`, `locked_until`, `password_changed_at` (schema file and the dev database altered in place). New settings group `security`.
- **15.3 Web:**
  - Login page with the banner, and a forced change-password page.
  - `apiFetch` sends `Authorization: Bearer`; a 401 signs out and returns to the login page, then back to the page that was open.
  - File links and images carry `?access_token=` (GET only on the API).
  - The token is renewed past half its life only if the user clicked or typed since it was issued, so polling alone does not keep an idle session open. The session ends exactly at expiry, and another tab's sign-in / sign-out follows.
  - User menu: name, role, change password, temperature °C / °F (this browser), API reference, log out.
  - Settings › Users: users table (role, status, locations, last sign-in, password changed), add / edit dialog with role, active, reset password + "change at next sign-in", location tree scopes; unlock and delete. Roles matrix below the table.
  - Role-based screens:
    - Settings, including Users, is admin only. The tab is hidden for other roles; a direct URL shows "Access denied".
    - Viewers see no Add item, Bulk edit, Import, item Edit / Clone / Delete, power Link, Edit layout or Ack.
    - Device and point editing is admin only.
- **15.4 Audit:** `AuditInterceptor` already took the user from `ICurrentUser`; it is now the signed-in user (`system` only for start-up work). Every sign-in attempt writes a `login` row (success: no field; failure: `result` = failed / locked / disabled / "failed, locked"). Alarm ack and comment record the signed-in user. Password hashes are stored as `***` in the audit log.
- **15.5 Hand-over:** `README.md` (prerequisites, ports, first run, logins, tests, layout), `docs/API.md` (conventions, sign-in, roles and scope, every endpoint with its role, generated from the controllers), this entry and the summary below.
- **Decisions not in the plan:**
  - "Groups" in 15.2 are the three fixed roles: there are no custom groups.
  - Lock-out counters and last sign-in are written with plain SQL, so they are not in the audit log (the `login` rows are).
  - `/api/system/info` now needs a token.
  - Locked-out recovery: delete the `admin` row and restart the API (README).
- **Found and fixed while checking:** the edit-user dialog ticked "change at next sign-in" for every save (now the user's current value); the user menu's name / role lines stacked; viewers still had the row check boxes that only serve bulk edit; the clean API ignored `ASPNETCORE_URLS` because appsettings sets `Urls` (README uses the defaults, nothing to change); a flaky alarm test expected a decimal in every temperature.
- **Checks (Done when):**
  - Backend: `dotnet test --solution backend/Dcim.slnx` **142/142**, 9 of them new.
    - `AuthTests` covers:
      - 401 without a token; health, ping and the login page open; `access_token` works; a tampered token fails.
      - Seeded admin must change the password; must-change blocks with 403; login audit row.
      - Password policy, the new token works and refresh works.
      - Wrong password 401 (same text as an unknown user); 5 failures lock with 423; unlock; disabled account.
      - Viewer 403 on POST items and ack, and on users; editor creates an item audited as the editor; editor 403 on users, settings, alarm-rule defaults and locations.
      - Scope: tree, items, item and location 404, dashboard, alarms, scene, inventory counts.
      - User CRUD validation, duplicate name, scopes, promote, self-demote and self-delete 409, delete.
    - Every write endpoint needs editor or admin.
    - Seeded editor and viewer sign in with the demo password.
  - Web: `pnpm typecheck`, `pnpm lint`, `pnpm build` clean (main bundle 494 kB). `pnpm test` **69/69**, 8 new:
    - Login with banner, wrong and right password, return to the page.
    - Forced change with repeat check.
    - Viewer and editor have no Settings tab, and Users is refused.
    - User menu log out; Users list and add user; status order.
    - Viewer asset list without edit buttons.
    - Bearer header and 401 sign-out.
  - Live API and web, captures in `docs/screenshots/phase15/`: `login.png`, `change-password.png`, `settings-users.png`, `settings-users-edit.png`, `user-menu.png`, `viewer-assets.png` (no Settings tab, no edit buttons), `editor-settings-denied.png`. In the Browser pane: wrong password → "Wrong user name or password.", `admin` / `ChangeMe!123` → New password page, then (must-change cleared for the captures and set again afterwards) back to Settings › Users.
  - **Clean path:**
    - Setup: a new database `dcim_clean` built with `reset-db.ps1`'s steps (schema + seed), a second API on 127.0.0.1:5181 with polling off.
    - Admin and sign-in: `admin` created at start-up; first sign-in must change (403 before); after the change, every tab's main GET answers 200 (dashboard, tree, all three room scenes, items, power tree, devices, alarms, asset CSV, models, alarm rules, recipients, settings, users, audit, system info).
    - Viewer: after its change, 200 on items, 403 on POST items and on users.
    - Audit: `login` and password-change rows by `admin` and `viewer`.
    - The database was dropped afterwards. `reset-db.ps1` itself was not run, so the dev database was kept.
- **Dev database:** demo users `editor` and `viewer` added; all three must change their password at the next sign-in (`ChangeMe!123`).

## Summary: phases 0–15

**Built:**
- The plan's 15 phases on .NET 11 + PostgreSQL + QuestDB + React 19:
  - Locations and floor plans (2D editor, 3D view, heatmap).
  - Models library; assets with rack elevation, import / export and attachments.
  - Power chain with trace and warnings.
  - Device collection over Modbus TCP, SNMP v1/v2c/v3 and BACnet/IP, with a simulator.
  - Monitoring and trends; reports; backup and restore.
  - Dashboards with NOC mode; alarms with email / SMS notifications.
  - Users, roles and location scope.
- Run it with `README.md`; the API is in `docs/API.md`.

**Known limits:**
- **Sessions:**
  - Tokens are not revoked. Log out, disabling a user or a role change takes effect when the token is refreshed or expires (at most the session timeout, 30 min by default).
  - The `?access_token=` on download and image links can show in browser history. The API log records paths only.
- **Location scope** covers the location tree, assets, devices, dashboards, alarms and the floor plan. It does not cover:
  - The power tree and trace.
  - Telemetry trend / export by point id.
  - Device and point pages opened by id.
  - Reports › Trends.
  - Alarm rules and notification recipients (admin only).
- **Roles:** three fixed roles, no custom groups or per-screen permissions. No self-service password reset: an admin resets it.
- **Units:** the °F choice changes values shown through the common formatter only. Chart axes, colour scales, thresholds and inputs stay in °C.
- **Network:** no HTTPS. Everything listens on 127.0.0.1; for use on a network put it behind a reverse proxy with TLS and set `Auth:JwtKey` and `DCIM_ADMIN_PASSWORD`.
- **Alarms:**
  - Alarm delay timers live in memory: after an API restart a condition waits one more delay.
  - Raise / clear and lock-out counters are not in the audit log.
- **Backup:** telemetry history (QuestDB) is not backed up. Restore was checked: the phase 12 backup restored into `dcim_test` with the same counts as `dcim` (279 items, 250 power links, 260 points).
- **Scope:** English only, no licensing, simple alarms only (no escalation, shelving or correlation).

## After phase 15 – 200-rack demo floor (22-Dec-2026)

- `DcimDemoFloor_pg.sql` (run by `reset-db.ps1` after the seed) turns Data Hall 1 into "Data Centre Floor", 33.0 × 26.4 m: 200 racks in 10 rows, 12 CRACs, 10 floor PDUs, 4 UPS, 2 generators. Data Hall 2, UPS Room and Generator Yard are moved in and removed.
- New table `floor_areas`: walls, fences, doors and names on a floor plan, drawn in 2D and 3D; a heat map stays inside its area. Areas were set in the database at first; since 24-Dec-2026 they are edited in Edit layout.
- The scene and the dashboard read all racks in a fixed number of queries; the 3D view gets every rack front in one request (`rack-fronts`).
- Simulator: all 709 demo devices answer (docs/SIMULATOR.md).
- 3D with 200 racks on Intel UHD graphics, development build, 1600 × 900: about 8–10 s to open, 29 frames a second while turning. Most of the opening time is the graphics driver building shaders.

## After phase 15 – floor vents and aisles (22-Dec-2026)

- Edit layout › Floor vent: drag along an aisle to add vents, click one (or drag from one) to remove. Undo, Redo and Cancel work as for equipment.
- Stored as `floor_plans.vent_tiles` (column, row pairs). An existing database needs: `ALTER TABLE floor_plans ADD COLUMN vent_tiles integer[] NOT NULL DEFAULT '{}';`
- Taken away on 28-Dec-2026: the aisle at the rack fronts is cold when it has a vent; the aisle at the rack backs is hot. Worked out in `aisles.ts` from where the racks stand, not stored. A room without vents shows neither. The colours are on the 2D map only, and off while a heat map is on.
- Vents are part of the plan, not assets: no list, no readings, no effect on the heat map.
- The demo floor has 200 vents in its five cold aisles.

## After phase 15 – rear sensors and the heat map (23-Dec-2026)

- 30 sensors `<rack>-TH-REAR` (`rear_top`), five along each of the six hot aisles of the demo floor. In `DcimDemoFloor_pg.sql`; added to the live database by the same statements.
- The four room sensors HALL-TH-1 … 4 moved from the hot end aisles to the walkways by the walls, at the ends of the cold aisles A–B and J–K.
- A rear sensor reads exhaust air: default alarm rules 40 / 45 °C instead of 27 / 32 °C, and its dot on the 2D map uses the same limits.
- Rear sensors count neither for a rack's inlet temperature nor for the room's average and highest values and trends.
- Heat map: a sensor on a rack door counts in full in front of the door and hardly at all behind the rack, and the nearest sensors decide (`idwAt`, `faces`), so cold and hot aisles do not blend. A rack itself keeps the colour of its front sensors.

## After phase 15 – sensors at the UPS, generators and CRACs (23-Dec-2026)

- 18 sensors `<machine>-TH` on the demo floor, one in front of each UPS (4), generator (2) and CRAC (12).
- A sensor inside a fenced area of the floor plan counts as outdoors (`SensorPlaces.OutdoorIds`, web `isOutdoors`): default alarm rules 40 / 45 °C, no humidity rules, and it is left out of the room's average, highest value and trends.

## After phase 15 – 3D view: flicker and lag (23-Dec-2026)

- Flicker: the camera's depth range started 0.1 m from the lens, so from afar the graphics card could not tell apart floor layers 1–2 mm from each other. The range now follows the camera (`DepthRange`, `depthRange`), and the floor layers are drawn in a fixed order (`floorOrder.ts`). A new flat layer on the floor needs a place in `FLOOR_ORDER` and the `PAINT` settings.
- Lag: every rack, machine part and sensor was its own drawing command. Racks of one size, machines of one make and size, and sensors are now drawn together (`Instances`, `Repeated`); rack fronts and names share a few large pictures (`sheets.ts`).
- The alarm signs asked for 15 pictures a second all the time. They now do so only while they move, and rest in between.
- Demo floor, Intel UHD graphics, 1600 × 900 window, development build: 3 400 → 147 drawing commands, about 60 → 15–20 ms a picture while turning, about 3 s to open.
- The view is drawn at 1.5 times the screen size at most (was 2).

## After phase 15 – connect from the asset page, temperature inside the machines (23-Dec-2026)

- Assets › Monitoring: **Connect** (admin) opens the same form as Monitoring › + Device, for the asset that is open. Saving adds the readings of its model in the same step and reads them once. Both places keep working; Apply template stays for devices that exist already.
- `POST /api/devices?applyTemplate=true&index=n` does both in one transaction. When the model's addresses hold {n} and no number is given, nothing is saved. Addresses that do not fit the protocol: the device is saved without readings, and the form says so beforehand (`GET /api/devices/template`).
- The form starts with the protocol the model's addresses are written for.
- A rack is not connected: its Monitoring tab shows its power, hottest inlet, and the connected devices in it (`?cabinetId=` on `/api/devices` and `/api/points`). A rack with its own unit (door contact) shows that connection too. Passive items have nothing to monitor.
- New reading `ups_battery_temp` (UPS register 40011, warning above 30 °C). The 3D label and the asset summary show it, and `gen_engine_temp` for generators.
- The 18 sensors `<machine>-TH` of the section above are removed: the temperature is read inside the machine. A sensor in a fenced area still counts as outdoors. Backup from before: `backups/before-connect-20261223.dump`.

## After phase 15 – readings for every server (23-Dec-2026)

- The simulator answers for servers: inlet °C, CPU °C, power W, alarm (`.4.n.x`, n = 100 × rack + number in the rack). The servers of a rack draw together about 90 % of what its PDUs measure (60 % beside storage), with 60–950 W a server.
- The three server models have these readings; all 950 installed servers are connected, polled every 60 s. Planned servers are not. Limits: inlet 35 °C and CPU 85 °C warning, alarm critical.
- Roles `server_inlet_temp`, `server_cpu_temp`, `server_power_w`, `server_alarm`: kept apart from `temperature` and `pdu_kw`, so the hottest inlet and the power of a rack still come from its sensors and PDUs only.
- 1,689 devices: first polls start 10 ms apart instead of all within a second; the status bar asks `GET /api/devices/summary`; Monitoring shows 100 rows a page.
- Backup from before: `backups/before-servers-20261223.dump`.

## After phase 15 – name and logo (23-Dec-2026)

- Name on screen: RoyceDC, with "DCIM by RoyceMedia" beside it (developer's logo, redrawn as SVG: `web/src/app/layout/Brand.tsx`; white and blue on the dark bar, original colours in `web/public/favicon.svg`).

## After phase 15 – pop-ups for UPS, CRAC, generator and floor PDU (23-Dec-2026)

- A click on one of these in 2D or 3D, or in the equipment list, opens a pop-up laid out like the rack's: readings and asset facts at the left, the machine in 3D in the middle. At the side: what a UPS, generator or floor PDU feeds, or the supply and return air of a CRAC over 1 h to 7 d (`EquipmentPopup.tsx`).
- The details box beside the map is left for sensors and for Edit layout. After the pop-up of a power source closes, a small box "Fed from …" says why other racks are faded and clears it.

## After phase 15 – NetBox round 1: full depth, asset tag, bars (23-Dec-2026)

Items 4, 14, 12 and 7 of docs/NETBOX_COMPARISON.md.

- Models have **Full depth** (yes / no, rack-mounted models only; a new model starts at yes). An item of such a model blocks the other face as well, for items and for reservations. "Front and back" on the asset stays for models that are not full depth.
- A model already in use can become full depth only when nothing is mounted or reserved behind its items; the message names the first clash.
- Rack drawings (Assets, Reports, pop-up) show a full-depth item striped on the face behind it.
- Demo models set to full depth: servers, switches and storage; not patch panels, blanking panels and cable managers.
- **Asset tag** belongs to one asset, whatever the capitals. Checked in the form and in imports, and by a unique index. The name of the holder is shown only to users who may see it.
- Assets list: Space and the new Power column are bars for racks, green, orange or red by the limits in Settings › System. Power is what the rack PDUs measure; without a measurement it is the budget, marked "budget". The Power column is left out when the list has no racks. The list refreshes every minute.
- The rack summary uses the same bars for space, power, budget and weight, in place of the lamp.
- An existing database needs: `ALTER TABLE models ADD COLUMN full_depth boolean NOT NULL DEFAULT false;` and `CREATE UNIQUE INDEX ux_items_asset_tag ON items(lower(asset_tag));` (fails if two assets share a tag: change one first). Backup from before: `backups/before-full-depth-20261223.dump`.

## After phase 15 – rack picture in the form of an asset (23-Dec-2026)

- The form shows the rack for everything that goes in one: also a vertical PDU (at its side) and a sensor (on the front or back, at its position). Only an item with a U position can be moved there.
- Without a rack chosen, an empty outline "No rack chosen" holds the place. Floor equipment has no picture.
- + Add item starts with the rack that is open.

## After phase 15 – place of an asset, planned items (23-Dec-2026)

- The form asks for Facility, Building, Floor and Room in four boxes, each with what is in the one above; a level with one choice fills itself in (web/src/app/layout/place.ts). Locations that lead to no room for assets are left out.
- Add item has the page to itself: no location tree there. Everywhere else under Assets the tree stays.
- Planned items in the rack elevation: pale with a dashed blue outline and "Planned", in place of the red outline of plan step 10.3 (it read as a fault). Red is for alarms and conflicts.
- On screens up to 860 px high the form has closer lines, so it still fits without scrolling.

## After phase 15 – status dots (23-Dec-2026)

- In a summary the dot stands right after its figure (Temperature 28.1 °C, dot), not in a column of its own, so all values share one left edge. Drawing the dots as panel lamps was tried and taken back: too fussy at that size. The developer wants a dot there, not a word.

## After phase 15 – All locations (23-Dec-2026)

- First line of the asset tree, always in sight: opens the table of all assets and sets its Location filter back to all (Class and Status stay). Highlighted while the table shows every location.

## After phase 15 – user menu (23-Dec-2026)

- As in the picture the developer supplied: name and role beside an avatar, an icon on every line, Log out below a line of its own with a red icon. Same entries as before.

## After phase 15 – one box for choosing a location (23-Dec-2026)

- `web/src/app/layout/LocationPicker.tsx` is in place of every location drop-down: closed it shows only the name, open it asks for Facility, Building, Floor and Room. ×, Esc or a click elsewhere closes it without a change.
- Floor plans, Floor map, Rack elevation report: a room, taken as soon as it is chosen; never empty.
- No location box in the top bar any more (it stood beside the page's own). Dashboard, Power and Events have it in the page header (`LocationFilter.tsx`), Alarm rules above its table; they share one choice with the assets list. The alarm count in the top bar is for all locations. Floor map offers every room.
- The box is named "Location" everywhere, also where it takes a room.
- Those pages, the assets list, asset and alarm reports, notifications: any level with Apply; × in the box goes back to All locations.
- Locations, Parent: only the levels above that may hold the location; never empty.
- Each of the four boxes, in the panel and in the asset form, has a × that empties it and what is below it. The page changes only when a room is chosen, or with Apply.
- Users keep their tick boxes: a user can have several locations.

## After phase 15 – tables as in the developer's picture (23-Dec-2026)

- Facts about one thing are a Property / Value table (`web/src/shared/ui/InfoTable.tsx`) on every page and in every dialog, in place of the bold right-aligned label lists. One or two lines, and those beside gauges, go without the heading line.
- All tables: a grey heading line, a line between rows, the name that leads somewhere in bold blue. A light border around the table (`--color-table-line`); a darker one was tried and was too much for the developer. A table that fills its box shares the border of the box. The sort arrow stands on the sorted column; on the others it shows under the pointer.
- A box about a table has its name on white; boxes with a picture, chart or form keep the grey band.
- Floor map: Display settings (can be closed with –) and Room information are one card; temperature and humidity in a table of average and maximum. Racks has the count, a search box and headings that sort; a new colour mode starts with its own order again.
- The Details tab of an asset stays a form, so nothing moves when Edit is clicked.

## After phase 15 – one rack elevation (24-Dec-2026)

- The rack pop-up of the floor map uses the elevation of the asset page (`RackDrawing`): vertical PDUs at the sides, reservations, planned items. Its own simpler drawing and the Zero-U table under it are gone. Nothing can be moved in the pop-up.

## After phase 15 – round 2 of the NetBox comparison (24-Dec-2026)

- Locations: Racks and Devices in place of Items, each with what is in the locations below; a click opens the assets list with that location and class. "Devices" (`class=device`) is every class but Rack, also in the Class filter of the list. Save & add another keeps level, parent, status, space type and time zone.
- Models: part number, end of life (marked "Ended" when passed), Clone. A clone takes the pictures, monitoring points and power ports along (`POST /api/models?copyFrom=ID`), not the part number and end of life. The search takes make and model together, and the part number.
- Height, full depth and mounting of a model in use: allowed when every mounted item still fits, else refused with the first clash (overlap, above the top, reserved U). Before, every change of the height was refused.
- Reserved U: last day of a reservation; it counts until the end of that day. A day in the past is refused.
- Assets: notes (also in export and import; a clone does not take them), and Save & add another, which keeps class, make, model, place, rack and status and moves on to the next free U.
- Top search: assets, locations and models in groups. Models only for administrators, because their page is in Settings.
- Existing databases need: `ALTER TABLE models ADD COLUMN part_number text, ADD COLUMN end_of_life date; ALTER TABLE items ADD COLUMN notes text;`
- Messages (toasts): bottom right above the status bar, as in the developer's picture: white card, coloured strip at the left, icon, × at the right. Green done, orange warning, red error, blue information.

## After phase 15 – round 3 of the NetBox comparison (24-Dec-2026)

- Models: Import from catalogue. 5,696 ready-made models (racks, servers, network, storage, passive, rack PDUs, UPS) in `backend/Dcim.Api/Database/catalogue.tsv`, which is part of the software: no internet needed. An import makes the make when it is new and opens the model's page.
- Source: the NetBox device type library (CC0 1.0), commit aa64d8eb. Newer list: clone https://github.com/netbox-community/devicetype-library, then `node scripts/build-catalogue.mjs <folder>`. The source has no classes: the script guesses them from name and ports, so the class can be changed before the import.
- The source mostly has no width, depth and watts for devices. They stay empty and the usual sizes apply.
- Rack drawings (asset page, item form, rack pop-up): the Pictures button shows the devices as they look. Off at first, kept per browser. No pictures of makers are downloaded. Uploaded model pictures stay in the rack report.
- The device fronts of the flat rack drawing follow the developer's picture (`assets/components/devicePlates.ts`): black honeycomb fronts, green drive lights (blue for storage), name on a black label at the top left; patch panel, cable manager and blanking panel each with their own front, told apart by the model name. Planned items get a pale front without drives. The 3D view has its own fronts (`three/faceplates.ts`), after a second picture of the developer: black textured metal, screwed ears, white name labels, grey drive carriers; only the rears are the same.
- No device front shows a figure or the colour of its class: the numbers on the PDU displays were made up, and the developer had the class strip taken off.

## After phase 15 – round 4 of the NetBox comparison (24-Dec-2026)

- Rack page: the front and the back stand side by side (`AssetOverview.tsx`), a chosen device is marked on both, and the buttons over the 3D turn only the 3D. The form of an asset, the rack pop-up and the report are as they were.
- Row tab on every rack (`RowView.tsx`): all racks of its row on one floor line, front or back, free U below, a box with the figures of the rack and device pointed at; a click opens the rack. A rack without a row shows the racks of its room that have none either.
- `GET /api/racks/{id}/row` gives the elevations of the whole row in a fixed number of queries.
- A row of 20 racks fits a 1366 px screen without scrolling; device names are drawn only where a rack is at least 100 px wide.
- Checks: 172 server tests, 128 web tests, seen in the browser at 1366 × 768 and 1920 × 1080.
- The Row tab follows the picture the developer supplied: U scale at the left, light frames, the free U under each rack, legend. Left out with their agreement: "Show by" and zoom. The device colours stay ours.
- The box of the Row tab names the device pointed at first, with its own position and status, then its rack. Vertical PDUs are drawn on the back only there, on both faces of the rack page; the developer chose to leave that.

## After phase 15 – details as cards (24-Dec-2026)

- The Details tab of an asset follows the picture the developer supplied: every section is a card with a grey title band, one line per field, the name on light grey at the left. The status is coloured text there.
- `.form-card` and `.form-rows` in `index.css` make the look; `--line` is the height of a line, the same for text and for a box to type in, so Edit moves nothing. On the asset form it follows the height of the screen (24 to 34 px): the longest column ends above the edge from 1366 × 768 up.
- The space for the rack picture is kept only for what can go in a rack and for a new item; a rack or floor unit uses the full width.
- Same look: Add item, the device connection form, and every table of facts (`InfoTable`). A box with facts and nothing else (device status, test read, power chain, server) has its title band as the heading, in place of Property / Value; the other fact tables keep that line, from the earlier picture.
- While typing (Edit, Add item, a device connection) the cards are a plain form: no lines, no grey behind the names (`.form-typing`), every field in the same place. Identity keeps room for nine fields only on Add item, inside its card; an existing asset has no gap above Placement. The red * stands at the right of the name on every form.
- The Power, Monitoring and History tabs use the same cards (`SectionCard.tsx`, `.table-card`, `.card-stack`): the title on the grey band, the names of columns or lines on light grey, no Property / Value line.
- Text is 15 px everywhere, the size of the asset table (it was 13 px): set once on `body`. Smaller on purpose: status labels, small buttons and notes 14; status bar, legends and gauge names 13; drawings, 3D tags and chart axes as before or 1 px up. Below 1600 px wide an open asset is smaller (12 to 14 px), so it still fits without scrolling.

## After phase 15 – areas and doors in Edit layout (24-Dec-2026)

- Two more buttons in the Add box: Area (drag a box on the map; walls at once, whole tiles) and Door (click on a wall). Both open a panel at the right: Name, Length, Width, Border for an area; Position, Width, Opens for a door. An area has any number of doors.
- A chosen area is dragged by its floor in whole tiles; a door slides along its own wall in steps of 0.1 m. Undo, Redo, Cancel and the Delete key work for both. Moving an area does not move the assets in it.
- Doors are drawn with their leaf and swing in 2D; a gate in a fence has two leaves, also in 3D.
- Two doors cannot overlap, also from the two sides of a shared wall. A room cannot be made smaller than its areas.
- `floor_areas.doors` (jsonb) takes the place of `door_side` and `door_at_m`. An existing database needs, before the new server starts:

  ```sql
  BEGIN;
  ALTER TABLE floor_areas ADD COLUMN doors jsonb NOT NULL DEFAULT '[]'::jsonb;
  UPDATE floor_areas SET doors = jsonb_build_array(jsonb_build_object('side', door_side, 'atM', door_at_m, 'widthM', CASE boundary WHEN 'fence' THEN 3.6 ELSE 1 END, 'opens', 'in'))
    WHERE door_side IS NOT NULL AND door_at_m IS NOT NULL;
  ALTER TABLE floor_areas DROP COLUMN door_side, DROP COLUMN door_at_m;
  COMMIT;
  ```

- Then, for the rotation of areas:

  ```sql
  ALTER TABLE floor_areas ADD COLUMN rotation_deg integer NOT NULL DEFAULT 0 CHECK (rotation_deg IN (0,90,180,270));
  ```

- The local database was changed on 24-Dec-2026; backups before each change: `backups/before-area-doors-20261224.dump`, `backups/before-area-rotation-20261224.dump`.
- Rotation is the same choice of 0°, 90°, 180°, 270° everywhere (`RotationPick.tsx`): while placing, on a placed asset and on an area; R goes to the next one. An area turns with its doors, not with the assets in it. The whole drawn door can be clicked and dragged, also its open leaf outside the area. The map shows what is typed in the two panels before Save; choosing something else without Save drops it.
- Checks: 173 server tests, 137 web tests, seen in the browser at 1366 × 768 on a throwaway copy of the demo floor.
- Pop-ups stand in the middle of the screen (`dialog.modal`, they were pinned 30 px from the top). So a pop-up must keep its height while it loads: keep the space for what is still to come.

## After phase 15 – what the UPS, CRAC and generator pop-ups show (28-Dec-2026)

- Compared with the three brochures. dcTrack gives capacity, voltage and group of a UPS and the cooling capacity of a CRAC, ONION only names the machines, FNT does not mention them; the live readings were checked against Power IQ, RFC 1628 and equipment manuals.
- Added: input voltage and "output / rating" of a UPS, run hours and "output / rating" of a generator, fan speed and cooling output of a CRAC (new roles `crac_fan_pct`, `crac_cooling_pct`), rating and redundancy group in the Asset table.
- Removed as repeats: Status Installed (any other status still shows), the Class column under Feeds (the class heads the column), Loads and Budget, and the Room list when the only room is the one on screen. The Power page and the Power tab keep all of them.
- Wording of Feeds, agreed with the developer: Devices affected, and a column named after the source (If UPS fails) with Power on / Power off; a rack with both feeds shows A, B. The same words in the pop-up, the Fed from box, the Power page and the Power tab.
- A CRAC now has a cooling capacity in kW, stored in `power_equipment_details.rating_kw`; the power chain does not count it as a source.
- The simulated UPS has 200 kW, as its rating says (it was 180), so Load and Output power agree.
- An existing database needs the two readings on the CRAC model and its assets, and a `power_equipment_details` row per CRAC. The local one was changed on 28-Dec-2026; backup before it: `backups/before-crac-readings-20261228.dump`.
- The generator pop-up was planned again around what a person looks for (will it start, can it carry the load, for how long). Left: status, mode, power from, alarm, fuel level, starter battery, engine temperature, run hours, then Load to carry against the rating and Fuel lasts. Right: the Asset table and what it backs up with the load of each; while it carries the load, the heading is Running now and the figure is its measured output. The rack list of a generator is on the Power page and the Power tab only, with rack, room and items.
- The UPS and CRAC pop-ups follow the same plan. UPS: load, output and runtime stand under If the mains fails (Running on battery while the mode says so); at the side the asset, the floor PDUs with their load, and only the racks with devices that have no other feed (Off if this UPS fails). If the other UPS fails = all that its racks draw now on both feeds, with the losses between the UPS and its floor PDUs; "—" when a rack is not measured or stands in another room. The full rack list is on its Power tab. CRAC: Cooling now against its capacity, and Other CRACs = what the other units of the room would deliver without this one against what they can (`cooling.ts`; units that are off or not read do not count, the heat is taken as shared equally). Floor PDU: Load now against its rating (kW beside kVA when it has no kW), and If the other feed fails = all that its racks draw now on both feeds (`feeds.ts`); at the side the asset with Fed from, and Off if this floor PDU fails. Its rack list is on the Power tab.
- Load to carry of a generator is the measured output of what hangs right below the generator, or the budget of a plain load; "—" as soon as one of them is not known. Fuel lasts = fuel level × tank ÷ (load × fuel use); fuel use is an estimate of 0.27 L/kWh unless the asset has its own (Fuel use (L/kWh), `power_equipment_details.fuel_use_l_per_kwh`).
- New reading Power from (role `gen_ats_position`, 1 Mains, 2 Generator). A generator that does not send it keeps the box with "—".
- The simulated mains failure is now 4 minutes: 100 seconds on battery, then the generator carries its own two UPS (it was a fixed 42 kW and the UPS stayed on battery).
- An existing database needs `ALTER TABLE power_equipment_details ADD COLUMN fuel_use_l_per_kwh double precision CHECK (fuel_use_l_per_kwh IS NULL OR fuel_use_l_per_kwh > 0);` and the reading on the generator model and its assets. The local one was changed on 28-Dec-2026; backup before it: `backups/before-generator-panel-20261228.dump`.
- Checks: 173 server tests, 146 web tests, seen in the browser at 1366 × 768.

## After phase 15 – Power page rebuilt (28-Dec-2026)

The old page listed every rack PDU and device in one tree (about 2,800 rows opened out), connected one plug at a time, and showed UPS-1 at 111 % because it added up the planned power of every device on both feeds.

| Now | What it shows |
| --- | --- |
| Left, always there | Generators, UPSs and floor PDUs with their load. The search also finds racks and devices |
| Overview | Warnings with Fix / Connect; load now and "If the other fails" for each UPS and floor PDU |
| Generator, UPS, floor PDU | Every outlet, what hangs on it, the free ones; Change, Remove, Connect |
| Rack | The way of feed A and feed B, and the outlet of every device. Edit opens a pop-up |
| Connect rack (pop-up) | Rack, feed A, feed B, "Plug in all servers". The next free breaker is filled in; supply 1 to A, supply 2 to B |

- Server: `RackFeedService` with `GET /api/power/chain`, `/racks`, `/racks/{id}` and `PUT /api/power/racks/{id}`. `GET /api/power/tree` is gone. `/ports` also names the rack and the load of what is plugged in.
- New warning `not_connected`: a device with a power inlet and no feed, in a rack that has power. It also counts in the dashboard's power warnings.
- Gone from the page: Class, Outlet → inlet and Budget columns and the "Link" button. The single-plug form is still on the asset's Power tab and on UPS and generator outlets.
- A rack without rack PDUs (K18, K19, K20) cannot be connected; the pop-up says so and leads to Add item.
- Later the same day: a floor PDU opens in the left list to its breakers, with the rack on each; a click on one shows the rack, on a free one connects a rack.
- The rack first had a pencil on every outlet and a "Change feeds" button; the developer found that confusing. Now one Edit button: breakers and outlets together, saved in one go (`PUT /api/power/racks/{id}`), so two plugs can change places. Edit on a breaker and Fix / Connect on a warning open it too.
- Every change is now a pop-up over the page, at the developer's request ("Connect racks" as a full screen was hard to use, and generators used a pop-up while racks did not). Rule for the whole site: a short form is a pop-up, a long one (asset, model, location) is a page.
  - `RackDialog`: Connect rack (button at the top right on every view, and free breakers) and Edit rack. The asset's Power tab opens the same one for everything in a rack.
  - `LinkDialog`: generators and UPSs, two choices only (outlet, what it feeds). Inlet, feed and status are worked out: the first free inlet; the side the load gives on; planned when either end is planned.
  - Gone: ticking many racks at once, `POST /api/power/connect-racks` and its preview.
- No database change.
- Checks: 176 server tests, 154 web tests, type check, lint, build. Connecting D01, moving B05 to FPDU-2 and moving UPS-3 to another generator output were done on a throwaway copy, since removed; the live site was only read.
- Open: the older power endpoints (links, ports, trace, downstream, warnings) do not look at a user's location limits; the new ones do.

## After phase 15 – Monitoring page in the layout of the Power page (28-Dec-2026)

The old page was one table of 1,689 devices; a device opened a second page with its whole form, and Test and Edit stood there twice.

| Now | What it shows |
| --- | --- |
| Left, always there | The tree of the Assets page with only monitored racks and devices, a light on each. A location or row has a light only when something in it is wrong. The search finds name, rack, class and IP address |
| Overview | Problems (Offline first, then Reading failed) with Edit; devices online per class |
| Rack (`?rack=`) | Every connected device in it with its readings |
| Device (`?item=`) | Protocol, address, how often it is read, and its readings. Test, Edit, More |
| Connect device / Edit (pop-up) | Device, protocol, IP address, port and the one setting of the protocol; reading interval, timeout, retries and Enabled under More settings |

- `ConnectDialog` is the only form of a connection: the asset's Monitoring tab opens the same one. `ConnectionForm`, `useConnection` and `DevicePage` are gone, with the address `/monitoring/devices/{id}`.
- `ReadingsTable`, `DeviceStatus`, `deviceState.ts` and `useDeviceActions.ts` are shared by the page and the tab. The open and closed lines of the asset tree moved to `useTreeFolds.ts`, used by both trees.
- "Points" are called readings on these screens. A device has one Edit button: its pop-up has the tabs Connection and Readings. On Readings one is chosen from a dropdown, changed, added or removed; one Save sends everything (`useReadingEdits`). The first version had Edit and Remove on every reading, which the developer found confusing next to the Edit of the device.
- Connect device lists only assets without a connection. The API still takes a second connection for one asset; the page shows both.
- Gone: the filters on protocol and status, and the paged table.
- `index.css` had a second, older copy of the tree, assets and power styles after the new ones (a slip while editing the Power page); it overrode the new ones, so the two dropdowns of a feed were narrow. The copy is removed.
- The server refuses an address that cannot exist (`DeviceWriteValidator.IsAddress`): 10.0.0.300, 10.0.5, an address with a port or a slash, a name with spaces. Host names are still allowed.
- No database change.
- Checks: 158 web tests, 189 server tests, type check, lint, build. Connecting, editing, testing and disconnecting were done on a throwaway copy, since removed.

## After phase 15 – Reports in the layout of the other pages, and fast (28-Dec-2026)

- The lag came from Rack elevation: it opened with all 200 racks ticked, which was 204 requests, 165,880 elements on the page and 2.4 s in which the browser did not answer; the page opened after it was slow too. Now only the list is loaded.
- Every report fills the screen under the tabs, its main button at the top right, and only the rows scroll (`DataTable fill`).
- Assets and Alarms: filters in one line, 50 rows a page, sorting on the Assets headings, Export at the top right. The Filter box at the left and the preview of 25 rows are gone. A search is sent once, 0.3 s after the last letter (`useDebounced`).
- Trends: chart over the full width, the figures below; + Add reading is a pop-up with Device and Reading drop-downs. What is in the chart is in the address (`?points=4,69&range=24h`). The bucket count is gone.
- Rack elevation: a list of racks (location, row, name; space, power, status) with tick boxes, and Print for the ticked ones; the pop-up asks for the faces and for blocks or pictures. Only ticked racks that the filter shows are counted and printed; the ticks of hidden racks come back when they are shown again. The first version had the tree and one drawing, which repeated the Assets page and could not print hand-picked racks. Two or more racks of a row come in one request (`/racks/{id}/row`), and the sheets are only made for the print.
- Server: a list sorted by a value that repeats is sorted by id after it (`ApplySort`), so no line is on two pages or on none. No database change.
- Checks: 165 web tests, 190 server tests, type check, lint, build; looked at with the demo data.

## After phase 15 – Events in the layout of the reports (28-Dec-2026)

- Active alarms: filters in one line (location, severity, search), tick boxes on what is not acknowledged, and one button at the top right, Acknowledge, with one comment for all ticked alarms. The Ack button and the pencil on every line are gone, and so are Refresh (the list asks again every 15 s) and the counts in the title.
- As in Rack elevation, only the ticked lines that the filter shows count. An alarm that somebody else acknowledged meanwhile is not an error.
- The text of an alarm opens a pop-up with everything about it and its comment. Point, type and the full location are there.
- Alarm history: 50 rows a page, search sent once, Export CSV at the top right, Clear for the filters. The column chooser is gone.
- Reports › Alarms was the same list, so it is gone; `/reports/alarms` opens Alarm history. No change on the server: the CSV address is the same.

## After phase 15 – Alarm rules: a page at a time, and many at once (28-Dec-2026)

- The page was slow because it drew all 4,616 rules, some 46,000 cells; the server answers in 0.07 s. Now 50 rows are drawn.
- Those rules are only 27 different ones, repeated for every asset. So: filters for class, reading, rule ("> 60 %"; humidity has a low and a high one, both warnings), severity and state, tick boxes, and Edit and Delete for all ticked rules that the filter shows. The text of a rule opens that one rule. The pencil and the bin on every line are gone, and so are the columns Location and Message (both are in the pop-ups).
- Edit changes only what is typed; a field in which the rules differ says No change. Condition and threshold are closed when the rules are for different readings.
- Server: `PATCH /api/alarm-rules/bulk` (all or nothing, only rules that really change lose their active alarm) and `POST /api/alarm-rules/bulk-delete`. A rule has the class of its asset (`itemClass`). Saving one rule no longer reads all rules to answer. No database change.

## After phase 15 – One legend under the three trees (28-Dec-2026)

- The legend under the asset tree can be hidden (Hide legend / Show legend). The same legend is now under the trees of Power and Monitoring. The choice is kept in the browser (`dcim.tree-legend`) and holds for all three pages.

## After phase 15 – Settings lists in one layout (28-Dec-2026)

- Users, Notifications, Custom fields, Models, Audit log and the rows of a room work as Alarm rules does: filters above, main button at the top right, only the table scrolls. Tick to edit (one) or delete (any number); the blue name opens one. No pencil or bin per line. Shared: `useTicks` with `TickButtons`, `Filter`, `DeleteDialog`.
- Delete goes on when the server refuses one: that one stays and its reason shows as a toast.
- Users: roles in a pop-up, Unlock in the pop-up of the user. The own account has no box.
- Notifications: the page is the list of recipients, with email and SMS on or off above it. Mail server, SMS gateway and tests are in one pop-up with one Save. A test always uses what is typed: with changes the button saves first and says so.
- Custom fields, pick-lists and required fields are one table at a time (`?view=lists`, `?view=required`). A pick-list value now asks before it is deleted.
- No change on the server.

## After phase 15 – Power tab of an asset in the same layout (28-Dec-2026)

- "Fed from" at the top, one line per feed from the generator down (it was the Trace box, the other way round). Below it one table: Ports, or Racks fed for what feeds others. Before, both stood side by side, each with its own scroll bar.
- Tick a port: Connect (one; also to change it) and Disconnect (any number, asked once). Not called Edit, because the Edit of the asset is right above. The pop-ups are those of the Power page.
- Left out: Kind and No. (both are in the name of the port) and Budget (empty on all 12,718 ports). New: Load per outlet.
- A viewer no longer sees buttons the server would refuse.
- `DeleteDialog` takes another verb, for Disconnect. No change on the server.

## After phase 15 – Power page in the same layout (28-Dec-2026)

- The breakers of a floor PDU and the outlets of a UPS or generator are ticked: Connect (one; also to change it), Disconnect (any number, asked once), Clear; Show (All, Connected, Free) and a search. Edit, Remove and Connect on every line are gone. It is the same part as the Power tab of an asset (`PortsView` with `power`), with the columns of this page.
- "Fed from" is the whole way (GEN-1 › UPS-1), not only the unit just above. None for a generator.
- Warnings are ticked too; Connect opens the pop-up of the rack. The word Fix is gone.
- The rack view is unchanged: its one Edit already changes both feeds and every outlet.
- No change on the server.

## After phase 15 – Fewer blue links (28-Dec-2026)

- One blue name per line: the first that can be clicked. The rest is black and turns blue with an underline under the mouse: the names in the three trees, the name at the top of a box, the way of the power, the rack PDU beside its rack, the text of an alarm and of a rule. All still open what they opened. A UPS that both feeds hang on stays red.
- In code: `link link-quiet`, or `quiet` on `ItemLink`; box titles and `.power-path` do it by themselves.

## After phase 15 – Tables with pages do not scroll (28-Dec-2026)

- A page has as many rows as fit on the screen (11 at 1366 × 768, 21 at 1920 × 1080 for All assets), so only Previous, Next and the page numbers move through a list. The choice of 25, 50, 100 or 200 rows is gone. When the window changes size, the first row stays in sight.
- `useFitRows` measures the box, `usePage` keeps the first row; used by `DataTable` with `fill`, All assets and the History tab. `PageBar` below all of them. All lines are 32 px and do not wrap (lower in the History card).
- Tables without pages (breakers, ports, devices of a rack) still scroll.

## After phase 15 – Dashboard: five tabs, one screen each (28-Dec-2026)

- Overview, Power, Environment, Space, Inventory. Each has its figures at the top and six boxes, and never scrolls from 1280 × 720 and 1366 × 650 up. Statistics only, no tables. The choice of figures follows the dashboard pages in the dcTrack guide (chapter 5).
- Everything is a link: a box title opens the page named at its right, a line opens that asset there, a class, status or room opens Assets with only those (a room becomes the chosen location). Visualization takes `?colour=temperature|power|space`, Models takes `?make=`. Makes and models are not links for who cannot open Settings.
- Rankings show as many lines as fit. Full lists get lower lines first; if that is not enough, the last line says how many are left and opens the page with all of them.
- Gone: the Alarms tab (`/dashboard/alarms` opens Events), gauges, the charts with all 201 racks, the table of floor PDUs, battery, run hours and PDU energy. All of these are on the Power page, Monitoring or the asset.
- 1 h to 30 d is beside the tabs of Power and Environment. NOC mode turns through the first four tabs.
- "Power" over time is the load of the racks (the sum of their rack PDUs), the same as the figure IT load, not the UPS output of the drawing (320 against 334 kW).
- Server: `GET /api/dashboard/power-trend` (mean per PDU, then the sum, in whole buckets only); inventory has `byModel` and ids; environment has the points for the trend report. No database change. The retention test now puts its setting back.

## After phase 15 – No hot and cold aisles on the floor plan (28-Dec-2026)

- The coloured bands with their names on the 2D map and their two lines in the legend are gone. Floor vents and the heat map stay. `aisles.ts` is now `vents.ts` with the Floor vent tool only.
- Aisle containment of a row is gone too, from Settings › Locations, the API (`aisleType` of a row and of a rack in the scene) and the setup scripts. An existing database keeps the unused column `rows.aisle_type`; to drop it: `ALTER TABLE rows DROP COLUMN aisle_type;`

## After phase 15 – A common floor layout, and what stands in its rooms (28-Dec-2026)

- The demo floor follows the usual order of rooms: data hall, corridor, UPS room and generator yard, entrance, network room, operations room, staging and store, loading bay. No battery room. No asset moved but its sensor, now `NET-RM-TH` in the network room.
- Things that are no assets (battery cabinets, switchboard, fuel tanks, fibre frames, desks, video wall, workbenches, shelves, trolley, pallets, pallet jack) are `fittings` of an area: drawn in 2D and 3D, not in the Add list, without a page. They move, turn and go with their area; Undo brings them back. There is no screen to add one: they are set in the database or through the API.
- An existing database needs: `ALTER TABLE floor_areas ADD COLUMN fittings jsonb NOT NULL DEFAULT '[]'::jsonb;`
- A new kind: `fittings.ts` (size), `FittingSymbol.tsx` (2D), `Fittings3D.tsx` (3D) and `AreaWriteValidator.FittingKinds`.
- A door in a wall from 1.5 m has two leaves.

## After phase 15 – Seven additions to the 3D floor map (29-Dec-2026)

Rows 1 to 7 of `docs/VIDEO_REVIEW.md`. No new button over the 3D view: all of it is in Display settings, the rack list and the pop-ups.

| # | What | Where |
|---|---|---|
| 1 | See-through racks | By themselves while the heat map, a slice, the airflow, a legend group, a search or a power path is on |
| 2 | Legend with counts | Display settings: a click on a line shows only those racks, in 3D and in the rack list; again: all |
| 3 | Bars | Display settings, Racks: Solid / Bars. Off for Status and Inlet temperature. New colour: Weight used (80 / 95 %) |
| 4 | Temperature slice | Display settings, Shown on: Floor / Flat slice / Upright slice; slider beside the heat key |
| 5 | Expected airflow | Display settings, Airflow. Needs a cooling unit and racks on the plan |
| 6 | Search pins | Search box over the rack list: also asset name, make, model, serial number, asset tag, IP address, host name and customer of what stands in the racks |
| 7 | Power path | Button in the pop-up of a rack, floor PDU, UPS or generator; the box at the right ends it |

- The slice and the airflow are estimates. The slice is worked out between the sensors (those higher or lower than the slice count less); the airflow follows where the cooling units, vents and racks stand and which way each rack faces. Neither is CFD and the screen never says so.
- Power lines run overhead (feed A lower, feed B higher) in straight pieces. They show what feeds what, not where the cables lie.
- The small "Fed from UPS-1" box that stayed after a pop-up is gone: Power path takes its place. `?feeds=` from the Power page still marks the racks.
- Server: `GET /api/floorplans/{roomId}/find`, `GET /api/power/path/{itemId}`, and `weightKg`, `maxWeightKg`, `weightPct` on each rack of the scene. No change to the database.
- 3D parts: `GlassShells` and `Bars` in `FloorEquipment.tsx`, `HeatSlice.tsx`, `Flow.tsx`, `AirFlow.tsx`, `CountPins.tsx`, `PowerLines.tsx`; the sums are in `heatmap.ts` (`airAt`, `sliceValues`) and `airflow.ts`.
- Speed with the 200 racks of the demo floor, view turning, 1366 × 768: a frame every 8 ms in each of the seven (12 ms with the airflow arrows moving). The first heat map of a room takes about 0.7 s once.

## After phase 15 – One line over the floor map in place of Display settings (29-Dec-2026)

The Display settings box had seven controls that depended on each other. The map now shows one thing at a time.

| Before | Now |
|---|---|
| Display settings box at the left | Gone. At the left: Legend, then Room information |
| Colour list | Show: Status / Temperature / Humidity / Power / Space / Weight / Airflow, over the map |
| Heatmap, Shown on | Heat map: Off / Floor / Flat slice / Upright slice, beside Show, for Temperature and Humidity only (Humidity has no Off) |
| Racks: Solid / Bars | Beside Show, for Power, Space and Weight only |
| Expected airflow | A view of its own |
| Warning, Critical, System limits | Pop-up behind the Limits button on the legend |
| Sensors, Drawing | At the right of the line |
| Top / Iso / Front / Back / Left / Right and Heat map on the 3D view | Gone. The pad at the bottom right turns the view; Home is the Iso view |

- Humidity and Airflow have no colour of their own: the racks keep their status colour.
- Temperature keeps its heat map for the next time it is shown. A legend group ends when the view changes.
- A map narrower than 1040 px has a second line for the choices of the view, there for every view, so the map never moves.
- Kept in the browser: `viz.show`, `viz.temperatureHeat`; no longer read: `viz.mode`, `viz.heatmap`, `viz.airflow`, `viz.settings`, `viz.view` (an older version kept 2D / 3D there).
- Files: `ViewBar.tsx`, `LegendPanel.tsx` (with the Limits pop-up); `DisplayPanel.tsx` is gone.

## After phase 15 – Expected airflow on a darkened room (29-Dec-2026)

The thin blue and red lines were hard to see on the bright room.

| Part | Now |
|---|---|
| Room | Darkened while Airflow is shown; every other view as bright as before |
| Colours | A little brighter: cold `#2a84ff`, hot `#ff4633` |
| Lines and arrows | As they were: blue from the cooling units along the floor, up the vents, into the rack fronts; red out of the backs, over the racks, back to the cooling units |

- Tried and taken out again the same day at the developer's word:
  - wide bands that turn from blue to red through each rack, with white arrows;
  - the look of the Clarity LC video: many short arrows in every aisle and over the rows, racks as blocks in the colour of their temperature, blue floor before the fronts.
- Only the dark room was kept. The drawing of the second try: scratchpad `mockview/airflow-video3.html`.
- Still an estimate from where the cooling units, vents and racks stand and which way the racks face: not measured, not CFD.
- `AirFlow.tsx` draws a dark sheet over the whole picture after the room and before the arrows; the arrows in `Flow.tsx` are drawn after it (`transparent`), which the power path shares without looking different.
- Speed with the 200 racks of the demo floor: a frame every 13 ms.

## After phase 15 – One thing on the 3D map at a time (29-Dec-2026)

A power path stayed on the map when another view was clicked, so it lay over the airflow or a heat map.

| Click | Before | Now |
|---|---|---|
| A Show button while a power path is on | Path stayed | Path goes |
| Power path while Airflow or a heat map is on | Both drawn | Show goes to Status, then the path |
| A Show button after a legend line was picked | Pick cleared | Same |
| A Show button while a search is typed | Search stays | Same: the search is a filter of the rack list, not a view |

- `VisualizationPage.tsx`: `showView` clears the path; `showPath` calls `showView("status")` first.
- Checked for leftovers between all the Show buttons (heat map, slices, bars, airflow, dark room): none.

## After phase 15 – Arrows on a long power path (29-Dec-2026)

A path with more than 12 runs (a UPS or generator and the racks it feeds) was drawn without moving arrows, to keep twenty runs in one row from laying their arrows on each other. It looked as if the arrows had stopped working.

| Path | Before | Now |
|---|---|---|
| Up to 12 runs (a rack, a floor PDU with few racks) | Arrows on every run | Same |
| More than 12 runs | Thin lines, no arrows | Thin lines; arrows on the run to the farthest rack of each row, each way and each feed, and on the runs between the units |

- `PowerLines.tsx`: `arrowRuns` picks those runs; test in `visualization.test.ts`.
- UPS-3 on the demo floor (117 racks fed): a frame every 12 ms.

## After phase 15 – Lighter see-through racks (30-Dec-2026)

See-through racks were drawn with dark lines; on 200 racks the lines lay over the bars like a dark net.

| Part | Before | Now |
|---|---|---|
| Lines of a see-through rack | Dark slate `#40566e` | Light grey-blue `#8296ab` |
| Fill of a see-through rack | `#8fa6bd`, 9 % | `#b4c4d6`, 17 %: pale, still a box |
| Frame of a bar | Grey fill, dark lines | Filled faintly with the bar's own colour, light lines |
| Under a slice, on the airflow's dark room | – | As faint as before |

- The shape stays. Checked against the developer's videos: uinnova keeps each rack as a pale box tinted in its level's colour around the bar, and as a grey ghost on the heat map; Clarity LC turns what is not picked into pale grey boxes. dcTrack's guide has no see-through mode; its Isolate mode flattens the racks that are not picked.
- `Floor3D.tsx` (`GLASS`, `glassLook`), `FloorEquipment.tsx` (`BAR_FRAME`).
- Undone later the same day at the developer's wish: see-through racks are back to the first look (fill `#8fa6bd` at 9 %, lines `#40566e`, `#33475c` on a wide floor). The lighter look was made for the frames around bars, and those are gone; what is left see-through (heat map, slice, airflow, another row, not picked) read better dark.

## After phase 15 – Rack tags in the 3D view (30-Dec-2026)

The name and value printed flat on a rack's top could not be read. Drawn first (scratchpad `mockview/rack-tags.html`), agreed, built.

| Part | Before | Now |
|---|---|---|
| Name and value of a rack | Printed on its top | A tag over it that faces the viewer; on a bar it stands on the bar |
| Value | Percent | The amount: kg, kW, U, °C; the percent stays in the box under the mouse |
| Text on the rack top | There | Gone in every Show view; floor units keep their name on top |
| Tags of floor units and room sensors | There | Same |

Which rack has a tag (`tags.ts`, drawn by `TagProjector` in `Floor3D.tsx`):

| Case | Tag |
|---|---|
| From afar | None |
| Nearer | Every fourth rack of a row, then every second, then every rack: always the same ones, so the names stay put while the camera moves |
| Room for it | The amount under the name |
| Warning or Critical | Always, name and amount |
| Two tags would lie on each other | Critical first, then Warning, then the nearer rack |
| A floor unit's or sensor's tag is there | An ordinary rack tag gives way; a Warning or Critical one lies over it |
| Rack faded out (other row, not picked), airflow, heat slice, power path, rack with a count pin | None |

- Differs from the drawing: the drawing named every rack or none. Seen at the usual angle the racks stand too close for that, so nearly no tag showed; every second or fourth rack is named in between.
- Tag sizes are worked out from the text (`rackTagSizes`), not measured on the page: keep them in step with `.tag3d-rack` in `index.css`.
- Live, 200 racks: no tag on another at any zoom; 12.5 ms a frame while the view turns.

## After phase 15 – Tags in the SCADA look (30-Dec-2026)

The developer supplied a mockup and a palette for the tags over the 3D view; followed as given.

| Tag | Before | Now |
|---|---|---|
| Rack | White box, dark text | Dark box `#253442`, white bold name, border `#87939E`, pin |
| Floor unit (UPS, CRAC, floor PDU, generator) | White box, name over the lines | Head `#182633` with white name and a lamp at the right, panel `#E9EDF1` with label left and value right, border `#87939E`, pin with a dot at the unit |
| Lamp | – | Green `#22A66B`; amber, red or grey by the unit's state |
| Reading over a room sensor | White box | The dark rack-tag look (not in the mockup; my choice, so the tags are one family) |
| Box under the mouse | White | The floor unit's look: head with name and lamp, panel with label left and value right, no pin (asked for after the tags) |

- Rack tags are a little larger than before (12 px name), so `rackTagSizes` in `tags.ts` was brought in step: name only 36 × 21 px, with amount 35 px high.
- The API run from the scratchpad was restarted with the per-request log line off (it had written 4.9 GB in a day); no project file changed for that.

- Later the same day: the flat boxes did not have the mockup's feel. Added its shading to tags and to the box under the mouse: corners 3 to 4 px, a light rim with a dark hairline, a sheen from top to bottom on head and panel, a lamp lit from the upper left that glows in its own colour, a soft shadow, darker labels, a light pin with a dot. All in `index.css` (`.tag3d-*`, `.tip3d`).

- Later again: a floor unit's tag and the box under the mouse said the same readings twice and lay on each other. A unit's tag is now its name and lamp only, as a rack's is its name; the readings are in the box under the mouse. Every floor unit has a tag, also one without readings. `TagProjector` places all tags with `placeTags`: unit tags first (critical, warning, then the nearer one), room readings give way to them, ordinary rack tags to both. This departs from the mockup, which had the readings in the tag; the developer asked for it.

- Lamp: a floor unit's tag over the floor is now its name alone; the lamp is only in the box under the mouse. The lamp there and the one on the unit's body follow the new `lampLevel` (`colours.ts`): alarm first, then grey for a unit that is offline or not running (`gen_status` 0, `crac_status` 0), green only for one that runs. Before, a generator on standby read "Stopped" beside a green lamp. The legend counts still use `statusLevel` (a stopped generator counts as Normal).

## After phase 15 – Room total in the 3D view (30-Dec-2026)

Asked for after the developer saw uinnova's weight view (video 1, 1:45), which has a box with the room's capacity, used, free and usage rate.

- A box at the top right of the 3D view in Power, Space and Weight: "Room weight" with Capacity, Used, Free and Used %. The developer asked for weight; Power and Space have the same box so the three modes stay alike.
- `roomFacts` in `colours.ts` adds the racks up. Used counts every rack; Free and Used % count only racks that have a limit.
- It has the look of the box under the mouse (`.tip3d`), placed by `.room-corner`.
- Beside it, at its left, a small colour scale after Sunbird's floor map report: a bar that is green, amber and red, with 0 and the numbers where Warning and Critical begin (80 and 95 for weight and power, 70 and 90 for space; the limits set under Limits). The Legend box at the left of the page is unchanged.
- Compared at the same time: uinnova, Sunbird dcTrack and Siemens Clarity LC all show weight per rack against its limit (bar height or rack colour), never per server on the floor, and none prints a name or amount on the rack.

## After phase 15 – Bars without the rack shape (30-Dec-2026)

At the developer's wish (a list they brought): in Bars the see-through rack shape and its upright frame are gone. Tried first, then kept by the developer the same day.

| Part | Before | Now |
|---|---|---|
| Rack shape over a bar | Pale glass with a thin frame of the rack's full height | Not drawn |
| Bar | Coloured block, height = how full | The same, with a thin dark outline (`BAR_EDGE`) |
| Mouse | The glass shape felt the mouse | The bar itself does |
| Tag, legend, room total | – | Unchanged |

- Lost with the frame: the rack's full height beside the bar, so a bar no longer shows how far it is from full. The colour, the tag and the box under the mouse still say it.
- Racks of another row, or not picked in the legend, are still glass.
- `Bars` in `FloorEquipment.tsx`; `GlassShells` is still used for the other glass.

## After phase 15 – Slice of the heat map after the developer's mockup (30-Dec-2026)

The developer supplied a picture for the temperature and humidity slice; followed as given.

| Part | Before | Now |
|---|---|---|
| Racks behind an upright slice | See-through cages | Drawn as they are, in their own paint (no level colour on top) |
| Racks between the camera and the slice, or cut by it | See-through cages | Grey ghosts (`GHOST`, 50 %), so the sheet shows through |
| Racks under a flat slice | See-through cages | All grey ghosts: the sheet cuts every rack |
| Sheet | Colours only, white rim | Thin lines of equal value on it (10 steps across the scale), the unit in a corner ("°C" or "RH (%)", readable from both sides), a little more solid |
| Key and slider over the 3D view | White boxes | Dark panels with white text; the slider is blue |

- The developer reported the swap on zooming a second time, as a bug. The side now goes by the way the camera looks, not by where it stands: zooming and sliding the view never swap the racks; only turning the view past the sheet's own line does (8 degrees past it, `SLICE_SIDE_TURN`). The 2 m slack below is gone.
- (Replaced.) The swap happens when the camera passes through the sheet's plane, which zooming with the mouse wheel can do. The developer took it for a bug. It now waits until the camera is 2 m past the plane (`SLICE_SIDE_SLACK_M`), so it swaps once and not back and forth.
- Which racks are ghosts follows the camera: `SliceSide` in `Floor3D.tsx` tells which side of the sheet the camera is on, and the looks are worked out again when it crosses.
- `contourMask` in `heatmap.ts` finds the lines; the sheet's picture is drawn four times as fine as its values so they stay thin.
- The key in the Legend box at the left is unchanged. Not checked at close range: the unit's text on the sheet.
- Later the same day, at the developer's wish: the key and the slider moved from the bottom left to the top right of the 3D view (`.room-corner`), in the look of the Power, Space and Weight boxes there (dark head, grey panel) instead of the mockup's dark panels. The key has its numbers over the bar, like the Used % scale; the slider's head carries its name and where it is.

## After phase 15 – Airflow drawn like the power path (30-Dec-2026)

The developer's own idea, built as asked.

| Part | Before | Now |
|---|---|---|
| Lines | Thin, half see-through | Solid, as thick as the power path's (`lineRadius` 0.035 m) |
| Arrows | Small (0.8), 1.3 m apart, slow | The power path's: size 1.5, 2.4 m apart, speed 1.6 |
| Room | Darkened by a sheet over the picture | Lit as in every other mode; the sheet is gone |
| Racks | See-through | See-through, unchanged |

- `AirFlow.tsx` holds the look in `LOOK`; `Flow.tsx` gained `lineRadius`, and a line of opacity 1 is drawn solid.
- Colours (blue cold, red hot) and the paths themselves are unchanged.
- Kept by the developer after seeing it live.
- Later the same day, after a picture the developer brought from ChatGPT: fewer lines. `airPaths` now gives one cold line under each aisle (two lines of racks that face each other share it), with short branches off it up into the rack fronts (one for about every 5 racks, 4 at most per line of racks), and one hot line over each line of racks, from the rack farthest from the cooling unit back to it. Before, every line of racks had up to 6 cold and 4 hot lines, each the whole way from or to the cooling unit. From the picture only this was taken: its solid racks and thin lines were not, as the developer keeps our lines and see-through racks.
- `Flow.tsx` cuts a long path into more steps (one per 0.15 m), so the bends of a 20 m line stay round.

## After phase 15 – Legend in the map's corner, Legend box removed (30-Dec-2026)

The developer asked to remove the Legend box at the top left, as the 3D corner already explains the colours, and to add Status there. Asked first what should happen to the rest of that box (counts, click to pick, Limits) and to the 2D view; they chose to move everything and to give 2D the same boxes.

| Was in the Legend box | Now |
|---|---|
| A line for each level with its racks counted; a click picks those racks out | Box at the top right of the map (`MapCorner.tsx`): "Status", "Inlet temperature", or "Used %" in Power, Space and Weight, where the lines stand under the colour scale |
| Limits button | In the head of that box |
| Airflow's two colours | Box "Airflow" at the top right |
| Heat map key | Already at the top right; in 2D it is there now too |
| Floor vent sign | Gone |

- The same boxes show over the 2D map, with the room total in Power, Space and Weight.
- The 2D plan's small scroll bar: a first try shrank the tiles until the whole room fitted (least size 5 px); the developer wanted the plan's size kept and only the space around it made smaller. So: the band for the letters and numbers is 18 px (was 24), the edge at the right and bottom 4 px (was 12), and a tile may be 12 or 13 px where 14 does not quite fit (`MIN_TILE_PX` 12, was 14). A room that does not fit at 12 px scrolls as before.
- The plan keeps 246 px at its right free for the legend where its box is wide enough (`keepRight`), and stands in the middle of the rest, so the boxes stand beside it, not on it. The middle of the whole box was tried at the developer's wish and undone the same day: there the plan's right edge ran under the legend, and their picture of the look they want shows the plan clear of it. In a narrow box, or zoomed in, the plan runs under the boxes.
- Rack list beside the map: the Tile column stays on one line ("M12–M13" broke in two under the longer headings "Weight %", "U used %", "Power %"). Its cells have 7 px at the sides in place of 10 (`table-narrow`), so the three columns fit the 259 px the list has beside its scroll bar.
- The boxes of a stack are equally wide, in 2D and 3D (the room total as wide as Used %, the slider and the levels as wide as the heat map's key), at the developer's wish.
- The boxes stand one under the other in the corner, right edges in line, in 2D and 3D: the heat map's key, the levels, the room total, the slider of a slice. The developer's picture of 30-Dec-2026 shows them so. Side by side they covered a wide strip of the 2D plan; a line of their own over the plan was tried in between and turned down.
- In 3D under a heat map the level lines are left out, as the racks are not coloured by level there.
- The left column now starts with Room information. `LegendPanel.tsx` is deleted; the limits dialog is opened by the page.

## After phase 15 – one Status line and one name per reading (30-Dec-2026)

- The developer found the box under the mouse different on every asset: Status only on a CRAC (On / Off) and a generator (Running / Stopped), Mode on a UPS, nothing on a rack or a floor PDU, "Load" in % on one and in kW on another, and short names (Inlet, Engine, Supply) against the full ones on Monitoring.
- Status is now the first line on every asset, in the legend's words: Normal, Warning, Critical, Offline (`statusLine`, from alarm and communication).
- What a unit is doing is its State: Online / On battery / Bypass (UPS), Running / Stopped (generator, CRAC). A generator's Auto / Manual / Off is Control. A CRAC said On / Off before (`EnumLabels`).
- A line is called what the reading itself is called (`LiveValue.name`), so the box under the mouse, the pop-up, the asset page and Monitoring say the same. `SHOWN` in `scene3d.ts` lists the readings per class and their order.
- Lines: rack = inlet temperature, power, space, weight (new); UPS = state, load, output power (new), battery charge, battery runtime (battery temperature is in the pop-up only); generator = state, control, fuel level, engine temperature, output power; CRAC = state, supply air, return air, cooling output (new), fan speed (new); floor PDU = power, input current, voltage; sensor = temperature, humidity.
- Checked against the brochures and `docs/VIDEO_REVIEW.md`: the cooling unit in video 2 (13:50) shows fan, cooling, humidity, supply and return, and both products show weight per rack; the rest was already there. No new device reading was needed. A server sends no on/off, so it has no State.
- The UPS and generator keep "Output power" (it stands beside Output voltage and Output current on Monitoring); the proposal to the developer said "Power" there.
- The list of other equipment shows State, or Status for a unit that reports none (it showed the first reading, for a floor PDU its kW).
- Seed: `ups_mode`, `gen_status`, `crac_status` are named State, `gen_mode` Control, `pdu_inlet_a` of a rack PDU Input current (as on a floor PDU).
- The local database was renamed the same way on 30-Dec-2026, only where the name was still the seeded one. **The backup before it failed** (the dump's path was rewritten by Git Bash) and the rename ran all the same; nothing else was touched. To undo:

  ```sql
  UPDATE model_point_templates SET name='Mode' WHERE role='ups_mode' AND name='State';
  UPDATE model_point_templates SET name='Status' WHERE role IN ('gen_status','crac_status') AND name='State';
  UPDATE model_point_templates SET name='Mode' WHERE role='gen_mode' AND name='Control';
  UPDATE model_point_templates t SET name='Inlet current' FROM models m WHERE m.id=t.model_id AND m.item_class='rack_pdu' AND t.role='pdu_inlet_a';
  UPDATE points SET name='Mode' WHERE role='ups_mode' AND name='State';
  UPDATE points SET name='Status' WHERE role IN ('gen_status','crac_status') AND name='State';
  UPDATE points SET name='Mode' WHERE role='gen_mode' AND name='Control';
  UPDATE points p SET name='Inlet current' FROM items i WHERE i.id=p.item_id AND i.item_class='rack_pdu' AND p.role='pdu_inlet_a';
  ```

- The box "Power path of …" stands at the left under Room information, in the same card (it stood at the right, above the rack list, and pushed the list down). The developer asked for it. Its table has the look of the tables above it (inside the box's margins with its own border; it ran edge to edge). Between it and the room's facts a line as wide as the tables (#D5DBE0, the developer's colour) with 26 px above it, after the developer's mockup (in a window under 800 px high a thin line and little air, so the card fits without scrolling). No × in the box (at the developer's wish); without it the developer found no way out, so a red "Exit mode" button (a word only, no ×) stands beside Row at the top left of the 3D view while a path is on, and at the same corner of the 2D plan (the developer asked for red and for that place; a line "Power path, name, Exit" beside the Show buttons was built first and taken out again). A click on a Show button, a line of the legend, the search or another location still ends it too.
- The Power path button of a pop-up is light blue with blue text and an outlined lightning icon (`btn-soft`, variant "soft"), after the developer's picture; it was grey, and for a moment the main button's blue with white text.
- The label before the buttons Status, Temperature … Airflow reads "Mode" (it read "Show"), at the developer's wish; the group's name for screen readers and tests is "Mode" too. Its first button reads "Default" (it read "Status"): to the developer Status is the legend's name, not a mode's; the legend keeps the title Status.
- "Status" also names an asset's place in its life (Installed, Planned, Reserved) on the Assets pages. Both uses were there before; not changed.
