import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";

import "../components/EquipmentPopup"; // loaded on demand in the page: read here so the first pop-up does not wait for it
import type { SceneArea } from "../api";
import { gridLabels } from "../geometry";

// jsdom has no canvas
vi.mock("@/shared/charts/EChart", () => ({ AXIS: { axisLabel: {} }, CHART_COLORS: [], EChart: ({ label }: { label: string }) => <div role="img" aria-label={label} /> }));

const TREE = [{ id: 4, code: "DH1", name: "Data Hall 1", level: "room", spaceType: "white", canContainAssets: true, status: "active", itemCount: 3, children: [] }];
const GRID = { cols: 10, rows: 8, tileSizeM: 0.6, lengthM: 6, widthM: 4.8, originCorner: "top_left", ...gridLabels(10, 8, "top_left") };
const A01 = {
  id: 13, name: "A01", itemClass: "cabinet", status: "installed", makeName: "APC", modelName: "NetShelter", customer: null,
  gridCol: 2, gridRow: 1, rotationDeg: 0, footprintCols: 1, footprintRows: 2, widthMm: 600, depthMm: 1200, heightMm: 1991, tiles: "C2–C3",
  commStatus: "none", alarm: { state: "none", count: 0 },
  rack: { totalU: 42, usedU: 10, usedPct: 23.8, budgetedKw: 1.5, measuredKw: 4.2, powerLimitKw: 6, budgetPct: 25, measuredPct: 70, maxInletTempC: 23.9, rowName: "A", itemCount: 11, sensorCount: 1 },
};
const C01 = { id: 276, name: "C01", itemClass: "cabinet", status: "planned", makeName: "APC", modelName: "NetShelter", modelId: 1, rowName: "C", customer: null, footprint: { cols: 1, rows: 2, widthMm: 600, depthMm: 1200 } };

const DOWN = {
  itemId: 2, name: "UPS-1", itemClass: "ups", budgetW: 9000, budgetLostW: 700,
  items: [11, 12].map((itemId) => ({ itemId, name: `SRV-${itemId}`, itemClass: "server", status: "installed", cabinetId: 17, cabinetName: "B05", depth: 3, feed: "A", losesPower: itemId === 11, budgetW: 350, measuredKw: null } as Record<string, unknown>)).concat([{ itemId: 4, name: "FPDU-1", itemClass: "floor_pdu", status: "installed", cabinetId: null, cabinetName: null, depth: 1, feed: "A", losesPower: false, budgetW: null, measuredKw: 42 }]),
  racks: [{ cabinetId: 13, name: "A01", locationId: 4, locationName: "Data Hall 1", feeds: ["A"], items: 11, losesPower: false }],
};

let placed: Array<Record<string, unknown>> = [];
const point = (pointId: number, role: string, name: string, value: number, unit: string | null, text: string | null = null) => ({ pointId, role, name, value, unit, text, ts: "2026-12-23T08:00:00Z", quality: "good" });
const UPS1 = {
  ...A01, id: 2, name: "UPS-1", itemClass: "ups", makeName: "Vertiv", modelName: "Liebert EXL S1", gridCol: 7, gridRow: 0, tiles: "H1–H2", commStatus: "online", rack: undefined,
  values: [point(1, "ups_mode", "State", 1, null, "Online"), point(2, "ups_load_pct", "Load", 48, "%"), point(3, "ups_battery_temp", "Battery temperature", 24.7, "°C"), point(8, "ups_output_kw", "Output power", 89.8, "kW"), point(10, "ups_runtime_min", "Battery runtime", 29, "min")],
  rating: { kva: 200, kw: 180, redundancyGroup: "UPS A", fuelTankL: null, fuelUseLPerKwh: null },
};
const CRAC1 = {
  ...A01, id: 7, name: "CRAC-1", itemClass: "crac", gridCol: 8, gridRow: 0, tiles: "I1–I2", commStatus: "online", rack: undefined,
  values: [point(4, "crac_status", "State", 0, null, "Stopped"), point(5, "crac_supply_temp", "Supply air", 18.3, "°C"), point(6, "crac_return_temp", "Return air", 27.2, "°C"), point(9, "crac_fan_pct", "Fan speed", 64, "%"), point(11, "crac_cooling_pct", "Cooling output", 54, "%")],
  rating: { kva: null, kw: 50, redundancyGroup: null, fuelTankL: null, fuelUseLPerKwh: null },
};
const CRAC2 = { ...CRAC1, id: 8, name: "CRAC-2", gridCol: 9, values: [point(12, "crac_status", "State", 1, null, "Running"), point(13, "crac_cooling_pct", "Cooling output", 40, "%")] };
const FPDU3 = {
  ...A01, id: 4, name: "FPDU-3", itemClass: "floor_pdu", gridCol: 7, gridRow: 0, tiles: "H1–H2", commStatus: "online", rack: undefined,
  values: [point(30, "pdu_kw", "Power", 29.2, "kW"), point(31, "pdu_inlet_a", "Input current", 42.2, "A"), point(32, "pdu_voltage", "Voltage", 399.1, "V"), point(33, "pdu_kwh", "Energy", 71015, "kWh")],
  rating: { kva: 150, kw: null, redundancyGroup: "A", fuelTankL: null, fuelUseLPerKwh: null },
};
const GEN1 = {
  ...A01, id: 9, name: "GEN-1", itemClass: "generator", gridCol: 7, gridRow: 0, tiles: "H1–H2", commStatus: "online", rack: undefined,
  values: [point(20, "gen_status", "Status", 0, null, "Stopped"), point(21, "gen_mode", "Mode", 2, null, "Auto"), point(22, "gen_fuel_pct", "Fuel level", 82, "%"), point(23, "gen_output_kw", "Output power", 0, "kW")],
  rating: { kva: 500, kw: 400, redundancyGroup: null, fuelTankL: 1000, fuelUseLPerKwh: null },
};
/** New place of A01 after it was dragged. */
let moved: Record<string, unknown> = {};
let vents: Array<{ col: number; row: number }> = [];
let areas: SceneArea[] = [];
let areaId = 0;
let calls: Array<{ method: string; url: string; body: unknown }> = [];
/** When set, every placement is refused with this message (a rule only the server knows). */
let refusal: string | null = null;

