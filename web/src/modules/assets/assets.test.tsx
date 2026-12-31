import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";
import type { LocationNode } from "@/app/layout/locations";
import { DEFAULT_THRESHOLDS } from "@/shared/thresholds";

import type { Item, ItemRow, RackElevation, RackItem, RackSummary } from "./api";
import { assetTree, keysAbove, roomGroups, toggled, visibleNodes } from "./assetTree";
import type { AssetNode } from "./assetTree";
import { powerText, spaceOf, uRange } from "./components/AssetTable";
import { FactsTable } from "./components/FactsTable";
import { RackElevation as ElevationView, blockedFaces, conflictAt, firstFreeU, placeAt, throughRack, uAt, uTop } from "./components/RackElevation";
import { summaryRows } from "./components/RackSummaryTable";
import { bodyFrom, fitFor, formFrom, nextForm, sizeOf } from "./itemForm";
import { chainTo, placeBoxes, settle, withRoom } from "@/app/layout/place";

// ---------------------------------------------------------------- fixtures
// jsdom has no canvas
vi.mock("./components/devicePlates", () => ({
  platePicture: (plate: { name: string }, rear: boolean) => `${rear ? "rear" : "front"}:${plate.name}`,
  powerStripPicture: () => "strip",
}));

const rackItem = (id: number, name: string, u: number | null, ru = 1, extra: Partial<RackItem> = {}): RackItem => ({
  id, name, itemClass: "server", status: "installed", makeName: "Dell", modelName: "PowerEdge R750", mounting: "rackable",
  uPosition: u, ruHeight: ru, face: "front", rails: null, zeroUSide: null, budgetedW: 400, weightKg: 20, modelId: 2,
  hasFrontImage: false, hasRearImage: false, ...extra,
});

const summary = (extra: Partial<RackSummary> = {}): RackSummary => ({
  cabinetId: 5, name: "A04", totalU: 42, usedU: 4, freeU: 38, reservedU: 2, largestFreeBlockU: 30, usedPct: 9.5, itemCount: 3, deviceCount: 1,
  budgetedW: 1200, powerLimitKw: 8, budgetPct: 15, measuredKw: 1.1, weightKg: 60, maxWeightKg: 1000, ampsCapacity: 32, budgetedAmps: 5.2,
  measuredAmps: 4.8, btuCapacity: null, budgetedBtu: 4094, measuredBtu: 3753, maxInletC: 23.4, ...extra,
});

const elevation = (): RackElevation => ({
  cabinetId: 5, name: "A04", locationPath: "HQ › Data Hall 1", rowName: "A", totalU: 42,
  items: [rackItem(10, "SRV-01", 10, 2), rackItem(11, "SRV-02", 20, 1, { face: "back" }), rackItem(12, "SHELF-1", 30, 1, { mounting: "shelf" })],
  zeroU: [rackItem(13, "PDU-A", null, 0, { itemClass: "rack_pdu", mounting: "zero_u", zeroUSide: "left" })],
  unpositioned: [],
  reservations: [{ id: 1, uFrom: 25, uTo: 26, face: "front", reservedFor: "Project", requestedBy: null, expiresAt: null, expired: false }],
  summary: summary(),
  status: "installed",
});

const item = (extra: Partial<Item> = {}): Item => ({
  id: 10, name: "SRV-01", alias: null, itemClass: "server", modelId: 2, modelName: "PowerEdge R750", makeName: "Dell", mounting: "rackable", ruHeight: 2,
  widthMm: null, heightMm: null, depthMm: null, locationId: 4, locationPath: "HQ Data Centre › Data Hall 1", cabinetId: 5, cabinetName: "A04", uPosition: 10, face: "front", rails: null, zeroUSide: null,
  sensorPosition: null, gridCol: null, gridRow: null, rotationDeg: 0, serialNo: "SN1", assetTag: null, function: null, owner: null, department: null,
  customer: null, hostname: null, mgmtIp: null, budgetedW: 400, status: "installed", poNo: null, purchaseDate: null, installDate: "2025-03-01",
  warrantyExpiry: null, vendor: null, notes: null, customFields: {}, cabinet: null, power: null, powerPorts: [], contentCount: 0, attachmentCount: 0,
  createdAt: "2026-12-21T11:00:00Z", updatedAt: null, ...extra,
});

// ---------------------------------------------------------------- pure helpers
test("elevation geometry: U1 is at the bottom and a drop is kept inside the rack", () => {
  expect(uTop(42, 42)).toBeLessThan(uTop(42, 1));
  expect(uTop(42, 1) - uTop(42, 2)).toBe(14);
  // top edge dropped on U20 → a 2 U item sits at U19–20
  expect(uAt(42, uTop(42, 20), 2)).toBe(19);
  expect(uAt(42, -500, 2)).toBe(41);
  expect(uAt(42, 5000, 2)).toBe(1);
});

test("conflicts follow the server rules: shared face, shelves exempt, rails both, reservations", () => {
  const data = elevation();
  const srv = data.items[0]!;
  expect(conflictAt(data, srv, 10)).toBeNull(); // its own place
  expect(conflictAt(data, srv, 19)).toBeNull(); // SRV-02 is on the back
  expect(conflictAt(data, { ...srv, rails: "both" }, 19)).toBe("SRV-02");
  expect(conflictAt(data, srv, 29)).toBeNull(); // shelves do not block
  expect(conflictAt(data, srv, 24)).toBe("Reserved U25–26");
  expect(conflictAt(data, srv, 42)).toBe("Reaches U43");
  expect(blockedFaces({ face: "back", rails: null })).toEqual(["back"]);
  expect(blockedFaces({ face: "front", rails: "both" })).toEqual(["front", "back"]);
});

test("a planned item is pale with a dashed outline, not red", () => {
  const data = { ...elevation(), items: [rackItem(20, "NEW-1", 5, 1, { status: "planned" }), rackItem(21, "OLD-1", 7, 1)] };
  render(<ElevationView data={data} face="front" />);
  const planned = screen.getByRole("link", { name: "NEW-1, U5" });
  const outline = [...planned.querySelectorAll("rect")].at(-1)!;
  expect(outline.getAttribute("stroke-dasharray")).toBeTruthy();
  expect(outline.getAttribute("stroke")).toBe("#2b78b0");
  expect(within(planned as HTMLElement).getByText("Planned")).toBeTruthy();
  expect(screen.getByRole("link", { name: "OLD-1, U7" }).textContent).not.toContain("Planned");
});

