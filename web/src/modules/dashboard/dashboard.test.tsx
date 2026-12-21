import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";

import { lowLevel, modeLevel, nextNocPage, rackPopupObject, sumKnown } from "./api";
import type { Overview, RackRow } from "./api";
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
  expect(nextNocPage("alarms")).toBe("overview");
  expect(nextNocPage("overview", -1)).toBe("alarms");
  expect([rangeHours("6h"), rangeHours("7d"), rangeHours(null), rangeHours("2y")]).toEqual([6, 168, 24, 24]);
});

const rack = (name: string, extra: Partial<RackRow> = {}): RackRow => ({
  cabinetId: 101, name, roomId: 5, room: "Data Hall 1", rowName: "A", totalU: 42, usedU: 19, reservedU: 3, freeU: 23, largestFreeBlockU: 8,
  usedPct: 45.2, budgetKw: 7.1, measuredKw: 6.6, limitKw: 6, budgetPct: 118, measuredPct: 110, maxInletC: 28.1, weightKg: 241, maxWeightKg: 1000,
  itemCount: 21, ...extra,
});

test("a dashboard rack row becomes the rack pop-up's scene object", () => {
  const o = rackPopupObject(rack("A04"));
  expect(o).toMatchObject({ id: 101, name: "A04", itemClass: "cabinet" });
  expect(o.rack).toMatchObject({ totalU: 42, usedU: 19, budgetedKw: 7.1, measuredKw: 6.6, powerLimitKw: 6, maxInletTempC: 28.1, rowName: "A" });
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
  alarms: { active: 0, critical: 0, warning: 0, unacknowledged: 0, anyEver: false },
  rooms: [{ locationId: 5, name: "Data Hall 1", spaceType: "white", avgTempC: 23.5, maxTempC: 28.1, avgHumidityPct: 47.3, maxHumidityPct: 48.7, sensorCount: 24 }],
  hottestRacks: [rack("A04"), rack("B07", { cabinetId: 117, maxInletC: 27.8 })],
  generatedAt: "2026-12-22T01:00:00Z",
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
      if (url === "/api/dashboard/power") return json({ ups: OVERVIEW.ups, generators: OVERVIEW.generators, floorPdus: [], budgetKw: 49.85, measuredKw: 72.4, limitKw: 142, racks: OVERVIEW.hottestRacks, powerWarnings: 1 });
      if (url === "/api/dashboard/environment") return json({ rooms: OVERVIEW.rooms, racks: OVERVIEW.hottestRacks, cooling: OVERVIEW.cooling, from: "", to: "", bucket: "10m", trends: [] });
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

test("the landing page is Dashboard › Overview: UPS and generator first, then totals and rooms", async () => {
  const router = renderAt("/");
  expect(await screen.findByRole("link", { name: "UPS-1" })).toBeTruthy();
  expect(router.state.location.pathname).toBe("/dashboard/overview");
  expect(screen.getByRole("link", { name: "GEN-1" })).toBeTruthy();
  expect(screen.getByText("Online")).toBeTruthy();
  expect(screen.getByText("Stopped")).toBeTruthy();
  expect(screen.getByRole("img", { name: "Load 23 %" })).toBeTruthy();
  expect(screen.getByRole("img", { name: "Fuel 82 %" })).toBeTruthy();
  expect(screen.getByText("41.1 kW")).toBeTruthy();

  const devices = screen.getByRole("group", { name: "Devices online" });
  expect(within(devices).getByText("71 / 72")).toBeTruthy();
  expect(within(devices).getByText("1 offline")).toBeTruthy();
  expect(within(screen.getByRole("group", { name: "Active alarms" })).getByText("No alarms yet")).toBeTruthy();
  expect(within(screen.getByRole("group", { name: "Space used" })).getByText("250 / 966 U")).toBeTruthy();
  expect(within(screen.getByRole("table", { name: "Rooms" })).getByText("Data Hall 1")).toBeTruthy();
  expect(within(screen.getByRole("table", { name: "Cooling units" })).getByText("9.8")).toBeTruthy(); // ΔT
  expect(screen.getByRole("img", { name: /Hottest racks by inlet temperature/ })).toBeTruthy();
});

test("the dashboard asks for the top-bar location; the trend range carries from Power to Environment", async () => {
  sessionStorage.clear();
  localStorage.setItem("dcim.location", "5");
  renderAt("/dashboard/power");
  expect(await screen.findByText("Power chain warnings")).toBeTruthy();
  await waitFor(() => expect(urls).toContain("/api/dashboard/power?locationId=5"));
  expect(screen.getByRole("button", { name: "24 h" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "6 h" }));
  expect(screen.getByRole("button", { name: "6 h" }).getAttribute("aria-pressed")).toBe("true");

  fireEvent.click(screen.getByRole("link", { name: "Environment" }));
  await screen.findByText("Racks over warning");
  await waitFor(() => expect(urls).toContain("/api/dashboard/environment?locationId=5&hours=6"));
});

test("NOC mode runs without the app frame; keys step and pause the rotation", async () => {
  const router = renderAt("/dashboard/noc?page=overview");
  expect(await screen.findByRole("link", { name: "UPS-1" })).toBeTruthy();
  expect(document.querySelector(".topbar")).toBeNull();
  expect(screen.getByLabelText("Next page in").textContent).toBe("30 s");

  fireEvent.keyDown(window, { key: "ArrowRight" });
  await waitFor(() => expect(router.state.location.search).toBe("?page=power"));
  expect(await screen.findByText("Power chain warnings")).toBeTruthy();

  fireEvent.keyDown(window, { key: " " });
  expect(screen.getByLabelText("Next page in").textContent).toBe("Paused");
  expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy();

  fireEvent.keyDown(window, { key: "Escape" });
  await waitFor(() => expect(router.state.location.pathname).toBe("/dashboard/power"));
});
