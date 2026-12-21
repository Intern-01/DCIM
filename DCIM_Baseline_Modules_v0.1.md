# DCIM — Baseline Modules & Parameters (Draft v0.5)

**Status:** Baseline scope agreed in review; all additions decided (section 5) · **Date:** 21-Dec-2026
**Sources reviewed:** **[D]** Sunbird dcTrack 6.0.3 User Guide · **[F]** FNT Command Platform brochure · **[O]** ONION MK119 brochure · **[+]** = my suggestion
**Scope tags:** **Full** = as described · **Light** = reduced baseline version (the "Later" line lists what was cut)

**Change log**
- v0.1 — 25 candidate modules drafted from the three brochures.
- 21-Dec-2026 — Removed M18 Change Management and M20 Colocation & Billing.
- 21-Dec-2026 (v0.2) — Baseline set to **14 modules**. Dropped M06, M07, M08, M12, M16, M17, M19, M22, M23 and the 3D view (see section 6). Module numbers are unchanged so earlier references stay valid.
- 21-Dec-2026 (v0.3) — Added: BACnet/IP (M09), rack PDU power readings (M10), attachments (M02), auto-drawn floor grid + image/PDF/AutoCAD backgrounds (M14), platform requirements (responsive web UI, login page). See section 5.
- 21-Dec-2026 (v0.4) — Added generator monitoring (M10) and Generator → UPS link (M05). Door/smoke contact sensors left out of the baseline. Product focus confirmed as overview dashboards & monitoring (not incident response); M13 kept as a simple alarm.
- 21-Dec-2026 (v0.5) — Product direction set (section 0). **3D floor plan and temperature heatmap moved into the baseline** (M14, M11). Rack pop-up from the floor plan added (M04). Licence removed (M25). Rack size configurable (default 42U). Tech stack fixed to NexVision's (section 8). UI references added (section 9).

---

## 0. Product direction (agreed 21-Dec-2026)

- **Use:** internal tool for our own sites; covers white space **and grey space, with grey space the main focus** (UPS, generator, CRAC, electrical rooms).
- **Purpose:** overview dashboards and monitoring. **Not** incident response, ticketing or change workflow.
- **Devices:** connect only to what the customer already has (no hardware supplied).
- **Commercial:** no licence or pricing logic in the baseline.
- **Deployment:** decided after the product is built. Databases run in Docker for development.
- **Sites:** the location tree supports several sites, but the baseline is built and tested for one site.
- **Language:** English only.
- **Look and feel:** configuration pages follow dcTrack's layout; the floor plan follows the reference pictures in section 9.

---

## 1. What the baseline must do

| # | Need | Covered by |
|---|---|---|
| 1 | Create and manage assets: servers, switches, PDUs, UPS, CRACs, sensors | M02, M03, M04 |
| 2 | Floor plan showing racks and power equipment, with power mapping | M01, M14, M05 |
| 3 | Dashboards with charts | M15 |
| 4 | Monitor white space (data hall) and grey space (UPS/electrical rooms): temperature, humidity, CRAC, UPS and generator status, rack power, shown as icons | M09, M10, M11, M14 |
| 5 | Basic alarms | M13 |
| — | Logins, settings, backup, export (needed by every product) | M21, M24, M25 |

**White space** = the data hall where IT racks sit. **Grey space** = the support rooms (UPS room, electrical room, plant room).

---

## 2. Core data model

```
Site ─► Building ─► Floor ─► Room (White space / Grey space) ─► Row ─► Cabinet (Rack) ─► U-position ─► Item
                                                                                         └► Power port ─► Power link
Device connection (IP) ─► Point (e.g. temperature) ─► Reading ─► Alarm
```
- **Item classes (baseline):** Cabinet · Server/Device · Network (switch, router) · Storage · Rack PDU · Floor PDU · UPS · Generator · CRAC/CRAH · Sensor (temp/humidity/leak) · Passive (shelf, blanking panel, patch panel)
- **Mounting:** Rackable (in U-slots) · Zero-U (side-mounted, e.g. rack PDU) · Shelf (non-rackable) · Free-standing (on the floor, e.g. UPS, CRAC)
- **Item status:** Planned (recorded, not yet on the floor) → Installed (running) → Powered-off → Storage (in the store room) → Archived (disposed, kept for history). Authorised users change status directly; every change goes to the audit log (M25).

---

## 3. Baseline module list

