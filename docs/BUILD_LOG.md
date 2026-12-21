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