test("the place of an asset: one box per level, each with what is in the one above", () => {
  const n = (id: number, level: string, children: LocationNode[] = []): LocationNode => node(id, `L${id}`, level, children, children.length === 0 && level === "room") as LocationNode;
  const roots = withRoom([
    n(1, "site", [n(2, "building", [n(3, "floor", [n(4, "room"), n(5, "room")])]), n(8, "building"), n(9, "room")]),
  ]);
  const ids = (id: number | null) => placeBoxes(roots, chainTo(roots, id)).map((b) => [b.node?.id ?? null, b.options.map((o) => o.id)]);
  expect(ids(null)).toEqual([[null, [1]], [null, []], [null, []], [null, []]]);
  expect(ids(1)).toEqual([[1, [1]], [null, [2]], [null, []], [null, [9]]]); // building 8 leads to no room; room 9 has no building
  expect(ids(5)).toEqual([[1, [1]], [2, [2]], [3, [3]], [5, [4, 5]]]);
  expect(settle(roots)?.id).toBe(1); // two ways on
  expect(settle(roots[0]!.children.slice(0, 1))?.id).toBe(3); // one floor: only the room is left to choose
  expect(settle([n(1, "site", [n(2, "building", [n(4, "room")])])])?.id).toBe(4);
});

test("a full-depth item blocks both faces, and is striped only on the one behind it", () => {
  const deep = rackItem(20, "DEEP-1", 5, 2, { fullDepth: true });
  const data = { ...elevation(), items: [deep, ...elevation().items] };
  const back = { id: 0, ruHeight: 1, mounting: "rackable", face: "back" as const, rails: null };
  expect(conflictAt(data, back, 6)).toBe("DEEP-1");
  expect(conflictAt(data, back, 10)).toBeNull(); // SRV-01 is not full depth
  expect(conflictAt(data, { ...back, fullDepth: true }, 10)).toBe("SRV-01");
  expect(throughRack(deep, "front")).toBe(false);
  expect(throughRack(deep, "back")).toBe(true);
  expect(throughRack({ ...deep, rails: "both" }, "back")).toBe(false);

  const fillOf = (name: string) => screen.getByRole("link", { name }).querySelector("rect")!.getAttribute("fill");
  const { rerender } = render(<ElevationView data={data} face="back" />);
  expect(fillOf("DEEP-1, U5–6")).toBe("url(#rack-depth)");
  rerender(<ElevationView data={data} face="front" />);
  expect(fillOf("DEEP-1, U5–6")).not.toContain("url");
});

test("bars: a figure with a limit fills one in the colour of its level, the others stay text", () => {
  const t = { temperature: DEFAULT_THRESHOLDS.inletTempC, power: DEFAULT_THRESHOLDS.powerPct, space: DEFAULT_THRESHOLDS.uUsedPct, weight: DEFAULT_THRESHOLDS.weightPct };
  render(<FactsTable label="Rack" rows={summaryRows(summary({ usedU: 39, usedPct: 92.9, powerLimitKw: null, budgetPct: null }), t)} />);
  const used = screen.getByText("39 / 42 U (93 %)", { normalizer: (s) => s.replace(/\s+/g, " ") }).parentElement!;
  expect(used.className).toBe("usage usage-crit");
  expect(used.querySelector("i")!.style.width).toBe("92.9%");
  expect(screen.getByText("1.10 kW").closest(".usage")).toBeNull();

  const row = { id: 5, name: "A04", itemClass: "cabinet", measuredKw: 3.1, budgetedKw: 4, powerLimitKw: 6 } as ItemRow;
  expect(powerText(row)).toBe("3.10 / 6.0 kW");
  expect(powerText({ ...row, measuredKw: null })).toBe("4.00 / 6.0 kW budget");
  expect(powerText({ ...row, powerLimitKw: null })).toBe("3.10 kW");
  expect(powerText({ ...row, itemClass: "server", measuredKw: null, budgetedKw: null })).toBe("");
});

test("placing: the first free U, and a click fits the item around what is there", () => {
  const data = elevation();
  const two = { id: 0, ruHeight: 2, mounting: "rackable", face: "front" as const, rails: null };
  expect(firstFreeU(data, two)).toBe(1);
  expect(firstFreeU({ ...data, items: [rackItem(20, "LOW", 1, 9), ...data.items] }, two)).toBe(12); // SRV-01 sits at U10–11
  expect(firstFreeU({ ...data, items: [rackItem(20, "ALL", 1, 42)] }, two)).toBeNull();

  expect(placeAt(data, two, 5)).toEqual({ u: 5, conflict: null });
  expect(placeAt(data, two, 42)).toEqual({ u: 41, conflict: null }); // kept inside the rack
  expect(placeAt(data, two, 9)).toEqual({ u: 8, conflict: null }); // U9–10 would hit SRV-01
  expect(placeAt(data, { ...two, face: "back" }, 20)).toEqual({ u: 20, conflict: "SRV-02" });
});

test("the item body drops placement fields the model cannot use", () => {
  const f = { ...formFrom(item()), uPosition: "12", zeroUSide: "right", rails: "both" };
  expect(bodyFrom(f, "rackable")).toMatchObject({ cabinetId: 5, uPosition: 12, face: "front", rails: "both", zeroUSide: null, sensorPosition: null });
  expect(bodyFrom(f, "zero_u")).toMatchObject({ cabinetId: 5, uPosition: null, face: null, rails: null, zeroUSide: "right" });
  expect(bodyFrom(f, "free_standing")).toMatchObject({ cabinetId: null, uPosition: null });
  expect(bodyFrom({ ...formFrom(null, { itemClass: "sensor", locationId: 4 }) }, "sensor")).toMatchObject({ cabinetId: null, sensorPosition: "room" });
  expect(bodyFrom({ ...f, customFields: { "7": "", "8": false, "9": "Gold" } }, "rackable").customFields).toEqual({ "9": "Gold" });

  // an own size goes along; an empty part is the size of the model, and sensors have none
  const own = { widthMm: 800, depthMm: null, heightMm: null };
  const sized = formFrom({ ...item(), size: own });
  expect(bodyFrom(sized, "free_standing").size).toEqual(own);
  expect(bodyFrom({ ...sized, itemClass: "sensor" }, "sensor").size).toBeNull();
  // the size shown follows the model picked in the form, except for the own part
  const model = { widthMm: 600, depthMm: 1000, heightMm: 2000 };
  expect(sizeOf({ ...sized, modelId: "99" }, { ...item(), size: own }, model)).toEqual({ widthMm: 800, depthMm: 1000, heightMm: 2000 });
  expect(sizeOf(formFrom(null), null, undefined)).toEqual({ widthMm: null, depthMm: null, heightMm: null });

  expect(fitFor("server", null)).toBe("rack");
  expect(fitFor("rack_pdu", null)).toBe("zero_u");
  expect(fitFor("ups", null)).toBe("floor");
  expect(fitFor("cabinet", "free_standing")).toBe("cabinet");
});