| # | Module | Scope | In one line |
|---|---|---|---|
| M01 | Location & Site Hierarchy | Full | Site → building → floor → room → row, with white/grey space type |
| M02 | Asset Management | Full | Register of every piece of equipment and its details |
| M03 | Models Library | Light | Your own catalogue of models (size, power, monitoring points) |
| M04 | Rack / Cabinet Management | Full | Rack drawing showing what is in each U, plus a rack summary |
| M05 | Power Chain | Light | Which UPS → floor PDU → rack PDU → server feeds what |
| M09 | Device Connection (data collection) | Light | Reads live values from devices by IP (SNMP, Modbus, BACnet) |
| M10 | UPS, Generator & Rack Power Monitoring | Light | Live UPS and generator status, real kW per rack from metered rack PDUs |
| M11 | Environmental Monitoring | Light | Temperature, humidity, CRAC status |
| M13 | Alarms & Notifications | Simple | High/low limits, alarm list, email/SMS — no incident workflow |
| M14 | Floor Plan (2D editor + 3D view) | Full | Auto-drawn tile grid, drawing background, 3D room with racks, equipment, live sensor pins and heatmap |
| M15 | Dashboards | Full | KPI and chart screens, NOC wall display |
| M21 | Reports & Export | Light | Export lists and data to Excel/CSV/PDF |
| M24 | Users & Roles | Light | Logins, Admin/Editor/Viewer roles, per-site access |
| M25 | System Administration & Audit | Full | Settings, backup, audit log, email/SMS gateway |

---

## 4. Module details & parameters

### M01 — Location & Site Hierarchy  `Full`
**Features**
- **Location tree** — Build Site → Building → Floor → Room → Row; any number of sites.
- **Space type** — Mark each room as White space (data hall) or Grey space (UPS/electrical/plant room), so dashboards and monitoring can be split the same way.
- **Inheritance** — Rooms inherit address, timezone and permissions from their site.
- **Per-site access** — Give a user access to one site or room only (with M24).
- **Floor grid** — Each room gets a tile grid (A1, B7…) so every rack has a position; the grid is drawn automatically from the room size (see M14).
- **Units** — Metric (m, kg, °C) or imperial, per user.

**Parameters**
| Entity | Fields |
|---|---|
| Location | Code* (≤20, unique within parent) · Name* (≤50, unique) · Level* (Site/Building/Floor/Room) · Parent · Space type (White/Grey/Other) · Can contain assets (Y/N) · Timezone · Status (Active/Inactive) |
| Address (Site only) | Country* · Street · City · State · Postal code · GPS lat/long |
| Dimensions | Area · Length · Width · Raised-floor height |
| Design capacity | Power capacity (kW) · Cooling capacity (kW) |
| Row | Name · Room · Aisle type (Hot/Cold/None) |

### M02 — Asset Management  `Full`
**Features**
- **Add / edit items** — Pick a model; size, power and monitoring points fill in from the library (M03).
- **Clone** — Copy one item, many items, or a whole rack with its contents.
- **Bulk import / export (Excel, CSV)** — Load the existing asset list on day one; export for audits.
- **Bulk edit** — Change a field on many items at once.
- **Quick search** — One box searching name, serial number, asset tag, IP, customer.
- **Custom fields** — Admins add their own fields (text, number, date, pick-list) without code changes.
- **Required fields** — Make chosen fields mandatory per class.
- **Item history** — Every change: who, when, old value, new value.
- **Lifecycle status** — Planned → Installed → Powered-off → Storage → Archived.
- **Attachments** — Attach photos, datasheets, manuals and warranty PDFs to any item, rack or room.

**Parameters**
| Panel | Fields |
|---|---|
| Hardware | Make* · Model* · Class* · Mounting · RU height · H×W×D · Weight · Serial no. · Asset tag |
| Identity | Item name* · Alias · Function · Owner/contact · Department · Customer · Hostname · Management IP |
| Placement | Location* · Cabinet · U-position · Rails used (front/back/both) · Orientation (front/rear facing) · Floor grid position (free-standing items) |
| Power | Nameplate W · Budgeted W · No. of power supplies · Heat output (BTU/h, calculated) |
| Asset info | PO no. · Purchase date · Install date · Warranty expiry · Vendor |
| Status | Lifecycle status · Monitored (Y/N, link to M09 device) |
| Custom fields | Text · Number · Date · Checkbox · Single/multi pick-list |
| Attachment | File · Type (photo/datasheet/manual/warranty/other) · Description · Uploaded by · Date |