function json(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  placed = [];
  moved = {};
  vents = [];
  areas = [];
  areaId = 0;
  calls = [];
  refusal = null;
  localStorage.clear();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      if (method !== "GET") calls.push({ method, url: url.replace(/^https?:\/\/[^/]+/, ""), body });
      if (url.includes("/api/locations/tree")) return json(TREE);
      if (url.includes("/api/health")) return json({ status: "Healthy", checks: [] });
      if (url.includes("/api/devices")) return json([]);
      if (url.includes("/api/power/downstream/2")) return json(DOWN);
      if (url.includes("/api/power/path/2")) return json({ itemId: 2, name: "UPS-1", itemClass: "ups", nodes: [{ itemId: 9, name: "GEN-1", itemClass: "generator", side: "up", feeds: ["A"] }, { itemId: 4, name: "FPDU-1", itemClass: "floor_pdu", side: "down", feeds: ["A"] }, { itemId: 13, name: "A01", itemClass: "cabinet", side: "down", feeds: ["A"] }], lines: [{ fromId: 9, toId: 2, feed: "A" }, { fromId: 2, toId: 4, feed: "A" }, { fromId: 4, toId: 13, feed: "A" }] });
      if (url.includes("/api/power/path/13")) return json({ itemId: 13, name: "A01", itemClass: "cabinet", nodes: [{ itemId: 9, name: "GEN-1", itemClass: "generator", side: "up", feeds: ["A", "B"] }, { itemId: 2, name: "UPS-1", itemClass: "ups", side: "up", feeds: ["A"] }, { itemId: 3, name: "UPS-2", itemClass: "ups", side: "up", feeds: ["B"] }, { itemId: 4, name: "FPDU-1", itemClass: "floor_pdu", side: "up", feeds: ["A"] }], lines: [] });
      if (url.includes("/api/floorplans/4/find")) return json(url.includes("search=netapp") ? [{ cabinetId: 13, count: 3, models: [{ name: "NetApp FAS8300", count: 3 }] }] : []);
      if (url.includes("/api/racks/13/")) return json({ title: "Not Found", status: 404 }, 404);
      if (url.includes("/api/power/downstream/9")) return json({ ...DOWN, itemId: 9, itemClass: "generator", items: ["UPS-1", "UPS-2"].map((name, i) => ({ ...DOWN.items.at(-1), itemId: 50 + i, name, itemClass: "ups", measuredKw: 90 - 4 * i })) });
      if (url.includes("/api/power/downstream/4")) return json({ ...DOWN, itemId: 4, itemClass: "floor_pdu", items: [] });
      if (url.includes("/api/power/trace/4")) return json({ itemId: 4, name: "FPDU-3", itemClass: "floor_pdu", paths: [{ feed: "A", hops: [{ itemId: 4, name: "FPDU-3" }, { itemId: 3, name: "UPS-3" }], upsId: 3, upsName: "UPS-3", planned: false }] });
      if (url.includes("/api/telemetry/trend")) return json({ bucket: "5m", series: [{ pointId: 5, name: "Supply air", unit: "°C", values: [{ ts: "2026-12-23T08:00:00Z", avg: 18.3, min: 18.1, max: 18.6 }] }] });
      if (url.endsWith("/api/floorplans/4/scene")) return json({ roomId: 4, roomName: "Data Hall 1", spaceType: "white", grid: GRID, background: null, objects: [{ ...A01, ...moved }, ...placed], vents, areas, unplacedCount: placed.length ? 0 : 1, generatedAt: "2026-12-21T00:00:00Z", environment: null });
      if (url.includes("/api/floorplans/4/areas")) {
        const id = Number(url.split("/areas/")[1]) || ++areaId;
        areas = method === "DELETE" ? areas.filter((a) => a.id !== id) : [...areas.filter((a) => a.id !== id), { ...body, id }];
        return method === "DELETE" ? json(null, 204) : json({ ...body, id }, method === "POST" ? 201 : 200);
      }
      if (url.endsWith("/api/floorplans/4/vents")) {
        type T = (typeof vents)[number];
        vents = [...vents.filter((v) => !body.remove.some((r: T) => r.col === v.col && r.row === v.row)), ...body.add];
        return json(vents);
      }
      if (url.endsWith("/api/floorplans/4/unplaced")) return json(placed.length ? [] : [C01]);
      if (url.endsWith("/api/floorplans/4/placements") && method === "POST") {
        if (refusal) return json({ title: "Conflict", status: 409, detail: refusal }, 409);
        if (body.gridCol === 2 && body.gridRow === 1) return json({ title: "Conflict", status: 409, detail: "C2–C3 is taken: it overlaps A01 (C2–C3)." }, 409);
        placed = [{ ...A01, id: 276, name: "C01", status: "planned", gridCol: body.gridCol, gridRow: body.gridRow, rotationDeg: body.rotationDeg, tiles: "F5–F6", rack: undefined }];
        return json({ itemId: 276, name: "C01", itemClass: "cabinet", roomId: 4, gridCol: body.gridCol, gridRow: body.gridRow, rotationDeg: body.rotationDeg, footprintCols: 1, footprintRows: 2, tiles: "F5–F6", created: false });
      }
      if (url.endsWith("/api/floorplans/4/placements/13") && method === "PATCH") {
        moved = { gridCol: body.gridCol, gridRow: body.gridRow, rotationDeg: body.rotationDeg, tiles: "G5–G6" };
        return json({ ...A01, ...moved });
      }
      if (url.endsWith("/api/floorplans/4/placements/13/size") && method === "PUT") {
        if (body.widthMm > 2000) return json({ title: "Conflict", status: 409, detail: "A01 is 9999 × 1200 mm and would leave the room at that position." }, 409);
        moved = { ...moved, size: body, widthMm: body.widthMm ?? 600, footprintCols: (body.widthMm ?? 600) / 600 };
        return json({ ...A01, ...moved });
      }
      if (url.endsWith("/api/floorplans/4/placements/276") && method === "DELETE") {
        placed = [];
        return json(null, 204);
      }
      return json({ title: "Not Found", status: 404 }, 404);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Centre of a tile in the test layout: no measured size, so tiles are 36 px after an 18 px label margin. */
const at = (col: number, row: number) => ({ clientX: 18 + col * 36 + 18, clientY: 18 + row * 36 + 18 });

test("edit layout: place an unplaced cabinet, then undo it", async () => {
  render(<App router={createMemoryRouter(routes, { initialEntries: ["/visualization"] })} />);
  const map = await screen.findByRole("group", { name: "Data Hall 1 floor map" });
  expect(within(map).getByRole("button", { name: "A01, C2–C3" })).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Edit layout" }));
  const bar = screen.getByRole("toolbar", { name: "Edit layout" });
  expect(within(bar).getByText("0 changes")).toBeTruthy();

  // pick C01 from the "not on the plan" list
  const row = (await screen.findByText("C01")).closest("tr")!;
  fireEvent.click(within(row).getByRole("button", { name: "Place" }));
  const place = () => screen.getAllByRole("button", { name: "Place" }).find((b) => b.getAttribute("type") === "submit") as HTMLButtonElement;
  expect(place().disabled).toBe(true);

  // an occupied tile is refused on the outline
  fireEvent.click(map, at(2, 1));
  expect(await screen.findByText("Overlaps A01")).toBeTruthy();
  expect(place().disabled).toBe(true);

  // a free tile
  fireEvent.click(map, at(5, 4));
  expect(await screen.findByText("F5–F6")).toBeTruthy();
  expect(place().disabled).toBe(false);
  fireEvent.click(place());

  await waitFor(() => expect(within(bar).getByText("1 change")).toBeTruthy());
  expect(calls).toEqual([{ method: "POST", url: "/api/floorplans/4/placements", body: { itemId: 276, gridCol: 5, gridRow: 4, rotationDeg: 0 } }]);
  expect(await within(map).findByRole("button", { name: "C01, F5–F6" })).toBeTruthy();

  fireEvent.click(within(bar).getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(within(bar).getByText("0 changes")).toBeTruthy());
  expect(calls[1]).toEqual({ method: "DELETE", url: "/api/floorplans/4/placements/276", body: undefined });
  await waitFor(() => expect(within(map).queryByRole("button", { name: "C01, F5–F6" })).toBeNull());
  expect((within(bar).getByRole("button", { name: "Redo" }) as HTMLButtonElement).disabled).toBe(false);
});

test("the server's refusal is shown in the edit bar", async () => {
  render(<App router={createMemoryRouter(routes, { initialEntries: ["/visualization?edit=1&place=276"] })} />);
  const map = await screen.findByRole("group", { name: "Data Hall 1 floor map" });
  // opened from an asset: C01 is ready to drop
  await screen.findByText("Existing (1)");
  fireEvent.click(map, at(5, 4));
  await screen.findByText("F5–F6");

  // the client check passes here; the server refuses
  refusal = "F5–F6 is taken: it overlaps B02 (F5–F6).";
  fireEvent.click(screen.getAllByRole("button", { name: "Place" }).find((b) => b.getAttribute("type") === "submit")!);
  expect((await screen.findByRole("alert")).textContent).toBe("F5–F6 is taken: it overlaps B02 (F5–F6).");
});

/** Presses on an element, drags over the given tiles and lets go on the last one. */
function drag(from: Element, start: { clientX: number; clientY: number }, ...tiles: Array<{ clientX: number; clientY: number }>) {
  fireEvent.pointerDown(from, { button: 0, ...start });
  for (const t of tiles) fireEvent.pointerMove(window, t);
  return () => fireEvent.pointerUp(window, tiles.at(-1)!);
}

async function openEditor() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1000, 800));
  render(<App router={createMemoryRouter(routes, { initialEntries: ["/visualization?edit=1"] })} />);
  const map = await screen.findByRole("group", { name: "Data Hall 1 floor map" });
  const row = (await screen.findByText("C01")).closest("tr")!;
  return { map, row, bar: screen.getByRole("toolbar", { name: "Edit layout" }) };
}