test("rack summary LEDs use the Settings › System limits", () => {
  const t = { temperature: DEFAULT_THRESHOLDS.inletTempC, power: DEFAULT_THRESHOLDS.powerPct, space: DEFAULT_THRESHOLDS.uUsedPct, weight: DEFAULT_THRESHOLDS.weightPct };
  const level = (rows: ReturnType<typeof summaryRows>, label: string) => rows.find((r) => r.label === label)?.level;
  const ok = summaryRows(summary(), t);
  expect(level(ok, "U used")).toBe("ok");
  expect(level(ok, "Power actual")).toBe("ok");
  expect(level(ok, "Inlet max")).toBe("ok");
  expect(ok.find((r) => r.label === "Power actual")?.value).toBe("1.10 of 8.0 kW");

  const hot = summaryRows(summary({ measuredKw: 7, budgetPct: 96, usedPct: 92, maxInletC: 26 }), t);
  expect(level(hot, "Power actual")).toBe("warn"); // 87.5 %
  expect(level(hot, "Power budget")).toBe("crit");
  expect(level(hot, "U used")).toBe("crit");
  expect(level(hot, "Inlet max")).toBe("warn");
  expect(level(summaryRows(summary({ measuredKw: null }), t), "Power actual")).toBeNull();
});

const placed = (id: number, name: string, itemClass: string, extra: Partial<ItemRow> = {}): ItemRow => ({
  id, name, itemClass, status: "installed", makeName: null, modelName: null, ruHeight: 1, locationId: 4, locationPath: "HQ › Data Hall 1", cabinetId: null,
  cabinetName: null, rowName: null, uPosition: null, face: null, serialNo: null, assetTag: null, hostname: null, mgmtIp: null, customer: null,
  department: null, owner: null, budgetedW: null, createdAt: "2026-12-21T11:00:00Z", updatedAt: null, ...extra,
});
const inRack = (id: number, name: string, uPosition: number | null, extra: Partial<ItemRow> = {}) =>
  placed(id, name, "server", { cabinetId: 5, cabinetName: "A2", rowName: "A", uPosition, ...extra });

test("assets are grouped by row, rack and U; floor equipment by kind; loose devices last", () => {
  const items = [
    inRack(11, "TOP", 30), inRack(12, "PDU-L", null, { itemClass: "rack_pdu" }), inRack(13, "LOW", 2),
    placed(6, "A10", "cabinet", { rowName: "A" }), placed(5, "A2", "cabinet", { rowName: "A" }), placed(7, "X1", "cabinet"),
    placed(20, "CRAC-1", "crac"), placed(21, "UPS-1", "ups"), placed(22, "T-1", "sensor"), placed(23, "SPARE", "server"),
  ];
  const show = (nodes: AssetNode[]): unknown[] => nodes.map((n) => (n.children.length > 0 ? [n.label, n.count, show(n.children)] : n.label));
  expect(show(roomGroups(4, items))).toEqual([
    ["Row A", 2, [["A2", 3, ["TOP", "LOW", "PDU-L"]], "A10"]],
    ["Racks without a row", 1, ["X1"]],
    ["Power", 1, ["UPS-1"]],
    ["Cooling", 1, ["CRAC-1"]],
    ["Sensors", 1, ["T-1"]],
    ["Not in a rack", 1, ["SPARE"]],
  ]);

  // under their locations: rooms start closed, a search opens what it found; a choice wins over the default
  const places = [node(1, "HQ", "site", [node(4, "Data Hall 1", "room", [], true), node(6, "UPS Room", "room", [], true)])];
  const tree = assetTree(items, places);
  const labels = (chosen: Record<string, boolean>, openTo: "rooms" | "rows" | "all" = "rooms") => visibleNodes(tree, chosen, openTo).map((l) => l.node.label);
  expect(labels({})).toEqual(["HQ", "Data Hall 1", "UPS Room"]);
  // a room opens to its rows, a row to its racks, a rack to its devices
  expect(labels({ "loc-4": true }).slice(0, 4)).toEqual(["HQ", "Data Hall 1", "Row A", "Racks without a row"]);
  const row = { "loc-4": true, "room-4-row-A": true };
  expect(labels(row).slice(2, 5)).toEqual(["Row A", "A2", "A10"]);
  expect(labels({ ...row, "rack-5": true }).slice(3, 6)).toEqual(["A2", "TOP", "LOW"]);
  // closing the room forgets the open row and rack
  const room = tree[0]!.children[0]!;
  expect(toggled(toggled({ ...row, "rack-5": true }, room, false), room, true)).toEqual({ "loc-4": true });
  expect(labels({}, "rows")).not.toContain("LOW");
  expect(labels({}, "all")).toContain("LOW");

  expect(keysAbove(tree, "item-13")).toEqual(["loc-1", "loc-4", "room-4-row-A", "rack-5"]);
  expect(keysAbove(tree, "item-99")).toBeNull();

  // a search leaves out the locations without a match; a rack it did not find still heads its devices
  const found = assetTree([inRack(11, "TOP", 30)], places, true);
  expect(show(found)).toEqual([["HQ", 1, [["Data Hall 1", 1, [["Row A", 1, [["A2", 1, ["TOP"]]]]]]]]]);
  expect(found[0]!.children[0]!.children[0]!.children[0]!.item).toBeNull();
  expect(uRange({ uPosition: 10, ruHeight: 2 })).toBe("U10–11");
  expect(spaceOf(placed(5, "A2", "cabinet", { usedU: 19, totalU: 42 }))).toBe("19 / 42 U");
  expect(spaceOf(inRack(11, "TOP", 30))).toBe("A2, U30");
});

// ---------------------------------------------------------------- screens
let calls: Array<{ method: string; url: string; body: unknown }> = [];
let current: Item = item();