### M03 — Models Library  `Light`
**Features**
- **Own catalogue** — Admins create the models you use (e.g. Dell R750, APC Symmetra 40kVA, Liebert CRV).
- **Company standard flag** — Only approved models appear in drop-downs.
- **Front image (optional)** — Shows a realistic picture in the rack drawing; otherwise a coloured block.
- **Monitoring point template** — A UPS or sensor model already knows which points to read, so each new unit starts reporting straight away (with M09).
- **Later:** vendor library import (thousands of ready-made models), data-port templates.

**Parameters**
| Entity | Fields |
|---|---|
| Make | Name |
| Model | Class* · Make* · Model* · Mounting · RU · H/W/D · Weight · Nameplate W · Typical W · Power supply count · Front image · Company standard (Y/N) |
| Point template | Point name · Protocol (SNMP/Modbus/BACnet) · OID, register or BACnet object · Data type · Scale · Unit · Default high/low limits |

### M04 — Rack / Cabinet Management  `Full`
**Features**
- **Configurable rack size** — Default 42U; set any height per rack model or rack.
- **Rack drawing (front/back)** — Shows each item in its U-position, as an image or a text label. Empty U, blanking panels, cable managers and shelves are items too (Passive class).
- **Colour legend** — Items coloured by class; Planned items shown differently (e.g. red outline).
- **Drag-and-drop move** — Move an item to another U by dragging it.
- **Zero-U view** — Side-mounted rack PDUs shown beside the rack.
- **Rack summary (Cabinet Inspector)** — Free U, largest free gap, budgeted power vs rack limit, weight vs limit, item count.
- **Space reservation** — Hold U-space for a future item, with an expiry date.
- **Rack pop-up** — Clicking a rack in the floor plan or dashboard opens a pop-up: a 3D view of the rack with its items, the item list (name, type, U), and the rack summary with green/amber/red indicators (reference picture 1).

**Parameters**
| Entity | Fields |
|---|---|
| Cabinet | Name · Model · Total U · Width/Depth · Max weight · Power limit (kW) · Room · Row · Grid position · Customer |
| Rack summary (calculated) | U capacity · Used / free U · Largest contiguous free U · Budgeted power (W) vs limit · Measured power (kW, from M10) · Total weight vs limit · Amps capacity vs actual · Heat (BTU/h) capacity vs actual · Item count |
| Reservation | Cabinet · U-range · Reserved for · Requested by · Expiry date |

### M05 — Power Chain  `Light`
**Features**
- **Upstream mapping (level 1)** — Link Generator → UPS → Floor PDU → Rack PDU, with A/B feeds (generator optional).
- **In-rack mapping (level 2, optional to fill)** — Link server PSU1/PSU2 → rack PDU outlet number.
- **Trace** — Open any rack or server and see the path back to its UPS ("fed by UPS-1 via PDU-1A and UPS-2 via PDU-2A").
- **Redundancy warning** — Flags a server or rack whose A and B feeds come from the same UPS.
- **Show on floor plan** — Click a UPS or PDU on the floor plan to highlight the racks it feeds (with M14).
- **Later:** breaker/pole-level mapping, busways, failure impact analysis.

**Parameters**
| Entity | Fields |
|---|---|
| Power link | From item/port · To item/port · Feed (A/B) · Status (Planned/Installed) |
| Generator | Rating kVA/kW · Output voltage · Phase · Fuel tank capacity (L) · UPS(s) it backs up |
| UPS | Rating kVA/kW · Input/output voltage · Phase · Redundancy group (N, N+1, 2N) |
| Floor PDU | Rating kVA · Input voltage · Phase · Source UPS |
| Rack PDU | No. of inlets / outlets · Rating (A) · Phase · Metered (Y/N) · IP address |
| Power port | Name/number · Connector (C13/C19/IEC309…) · Budgeted W |

### M09 — Device Connection (data collection)  `Light`
**Features**
- **Protocols** — SNMP v1/v2c/v3, Modbus TCP (Modbus RTU through a TCP gateway) and BACnet/IP (common on CRACs and building systems).
- **Device connection** — The IP, port and protocol used to reach each UPS, CRAC or sensor.
- **Point mapping** — Map each OID, register or BACnet object to a named point with a unit (e.g. "Data Hall 1 – Rack A05 Inlet Temp, °C").
- **Polling** — Read every N seconds (e.g. 30 s).
- **Communication status** — Each device shows Online/Offline; going offline raises an alarm (with M13).
- **History** — Readings are stored for trend charts (retention set in M25).
- **Later:** BACnet MS/TP (serial), OPC, redundant collectors, auto-discovery.

