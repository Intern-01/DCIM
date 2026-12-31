# DCIM API

Base address in development: `http://127.0.0.1:5180`. The interactive reference (Scalar, from the OpenAPI document) is at `/scalar`; the document itself at `/openapi/v1.json`. This file is the short version: conventions, sign-in, and every endpoint with the role it needs.

## Conventions

| Topic | Rule |
|---|---|
| Format | JSON, camelCase. Times are UTC ISO-8601 (`2026-12-22T08:00:00Z`). Ids are numbers. |
| Errors | RFC 9457 problem details: `title`, `status`, `detail`; validation errors (400) add `errors: { field: [message] }`. |
| Status codes | 200 / 201 with the saved object, 204 for deletes, 400 validation, 401 not signed in or token expired, 403 role too low or password change required, 404 not found or outside the user's locations, 409 conflict (in use, already acknowledged, last administrator), 423 account locked. |
| Paging | List endpoints that page take `page` (from 1) and `pageSize` and return `{ items, total, page, pageSize }`. |
| Files | Exports and images are plain GET downloads (`.xlsx`, `.csv`, images). |
| Audit | Every create / update / delete through the API is written to the audit log with the signed-in user; secrets and password hashes are stored as `***`. |

## Sign-in

1. `GET /api/auth/login-page` (no token) → `{ banner, passwordMinLength }` for the login screen.
2. `POST /api/auth/login { username, password }` → `{ token, expiresAt, sessionMinutes, user }`.
   - 401 `Wrong user name or password.` (same text for an unknown user), 401 `This account is disabled.`, 423 when locked.
   - After `Lockout attempts` wrong passwords in a row (Settings › System, default 5) the account is locked for `Lockout minutes` (default 15), or until an administrator unlocks it.
   - Every attempt writes a `login` row to the audit log (failed ones with `result` = failed / locked / disabled).
3. Send the token on every call: `Authorization: Bearer <token>`.
   - Links and images cannot send a header, so a **GET** also accepts `?access_token=<token>`.
4. The token is valid for the session timeout (Settings › System, default 30 min). `POST /api/auth/refresh` returns a new one; the web app refreshes only while the user is active, so an idle session ends.
5. When `user.mustChangePassword` is true (first sign-in, or after an administrator reset), every endpoint except `/api/auth/*` answers 403 `Password change required` until `POST /api/auth/change-password { currentPassword, newPassword }` succeeds; it returns a new token.
   - Password rule: at least `Password minimum length` characters (default 10), at most 128, a letter and a digit, not containing the user name, different from the current one.

The signing key is `Auth:JwtKey` from configuration, or a random key created once in `storage/keys/jwt-signing.key`. Changing it signs everyone out.

## Roles and location scope

| Role | May |
|---|---|
| viewer | Every GET: screens, reports, exports. |
| editor | viewer + create / update / delete assets, rack placement, floor layout, power links, upload attachments; acknowledge and comment alarms. |
| admin | Everything: locations, models, devices and points, alarm rules, notifications, settings, users, audit log. |

A user with location scopes (`PUT /api/users/{id}/scopes`) sees only those locations and everything below them: the location tree, item lists and item pages, devices, dashboards, alarms and the floor plan scene. Asking for a location outside the scope answers 404. No scopes = all locations.

## Endpoints

`viewer` = any signed-in user; `signed in` = any signed-in user, also while a password change is pending. Health and ping need no token: `GET /api/health` (database checks) and `GET /api/ping`.

### Admin

| Method | Path | Role |
|---|---|---|
| GET | `/api/picklists` | viewer |
| POST | `/api/picklists` | admin |
| PUT | `/api/picklists/{id}` | admin |
| DELETE | `/api/picklists/{id}` | admin |
| GET | `/api/custom-fields` | viewer |
| GET | `/api/custom-fields/{id}` | viewer |
| POST | `/api/custom-fields` | admin |
| PUT | `/api/custom-fields/{id}` | admin |
| DELETE | `/api/custom-fields/{id}` | admin |
| GET | `/api/required-fields` | viewer |
| GET | `/api/required-fields/{itemClass}` | viewer |
| PUT | `/api/required-fields/{itemClass}` | admin |
| GET | `/api/settings` | admin |
| PUT | `/api/settings` | admin |
| GET | `/api/settings/display` | viewer |
| GET | `/api/audit` | admin |
| GET | `/api/audit/facets` | admin |
| GET | `/api/system/info` | viewer |

### Alarms