const node = (id: number, name: string, level: string, children: LocationNode[] = [], canContainAssets = false): LocationNode => ({
  id, code: name.slice(0, 3).toUpperCase(), name, level, spaceType: "white", canContainAssets, status: "active", itemCount: 0, rackCount: 0, children,
});

function json(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const connected = (id: number, itemId: number, itemName: string) => ({
  id, itemId, itemName, itemClass: "rack_pdu", protocol: "snmp", host: "10.0.0.21", port: 161, snmpVersion: "v2c", hasCommunity: true, v3User: null, v3AuthProto: null, hasV3AuthSecret: false,
  v3PrivProto: null, hasV3PrivSecret: false, modbusUnitId: null, bacnetDeviceInstance: null, pollIntervalS: 30, timeoutMs: 3000, retries: 1, enabled: true, commStatus: "online",
  lastSuccessAt: null, lastError: null, pointCount: 1,
});
const point = (id: number, deviceConnectionId: number, itemId: number, role: string, lastValue: number | null, unit: string) => ({
  id, deviceConnectionId, itemId, itemName: "", name: "Temperature", role, address: "1.1", dataType: "int32", scale: 0.1, offset: 0, unit, logIntervalS: 60, enabled: true, lastValue, lastText: null, lastTs: null, quality: "good",
});

beforeEach(() => {
  // jsdom has no modal dialogs
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
  calls = [];
  current = item();
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const full = String(input).replace(/^https?:\/\/[^/]+/, "");
      const [url = "", search = ""] = full.split("?");
      const query = new URLSearchParams(search);
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      if (method !== "GET") calls.push({ method, url: full, body });

      if (url === "/api/locations/tree") return json([node(1, "HQ Data Centre", "site", [node(4, "Data Hall 1", "room", [], true), node(6, "UPS Room", "room", [], true)])]);
      if (url === "/api/locations/4/rows") return json([{ id: 1, roomId: 4, name: "A", cabinetCount: 10 }]);
      if (url === "/api/locations/6/rows") return json([]);
      if (url === "/api/items" && method === "GET") {
        const rows = [
          { ...current, ruHeight: 2 },
          { ...item({ id: 11, name: "SRV-02", uPosition: 20 }) },
          { ...item({ id: 5, name: "A04", itemClass: "cabinet", cabinetId: null, cabinetName: null, uPosition: null, face: null }) },
        ].filter((r) => !query.get("class") || r.itemClass === query.get("class"));
        return json({ items: rows, total: rows.length, page: 1, pageSize: 50 });
      }
      if (url === "/api/items/by-location") {
        const rows = [
          inRack(10, "SRV-01", 10, { cabinetName: "A04", ruHeight: 2 }), inRack(11, "SRV-02", 20, { cabinetName: "A04" }),
          placed(5, "A04", "cabinet", { rowName: "A", usedU: 4, totalU: 42 }), placed(30, "UPS-1", "ups", { locationId: 6, locationPath: "HQ Data Centre › UPS Room" }),
        ].filter((r) => (!query.get("class") || r.itemClass === query.get("class")) && (!query.get("status") || r.status === query.get("status")) && (Number(query.get("locationId") ?? 1) === 1 || r.locationId === Number(query.get("locationId")))
          && r.name.includes(query.get("search") ?? ""));
        return json({ items: rows, total: rows.length });
      }
      if (url === "/api/items/bulk" && method === "PATCH") return json({ updated: body.ids.length });
      if (url === "/api/items/10" && method === "GET") return json(current);
      if (url === "/api/items/11") return json(item({ id: 11, name: "SRV-02", uPosition: 20, ruHeight: 1, face: "back" }));
      if (url === "/api/items/5") return json(item({ id: 5, name: "A04", itemClass: "cabinet", mounting: "free_standing", ruHeight: null, cabinetId: null, cabinetName: null, uPosition: null, face: null }));
      if (url === "/api/items/30") return json(item({ id: 30, name: "UPS-1", itemClass: "ups", mounting: "free_standing", locationId: 6, cabinetId: null, cabinetName: null, uPosition: null, face: null }));
      if (url === "/api/items/10" && method === "PUT") {
        current = { ...current, ...body, updatedAt: "2026-12-22T01:00:00Z" };
        return json(current);
      }
      if (url === "/api/items" && method === "POST") {
        current = item({ ...body, id: 10 });
        return json(current, 201);
      }
      if (url === "/api/items/10/history") return json({ items: [], total: 0, page: 1, pageSize: 25 });
      if (url === "/api/power/trace/10") {
        const hop = (itemId: number, name: string, itemClass: string) => ({ itemId, name, itemClass, status: "installed", linkId: itemId, sourcePortName: "Outlet 1", loadPortName: "PSU1", linkStatus: "installed" });
        const path = (feed: string, ...hops: unknown[]) => ({ feed, hops: [hop(10, "SRV-01", "server"), ...hops], upsId: null, upsName: null, planned: false });
        return json({ itemId: 10, name: "SRV-01", itemClass: "server", paths: [path("A", hop(13, "A04-PDU-A", "rack_pdu"), hop(30, "UPS-1", "ups")), path("B", hop(14, "A04-PDU-B", "rack_pdu"))] });
      }
      if (url === "/api/racks/5/elevation") return json(elevation());
      if (url === "/api/racks/5/row") {
        const other = { ...elevation(), cabinetId: 6, name: "A12", items: [rackItem(21, "SRV-12", 3, 2, { status: "planned" })], zeroU: [], reservations: [], summary: summary({ cabinetId: 6, name: "A12", usedU: 2, freeU: 40 }) };
        return json({ rowName: "A", locationPath: "HQ › Data Hall 1", racks: [other, elevation()] });
      }
      if (url === "/api/models") {
        return json({ items: [{ id: 2, name: "PowerEdge R750", makeName: "Dell", makeId: 1, itemClass: "server", mounting: "rackable", ruHeight: 2, nameplateW: 1400 }], total: 1, page: 1, pageSize: 500 });
      }
      if (url === "/api/custom-fields") return json([{ id: 7, label: "Contract no.", fieldType: "text", options: [], itemClasses: ["server"], isRequired: false, isUnique: true, displayOrder: 1, usedBy: 0 }]);
      if (url === "/api/picklists") return json([{ id: 1, listType: "department", value: "Infrastructure", sortOrder: 1 }]);
      if (url === "/api/settings/display") return json({});
      if (url === "/api/health") return json({ status: "Healthy", checks: [] });
      if (url === "/api/devices/template") return json({ protocols: ["snmp"], needsIndex: true, readings: ["Temperature"] });
      if (url === "/api/devices" && method === "POST") return json(connected(8, body.itemId, "UPS-1"), 201);
      if (url === "/api/devices/8/test") return json({ reached: true, error: null, durationMs: 5, points: [{ pointId: 80, name: "Temperature", address: "1.1", value: 25.1, text: null, unit: "°C", error: null }] });
      if (url === "/api/devices") return json(query.get("cabinetId") === "5" ? [connected(9, 40, "A04-PDU-A")] : calls.some((c) => c.url.startsWith("/api/devices?")) ? [connected(8, 30, "UPS-1")] : []);
      if (url === "/api/points") return json(query.get("cabinetId") === "5" ? [point(90, 9, 40, "pdu_kw", 3.31, "kW")] : calls.some((c) => c.url.startsWith("/api/devices?")) ? [point(80, 8, 30, "temperature", null, "°C")] : []);
      return json({ title: "Not Found", status: 404 }, 404);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderAt = (path: string) => render(<App router={createMemoryRouter(routes, { initialEntries: [path] })} />);

/** Through the location box above the table. */
const chooseRoom = (id: string) => {
  fireEvent.click(screen.getByLabelText("Location"));
  fireEvent.change(within(screen.getByRole("dialog", { name: "Choose location" })).getByLabelText("Room"), { target: { value: id } });
};
const theTree = () => screen.findByRole("list", { name: "Assets by location" });
const heading = (name: string) => screen.findByRole("heading", { level: 2, name });

test("assets: the legend under the tree hides, and stays hidden when the page is opened again", async () => {
  const first = renderAt("/assets");
  await theTree();
  fireEvent.click(screen.getByRole("button", { name: "Hide legend" }));
  expect(screen.queryByRole("list", { name: "Legend" })).toBeNull();
  first.unmount();

  renderAt("/assets");
  await theTree();
  expect(screen.queryByRole("list", { name: "Legend" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show legend" }));
  expect(within(screen.getByRole("list", { name: "Legend" })).getByText("Rack")).toBeTruthy();
});

test("assets: locations and rows only open and close; a rack or a device opens at the right, and the tree stays", { timeout: 15_000 }, async () => {
  renderAt("/assets");
  const tree = within(await theTree());
  expect(await heading("All assets")).toBeTruthy();
  // a location and a row are no links: a click opens or closes what is in them, and the right side stays as it is
  const hall = await tree.findByRole("button", { name: /^Data Hall 1/ });
  expect(tree.queryByRole("button", { name: /^Row A/ })).toBeNull();
  fireEvent.click(hall);
  expect(tree.queryByRole("link", { name: /^A04/ })).toBeNull();
  fireEvent.click(tree.getByRole("button", { name: /^Row A/ }));
  expect(tree.getByRole("link", { name: /^A04/ })).toBeTruthy();
  expect(within(screen.getByRole("list", { name: "Legend" })).getByText("Rack")).toBeTruthy();
  expect(screen.getByRole("heading", { level: 2, name: "All assets" })).toBeTruthy();
  expect(tree.queryByRole("link", { name: /^(HQ|Data Hall|Row|UPS Room)/ })).toBeNull();

  // a rack: its figures and reservations; its devices show in the tree
  expect(tree.queryByRole("link", { name: /^SRV-01/ })).toBeNull();
  fireEvent.click(tree.getByRole("link", { name: /^A04/ }));
  const front = await screen.findByRole("group", { name: "A04 front elevation" }, { timeout: 8000 }); // the 3D code loads first
  const drawn = within(front).getByRole("link", { name: "SRV-01, U10–11" });
  expect(within(screen.getByRole("table", { name: "Summary" })).getByText("U used")).toBeTruthy();
  expect(screen.getByText("Project")).toBeTruthy();
  expect(tree.getByRole("link", { name: /^SRV-01/ })).toBeTruthy();
  // a second click on the chosen rack closes it, and an item chosen in the picture opens it again
  fireEvent.click(tree.getByRole("link", { name: /^A04/ }));
  expect(tree.queryByRole("link", { name: /^SRV-01/ })).toBeNull();
  fireEvent.keyDown(drawn, { key: "Enter" });
  expect(await heading("A04 › SRV-01")).toBeTruthy();
  expect(tree.getByRole("link", { name: /^SRV-01/ }).getAttribute("aria-current")).toBe("true");
  expect(within(screen.getByRole("table", { name: "Summary" })).getByText("A04, U10–11")).toBeTruthy();
  expect(screen.queryByText("U used")).toBeNull();
  // the locations are still there, and the way back to the list
  expect(tree.getByRole("button", { name: /^UPS Room/ })).toBeTruthy();
  fireEvent.click(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByRole("link", { name: "Assets" }));
  expect(await heading("All assets")).toBeTruthy();
});

test("the list of assets by location and class", async () => {
  renderAt("/assets");
  const table = within(await screen.findByRole("table", { name: "Assets" }));
  expect((await table.findByRole("link", { name: "A04" })).closest("tr")!.textContent).toContain("4 / 42 U");
  expect(table.getByRole("link", { name: "UPS-1" })).toBeTruthy();
  chooseRoom("4"); // one box: the top bar has none here
  await waitFor(() => expect(table.queryByRole("link", { name: "UPS-1" })).toBeNull());
  expect(localStorage.getItem("dcim.location")).toBe("4");
  fireEvent.change(screen.getByLabelText("Class"), { target: { value: "server" } });
  await waitFor(() => expect(table.queryByRole("link", { name: "A04" })).toBeNull());
  expect(table.getByRole("link", { name: "SRV-01" }).closest("tr")!.textContent).toContain("A04, U10–11");
});

test("a link to an asset anywhere shows its line; a search leaves only what it finds", async () => {
  localStorage.setItem("dcim.location", "4");
  renderAt("/assets/30");
  expect(await heading("UPS-1")).toBeTruthy();
  const tree = within(await theTree());
  await waitFor(() => expect(tree.getByRole("link", { name: /^UPS-1/ }).getAttribute("aria-current")).toBe("true"));

  fireEvent.change(screen.getByLabelText("Search assets"), { target: { value: "SRV-02" } });
  expect(await tree.findByRole("link", { name: /^SRV-02/ })).toBeTruthy(); // its rack opened by itself
  expect(tree.queryByRole("button", { name: /^UPS Room/ })).toBeNull();
  expect(await heading("UPS-1")).toBeTruthy(); // what is open stays
});

test("All locations at the top of the tree brings the whole table back", async () => {
  localStorage.setItem("dcim.location", "4");
  renderAt("/assets/10");
  expect(await heading("A04 › SRV-01")).toBeTruthy();
  const all = screen.getByRole("link", { name: /^All locations/ });
  expect(all.getAttribute("aria-current")).toBeNull();
  fireEvent.click(all);
  expect(await heading("All assets")).toBeTruthy();
  expect(all.getAttribute("aria-current")).toBe("true");
  expect(await within(await screen.findByRole("table", { name: "Assets" })).findByRole("link", { name: "UPS-1" })).toBeTruthy(); // in another room
  expect(screen.getByLabelText("Location").textContent).toBe("All locations");

  // one room chosen in the table: no longer all; the class stays when all come back
  fireEvent.change(screen.getByLabelText("Class"), { target: { value: "server" } });
  chooseRoom("4");
  expect(screen.getByLabelText("Location").textContent).toBe("Data Hall 1");
  expect(all.getAttribute("aria-current")).toBeNull();
  fireEvent.click(screen.getByRole("link", { name: /^All locations/ }));
  expect(screen.getByLabelText("Location").textContent).toBe("All locations");
  expect((screen.getByLabelText("Class") as HTMLSelectElement).value).toBe("server");
});

test("bulk edit from the More menu sends only the changed fields of the ticked assets", async () => {
  renderAt("/assets?class=server");
  const table = within(await screen.findByRole("table", { name: "Assets" }));
  await table.findByRole("link", { name: "SRV-01" });
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  fireEvent.click(screen.getByRole("button", { name: "Bulk edit" }));
  const edit = screen.getByRole("button", { name: "Edit selected" }) as HTMLButtonElement;
  expect(edit.disabled).toBe(true);
  fireEvent.click(table.getByLabelText("Select SRV-01"));
  fireEvent.click(table.getByText("SRV-02").closest("tr")!); // the line ticks too
  expect(screen.getByText("2 selected")).toBeTruthy();
  fireEvent.click(edit);
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Department"), { target: { value: "Infrastructure" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Apply" }));
  await waitFor(() => expect(calls.some((c) => c.url === "/api/items/bulk")).toBe(true));
  expect(calls.find((c) => c.url === "/api/items/bulk")?.body).toEqual({ ids: [10, 11], changes: { department: "Infrastructure" } });
});

test("open asset: five tabs, edit in place, a warning before changes are lost, and save sends the full item", async () => {
  renderAt("/assets/10?q=SRV");
  expect(await heading("A04 › SRV-01")).toBeTruthy();
  expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Overview", "Details", "Power", "Monitoring", "History"]);
  // the way the power comes, one line per feed, from the top down
  fireEvent.click(screen.getByRole("tab", { name: "Power" }));
  const fed = await screen.findByRole("table", { name: "Fed from" });
  await waitFor(() => expect(within(fed).getAllByRole("row").map((r) => r.textContent)).toEqual(["Fed from, feed AUPS-1›A04-PDU-A", "Fed from, feed BA04-PDU-B"]));
  expect(screen.queryByRole("button", { name: "Racks fed" })).toBeNull(); // it feeds nothing

  // everything that is filled in, in sections, read only until Edit
  fireEvent.click(screen.getByRole("tab", { name: "Details" }));
  for (const section of ["Hardware", "Identity", "Placement", "Status", "Purchase", "Custom fields and files"]) expect(screen.getAllByText(section).length).toBeGreaterThan(0);
  expect(await screen.findByLabelText("Contract no.")).toBeTruthy();
  expect(screen.getByLabelText("Name").matches(":disabled")).toBe(true);
  expect(screen.getByRole("button", { name: "Add file" }).matches(":disabled")).toBe(false);

  fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit" })); // the fields are under Details
  const name = (await screen.findByLabelText("Name")) as HTMLInputElement;
  expect([name.value, name.matches(":disabled")]).toEqual(["SRV-01", false]);
  fireEvent.change(name, { target: { value: "SRV-01-NEW" } });
  fireEvent.change(screen.getByLabelText("Department"), { target: { value: "Infrastructure" } });
  fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Spare fan in the drawer." } });

  // another asset clicked with changes open: asked first, and Cancel keeps them
  fireEvent.click(await within(await theTree()).findByRole("link", { name: /^SRV-02/ }));
  const ask = await screen.findByRole("dialog", { name: "Discard changes?" });
  fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("SRV-01-NEW");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() => expect(calls.some((c) => c.method === "PUT" && c.url === "/api/items/10")).toBe(true));
  const put = calls.find((c) => c.method === "PUT")!;
  expect(put.body).toMatchObject({ name: "SRV-01-NEW", department: "Infrastructure", notes: "Spare fan in the drawer.", itemClass: "server", modelId: 2, locationId: 4, cabinetId: 5, uPosition: 10, face: "front", status: "installed", installDate: "2025-03-01" });
  expect(await screen.findByRole("button", { name: "Edit" })).toBeTruthy();

  // the More menu: a new status in two clicks
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  fireEvent.click(screen.getByRole("button", { name: "Change status" }));
  fireEvent.click(screen.getByRole("button", { name: "Powered off" }));
  await waitFor(() => expect(calls.filter((c) => c.method === "PUT").at(-1)?.body).toMatchObject({ name: "SRV-01-NEW", status: "powered_off" }));
});

test("new rack: the Row box shows only once the chosen room has rows", async () => {
  renderAt("/assets/new");
  fireEvent.change(await screen.findByLabelText("Class"), { target: { value: "cabinet" } });
  expect(screen.queryByLabelText("Row")).toBeNull();

  const location = screen.getByLabelText("Room") as HTMLSelectElement;
  await waitFor(() => expect(location.options.length).toBeGreaterThan(2));
  fireEvent.change(location, { target: { value: "4" } });
  const row = (await screen.findByLabelText("Row")) as HTMLSelectElement;
  expect([...row.options].map((o) => o.textContent)).toEqual(["", "A"]);

  // a room without rows has nothing to choose
  fireEvent.change(location, { target: { value: "6" } });
  await waitFor(() => expect(screen.queryByLabelText("Row")).toBeNull());
});

test("new item: the same sections for every class; what a class does not have is left out, what it has is there from the start", async () => {
  renderAt("/assets/new");
  const itemClass = await screen.findByLabelText("Class");
  const sections = () => [...document.querySelectorAll(".asset-form .form-section")].map((s) => s.textContent);
  await waitFor(() => expect(sections()).toHaveLength(7));
  const all = sections();
  expect(all).toEqual(["Hardware", "Notes", "Identity", "Placement", "Status", "Purchase", "Custom fields"]);
  // a server's position boxes wait for a rack
  expect((screen.getByLabelText("U position") as HTMLInputElement).disabled).toBe(true);
  expect(screen.getByLabelText("Hostname")).toBeTruthy();
  for (const c of ["cabinet", "ups", "rack_pdu", "crac", "sensor"]) {
    fireEvent.change(itemClass, { target: { value: c } });
    expect(sections()).toEqual(all);
    expect(screen.queryByLabelText("U position")).toBeNull();
  }
  expect((screen.getByLabelText("Sensor position") as HTMLSelectElement).disabled).toBe(true);
  fireEvent.change(itemClass, { target: { value: "cabinet" } });
  expect(screen.queryByLabelText("Hostname")).toBeNull();
  expect(screen.getByLabelText("Max weight (kg)")).toBeTruthy();
});

test("new server: the position fills itself in, and a click on the rack changes it", async () => {
  renderAt("/assets/new");
  const location = (await screen.findByLabelText("Room")) as HTMLSelectElement;
  await waitFor(() => expect(location.options.length).toBeGreaterThan(2));
  fireEvent.change(location, { target: { value: "4" } });
  await screen.findByRole("option", { name: "A04" });
  fireEvent.change(screen.getByLabelText("Rack"), { target: { value: "5" } });
  await screen.findByRole("option", { name: "Dell PowerEdge R750 (2 U)" });
  fireEvent.change(screen.getByLabelText("Model"), { target: { value: "2" } });

  const position = screen.getByLabelText("U position") as HTMLInputElement;
  await waitFor(() => expect(position.value).toBe("1"));
  expect(screen.getByText("to U2")).toBeTruthy();
  expect(screen.queryByLabelText("Rails")).toBeNull();

  // jsdom puts the drawing at y 0, so clientY is the y inside it
  const slot = document.querySelector('[data-slot="free"]')!;
  fireEvent.click(slot, { clientY: uTop(42, 5) + 3 });
  expect(position.value).toBe("5");

  // typed on top of SRV-01, on the front only
  fireEvent.change(position, { target: { value: "10" } });
  expect(screen.getByText("Conflict: SRV-01")).toBeTruthy();
  fireEvent.change(screen.getAllByLabelText("Face").find((el) => el.tagName === "SELECT")!, { target: { value: "back" } });
  expect(screen.queryByText("Conflict: SRV-01")).toBeNull();
  // an emptied box stays empty
  fireEvent.change(position, { target: { value: "" } });
  expect(position.value).toBe("");

  fireEvent.click(slot, { clientY: uTop(42, 30) + 3 });
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "SRV-NEW" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url === "/api/items")).toBe(true));
  expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({ name: "SRV-NEW", cabinetId: 5, uPosition: 30, face: "back", rails: null });
});

