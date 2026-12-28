import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";
import { setSession } from "@/shared/api/session";
import { testSession } from "@/test-setup";

import { byRow, fillGroups, inletGroups, lowLevel, modeLevel, nextNocPage, sumKnown } from "./api";
import type { Overview, RackRow } from "./api";
import { DashColumns, DashLines } from "./components/widgets";
import { rangeHours } from "./pages/DashboardPage";

// ECharts needs a canvas; jsdom has none. Charts render as their labelled placeholder.
vi.mock("@/shared/charts/EChart", () => ({
  EChart: ({ label }: { label: string }) => <div role="img" aria-label={label} />,
  AXIS: {},
  CHART_COLORS: ["#2b78b0", "#e08a1e", "#2a9d8f", "#8e5ea2"],
}));

test("helpers: sums of known values, low-is-bad levels, mode texts, NOC order, trend range", () => {
  expect(sumKnown([1.5, null, 2.25, undefined])).toBe(3.75);
  expect(sumKnown([null, undefined])).toBeNull();
  expect([lowLevel(98), lowLevel(50), lowLevel(20), lowLevel(null)]).toEqual(["ok", "warn", "crit", "off"]);
  expect(["Online", "On", "Auto", "Stopped", "On battery", "Bypass", "Running", "Fault", ""].map(modeLevel)).toEqual(
    ["ok", "ok", "ok", "ok", "warn", "warn", "warn", "crit", "off"],
  );
  expect(nextNocPage("overview")).toBe("power");
  expect(nextNocPage("space")).toBe("overview");
  expect(nextNocPage("overview", -1)).toBe("space");
  expect([rangeHours("6h"), rangeHours("7d"), rangeHours(null), rangeHours("2y")]).toEqual([6, 168, 24, 24]);
});

const rack = (name: string, extra: Partial<RackRow> = {}): RackRow => ({
  cabinetId: 101, name, roomId: 5, room: "Data Hall 1", rowName: "A", totalU: 42, usedU: 19, reservedU: 3, freeU: 23, largestFreeBlockU: 8,
  usedPct: 45.2, budgetKw: 7.1, measuredKw: 6.6, limitKw: 6, budgetPct: 118, measuredPct: 110, maxInletC: 28.1, weightKg: 241, maxWeightKg: 1000,
  itemCount: 21, ...extra,
});

test("racks in groups: by space used, by inlet around the limits, by row", () => {
  const racks = [rack("K20", { usedU: 0, usedPct: 0 }), rack("A01", { usedPct: 25 }), rack("A02", { usedPct: 25.1 }), rack("A03", { usedPct: 90 })];
  expect(fillGroups(racks).map((g) => [g.label, g.count])).toEqual([["Empty", 1], ["1–25 %", 1], ["26–50 %", 1], ["51–75 %", 0], ["76–100 %", 1]]);

  const inlets = [20.9, 21, 24.9, 25, 26.9, 27, null].map((maxInletC) => rack("X", { maxInletC }));
  expect(inletGroups(inlets, { warn: 25, crit: 27 }).map((g) => [g.from, g.to, g.count, g.level])).toEqual(
    [[null, 21, 1, "ok"], [21, 23, 1, "ok"], [23, 25, 1, "ok"], [25, 27, 2, "warn"], [27, null, 1, "crit"]],
  );

  // the same row name in two rooms is two rows; a rack without a row is in none
  const rows = byRow([rack("B1", { rowName: "B" }), rack("A10", { rowName: "A10" }), rack("A2", { rowName: "A2" }), rack("B9", { rowName: "B", roomId: 6, room: "Hall 2" }), rack("Z", { rowName: null })]);
  expect(rows.map((r) => [r.room, r.name, r.racks.length])).toEqual([["Data Hall 1", "A2", 1], ["Data Hall 1", "A10", 1], ["Data Hall 1", "B", 1], ["Hall 2", "B", 1]]);
});