test("edit layout: an asset on the map is dragged without a Move button and keeps the tile it was grabbed by", async () => {
  const { map, bar } = await openEditor();
  // grabbed by its lower tile (C3), let go on G6: the top-left corner goes to G5
  const letGo = drag(within(map).getByRole("button", { name: "A01, C2–C3" }), at(2, 2), at(4, 3), at(6, 5));
  expect(within(map).getByText(/A01\s+G5–G6/)).toBeTruthy();
  expect(calls).toEqual([]);
  letGo();
  await waitFor(() => expect(within(bar).getByText("1 change")).toBeTruthy());
  expect(calls).toEqual([{ method: "PATCH", url: "/api/floorplans/4/placements/13", body: { gridCol: 6, gridRow: 4, rotationDeg: 0 } }]);
  expect(screen.queryByRole("button", { name: "Move" })).toBeNull();

  // a press without movement stays a click
  const a01 = await within(map).findByRole("button", { name: "A01, G5–G6" });
  await waitFor(() => expect((screen.getByRole("button", { name: "Remove from plan" }) as HTMLButtonElement).disabled).toBe(false));
  drag(a01, at(6, 4), at(6, 4))();
  expect(calls.length).toBe(1);

  // turned with the same four buttons as while placing
  fireEvent.click(within(screen.getByRole("group", { name: "Rotation" })).getByRole("button", { name: "180°" }));
  await waitFor(() => expect(calls.at(-1)!.body).toEqual({ gridCol: 6, gridRow: 4, rotationDeg: 180 }));
});

