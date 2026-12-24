# NetBox compared with RoyceDC

Source: the public demo at https://demo.netbox.dev (NetBox Community v4.7.8), read on 23 December 2026.

Method: do the same job in both (add one rack and put one server in it), one step at a time. For each step decide keep, copy or skip. Nothing is built until all five steps are decided.

| Step | Topic | Status |
|---|---|---|
| 1 | Locations | Decided |
| 2 | Models | Decided |
| 3 | Racks | Decided |
| 4 | Servers | Decided |
| 5 | Checking the rack | Compared |

## Build list

| # | From step | Change |
|---|---|---|
| 1 | 1 | Locations: show racks and devices as two counts; clicking a count opens that list |
| 2 | 1 | Locations: "Save & add another" button |
| 3 | 2 | Models: search a ready-made catalogue and import a model with its pictures |
| 4 | 2 | Models: "Full depth" yes/no, so a device blocks the back of the rack by itself |
| 5 | 2 | Models: part number and end-of-life date |
| 6 | 2 | Models: Clone button |
| 7 | 3 | Assets: rack space and power as coloured bars, in the list and in the rack's summary |
| 8 | 3 | Rack: front and back drawings side by side (needs a layout drawing first; the page must still fit without scrolling) |
| 9 | 3 | Row view: all racks of one row side by side, front or back (needs a layout drawing first) |
| 10 | 3 | Reserved U: a field for the expiry date (the server already supports it) |
| 11 | 4 | Assets: "Save & add another" button; keeps class, model, location and rack |
| 12 | 4 | Assets: refuse an asset tag that another asset already has |
| 13 | 4 | Assets: a Notes field |
| 14 | 5 | Rack drawing: a full-depth device shows striped on the other face (comes with 4) |
| 15 | 5 | Rack drawing in Assets: the Model pictures switch that Reports already has (comes after 3, which brings the pictures) |
| 16 | 5 | Top search: also find locations and models, not only assets |

Later, only if asked for: network ports and data cables (step 4).

### Suggested order

| Round | Items | What | Layout drawing first? |
|---|---|---|---|
| 1 (done, 23 December 2026) | 4, 14, 12, 7 | Correct data and bars: full depth, unique asset tag, space and power bars | No |
| 2 (done, 24 December 2026) | 1, 2, 5, 6, 10, 11, 13, 16 | Small additions: counts, buttons, extra fields, search | No |
| 3 (done, 24 December 2026) | 3, 15 | Model catalogue; devices in the rack drawing with the 3D look in place of downloaded pictures | Yes |
| 4 (done, 24 December 2026) | 8, 9 | Front and back together, row view | Yes |

Full depth is safe to switch on for the demo data: nothing is mounted at the back behind a server (checked in the database on 23 December 2026).

## Step 1: Locations

| | NetBox | RoyceDC | Better |
|---|---|---|---|
| Levels | Region, Site, Location (can be nested) | Facility, Building, Floor, Room, plus rows | RoyceDC |
| Seeing everything | Separate pages for regions, sites and locations | One tree on one page | RoyceDC |
| Adding a room | Location form; pick the site and parent | Click the floor, press + Room; parent is filled in | RoyceDC |
| Room size, power, cooling | No fields on the form | Yes; the size makes the floor plan | RoyceDC |
| Rows | The demo adds each row as a location | Rows box inside the room, with aisle containment | RoyceDC |
| Counts | Racks and devices separately, clickable | One "Items" number | NetBox |
| Adding many | "Create & Add Another" | Save, then start again | NetBox |
| Import from a file | Yes | No | NetBox |

- **Keep:** our tree, levels, room size and rows.
- **Copy:** separate clickable counts; "Save & add another".
- **Skip:** regions, site groups, tenants, contacts, tags, slug, file import (we have 6 locations).

NetBox pages: `/dcim/regions/`, `/dcim/sites/`, `/dcim/sites/21/`, `/dcim/locations/`, `/dcim/locations/1/`.
RoyceDC page: Settings → Locations (`web/src/modules/settings/pages/LocationsPage.tsx`).