test("a list shows what fits: a ranking its first lines, a full list says how many are left", () => {
  const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(162);
  const lines = Array.from({ length: 14 }, (_, i) => ({ key: i, to: `/assets/${i}`, cells: [`R${i}`, "x"] }));
  const list = (ui: React.ReactElement) => {
    render(<MemoryRouter>{ui}</MemoryRouter>);
    const items = screen.getAllByRole("listitem").map((l) => l.textContent);
    cleanup();
    return items;
  };
  expect(list(<DashLines label="L" lines={lines} empty="None" top />)).toEqual(["R0x", "R1x", "R2x", "R3x", "R4x", "R5x"]);
  expect(list(<DashLines label="L" lines={lines.slice(0, 10)} empty="None" more="/power" />)).toHaveLength(10);
  expect(list(<DashLines label="L" lines={lines} empty="None" more="/power" />).slice(-2)).toEqual(["R8x", "5 more"]);
  expect(list(<DashLines label="L" lines={lines.slice(0, 12)} empty="None" pairs />)).toHaveLength(12);
  height.mockRestore();
});

test("too many columns: the highest stay, in their own order, and the box says so", () => {
  const columns = Array.from({ length: 16 }, (_, i) => ({ key: i, label: `C${i}`, to: "/power", bars: [{ value: i === 0 ? 99 : i }] }));
  render(<MemoryRouter><DashColumns label="Rows" columns={columns} empty="None" /></MemoryRouter>);
  expect(screen.getAllByRole("listitem").map((l) => l.textContent)).toEqual(["C0", ...Array.from({ length: 13 }, (_, i) => `C${i + 3}`)]);
  expect(screen.getByText("Highest 14 of 16")).toBeTruthy();
});

// ---------------------------------------------------------------- screens
const live = (value: number | null, unit: string | null, text: string | null = null, pointId = 1) => ({ pointId, value, text, unit, ts: "2026-12-22T01:00:00Z", quality: "good" });

const OVERVIEW: Overview = {
  ups: [
    { itemId: 2, name: "UPS-1", room: "UPS Room", commStatus: "online", mode: live(1, null, "Online"), loadPct: live(23, "%", null, 21), batteryPct: live(98, "%"),
      runtimeMin: live(53, "min"), outputKw: live(41.1, "kW"), alarm: live(0, null, "Normal"), ratingKw: 200 },
  ],
  generators: [
    { itemId: 4, name: "GEN-1", room: "Generator Yard", commStatus: "online", status: live(0, null, "Stopped"), mode: live(2, null, "Auto"), fuelPct: live(82, "%"),
      outputKw: live(0, "kW"), batteryV: live(26.8, "V"), runHours: live(413, "h"), alarm: live(0, null, "Normal"), ratingKw: 400 },
  ],
  cooling: [{ itemId: 7, name: "CRAC-1", room: "Data Hall 1", commStatus: "online", status: live(1, null, "On"), supplyC: live(17.8, "°C"), returnC: live(27.6, "°C"), alarm: live(0, null, "Normal") }],
  racks: 23, items: 279, totalU: 966, usedU: 250, usedPct: 25.9, budgetKw: 49.85, measuredKw: 72.4, capacityKw: 142,
  devices: { total: 72, online: 71, offline: 1, unknown: 0, disabled: 0 },
  alarms: { active: 2, critical: 1, warning: 1, unacknowledged: 2, anyEver: true },
  rooms: [{ locationId: 5, name: "Data Hall 1", spaceType: "white", avgTempC: 23.5, maxTempC: 28.1, avgHumidityPct: 47.3, maxHumidityPct: 48.7, sensorCount: 24 }],
  hottestRacks: [rack("A04"), rack("B07", { cabinetId: 117, maxInletC: 27.8 })],
  generatedAt: "2026-12-22T01:00:00Z",
};