test("edit layout: an asset is dragged from the list onto the map; a taken tile, a drop outside and Escape change nothing", async () => {
  const { map, row, bar } = await openEditor();
  const outside = { clientX: 5, clientY: 5 };

  let letGo = drag(row, outside, { clientX: 8, clientY: 12 });
  // outside the grid the name follows the pointer
  expect(document.querySelector(".drag-chip")?.textContent).toBe("C01");
  letGo();
  expect(document.querySelector(".drag-chip")).toBeNull();

  drag(row, outside, at(2, 1))();
  expect((await screen.findByRole("alert")).textContent).toBe("C2–C3 is taken: it overlaps A01.");

  letGo = drag(row, outside, at(5, 4));
  fireEvent.keyDown(window, { key: "Escape" });
  letGo();
  expect(within(map).queryByText(/F5–F6/)).toBeNull();
  expect(calls).toEqual([]);

  letGo = drag(row, outside, at(4, 4), at(5, 4));
  expect(within(map).getByText(/C01\s+F5–F6/)).toBeTruthy();
  letGo();
  await waitFor(() => expect(within(bar).getByText("1 change")).toBeTruthy());
  expect(calls).toEqual([{ method: "POST", url: "/api/floorplans/4/placements", body: { itemId: 276, gridCol: 5, gridRow: 4, rotationDeg: 0 } }]);
});

test("edit layout: a size is typed on the selected asset, undone, refused when it does not fit, and kept by Save", async () => {
  moved = { size: { widthMm: null, depthMm: null, heightMm: null }, modelSize: { widthMm: 600, depthMm: 1200, heightMm: 1991 } };
  const { map, bar } = await openEditor();
  fireEvent.click(within(map).getByRole("button", { name: "A01, C2–C3" }));
  const width = () => screen.getByRole("spinbutton", { name: "Width (mm)" }) as HTMLInputElement;
  // empty: the size of the model, in grey
  expect([width().value, width().placeholder]).toEqual(["", "600"]);

  fireEvent.change(width(), { target: { value: "800" } });
  fireEvent.keyDown(width(), { key: "Enter" });
  fireEvent.blur(width()); // leaving the line right after Enter does not save it twice
  await waitFor(() => expect(within(bar).getByText("1 change")).toBeTruthy());
  const url = "/api/floorplans/4/placements/13/size";
  expect(calls).toEqual([{ method: "PUT", url, body: { widthMm: 800, depthMm: null, heightMm: null } }]);
  await waitFor(() => expect(width().value).toBe("800"));

  const undo = within(bar).getByRole("button", { name: "Undo" }) as HTMLButtonElement;
  await waitFor(() => expect(undo.disabled).toBe(false));
  fireEvent.click(undo);
  await waitFor(() => expect(width().value).toBe(""));
  expect(calls.at(-1)).toEqual({ method: "PUT", url, body: { widthMm: null, depthMm: null, heightMm: null } });

  fireEvent.change(width(), { target: { value: "9999" } });
  fireEvent.blur(width());
  expect((await within(bar).findByRole("alert")).textContent).toMatch(/would leave the room/);
  await waitFor(() => expect(width().value).toBe(""));

  // a click on Save straight after typing keeps the size that was typed
  fireEvent.change(width(), { target: { value: "1000" } });
  fireEvent.blur(width());
  fireEvent.click(within(bar).getByRole("button", { name: "Save layout" }));
  expect(await screen.findByText("Layout saved (1 change)")).toBeTruthy();
});