test("save and add another: the form stays with the class, model and place, and the rest empty", async () => {
  const kept = nextForm({ ...formFrom(item({ notes: "Mine", owner: "IT" })), status: "installed" });
  expect(kept).toMatchObject({ itemClass: "server", modelId: "2", cabinetId: "5", locationId: "4", status: "installed", face: "front", name: "", serialNo: "", uPosition: "", owner: "", notes: "", budgetedW: "" });

  renderAt("/assets/new?cabinetId=5");
  await screen.findByRole("option", { name: "Dell PowerEdge R750 (2 U)" });
  fireEvent.change(screen.getByLabelText("Model"), { target: { value: "2" } });
  const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
  await waitFor(() => expect(box("U position").value).toBe("1"));
  fireEvent.change(box("Name"), { target: { value: "SRV-A" } });
  fireEvent.change(box("Serial number"), { target: { value: "SN-9" } });
  fireEvent.click(screen.getByRole("button", { name: "Save & add another" }));

  await waitFor(() => expect(box("Name").value).toBe(""));
  expect(document.activeElement).toBe(box("Name"));
  expect(calls.find((c) => c.method === "POST" && c.url === "/api/items")!.body).toMatchObject({ name: "SRV-A", serialNo: "SN-9", cabinetId: 5, uPosition: 1 });
  expect([box("Class").value, box("Model").value, box("Room").value, box("Rack").value, box("Serial number").value]).toEqual(["server", "2", "4", "5", ""]);
  expect(await heading("New item")).toBeTruthy();
});