const ALARMS = [
  { id: 1, severity: "warning", kind: "threshold", message: "A04-TH Temperature: 27.7 °C", itemName: "A04-TH", itemId: 31, raisedAt: "2026-12-22T01:00:00Z", acknowledged: false },
  { id: 2, severity: "critical", kind: "threshold", message: "UPS-1 Mode: On battery", itemName: "UPS-1", itemId: 2, raisedAt: "2026-12-22T00:50:00Z", acknowledged: false },
];
const ROOM = { locationId: 5, name: "Data Hall 1", racks: 2, totalU: 84, usedU: 38, reservedU: 3, freeU: 43, usedPct: 45.2, budgetKw: 14, limitKw: 12 };
const SPACE = { totalU: 84, usedU: 38, reservedU: 3, freeU: 43, usedPct: 45.2, rooms: [ROOM], racks: OVERVIEW.hottestRacks };
const INVENTORY = {
  items: 279, byClass: [{ key: "server", count: 200, id: null }, { key: "rack_pdu", count: 79, id: null }], byStatus: [{ key: "installed", count: 274, id: null }, { key: "planned", count: 5, id: null }],
  byRoom: [{ key: "Data Hall 1", count: 273, id: 5 }], byMake: [{ key: "Dell", count: 200, id: 12 }], byModel: [{ key: "PowerEdge R650", count: 200, id: 33 }],
  classStatus: [], devicesByProtocol: [{ key: "modbus", count: 17, id: null }], devices: OVERVIEW.devices,
};

let urls: string[] = [];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  urls = [];
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const full = String(input).replace(/^https?:\/\/[^/]+/, "");
      const [url = ""] = full.split("?");
      urls.push(full);
      if (url === "/api/dashboard/overview") return json(OVERVIEW);
      if (url === "/api/dashboard/alarms") return json({ counts: OVERVIEW.alarms, byRoom: [], recent: ALARMS });
      if (url === "/api/dashboard/space") return json(SPACE);
      if (url === "/api/dashboard/inventory") return json(INVENTORY);
      if (url === "/api/dashboard/power-trend") return json({ from: "", to: "", bucket: "10m", values: [{ ts: "2026-12-22T01:00:00Z", kw: 72.4 }] });
      if (url === "/api/dashboard/power") return json({ ups: OVERVIEW.ups, generators: OVERVIEW.generators, floorPdus: [{ itemId: 9, name: "FPDU-1", room: "Data Hall 1", commStatus: "online", kw: live(53.9, "kW"), currentA: null, voltageV: null, kwh: null, ratingKw: 100 }], budgetKw: 49.85, measuredKw: 72.4, limitKw: 142, racks: OVERVIEW.hottestRacks, powerWarnings: 1 });
      if (url === "/api/dashboard/environment") return json({ rooms: OVERVIEW.rooms, racks: OVERVIEW.hottestRacks, cooling: OVERVIEW.cooling, from: "", to: "", bucket: "10m", trends: [], temperaturePoints: [71, 72], humidityPoints: [] });
      if (url === "/api/telemetry/trend") return json({ from: "", to: "", bucket: "10m", series: [] });
      if (url === "/api/locations/tree") return json([{ id: 5, name: "Data Hall 1", level: "room", itemCount: 273, children: [] }]);
      if (url === "/api/settings/display") return json({});
      if (url === "/api/health") return json({ status: "Healthy", checks: [] });
      return json({ title: "Not Found", status: 404 }, 404);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderAt = (path: string) => {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  return router;
};

const box = (name: string) => within(screen.getByRole("region", { name }));
const hrefs = (name: string) => box(name).getAllByRole("link").map((a) => a.getAttribute("href"));
const tile = (label: string) => screen.getByText(label, { selector: ".stat-label" }).closest("a")!;