test("edit layout: floor vents are dragged along an aisle, taken away by a click, undone, and Escape ends the tool", async () => {
  const { map, bar } = await openEditor();
  const button = () => screen.getByRole("button", { name: "Floor vent" });
  fireEvent.click(button());
  expect(button().getAttribute("aria-pressed")).toBe("true");

  // A01 stands on C2–C3: that tile is left out
  const letGo = drag(map, at(1, 2), at(2, 2), at(3, 3));
  expect(within(map).getByText("Add 5 vents")).toBeTruthy();
  letGo();
  await waitFor(() => expect(within(bar).getByText("1 change")).toBeTruthy());
  const five = [[1, 2], [3, 2], [1, 3], [2, 3], [3, 3]].map(([col, row]) => ({ col, row }));
  expect(calls).toEqual([{ method: "PATCH", url: "/api/floorplans/4/vents", body: { add: five, remove: [] } }]);
  await waitFor(() => expect(within(map).queryByText("Add 5 vents")).toBeNull());

  // the tool is still on: a click on a vent takes it away
  await waitFor(() => expect((button() as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(map, at(3, 2));
  await waitFor(() => expect(within(bar).getByText("2 changes")).toBeTruthy());
  expect(vents.length).toBe(4);
  await waitFor(() => expect((within(bar).getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(within(bar).getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(within(bar).getByText("1 change")).toBeTruthy());
  expect(vents.length).toBe(5);

  fireEvent.keyDown(window, { key: "Escape" });
  expect(button().getAttribute("aria-pressed")).toBe("false");
});

test("edit layout: an area is dragged out and named, gets a door that slides along its wall, and all of it can be undone", async () => {
  const { map, bar } = await openEditor();
  const button = (name: string) => within(bar).getByRole("button", { name }) as HTMLButtonElement;
  const changes = async (n: number) => {
    await waitFor(() => expect(within(bar).getByText(n === 1 ? "1 change" : `${n} changes`)).toBeTruthy());
    await waitFor(() => expect(button("Undo").disabled).toBe(false));
  };
  const url = "/api/floorplans/4/areas";

  fireEvent.click(screen.getByRole("button", { name: "Area" }));
  const letGo = drag(map, at(4, 1), at(6, 3), at(8, 5));
  expect(within(map).getByText("3.0 × 3.0 m")).toBeTruthy();
  letGo();
  await changes(1);
  const box = { leftM: 2.4, topM: 0.6, lengthM: 3, widthM: 3, boundary: "wall", rotationDeg: 0, doors: [] };
  expect(calls).toEqual([{ method: "POST", url, body: { name: "Area 1", ...box } }]);

  // the new area is chosen and can be named at once
  const name = (await screen.findByLabelText("Name")) as HTMLInputElement;
  const save = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
  expect(save().disabled).toBe(true);
  fireEvent.change(name, { target: { value: "UPS room" } });
  fireEvent.click(save());
  await changes(2);
  expect(calls.at(-1)).toEqual({ method: "PUT", url: `${url}/1`, body: { name: "UPS room", ...box } });

  // away from a wall nothing happens; on the left wall (x = 2.4 m) a door comes in
  fireEvent.click(screen.getByRole("button", { name: "Door" }));
  fireEvent.click(map, at(6, 3));
  expect((await within(bar).findByRole("alert")).textContent).toBe("Click on a wall.");
  fireEvent.click(map, { clientX: 18 + 4 * 36 + 3, clientY: 18 + 3.5 * 36 });
  await changes(3);
  const door = { side: "left", atM: 1.5, widthM: 1, opens: "in" };
  expect(calls.at(-1)!.body).toEqual({ name: "UPS room", ...box, doors: [door] });

  // slid up its wall, then set to open outwards
  drag(await within(map).findByRole("button", { name: "UPS room door 1" }), { clientX: 18 + 4 * 36, clientY: 18 + 3.5 * 36 }, { clientX: 18 + 4 * 36, clientY: 18 + 2.5 * 36 })();
  await changes(4);
  expect(calls.at(-1)!.body).toMatchObject({ doors: [{ ...door, atM: 0.9 }] });
  fireEvent.change(await screen.findByLabelText("Opens"), { target: { value: "out" } });
  fireEvent.click(save());
  await changes(5);
  expect(areas[0]!.doors).toEqual([{ ...door, atM: 0.9, opens: "out" }]);

  // the Delete key takes away the chosen door, then the area; undone, the area comes back with its door under a new number
  fireEvent.keyDown(window, { key: "Delete" });
  await changes(6);
  expect(areas[0]!.doors).toEqual([]);
  fireEvent.keyDown(window, { key: "Delete" });
  await changes(7);
  expect(areas).toEqual([]);
  for (const left of [6, 5, 4]) {
    fireEvent.click(button("Undo"));
    await changes(left);
  }
  expect(areas).toEqual([{ id: 2, name: "UPS room", ...box, doors: [{ ...door, atM: 0.9 }] }]);
  fireEvent.click(button("Cancel"));
  await waitFor(() => expect(areas).toEqual([]));
});

test("edit layout: a chosen area is dragged by its floor", async () => {
  areas = [{ id: 5, name: "Cage", leftM: 0, topM: 1.2, lengthM: 1.2, widthM: 1.2, boundary: "fence", rotationDeg: 0, doors: [] }];
  const { map, bar } = await openEditor();
  const cage = () => within(map).getByRole("button", { name: "Cage area" });
  // not chosen yet: a drag over it moves nothing
  drag(cage(), at(0, 2), at(3, 4))();
  expect(calls).toEqual([]);
  fireEvent.click(cage());
  await waitFor(() => expect(cage().getAttribute("aria-pressed")).toBe("true"));
  drag(cage(), at(0, 2), at(3, 4))();
  await waitFor(() => expect(within(bar).getByText("1 change")).toBeTruthy());
  expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([["PUT", "/api/floorplans/4/areas/5", { name: "Cage", leftM: 1.8, topM: 2.4, lengthM: 1.2, widthM: 1.2, boundary: "fence", rotationDeg: 0, doors: [] }]]);
});

test("edit layout: the map shows a changed door or area before Save, and an area turns with its doors", async () => {
  const door = { side: "left", atM: 0.6, widthM: 1, opens: "in" } as const;
  const cage: SceneArea = { id: 5, name: "Cage", leftM: 1.2, topM: 1.2, lengthM: 2.4, widthM: 1.2, boundary: "wall", rotationDeg: 0, doors: [door] };
  areas = [cage];
  const { map, bar } = await openEditor();
  const part = (name: string) => within(map).getByRole("button", { name });
  const drawn = () => map.innerHTML;

  fireEvent.click(part("Cage door 1"));
  const inward = drawn();
  fireEvent.change(await screen.findByLabelText("Opens"), { target: { value: "out" } });
  await waitFor(() => expect(drawn()).not.toBe(inward));
  // the open leaf belongs to the door, not to the floor under it
  fireEvent.click(part("Cage door 1").querySelector("path")!);
  expect(part("Cage door 1").getAttribute("aria-pressed")).toBe("true");
  // choosing something else without Save puts it back
  fireEvent.click(part("Cage area"));
  fireEvent.click(part("Cage door 1"));
  await waitFor(() => expect(drawn()).toBe(inward));
  expect(calls).toEqual([]);

  fireEvent.click(part("Cage area"));
  const width = part("Cage area").getAttribute("width");
  fireEvent.change(await screen.findByLabelText("Length (m)"), { target: { value: "4.8" } });
  await waitFor(() => expect(Number(part("Cage area").getAttribute("width"))).toBe(Number(width) * 2));
  fireEvent.change(screen.getByLabelText("Length (m)"), { target: { value: "2.4" } });

  fireEvent.click(within(screen.getByRole("group", { name: "Rotation" })).getByRole("button", { name: "90°" }));
  await waitFor(() => expect(within(bar).getByText("1 change")).toBeTruthy());
  const { id: _, ...body } = cage;
  expect(calls.map((c) => c.body)).toEqual([{ ...body, rotationDeg: 90, lengthM: 1.2, widthM: 2.4, doors: [{ ...door, side: "top" }] }]);
});

test("a click on a UPS or a cooling unit opens its pop-up, as for a rack; in Edit layout it does not", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  placed = [UPS1, CRAC1, CRAC2];
  render(<App router={createMemoryRouter(routes, { initialEntries: ["/visualization"] })} />);
  const map = await screen.findByRole("group", { name: "Data Hall 1 floor map" });

  fireEvent.click(within(map).getByRole("button", { name: /^UPS-1/ }));
  const ups = await screen.findByRole("dialog", { name: "UPS UPS-1" }, { timeout: 2000 });
  expect(within(ups).getByText("48 %")).toBeTruthy();
  expect(within(ups).getByText("24.7 °C")).toBeTruthy();
  expect(within(ups).getByText("If the mains fails")).toBeTruthy();
  expect(within(ups).getByText("90 / 180 kW")).toBeTruthy();
  expect(within(ups).getByText("About 29 min")).toBeTruthy();
  expect(within(ups).queryByText("Output power")).toBeNull();
  expect(within(ups).getByText("If the other UPS fails")).toBeTruthy();
  expect(await within(ups).findByText("9 / 180 kW")).toBeTruthy(); // the 4.2 kW rack A01 draws, with the losses (89.8 kW out, 42 kW below)
  expect(within(ups).getByText("200 kVA")).toBeTruthy();
  expect(within(ups).getByText("UPS A")).toBeTruthy();
  // what it feeds: the floor PDU with its load, then only the racks with devices that would go off
  expect((await within(ups).findByText("FPDU-1")).closest("tr")!.textContent).toBe("FPDU-142 kW");
  expect(within(ups).getByRole("columnheader", { name: "Floor PDU" })).toBeTruthy();
  expect(within(within(ups).getByRole("table", { name: "Off if this UPS fails" })).getByRole("link", { name: "B05" }).closest("tr")!.textContent).toBe("B051");
  expect(within(ups).queryByRole("link", { name: "A01" })).toBeNull();
  fireEvent.click(within(ups).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  // nothing stays marked on the map because a pop-up was open
  expect(screen.queryByText("Fed from UPS-1")).toBeNull();
  expect(screen.queryByText("Power path of UPS-1")).toBeNull();

  // Power path closes the pop-up and says what feeds the unit and how many racks it feeds, until it is cleared
  fireEvent.click(within(map).getByRole("button", { name: /^UPS-1/ }));
  fireEvent.click(within(await screen.findByRole("dialog", { name: "UPS UPS-1" })).getByRole("button", { name: "Power path" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const path = within(await screen.findByRole("table", { name: "Power path" }));
  expect(screen.getByRole("heading", { name: "Power path of UPS-1" })).toBeTruthy();
  expect(path.getAllByRole("row").map((r) => r.textContent)).toEqual(["GeneratorGEN-1", "Racks fed1"]);
  // Exit mode at the top left of the map ends it, and goes with it; the box at the left has no button of its own
  expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Exit mode" }));
  expect(screen.queryByText("Power path of UPS-1")).toBeNull();
  expect(screen.queryByRole("button", { name: "Exit mode" })).toBeNull();

  fireEvent.click(within(map).getByRole("button", { name: /^CRAC-1/ }));
  const crac = await screen.findByRole("dialog", { name: "CRAC CRAC-1" });
  expect(within(crac).getByText("Stopped")).toBeTruthy();
  expect(within(crac).getByText("64 %")).toBeTruthy();
  expect(within(crac).getByText("50 kW")).toBeTruthy();
  expect(within(crac).getByText("27 / 50 kW")).toBeTruthy();
  expect(within(crac).getByText("47 / 50 kW")).toBeTruthy(); // the other one takes over
  expect(within(crac).getByText("94 %")).toBeTruthy();
  expect(within(crac).queryByRole("button", { name: "Power path" })).toBeNull(); // a cooling unit is not in the power chain
  expect(await within(crac).findByRole("img", { name: "CRAC-1 supply and return air, last 24 h" })).toBeTruthy();
  expect((await within(crac).findByText("18.6")).closest("tr")!.textContent).toBe("Supply air18.118.318.6");
  fireEvent.click(within(crac).getByRole("button", { name: "Close" }));

  fireEvent.click(screen.getByRole("button", { name: "Edit layout" }));
  fireEvent.click(within(map).getByRole("button", { name: /^UPS-1/ }));
  expect(await screen.findByRole("group", { name: "Rotation" })).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a generator says if it can carry the load, for how long, and what it backs up", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  const open = async () => {
    render(<App router={createMemoryRouter(routes, { initialEntries: ["/visualization"] })} />);
    const map = await screen.findByRole("group", { name: "Data Hall 1 floor map" });
    fireEvent.click(within(map).getByRole("button", { name: /^GEN-1/ }));
    return screen.findByRole("dialog", { name: "Generator GEN-1" }, { timeout: 2000 });
  };
  placed = [GEN1];
  let gen = await open();
  expect(within(gen).getByText("If the mains fails")).toBeTruthy();
  expect(await within(gen).findByText("176 / 400 kW")).toBeTruthy();
  expect(within(gen).getByText("44 %")).toBeTruthy();
  expect(within(gen).getByText("About 17 h")).toBeTruthy();
  expect(within(gen).getByRole("link", { name: "UPS-2" }).closest("tr")!.textContent).toBe("UPS-286 kW");
  // no ATS reading: its place stays, empty; no list of racks
  expect(within(gen).getByText("Power from").parentElement!.textContent).toBe("Power from—");
  expect(within(gen).queryByText("A01")).toBeNull();

  cleanup();
  placed = [{ ...GEN1, values: [...GEN1.values.slice(0, 3), point(23, "gen_output_kw", "Output power", 183, "kW"), point(24, "gen_ats_position", "Power from", 2, null, "Generator")] }];
  gen = await open();
  expect(within(gen).getByText("Running now")).toBeTruthy();
  expect(within(gen).getByText("183 / 400 kW")).toBeTruthy();
});

test("a floor PDU says what it carries now and when the other feed fails", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  placed = [FPDU3];
  render(<App router={createMemoryRouter(routes, { initialEntries: ["/visualization"] })} />);
  const map = await screen.findByRole("group", { name: "Data Hall 1 floor map" });
  fireEvent.click(within(map).getByRole("button", { name: /^FPDU-3/ }));
  const pdu = await screen.findByRole("dialog", { name: "Floor PDU FPDU-3" }, { timeout: 2000 });
  expect(within(pdu).getByText("29 / 150 kVA")).toBeTruthy();
  expect(within(pdu).queryByText("Power")).toBeNull();
  expect(await within(pdu).findByText("4 / 150 kVA")).toBeTruthy(); // all that rack A01 draws
  expect((await within(pdu).findByRole("link", { name: "UPS-3" })).closest("tr")!.textContent).toBe("Fed fromUPS-3");
  expect(within(within(pdu).getByRole("table", { name: "Off if this floor PDU fails" })).getByText("None")).toBeTruthy();
  expect(within(pdu).queryByRole("link", { name: "A01" })).toBeNull();
});

test("a legend line counts its racks and picks them out; the search finds makes and models; a rack's power path lists both feeds", async () => {
  placed = [{ ...A01, id: 14, name: "A02", gridCol: 3, tiles: "D2–D3", rack: { ...A01.rack, measuredKw: 1, maxInletTempC: 26.1, weightKg: 300, maxWeightKg: 1000, weightPct: 30 } }];
  render(<App router={createMemoryRouter(routes, { initialEntries: ["/visualization"] })} />);
  await screen.findByRole("group", { name: "Data Hall 1 floor map" });

  // inlet temperature is the first colour: A01 at 23.9 °C is normal, A02 at 26.1 °C is a warning
  const legend = within(screen.getByRole("group", { name: "Inlet temperature" }));
  // the legend is a box at the top right of the map: its Limits button, then a line for each level
  expect(legend.getAllByRole("button").map((b) => b.textContent)).toEqual(["Limits", "Normal< 25 °C1", "Warning≥ 25 °C1", "Critical≥ 27 °C0", "No data0"]);
  expect(screen.queryByRole("heading", { name: "Legend" })).toBeNull();
  expect((legend.getByRole("button", { name: /Critical/ }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(legend.getByRole("button", { name: /Warning/ }));
  expect(screen.getByRole("heading", { name: "Racks (1 of 2)" })).toBeTruthy();
  expect(screen.getByRole("table", { name: "Racks" }).textContent).toContain("A02");
  expect(legend.getByRole("button", { name: /Warning/ }).getAttribute("aria-pressed")).toBe("true");
  // the line over the map says what it shows; another view starts with all racks again
  const show = within(screen.getByRole("group", { name: "Mode" }));
  expect(show.getAllByRole("button").map((b) => b.textContent)).toEqual(["Default", "Temperature", "Humidity", "Power", "Space", "Weight", "Airflow"]);
  expect(show.getByRole("button", { name: "Temperature" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByRole("button", { name: "Top" })).toBeNull();
  expect(screen.queryByText("Display settings")).toBeNull();

  // Temperature has its heat map beside it, off at first; the slices are drawn in the 3D view only (this test has no WebGL, so the map is 2D)
  const heat = () => within(screen.getByRole("group", { name: "Heat map" }));
  expect(heat().getAllByRole("button").map((b) => b.textContent)).toEqual(["Off", "Floor", "Flat slice", "Upright slice"]);
  expect(heat().getByRole("button", { name: "Off" }).getAttribute("aria-pressed")).toBe("true");
  expect((heat().getByRole("button", { name: "Flat slice" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole("group", { name: "Racks" })).toBeNull();
  fireEvent.click(heat().getByRole("button", { name: "Floor" }));
  expect(heat().getByRole("button", { name: "Floor" }).getAttribute("aria-pressed")).toBe("true");
  // Humidity is a heat map and nothing else, so it has no Off
  fireEvent.click(show.getByRole("button", { name: "Humidity" }));
  expect(heat().getAllByRole("button").map((b) => b.textContent)).toEqual(["Floor", "Flat slice", "Upright slice"]);
  expect(screen.getByRole("group", { name: "Status" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Limits" })).toBeNull();
  // Status has no choices beside it
  fireEvent.click(show.getByRole("button", { name: "Default" }));
  expect(screen.queryByRole("group", { name: "Heat map" })).toBeNull();
  expect(screen.queryByRole("group", { name: "Racks" })).toBeNull();
  // Temperature comes back with the heat map it had
  fireEvent.click(show.getByRole("button", { name: "Temperature" }));
  expect(heat().getByRole("button", { name: "Floor" }).getAttribute("aria-pressed")).toBe("true");

  // the limits of a colour are behind a button on the legend
  fireEvent.click(screen.getByRole("button", { name: "Limits" }));
  const limits = within(await screen.findByRole("dialog", { name: "Limits" }));
  expect((limits.getByLabelText("Warning") as HTMLInputElement).value).toBe("25");
  fireEvent.change(limits.getByLabelText("Warning"), { target: { value: "28" } });
  expect((limits.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true); // not under the critical limit of 27
  fireEvent.change(limits.getByLabelText("Warning"), { target: { value: "23" } });
  fireEvent.click(limits.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(within(screen.getByRole("group", { name: "Inlet temperature" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Limits", "Normal< 23 °C0", "Warning≥ 23 °C2", "Critical≥ 27 °C0", "No data0"]);
  fireEvent.click(screen.getByRole("button", { name: "Limits" }));
  fireEvent.click(within(await screen.findByRole("dialog", { name: "Limits" })).getByRole("button", { name: "System limits" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("group", { name: "Inlet temperature" }).textContent).toContain("< 25 °C");

  fireEvent.click(show.getByRole("button", { name: "Weight" }));
  expect(screen.getByRole("heading", { name: "Racks (2)" })).toBeTruthy();
  expect(within(screen.getByRole("group", { name: "Weight used" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Limits", "Normal< 80 %1", "Warning≥ 80 %0", "Critical≥ 95 %0", "No data1"]);
  expect(screen.getByRole("columnheader", { name: "Weight %" })).toBeTruthy();

  // Weight has Solid and Bars beside it; bars and the airflow are drawn in the 3D view only
  expect(within(screen.getByRole("group", { name: "Racks" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Solid", "Bars"]);
  expect((screen.getByRole("button", { name: "Bars" }) as HTMLButtonElement).disabled).toBe(true);
  expect((show.getByRole("button", { name: "Airflow" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole("group", { name: "Heat map" })).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Sensors" }));
  expect((screen.getByRole("checkbox", { name: "Sensors" }) as HTMLInputElement).checked).toBe(false);

  // a make is searched for on the server; the list then counts what was found
  fireEvent.change(screen.getByLabelText("Search racks"), { target: { value: "netapp" } });
  expect(await screen.findByRole("columnheader", { name: "Found" }, { timeout: 2000 })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Racks (1 of 2)" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "A01" }).closest("tr")!.textContent).toBe("A01C2–C33");
  fireEvent.change(screen.getByLabelText("Search racks"), { target: { value: "" } });

  fireEvent.click(screen.getByRole("button", { name: "A01" }));
  fireEvent.click(within(await screen.findByRole("dialog", { name: "Rack A01" }, { timeout: 2000 })).getByRole("button", { name: "Power path" }));
  const path = within(await screen.findByRole("table", { name: "Power path" }));
  expect(path.getAllByRole("row").map((r) => r.textContent)).toEqual(["Feed AFeed B", "GeneratorGEN-1GEN-1", "UPSUPS-1UPS-2", "Floor PDUFPDU-1—"]);
  // one thing on the map at a time: the power path starts from Status, and another view takes it off again
  expect(show.getByRole("button", { name: "Default" }).getAttribute("aria-pressed")).toBe("true");
  expect(show.getByRole("button", { name: "Weight" }).getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(show.getByRole("button", { name: "Power" }));
  expect(screen.queryByRole("table", { name: "Power path" })).toBeNull();
  expect(show.getByRole("button", { name: "Power" }).getAttribute("aria-pressed")).toBe("true");
});

test("a view the browser kept that is none of the views is not used", async () => {
  localStorage.setItem("dcim.viz.show", JSON.stringify("3d"));
  localStorage.setItem("dcim.viz.view", JSON.stringify("3d")); // an older version kept 2D / 3D here
  render(<App router={createMemoryRouter(routes, { initialEntries: ["/visualization"] })} />);
  await screen.findByRole("group", { name: "Data Hall 1 floor map" });
  expect(within(screen.getByRole("group", { name: "Mode" })).getByRole("button", { name: "Temperature" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("group", { name: "Inlet temperature" })).toBeTruthy();
});