**Parameters**
| Entity | Fields |
|---|---|
| Device connection | Item link · IP address · Port · Protocol · SNMP version/community or v3 credentials · Modbus unit ID · BACnet device instance · Poll interval (s) · Timeout · Retries · Comm status |
| Point | Name · Device · OID / register / BACnet object (type + instance) · Data type · Scale/offset · Unit · Log interval |

### M10 — UPS, Generator & Rack Power Monitoring  `Light`
**Features**
- **UPS status** — Mode (Online / On battery / Bypass / Fault), shown live on the UPS icon and dashboard.
- **Load & battery** — Load %, battery charge %, estimated runtime.
- **Electrical values** — Input/output voltage, output current, frequency.
- **UPS alarms** — On battery, low battery, overload, fault (with M13).
- **Generator status** — Running / Stopped / Fault and mode (Auto / Manual / Off), shown live on the generator icon and dashboard.
- **Generator readiness** — Fuel level %, starter battery voltage, run hours.
- **Generator output** — Voltage, current, kW, frequency while running.
- **Generator alarms** — Fail to start, low fuel, high engine temperature, low oil pressure, not in Auto (with M13).
- **Rack PDU readings** — Real power per rack from metered rack PDUs (via SNMP): kW, amps per inlet/phase, kWh. Shown on the rack summary (M04), floor plan (M14) and dashboards (M15).
- **Budget vs actual** — Compares a rack's measured kW with its budgeted kW and power limit.
- **Later:** single-line diagram, ATS (transfer switch) position, power quality, waveform/ITIC, outlet-level readings.

**Parameters**
| Entity | Fields |
|---|---|
| UPS | Mode · Load % · Battery % · Runtime (min) · Input V · Output V · Output A · Frequency (Hz) · Output kW · Alarm flags |
| Generator | Status · Mode · Fuel % · Starter battery V · Run hours · Output V · Output A · kW · Frequency (Hz) · Engine temp · Oil pressure · Alarm flags |
| Rack PDU | Inlet A (per phase) · Voltage · kW · kVA · Power factor · kWh · Rack total kW (A + B feeds) |

### M11 — Environmental Monitoring  `Light`
**Features**
- **Temperature & humidity** — Live values from each sensor (rack inlet/outlet, room).
- **CRAC/CRAH status** — On/off, supply and return air temperature, unit alarm.
- **Leak detection (if sensors exist)** — Water leak zone alarms.
- **Icons on floor plan** — Each sensor/CRAC shows its live value and turns amber/red when out of range (with M14).
- **Trend charts** — Temperature/humidity history per sensor, per rack, per room.
- **Temperature heatmap** — A colour overlay on the 2D and 3D floor plan, calculated from all temperature sensors (blue = cool → red = hot), so hot spots in the room are visible at a glance (reference picture 4). Humidity heatmap as a second option.
- **Rack temperature colouring** — Racks coloured by their inlet temperature (reference picture 3).
- **Later:** chilled-water plant diagram, setpoint control, time-lapse playback, door and smoke contact sensors.

**Parameters:** Temperature (°C) · Humidity (RH %) · Sensor position (rack front/rear, top/middle/bottom, room) · CRAC (status, supply temp, return temp, alarm) · Leak (zone, state)

### M13 — Alarms & Notifications  `Simple`
**Scope:** A simple alarm to support monitoring. The product is a dashboard and monitoring tool, not an incident-response tool: no tickets, escalation or on-call.

**Features**
- **Limits** — High and low limits per point (e.g. temperature > 27 °C).
- **Severity** — Critical and Warning.
- **Delay** — Alarm only if the condition lasts N seconds, to avoid false alarms.
- **Active alarm list** — What is alarming now, with acknowledge and auto-clear when back to normal.
- **Alarm history** — Every alarm with start, acknowledge and clear time; exportable.
- **Notifications** — Email and SMS to a recipient list per site.
- **On the floor plan** — The icon of the alarming device turns red (with M14).
- **Communication loss** — A device that stops responding raises an alarm.
- **Later:** escalation chains, on-call rotas, alarm flood suppression, WhatsApp/Telegram.