test("Overview: six figures and six boxes, each leading to where it comes from", async () => {
  const router = renderAt("/dashboard");
  expect(await screen.findByRole("region", { name: "UPS and generators" })).toBeTruthy();
  expect(router.state.location.pathname).toBe("/dashboard/overview");
  expect(within(screen.getByRole("navigation", { name: "Dashboard sections" })).getAllByRole("link").map((a) => a.textContent)).toEqual(["Overview", "Power", "Environment", "Space", "Inventory"]);
  expect(document.querySelectorAll(".dash-box")).toHaveLength(6);
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByRole("group", { name: "Trend range" })).toBeNull();

  expect(tile("Active alarms").textContent).toBe("Active alarms21 critical");
  expect(tile("Active alarms").getAttribute("href")).toBe("/events/active");
  expect(tile("Hottest rack").textContent).toBe("Hottest rack28.1°CA04");
  expect(tile("IT load").textContent).toBe("IT load72kW51 % of 142 kW");
  expect(tile("Devices online").textContent).toBe("Devices online71 / 721 offline");
  expect(tile("Cooling units on").textContent).toBe("Cooling units on1 / 1All on");

  // the title opens the page, a line opens its asset there
  expect(hrefs("UPS and generators")).toEqual(["/power", "/power?item=2", "/power?item=4"]);
  expect(box("UPS and generators").getAllByRole("listitem").map((l) => l.textContent)).toEqual(["UPS-1Load 23 %Online", "GEN-1Fuel 82 %Stopped"]);
  expect(hrefs("Hottest racks")).toEqual(["/dashboard/environment", "/monitoring?rack=101", "/monitoring?rack=117"]);
  // critical first, the name once
  await waitFor(() => expect(box("Alarms").getAllByRole("listitem").map((l) => l.textContent)).toEqual(["CriticalUPS-1Mode: On battery", "WarningA04-THTemperature: 27.7 °C"]));
  expect(hrefs("Alarms")).toEqual(["/events/active", "/assets/2", "/assets/31"]);
  await waitFor(() => expect(box("Racks by space used").getAllByRole("listitem").map((l) => l.textContent)).toEqual(["0Empty", "01–25 %", "226–50 %", "051–75 %", "076–100 %"]));
  expect(await screen.findByRole("img", { name: "IT load, last 24 h" })).toBeTruthy();
});

test("a UPS on battery comes first, a running generator is no fault", async () => {
  const ups = OVERVIEW.ups[0]!;
  const gen = OVERVIEW.generators[0]!;
  const usual = globalThis.fetch;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input).includes("/api/dashboard/overview")
      ? json({ ...OVERVIEW, ups: [ups, { ...ups, itemId: 3, name: "UPS-2", mode: live(2, null, "On battery") }], generators: [{ ...gen, status: live(1, null, "Running") }] })
      : usual(input, init)));
  renderAt("/dashboard/overview");
  await screen.findByRole("region", { name: "UPS and generators" });
  const lines = box("UPS and generators").getAllByRole("listitem");
  expect(lines.map((l) => l.textContent)).toEqual(["UPS-2Load 23 %On battery", "UPS-1Load 23 %Online", "GEN-1Fuel 82 %Running"]);
  expect(lines.map((l) => l.querySelector(".label")!.className)).toEqual(["label label-warn", "label label-ok", "label label-ok"]);
});