## Step 2: Models

| | NetBox | RoyceDC | Better |
|---|---|---|---|
| Where | Separate pages: device types, rack types, module types, manufacturers | One models library for every class | RoyceDC |
| Ready-made models | About 18,000 files from 508 makes, imported one by one or in bulk | None; every model is typed by hand (17 now) | NetBox |
| Adding a make | A + button beside the field | New button beside the field | Same |
| Size | Height in U; millimetres for racks only | Height in U, plus height, width and depth in mm for all (used in 3D) | RoyceDC |
| Power | Entered on each power port | Nameplate W, typical W, power supplies | RoyceDC |
| Live readings | None | Monitoring points on the model | RoyceDC |
| Front and back depth | "Full depth" on the model | "Both faces" chosen on each asset; all 952 demo servers are set to front only, so the back counts as free | NetBox |
| Pictures | Front and rear; the library has 3,153 | Front and rear upload; 2 models have one | NetBox (because of the library) |
| Part number, end of life | Yes | No | NetBox |
| Copy a model | Clone button | No | NetBox |

- **Keep:** one models library, sizes in mm, power, monitoring points.
- **Copy:** catalogue import, full depth, part number, end-of-life date, clone.
- **Skip:** network, console and module port lists, platforms, cooling ports, tags.

About the catalogue (https://github.com/netbox-community/devicetype-library):

- Licence: CC0 1.0 (free to use, also commercially). The pictures show makers' products, so check them before giving the software to customers.
- It fills in: make, model, part number, height in U, full depth, weight, pictures. Racks also get size in mm and maximum load.
- It does not fill in for the servers and switches checked: size in mm and typical watts. These are still typed by hand. It has no monitoring points.
- Good for servers, switches, storage, patch panels, rack PDUs and racks. Of our 17 models it has the R750, R650, DL380 Gen11, Catalyst 9300-48P, Nexus 93180YC-FX and the APC AR3300 rack.
- It has no files from Stulz or Caterpillar, so CRACs and generators stay manual.

NetBox pages: `/dcim/device-types/`, `/dcim/device-types/add/`, `/dcim/device-types/import/`, `/dcim/device-types/7/`, `/dcim/rack-types/add/`.
RoyceDC pages: Settings → Models (`web/src/modules/settings/pages/ModelsPage.tsx`, `ModelEditPage.tsx`).

## Step 3: Racks

| | NetBox | RoyceDC | Better |
|---|---|---|---|
| Finding a rack | Flat list of all racks, with filters | Tree: room, row, rack; plus a list and search | RoyceDC |
| Adding a rack | Long form, but only Site and Name must be filled in; size from a rack type or typed | Add item, class Rack; the size always comes from the model | Same |
| Space used | Coloured bar with % in the list and on the rack | Text, "13 / 42 U" | NetBox |
| Power used | Bar with % on the rack | Text, "3.10 of 8.0 kW", from live readings | NetBox for the bar, RoyceDC for the live value |
| Drawing | Front and rear together | One face at a time in Assets; both together only in Reports → Rack elevation | NetBox |
| 3D rack | No | Yes | RoyceDC |
| Several racks side by side | Elevations page, front or rear | Reports → Rack elevation shows many racks, but one below the other for printing | NetBox |
| Click a free U | Opens the add device form | Opens the add form with rack, U and face filled in | Same |
| Reserving U | Separate page and form; also a list of all reservations | Inside the rack's page; an expiry date is stored, but the screen has no field for it | RoyceDC |
| Several copies at once | Clone opens one new form | Clone makes many, with the contents if wanted | RoyceDC |
| Temperature, weight against the limit | Weight only | Both | RoyceDC |

- **Keep:** tree, 3D, live readings, reservations inside the rack, clone with contents.
- **Copy:** bars, front and back together, row view.
- **Skip:** rack groups, roles, tenants, contacts, journal, facility ID, numbering direction, previous / next rack buttons (the tree does this).

NetBox pages: `/dcim/racks/`, `/dcim/racks/add/`, `/dcim/racks/14/`, `/dcim/rack-elevations/`, `/dcim/rack-reservations/`.
RoyceDC pages: Assets (`web/src/modules/assets/`: `AssetTable.tsx`, `AssetOverview.tsx`, `RackDrawing.tsx`, `ReservationsTable.tsx`).

## Step 4: Servers

| | NetBox | RoyceDC | Better |
|---|---|---|---|
| Adding a server | One long page that scrolls, in 10 sections; much of it is for network teams | One form in fixed sections, with the rack drawing beside it | RoyceDC |
| Must be filled in | Role, device type, site, status (name is optional) | Name, class, model, location, status | Same |
| Choosing the U | List of positions in the rack | Finds the first free U by itself, shows it in the drawing, names the asset in the way | RoyceDC |
| Adding many | "Create & Add Another"; clone opens one new form | Clone makes up to 50 copies | Both useful |
| Import | Paste or upload CSV, JSON or YAML | Excel template with lists; "Check only" lists every problem first | RoyceDC |
| Changing many | Edit, rename or delete the ticked ones | Bulk edit of the ticked ones (status, owner, department and so on) | Same |
| Purchase and warranty | No fields on the form | PO number, dates, warranty expiry, vendor | RoyceDC |
| Live readings | No | Monitoring tab, connected by IP address | RoyceDC |
| Power path | Trace drawing from one power port | Ports and trace in the Power tab | Same |
| Network ports and data cables | Every port, what it is plugged into, trace drawing | None; power only | NetBox |
| Same asset tag twice | The tag must be unique | Accepted; only the name is checked | NetBox |
| Free text about the asset | Description and comments | No field (custom fields can be made) | NetBox |
| History of changes | Changelog tab | History tab | Same |

- **Keep:** the form with the rack drawing, automatic U, Excel import, clone, warranty, monitoring.
- **Copy:** "Save & add another", unique asset tag, notes.
- **Later:** network ports and data cables. It is a large feature and is not in our build plan.
- **Skip:** platform, clusters, virtual chassis, config templates, tenants, contacts, journal, GPS position.

NetBox pages: `/dcim/devices/`, `/dcim/devices/add/`, `/dcim/devices/import/`, `/dcim/devices/1/` and its Interfaces tab, `/dcim/power-ports/1/trace/`.
RoyceDC pages: Assets (`AssetPanel.tsx`, `ItemTabs.tsx`, `ImportDialog.tsx`, `BulkEditDialog.tsx`).

## Step 5: Checking the rack

| | NetBox | RoyceDC | Better |
|---|---|---|---|
| Seeing the new server in the rack | Front and rear drawing, colour by role | 3D and drawing, colour by class | RoyceDC |
| Device that fills the back too | Striped on the rear drawing | Drawn on the back only if "Front and back" was chosen on the asset | NetBox |
| Model pictures in the drawing | Switch: pictures and labels, pictures only, labels only | Only in Reports → Rack elevation; only 2 models have a picture | NetBox |
| Pointing at a device | Name, role, status, type | Name, class, U, model | Same |
| Moving a device to another U | Edit form | Drag it in the drawing, or edit | RoyceDC |
| Free space | % used | U free and largest free block, also per rack on the dashboard | RoyceDC |
| Power, temperature, alarms | Power % only, from typed figures | Live power, temperature and alarms | RoyceDC |
| Everything on one screen | No, the page scrolls | Yes | RoyceDC |
| Search | Every kind of object | Assets only | NetBox |
| Taking the drawing with you | Download as SVG | Print from Reports → Rack elevation, with the summary | Same |

- **Keep:** 3D, dragging, free block, live readings, one screen.
- **Copy:** striped back for full depth, pictures in the drawing, wider search.

NetBox pages: `/dcim/racks/1/`, `/search/?q=akron`.
RoyceDC pages: Assets (`RackDrawing.tsx`, `RackElevation.tsx`), top bar (`QuickSearch.tsx`), pop-up in Visualization (`RackPopup.tsx`), Reports → Rack elevation (`ElevationReportPage.tsx`).