test("pictures: the rack drawing shows how the devices look, with the names on top, and the choice stays", async () => {
  renderAt("/assets/5");
  await heading("A04");
  const drawing = await screen.findByRole("group", { name: "A04 front elevation" });
  expect(drawing.querySelectorAll("image")).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Pictures" }));
  await waitFor(() => expect(drawing.querySelectorAll("image").length).toBeGreaterThan(0));
  const hrefs = [...drawing.querySelectorAll("image")].map((i) => i.getAttribute("href"));
  expect(hrefs).toContain("front:SRV-01");
  expect(hrefs).toContain("strip");
  expect([...drawing.querySelectorAll('[data-slot="name-label"]')].map((l) => l.textContent)).toContain("SRV-01");

  cleanup();
  renderAt("/assets/5");
  expect((await screen.findByRole("button", { name: "Pictures" })).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Pictures" }));
  expect((await screen.findByRole("group", { name: "A04 front elevation" })).querySelectorAll("image")).toHaveLength(0);
});

test("front and back of a rack stand side by side, with a device marked on both", async () => {
  renderAt("/assets/10");
  await heading("A04 › SRV-01");
  const front = await screen.findByRole("group", { name: "A04 front elevation" });
  const back = screen.getByRole("group", { name: "A04 back elevation" });
  for (const face of [front, back]) expect(within(face).getByRole("link", { name: "SRV-01, U10–11" }).querySelector('[stroke-width="3"]')).toBeTruthy();
  expect(within(back).getByRole("link", { name: "SRV-02, U20" }).getAttribute("tabindex")).toBe("0");
  expect(screen.queryByRole("tab", { name: "Row" })).toBeNull();
});

test("row tab: the racks of the row in order, the open one marked; a click opens a rack", async () => {
  renderAt("/assets/5");
  await heading("A04");
  fireEvent.click(screen.getByRole("tab", { name: "Row" }));
  expect(await screen.findByRole("heading", { name: "Row A" })).toBeTruthy();
  const racks = screen.getAllByRole("button", { name: /U free$/ });
  expect(racks.map((r) => r.getAttribute("aria-label"))).toEqual(["A04, 38 U free", "A12, 40 U free"]);
  expect(racks.map((r) => r.getAttribute("aria-current"))).toEqual(["true", null]);
  expect(racks[0]!.textContent).toContain("38U");
  expect(within(screen.getAllByRole("list", { name: "Legend" }).at(-1)!).getByText("Reserved")).toBeTruthy();

  fireEvent.pointerMove(racks[1]!.querySelector('[data-item="21"]')!);
  const card = () => [...screen.getByRole("tooltip").querySelectorAll("th, td")].map((c) => c.textContent);
  const rackLines = ["Rack", "A12", "U used", "2 / 42", "Largest free", "30 U"];
  expect(card()).toEqual(["SRV-12", "Position", "U3–4", "Status", "Planned", ...rackLines]);
  fireEvent.pointerMove(racks[1]!);
  expect(card()).toEqual(["A12", "Position", "—", "Status", "Installed", ...rackLines]);

  // vertical power strips hang at the back
  expect(racks[0]!.querySelector('[data-item="13"]')).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(racks[0]!.querySelector('[data-item="13"]')).toBeTruthy();

  fireEvent.click(racks[0]!);
  expect((await screen.findByRole("tab", { name: "Overview" })).getAttribute("aria-selected")).toBe("true");
});

test("a reservation is kept until the end of its last day", async () => {
  renderAt("/assets/5");
  await heading("A04");
  fireEvent.click(await screen.findByRole("button", { name: "Reserve U" }));
  fireEvent.change(screen.getByLabelText("From U"), { target: { value: "30" } });
  fireEvent.change(screen.getByLabelText("Reserved until"), { target: { value: "2099-01-31" } });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() => expect(calls.some((c) => c.url === "/api/racks/5/reservations")).toBe(true));
  const body = calls.find((c) => c.url === "/api/racks/5/reservations")!.body as { uFrom: number; uTo: number; expiresAt: string };
  expect([body.uFrom, body.uTo]).toEqual([30, 30]);
  const last = new Date(body.expiresAt);
  expect([last.getFullYear(), last.getMonth(), last.getDate(), last.getHours(), last.getMinutes()]).toEqual([2099, 0, 31, 23, 59]);
});