| Method | Path | Role |
|---|---|---|
| GET | `/api/alarms/active` | viewer |
| GET | `/api/alarms/counts` | viewer |
| GET | `/api/alarms/history` | viewer |
| GET | `/api/alarms/{id}` | viewer |
| POST | `/api/alarms/{id}/ack` | editor |
| PUT | `/api/alarms/{id}/comment` | editor |
| GET | `/api/alarm-rules` | viewer |
| POST | `/api/alarm-rules` | admin |
| PUT | `/api/alarm-rules/{id}` | admin |
| DELETE | `/api/alarm-rules/{id}` | admin |
| PATCH | `/api/alarm-rules/bulk` | admin |
| POST | `/api/alarm-rules/bulk-delete` | admin |
| POST | `/api/alarm-rules/defaults` | admin |
| GET | `/api/notification-recipients` | viewer |
| POST | `/api/notification-recipients` | admin |
| PUT | `/api/notification-recipients/{id}` | admin |
| DELETE | `/api/notification-recipients/{id}` | admin |
| POST | `/api/notifications/test` | admin |

### Assets

| Method | Path | Role |
|---|---|---|
| GET | `/api/items` | viewer |
| GET | `/api/items/by-location` | viewer |
| GET | `/api/items/{id}` | viewer |
| POST | `/api/items` | editor |
| PUT | `/api/items/{id}` | editor |
| DELETE | `/api/items/{id}` | editor |
| PUT | `/api/items/{id}/rack-position` | editor |
| POST | `/api/items/{id}/clone` | editor |
| GET | `/api/items/{id}/history` | viewer |
| GET | `/api/items/import-template` | viewer |
| POST | `/api/items/import` | editor |
| GET | `/api/items/export` | viewer |
| GET | `/api/items/{id}/attachments` | viewer |
| POST | `/api/items/{id}/attachments` | editor |
| GET | `/api/attachments/{id}` | viewer |
| DELETE | `/api/attachments/{id}` | editor |

### Auth

| Method | Path | Role |
|---|---|---|
| GET | `/api/auth/login-page` | anonymous |
| POST | `/api/auth/login` | anonymous |
| GET | `/api/auth/me` | signed in |
| POST | `/api/auth/refresh` | signed in |
| POST | `/api/auth/change-password` | signed in |
| GET | `/api/users` | admin |
| GET | `/api/users/{id}` | admin |
| POST | `/api/users` | admin |
| PUT | `/api/users/{id}` | admin |
| DELETE | `/api/users/{id}` | admin |
| PUT | `/api/users/{id}/scopes` | admin |
| POST | `/api/users/{id}/unlock` | admin |

### Collection