**Parameters:** Rule (point, condition, high/low limit, delay, severity) · Alarm (time, source, value, state, acknowledged by/at, cleared at, comment) · Notification (channel email/SMS, recipients, site)

### M14 — Floor Plan (2D editor + 3D view)  `Full`
**Features**
- **Auto-drawn tile grid** — Enter the room length and width and the tile size (default 0.6 m × 0.6 m raised-floor tile); the system draws the grid and labels it (columns A, B, C… and rows 1, 2, 3…). No drawing file needed.
- **Optional drawing background** — Upload the real layout as an image (PNG/JPG), PDF or AutoCAD file (DWG/DXF). It sits under the grid; align it by clicking two known points and entering the distance between them.
- **Snap to tiles** — Racks and equipment snap to the grid; a 600 × 1200 mm rack covers 1 × 2 tiles.
- **Place objects** — Drag racks, UPS, PDUs, CRACs and sensors onto the plan; each is linked to its asset record.
- **Live icons** — Sensors, CRACs and UPS show their live value/status on the icon.
- **Colour by status** — Icons and racks coloured normal/warning/alarm; racks can also be coloured by U used or power budget.
- **Layers** — Turn on/off: Racks · Power equipment · Environment sensors.
- **Drill-down** — Click a rack → rack drawing (M04) → item. Click a sensor → trend chart.
- **Power highlight** — Click a UPS/PDU to see which racks it feeds (with M05).
- **3D view** — The same room in 3D (Three.js): orbit, zoom, pan, isolate a row; racks, UPS, generator and CRACs as 3D blocks; sensors as pins with live values (reference pictures 2 and 4).
- **Colour modes** — Colour racks by Status/alarm · Inlet temperature · Power used vs limit · U used, with an editable threshold legend (reference picture 3).
- **Side panel** — Selecting a rack shows its elevation in a side panel, as dcTrack does (reference picture 3).
- **2D editor, 3D viewer** — Objects are placed and moved on the 2D grid (configuration); the 3D view is for looking and monitoring.
- **Later:** time-lapse heatmap, GIS map of sites.

**Parameters:** Grid (room, length m, width m, tile size m (default 0.6), origin corner, column labels A–Z…, row labels 1–n) · Background (file type PNG/JPG/PDF/DWG/DXF, calibration points + distance, opacity, show/hide) · Object (item link, tile position e.g. C7, rotation, footprint in tiles) · Layer (on/off) · Colour rule (metric, warning/critical thresholds)

### M15 — Dashboards  `Full`
**Default pages**
- **Overview** — All sites: active alarms, UPS and generator status, average temperature, rack count.
- **Inventory** — Items by class, by status, by site.
- **Space** — U used vs free per room and per rack.
- **Power** — UPS load %, generator status and fuel %, budgeted vs measured power per rack.
- **Environment** — Temperature/humidity trends per room, hottest racks.
- **Alarms** — Alarm counts by severity and site, recent alarms.

**Features**
- **Widgets** — Drag, resize and maximise charts (line, bar, pie, gauge, table, value tile).
- **Filters** — Site/room filter and time range (last hour, 24 h, 7 days, 30 days).
- **Drill-down** — Click a bar to see the items behind it.
- **NOC mode** — Full-screen, auto-refresh, auto-rotating pages for the control room.
- **Later:** custom SQL/HTML widgets.

**Parameters:** Widget (title, chart type, data source, site/room filter, time range, refresh interval)

### M21 — Reports & Export  `Light`
**Features**
- **Asset list export** — Filtered asset list to Excel/CSV.
- **Rack drawing print** — Rack elevations to PDF for site visits.
- **Alarm history export** — For incident reviews.
- **Trend data export** — Sensor/UPS readings for a time range to CSV.
- **Later:** scheduled emailed reports, BI/ODBC access.

### M24 — Users & Roles  `Light`
**Features**
- **Login page** — Username and password accounts managed inside the system.
- **Roles** — Admin (everything incl. settings) · Editor (add/edit assets, acknowledge alarms) · Viewer (read-only).
- **Per-site scope** — A role can apply to all sites or to selected sites/rooms only.
- **User groups** — Assign roles to a team.
- **Password policy & session timeout.**
- **Later:** company logins (LDAP/Active Directory), SSO, two-factor login.

**Parameters:** User (username, name, email, mobile, group, default site, status) · Role assignment (role, scope: all sites / site / room)

