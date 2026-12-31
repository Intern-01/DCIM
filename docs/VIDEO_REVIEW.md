# DCIM videos compared with RoyceDC

One section per video the developer sends. Nothing here is built until the developer picks it. Rows 1 to 7 were picked and built on 29-Dec-2026.

## Shortlist (all videos)

| # | Feature | Seen in | What we already have for it | State |
|---|---|---|---|---|
| 1 | Racks as bars: height = how full (space, power, weight), with capacity / used / free / % on top | Video 1; Videos 2, 3 colour the whole rack | U used, power, weight and their limits per rack | Built |
| 2 | See-through racks when the heat map is on or one rack is picked | Videos 1, 2, 3 | Faded racks (Row filter) | Built |
| 3 | Search a make, model or name: pins on the racks that hold it | Videos 1, 2 | Asset search, rack positions | Built |
| 4 | Power path drawn as a line in 3D: rack, floor PDU, UPS, generator | Video 2 lights up the equipment; Video 1 draws lines for network cables | Power links | Built |
| 5 | Colour legend with a count per group; a click shows only that group in 3D | Video 2 | Legend without counts | Built |
| 6 | Temperature slice: a coloured sheet through the room, moved up and down or along it | Video 2 (from CFD) | Sensors at several heights; an estimate between them, not CFD | Built |
| 7 | Expected airflow: moving arrows, blue into the racks and red back to the CRACs; labelled "Expected airflow", never CFD | Video 3 (from CFD) | Positions of CRACs, vents and racks, and the way each rack faces; not measured | Built |
| 8 | Days left before space or power runs out | Video 2 | Capacity now, no forecast; needs months of history | Later |
| 9 | Find devices by IP range, list those that are no asset yet | Video 2 | Reading a device by its IP address | Later |
| 10 | Real CFD | Videos 2, 3; Video 2 loads results made by other software | – | Not advised: needs a separate CFD program |
| 11 | Water leak sensors | Video 1 (menu only) | – | Later (developer) |
| 12 | Walls and equipment read from a CAD drawing (DXF) | Video 3 | A picture of the drawing under the plan | Later |
| 13 | Steps and approval for a change (request, approve, do, close) | Video 3 | History of changes | Later |

## Video 1: uinnova Data Center Visualizer

<https://www.youtube.com/watch?v=JKzL67pzzqY>, 4 min 17 s, published 16-May-2015. No subtitles; read from its pictures and on-screen titles.

| Time | Shown | RoyceDC |
|---|---|---|
| 0:15 | World map with sites | No |
| 0:30 | Building from outside | No |
| 0:40 | Floors of the building stacked, zoom into a room | One floor at a time |
| 0:55 | Zoom to a rack, other racks see-through | Rack pop-up; others not see-through |
| 1:05 | Device details, front and back | Yes |
| 1:15 | Ports and network cables, path over several hops | Power links only, not drawn in 3D |
| 1:45 | Floor weight per rack as bars | Weight only on the rack's own page |
| 1:50 | Power per rack as bars, four colours | Colour on top of the rack, no bars |
| 1:55 | Space per rack as bars | Colour on top of the rack, no bars |
| 2:10 | Security camera with its live picture | No |
| 2:25 | Temperature and humidity tag above the racks | Yes |
| 2:30 | Heat map on the floor, racks see-through | Yes, also graded up the rack; racks not see-through |
| 2:40 | Alarm on the rack, then the device inside it | Yes |
| 2:45 | What a broken switch affects: network, systems, applications | No |
| 3:55 | Search with conditions, pins on the racks found | Search without pins |

- CFD: not shown. The menu has "Airflow" and "Leaking", neither is opened.

## Video 2: Siemens Datacenter Clarity LC

<https://www.youtube.com/watch?v=6IvzMlW2HjQ>, 22 min 13 s, published 17-Nov-2014. Read from its subtitles and pictures.

| Time | Shown | RoyceDC |
|---|---|---|
| 1:10 | Switch ports and network cables | No |
| 1:40 | Search in 3D: the asset found lights up, edit it there | Search without showing it on the map |
| 3:00 | Space per rack: whole rack coloured, everything else see-through | Colour on top of the rack |
| 3:30 | Legend with a count per group, show one group only | Legend without counts |
| 4:00 | Power per server in 3D, then summed per rack | Per rack |
| 5:00 | Weight per rack in 3D | Weight only on the rack's own page |
| 6:10 | New asset put in a rack from the 3D view | New racks from the plan, devices from the Assets page |
| 7:30 | Scan a range of IP addresses, list unknown devices | No |
| 9:10 | Move a device to another rack | Yes, by edit or drag |
| 10:15 | Power upstream and downstream of a floor PDU, lit up in 3D | Power page; fed racks outlined on the map |
| 11:50 | Electrical diagram with live colours, "what if" more load on a UPS | Feeds and what goes off; no extra load to try |
| 13:50 | Cooling unit: fan, cooling, humidity, supply and return, trend | Yes |
| 15:00 | Management dashboard: world map, capacity, days left | Dashboard tabs; no map, no days left |
| 18:35 | Dashboards per cooling unit, power meter, IT device | Asset pop-ups and Monitoring |
| 20:45 | CFD: temperature slices across the room and at waist height, hot spot behind a rack | Heat map on the floor from sensors |

- CFD: the narration says results are **loaded**; the screen reads "Imported Result". Clarity LC shows them, another program calculates them.

## Video 3: Datacenter Clarity LC overview (Maya HTT)

<https://www.youtube.com/watch?v=B0kf4MtW9fE>, 2 min 24 s, published 21-Jan-2014. The same product as video 2, from its maker. No subtitles; read from its pictures.

| Time | Shown | RoyceDC |
|---|---|---|
| 0:08 | Import CAD: the room's drawing as the 3D floor, with its pillars | A picture of the drawing under the plan |
| 0:24 | Equipment and racks placed on it | Yes |
| 0:56 | Network path, one path lit up | No |
| 1:12 | Steps of a change, passed on by phone, email or report | No steps; change history only |
| 1:32 | Every device in every rack coloured, rest see-through | Colour per rack |
| 1:44 | Alarm on a rack, message sent | Yes |
| 1:56 | Management dashboard | As video 2 |
| 2:08 | CFD: arrows of the air moving between two rows, over colours on the racks | No |