| Method | Path | Role |
|---|---|---|
| GET | `/api/devices` | viewer |
| GET | `/api/devices/summary` | viewer |
| GET | `/api/devices/template?itemId=` | viewer |
| GET | `/api/devices/{id}` | viewer |
| POST | `/api/devices` (`?applyTemplate=true&index=` adds the readings of the item's model) | admin |
| PUT | `/api/devices/{id}` | admin |
| DELETE | `/api/devices/{id}` | admin |
| POST | `/api/devices/{id}/test` | admin |
| POST | `/api/devices/{id}/apply-template` | admin |
| GET | `/api/points` | viewer |
| GET | `/api/points/{id}` | viewer |
| POST | `/api/points` | admin |
| PUT | `/api/points/{id}` | admin |
| DELETE | `/api/points/{id}` | admin |

### Dashboard

| Method | Path | Role |
|---|---|---|
| GET | `/api/dashboard/overview` | viewer |
| GET | `/api/dashboard/inventory` | viewer |
| GET | `/api/dashboard/space` | viewer |
| GET | `/api/dashboard/power` | viewer |
| GET | `/api/dashboard/power-trend` | viewer |
| GET | `/api/dashboard/environment` | viewer |
| GET | `/api/dashboard/alarms` | viewer |

### FloorPlans

| Method | Path | Role |
|---|---|---|
| GET | `/api/floorplans/{roomId}` | viewer |
| PUT | `/api/floorplans/{roomId}` | admin |
| GET | `/api/floorplans/{roomId}/scene` | viewer |
| GET | `/api/floorplans/{roomId}/rack-fronts` | viewer |
| GET | `/api/floorplans/{roomId}/find?search=` (racks on the plan that hold what was searched for, from 2 letters: asset name, make, model, serial number, asset tag, IP address, host name, customer. `cabinetId`, `count`, `models`: list of `{ name, count }`: a model or a customer with its count, or the name of one asset) | viewer |
| GET | `/api/floorplans/{roomId}/unplaced` | viewer |
| POST | `/api/floorplans/{roomId}/placements` | editor |
| PATCH | `/api/floorplans/{roomId}/placements/{itemId}` | editor |
| PUT | `/api/floorplans/{roomId}/placements/{itemId}/size` | editor |
| DELETE | `/api/floorplans/{roomId}/placements/{itemId}` | editor |
| PUT | `/api/items/{id}/placement` | editor |
| PATCH | `/api/floorplans/{roomId}/vents` (`add`, `remove`: lists of `{ col, row }`) | editor |
| POST | `/api/floorplans/{roomId}/areas` (`name`, `leftM`, `topM`, `lengthM`, `widthM`, `boundary`: wall / fence / none, `rotationDeg`: 0 / 90 / 180 / 270, `doors`: list of `{ side, atM, widthM, opens }`, `fittings`: list of `{ kind, acrossM, downM, rotationDeg }`, kept as they are when left out) | editor |
| PUT | `/api/floorplans/{roomId}/areas/{areaId}` (the whole area with its doors) | editor |
| DELETE | `/api/floorplans/{roomId}/areas/{areaId}` | editor |
| POST | `/api/floorplans/{roomId}/background` | admin |
| GET | `/api/floorplans/{roomId}/background` | viewer |
| DELETE | `/api/floorplans/{roomId}/background` | admin |

### Locations

| Method | Path | Role |
|---|---|---|
| GET | `/api/locations/tree` | viewer |
| GET | `/api/locations` | viewer |
| GET | `/api/locations/{id}` | viewer |
| POST | `/api/locations` | admin |
| PUT | `/api/locations/{id}` | admin |
| DELETE | `/api/locations/{id}` | admin |
| GET | `/api/locations/{roomId}/rows` | viewer |
| POST | `/api/locations/{roomId}/rows` | admin |
| PUT | `/api/rows/{id}` | admin |
| DELETE | `/api/rows/{id}` | admin |

### Models

| Method | Path | Role |
|---|---|---|
| GET | `/api/makes` | viewer |
| POST | `/api/makes` | admin |
| GET | `/api/models` | viewer |
| GET | `/api/models/{id}` | viewer |
| GET | `/api/models/catalogue?make=&search=` | admin |
| GET | `/api/models/catalogue/makes` | admin |
| POST | `/api/models/catalogue/import` | admin |
| POST | `/api/models` | admin |
| PUT | `/api/models/{id}` | admin |
| DELETE | `/api/models/{id}` | admin |
| POST | `/api/models/{id}/image` | admin |
| DELETE | `/api/models/{id}/image` | admin |
| GET | `/api/models/{id}/image` | viewer |
| GET | `/api/models/{id}/point-templates` | viewer |
| PUT | `/api/models/{id}/point-templates` | admin |
| GET | `/api/models/{id}/power-port-templates` | viewer |
| PUT | `/api/models/{id}/power-port-templates` | admin |

### Power

| Method | Path | Role |
|---|---|---|
| GET | `/api/power/links` | viewer |
| POST | `/api/power/links` | editor |
| PUT | `/api/power/links/{id}` | editor |
| DELETE | `/api/power/links/{id}` | editor |
| GET | `/api/power/ports` | viewer |
| GET | `/api/power/sources` | viewer |
| GET | `/api/power/trace/{itemId}` | viewer |
| GET | `/api/power/downstream/{itemId}` | viewer |
| GET | `/api/power/path/{itemId}` (what feeds a rack or unit and what it feeds, as far as the racks: `nodes` with `side` up / down and `feeds`, `lines` with `fromId`, `toId`, `feed`) | viewer |
| GET | `/api/power/warnings` | viewer |
| GET | `/api/power/chain` | viewer |
| GET | `/api/power/racks` | viewer |
| GET | `/api/power/racks/{rackId}` | viewer |
| PUT | `/api/power/racks/{rackId}` | editor |

### Racks

| Method | Path | Role |
|---|---|---|
| GET | `/api/racks/{id}/elevation` | viewer |
| GET | `/api/racks/{id}/row` | viewer |
| GET | `/api/racks/{id}/summary` | viewer |
| GET | `/api/racks/{id}/reservations` | viewer |
| POST | `/api/racks/{id}/reservations` | editor |
| DELETE | `/api/reservations/{id}` | editor |

### Reports

| Method | Path | Role |
|---|---|---|
| GET | `/api/reports/assets.xlsx` | viewer |
| GET | `/api/reports/assets.csv` | viewer |
| GET | `/api/reports/alarms.csv` | viewer |

### Telemetry

| Method | Path | Role |
|---|---|---|
| GET | `/api/telemetry/latest` | viewer |
| GET | `/api/telemetry/trend` | viewer |
| GET | `/api/telemetry/export` | viewer |