test("the dashboard asks for the chosen location; the range changes the charts and carries from Power to Environment", async () => {
  sessionStorage.clear();
  localStorage.setItem("dcim.location", "5");
  renderAt("/dashboard/power");
  expect(await screen.findByRole("region", { name: "Power by row (kW)" })).toBeTruthy();
  await waitFor(() => expect(urls).toContain("/api/dashboard/power?locationId=5"));
  expect(urls).toContain("/api/dashboard/power-trend?locationId=5&hours=24");
  expect(hrefs("Floor PDUs (kW)")).toEqual(["/power", "/power?item=9"]);
  expect(hrefs("Highest load racks")).toEqual(["/power", "/power?rack=101", "/power?rack=117"]);
  expect(hrefs("Power by row (kW)")).toEqual(["/visualization?colour=power", "/visualization?room=5&colour=power"]);
  expect(hrefs("UPS load (%)")[0]).toBe("/reports/trends?points=21&range=24h");
  expect(tile("Racks over warning").textContent).toBe("Racks over warning2of 2 racks");

  fireEvent.click(screen.getByRole("button", { name: "6 h" }));
  expect(screen.getByRole("button", { name: "6 h" }).getAttribute("aria-pressed")).toBe("true");
  await waitFor(() => expect(urls).toContain("/api/dashboard/power-trend?locationId=5&hours=6"));

  fireEvent.click(screen.getByRole("link", { name: "Environment" }));
  await screen.findByRole("region", { name: "Racks by temperature (°C)" });
  expect(urls).toContain("/api/dashboard/environment?locationId=5&hours=6");
  expect(hrefs("Room temperature (°C)")[0]).toBe("/reports/trends?points=71,72&range=6h");
  expect(box("Racks by temperature (°C)").getAllByRole("listitem").map((l) => l.textContent)).toEqual(["0Under 21", "021–23", "023–25", "025–27", "2Over 27"]);
  expect(hrefs("Cooling units, supply and return (°C)")).toEqual(["/monitoring", "/monitoring?item=7"]);
  expect(box("Cooling units, supply and return (°C)").getByRole("listitem").textContent).toBe("CRAC-117.8 › 27.6");
});

test("Space and Inventory open the assets behind a figure; a room also becomes the chosen location", async () => {
  const router = renderAt("/dashboard/space");
  await screen.findByRole("region", { name: "Space by room" });
  expect(hrefs("Fullest racks")).toEqual(["/assets?class=cabinet", "/assets/101", "/assets/117"]);
  expect(tile("Largest free block").getAttribute("href")).toBe("/assets/101");

  fireEvent.click(screen.getByRole("link", { name: "Inventory" }));
  await screen.findByRole("region", { name: "By class" });
  expect(hrefs("By class")).toEqual(["/assets", "/assets?class=server", "/assets?class=rack_pdu"]);
  expect(box("By status").getAllByRole("listitem")).toHaveLength(5);
  expect(hrefs("By make")).toEqual(["/settings/models", "/settings/models?make=12"]);
  expect(hrefs("By model")).toEqual(["/settings/models", "/settings/models/33"]);
  expect(box("Connected devices").getByText("Modbus TCP")).toBeTruthy();

  fireEvent.click(box("By room").getByRole("link", { name: /Data Hall 1/ }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/assets"));
  expect(localStorage.getItem("dcim.location")).toBe("5");
});

test("without access to Settings, makes and models are figures only", async () => {
  setSession(testSession("editor"));
  renderAt("/dashboard/inventory");
  await screen.findByRole("region", { name: "By make" });
  expect(hrefs("By make")).toEqual(["/assets"]);
  expect(hrefs("By model")).toEqual(["/assets"]);
});

test("the old Alarms tab leads to the active alarms", async () => {
  const router = renderAt("/dashboard/alarms");
  await waitFor(() => expect(router.state.location.pathname).toBe("/events/active"));
});

test("NOC mode runs without the app frame; keys step and pause the rotation", async () => {
  const router = renderAt("/dashboard/noc?page=overview");
  expect(await screen.findByRole("region", { name: "UPS and generators" })).toBeTruthy();
  expect(document.querySelector(".topbar")).toBeNull();
  expect(within(screen.getByRole("navigation", { name: "NOC pages" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Overview", "Power", "Environment", "Space"]);
  expect(screen.getByLabelText("Next page in").textContent).toBe("30 s");

  fireEvent.keyDown(window, { key: "ArrowRight" });
  await waitFor(() => expect(router.state.location.search).toBe("?page=power"));
  expect(await screen.findByRole("region", { name: "Floor PDUs (kW)" })).toBeTruthy();

  fireEvent.keyDown(window, { key: " " });
  expect(screen.getByLabelText("Next page in").textContent).toBe("Paused");
  expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy();

  fireEvent.keyDown(window, { key: "Escape" });
  await waitFor(() => expect(router.state.location.pathname).toBe("/dashboard/power"));
});