test("new item from an open rack: the rack is chosen, and its picture shows whatever goes in a rack", async () => {
  renderAt("/assets/5");
  await heading("A04");
  const add = screen.getByRole("link", { name: "Add item" });
  await waitFor(() => expect(add.getAttribute("href")).toBe("/assets/new?cabinetId=5"));
  fireEvent.click(add);

  const itemClass = await screen.findByLabelText("Class");
  const picture = (face: string) => screen.findByRole("group", { name: `A04 ${face} elevation` });
  await picture("front");
  fireEvent.change(itemClass, { target: { value: "sensor" } });
  fireEvent.change(await screen.findByLabelText("Sensor position"), { target: { value: "rear_top" } });
  expect(within(await picture("back")).getByRole("img", { name: "New item, rear top" })).toBeTruthy();
  fireEvent.change(itemClass, { target: { value: "rack_pdu" } });
  fireEvent.change(await screen.findByLabelText("Zero-U side"), { target: { value: "right" } });
  const front = within(await picture("front"));
  expect(front.getByRole("link", { name: "New item, zero-U right" })).toBeTruthy();
  expect(front.getByRole("link", { name: "PDU-A, zero-U left" })).toBeTruthy();
  expect(document.querySelector('[data-slot="strip-label"]')).toBeNull(); // alone on its side: the name is on the strip
  fireEvent.change(screen.getByLabelText("Zero-U side"), { target: { value: "left" } });
  expect(document.querySelector('[data-slot="strip-label"]')!.textContent).toBe("New item");

  // the form has the page to itself, and the place of the rack is filled in
  expect(screen.queryByLabelText("Search assets")).toBeNull();
  const value = (label: string) => (screen.getByLabelText(label) as HTMLSelectElement).value;
  expect([value("Facility"), value("Building"), value("Room"), value("Rack")]).toEqual(["1", "", "4", "5"]);

  // the × of a box empties it and what is below it
  fireEvent.click(screen.getByRole("button", { name: "Clear room" }));
  expect([value("Facility"), value("Room"), value("Rack")]).toEqual(["1", "", ""]);
  fireEvent.change(screen.getByLabelText("Room"), { target: { value: "4" } });
  await screen.findByRole("option", { name: "A04" });
  fireEvent.change(screen.getByLabelText("Rack"), { target: { value: "5" } });

  // no rack: its place is held; floor equipment has none
  fireEvent.change(screen.getByLabelText("Rack"), { target: { value: "" } });
  expect(await screen.findByText("No rack chosen")).toBeTruthy();
  fireEvent.change(itemClass, { target: { value: "ups" } });
  expect(screen.queryByText("No rack chosen")).toBeNull();
});