### M25 — System Administration & Audit  `Full`
**Features**
- **Pick-lists & custom fields** — Admin-managed drop-down values and extra fields.
- **Audit log** — Every change: user, time, object, field, old → new value, IP address.
- **Backup / restore** — Scheduled backups with retention count.
- **Email & SMS gateway** — SMTP and SMS provider settings for M13.
- **Data retention** — How long readings and alarms are kept (e.g. raw 90 days, hourly averages 2 years).
- **Security** — HTTPS certificate, session timeout, login banner.

**Parameters:** Setting (key, value) · Backup (schedule, retention, location) · Retention (raw days, hourly days) · Audit record (user, time, object, field, old value, new value, IP)

---

## 5. Decisions on additions & platform requirements

**Platform requirements (apply to every module)**
- **Responsive web UI** — All pages work in a phone or tablet browser (alarms, dashboards, floor plan, asset lookup). Replaces the dropped mobile app (M22).
- **Login page** — Username/password accounts managed in the system (M24). Company logins (Active Directory) come later.
- **HTTPS only** — Secure connection for every page (M25).

**Decision log**
| # | Item | Decision |
|---|---|---|
| 1 | Rack PDU power readings | **Added** to M10 |
| 2 | Attachments on assets | **Added** to M02 |
| 3 | Phone/tablet browser support | **Added** as a platform requirement |
| 4 | Login method | **Login page** with local accounts; Active Directory later |
| 5 | BACnet protocol | **Added** (BACnet/IP) to M09 |
| 6 | Floor plan format | **Auto-drawn tile grid** (default 0.6 m tiles) plus optional background: image, PDF or AutoCAD (DWG/DXF) — M14 |
| 7 | Generator status | **Added** to M10 (ATS position later) |
| 8 | Door / smoke contact sensors | **Not in baseline** — can be added later, handled like leak sensors in M11 |

---

## 6. Dropped from the baseline (can return in later releases)

| Module | Reason |
|---|---|
| M06 Network Cabling | Not needed; power mapping (M05) is the baseline |
| M07 IP Address Management | Not needed; device IPs for monitoring are stored in M09 |
| M08 VMs, Applications & Services | Out of scope |
| M12 Security & Fire | Not needed |
| M16 Capacity Planning | Not needed; the rack summary in M04 shows free U and power per rack |
| M17 Energy & PUE | Not requested |
| M18 Change Management | Removed — status is changed directly and logged |
| M19 Maintenance & Contracts | Not requested; warranty expiry date is kept in M02 |
| M20 Colocation & Billing | Removed — the Customer field remains for filtering |
| M22 Mobile App | Replaced by the responsive web UI (section 5) |
| M23 Integration API | Not requested for the baseline |

---

## 7. Open items
None blocking. Deployment packaging is decided after the build.

---

## 8. Technology stack (same as NexVision)

| Layer | Choice |
|---|---|
| Backend | .NET 11 (SDK 11.0.100), ASP.NET Core Web API, EF Core 11 + Npgsql |
| Relational database | PostgreSQL 18 (managed with pgAdmin) — assets, locations, configuration, alarms |
| Point readings | QuestDB 9.4 — time-series readings (written over ILP, queried over the Postgres wire protocol) |
| Protocols | SNMP: Lextm.SharpSnmpLib · Modbus TCP: NModbus · BACnet/IP: BACnet — the same packages NexVision uses |
| Frontend | React 19 + Vite + TypeScript, Tailwind CSS v4, TanStack Query/Table, React Router, ECharts, react-hook-form |
| 3D | Three.js via @react-three/fiber + @react-three/drei |
| Hosting (dev) | Docker Compose for PostgreSQL and QuestDB |

---

## 9. UI references

| # | Picture | Use it for |
|---|---|---|
| 1 | [Rack pop-up in 3D](docs/ui-references/01-rack-popup-3d.webp) | Pop-up when a rack is clicked: 3D rack, item list, rack summary with indicator lights |
| 2 | [3D floor plan](docs/ui-references/02-3d-floor-plan.png) | Clean, light 3D room view with tile grid |
| 3 | [dcTrack floor map](docs/ui-references/03-dctrack-floor-map-rack-panel.webp) | Toolbar, threshold legend, per-rack values, elevation side panel, rack colouring |
| 4 | [3D heatmap](docs/ui-references/04-heatmap-3d.webp) | Temperature heatmap on the floor and sensor pins |