test("monitoring tab: an asset is connected on its own page and reads at once; a rack lists what is in it", async () => {
  renderAt("/assets/30");
  expect(await heading("UPS-1")).toBeTruthy();
  fireEvent.click(screen.getByRole("tab", { name: "Monitoring" }));
  expect(await screen.findByText("Not connected")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Connect" }));
  await waitFor(() => expect((screen.getByLabelText("Device") as HTMLInputElement).value).toBe("UPS-1")); // no list of assets: this is its page
  fireEvent.change(screen.getByLabelText("IP address"), { target: { value: "10.0.0.21" } });
  fireEvent.change(await screen.findByLabelText("Device number"), { target: { value: "3" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Connect" }));
  const readings = within(await screen.findByRole("table", { name: "Readings" }));
  expect(await readings.findByText("25.10 °C")).toBeTruthy();
  expect(calls[0]).toMatchObject({ method: "POST", body: { itemId: 30, host: "10.0.0.21", protocol: "snmp" } });
  expect(calls[0]!.url).toContain("index=3");
  expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
  cleanup();

  renderAt("/assets/5");
  expect(await heading("A04")).toBeTruthy();
  fireEvent.click(screen.getByRole("tab", { name: "Monitoring" }));
  const inside = within(await screen.findByRole("table", { name: "Devices in the rack" }));
  expect((await inside.findByRole("link", { name: "A04-PDU-A" })).closest("tr")!.textContent).toContain("3.31 kW");
  expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
});
