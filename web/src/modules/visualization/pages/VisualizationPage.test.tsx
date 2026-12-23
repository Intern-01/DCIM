import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";

import "../components/EquipmentPopup"; // loaded on demand in the page: read here so the first pop-up does not wait for it
import { gridLabels } from "../geometry";

// jsdom has no canvas
vi.mock("@/shared/charts/EChart", () => ({ AXIS: { axisLabel: {} }, CHART_COLORS: [], EChart: ({ label }: { label: string }) => <div role="img" aria-label={label} /> }));

const TREE = [{ id: 4, code: "DH1", name: "Data Hall 1", level: "room", spaceType: "white", canContainAssets: true, status: "active", itemCount: 3, children: [] }];
const GRID = { cols: 10, rows: 8, tileSizeM: 0.6, lengthM: 6, widthM: 4.8, originCorner: "top_left", ...gridLabels(10, 8, "top_left") };
const A01 = {
  id: 13, name: "A01", itemClass: "cabinet", status: "installed", makeName: "APC", modelName: "NetShelter", customer: null,
  gridCol: 2, gridRow: 1, rotationDeg: 0, footprintCols: 1, footprintRows: 2, widthMm: 600, depthMm: 1200, heightMm: 1991, tiles: "C2–C3",
  commStatus: "none", alarm: { state: "none", count: 0 },
  rack: { totalU: 42, usedU: 10, usedPct: 23.8, budgetedKw: 1.5, measuredKw: 4.2, powerLimitKw: 6, budgetPct: 25, measuredPct: 70, maxInletTempC: 23.9, rowName: "A", aisleType: null, itemCount: 11, sensorCount: 1 },
};
const C01 = { id: 276, name: "C01", itemClass: "cabinet", status: "planned", makeName: "APC", modelName: "NetShelter", modelId: 1, rowName: "C", customer: null, footprint: { cols: 1, rows: 2, widthMm: 600, depthMm: 1200 } };

const DOWN = {
  itemId: 2, name: "UPS-1", itemClass: "ups", budgetW: 9000, budgetLostW: 0,
  items: [{ itemId: 4, name: "FPDU-1", itemClass: "floor_pdu", status: "installed", cabinetId: null, cabinetName: null, depth: 1, feed: "A", losesPower: false, budgetW: null }],
  racks: [{ cabinetId: 13, name: "A01", locationId: 4, locationName: "Data Hall 1", feeds: ["A"], items: 11, losesPower: false }],
};

let placed: Array<Record<string, unknown>> = [];
const point = (pointId: number, role: string, name: string, value: number, unit: string | null, text: string | null = null) => ({ pointId, role, name, value, unit, text, ts: "2026-12-23T08:00:00Z", quality: "good" });
const UPS1 = {
  ...A01, id: 2, name: "UPS-1", itemClass: "ups", makeName: "Vertiv", modelName: "Liebert EXL S1", gridCol: 7, gridRow: 0, tiles: "H1–H2", commStatus: "online", rack: undefined,
  values: [point(1, "ups_mode", "Mode", 1, null, "Online"), point(2, "ups_load_pct", "Load", 48, "%"), point(3, "ups_battery_temp", "Battery temperature", 24.7, "°C")],
};
const CRAC1 = {
  ...A01, id: 7, name: "CRAC-1", itemClass: "crac", gridCol: 8, gridRow: 0, tiles: "I1–I2", commStatus: "online", rack: undefined,
  values: [point(4, "crac_status", "Status", 0, null, "Off"), point(5, "crac_supply_temp", "Supply air", 18.3, "°C"), point(6, "crac_return_temp", "Return air", 27.2, "°C")],
};
/** New place of A01 after it was dragged. */
let moved: Record<string, unknown> = {};
let vents: Array<{ col: number; row: number }> = [];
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
      if (url.includes("/api/power/downstream/4")) return json({ ...DOWN, itemId: 4, items: [] });
      if (url.includes("/api/telemetry/trend")) return json({ bucket: "5m", series: [{ pointId: 5, name: "Supply air", unit: "°C", values: [{ ts: "2026-12-23T08:00:00Z", avg: 18.3, min: 18.1, max: 18.6 }] }] });
      if (url.endsWith("/api/floorplans/4/scene")) return json({ roomId: 4, roomName: "Data Hall 1", spaceType: "white", grid: GRID, background: null, objects: [{ ...A01, ...moved }, ...placed], vents, unplacedCount: placed.length ? 0 : 1, generatedAt: "2026-12-21T00:00:00Z", environment: null });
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

/** Centre of a tile in the test layout: no measured size, so tiles are 36 px after a 24 px label margin. */
const at = (col: number, row: number) => ({ clientX: 24 + col * 36 + 18, clientY: 24 + row * 36 + 18 });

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
  await waitFor(() => expect((screen.getByRole("button", { name: "Rotate" }) as HTMLButtonElement).disabled).toBe(false));
  drag(a01, at(6, 4), at(6, 4))();
  expect(calls.length).toBe(1);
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

test("a click on a UPS or a cooling unit opens its pop-up, as for a rack; in Edit layout it does not", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  placed = [UPS1, CRAC1];
  render(<App router={createMemoryRouter(routes, { initialEntries: ["/visualization"] })} />);
  const map = await screen.findByRole("group", { name: "Data Hall 1 floor map" });

  fireEvent.click(within(map).getByRole("button", { name: /^UPS-1/ }));
  const ups = await screen.findByRole("dialog", { name: "UPS UPS-1" }, { timeout: 2000 });
  expect(within(ups).getByText("48 %")).toBeTruthy();
  expect(within(ups).getByText("24.7 °C")).toBeTruthy();
  // what it feeds: the floor PDU with its racks, then the racks
  expect((await within(ups).findByText("FPDU-1")).closest("tr")!.textContent).toBe("FPDU-1Floor PDU1");
  expect(within(ups).getByRole("link", { name: "A01" })).toBeTruthy();
  fireEvent.click(within(ups).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  // the racks it feeds stay marked until this is cleared
  expect(screen.getByText("Fed from UPS-1")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(screen.queryByText("Fed from UPS-1")).toBeNull();

  fireEvent.click(within(map).getByRole("button", { name: /^CRAC-1/ }));
  const crac = await screen.findByRole("dialog", { name: "CRAC CRAC-1" });
  expect(within(crac).getByText("Off")).toBeTruthy();
  expect(await within(crac).findByRole("img", { name: "CRAC-1 supply and return air, last 24 h" })).toBeTruthy();
  expect((await within(crac).findByText("18.6")).closest("tr")!.textContent).toBe("Supply air18.118.318.6");
  fireEvent.click(within(crac).getByRole("button", { name: "Close" }));

  fireEvent.click(screen.getByRole("button", { name: "Edit layout" }));
  fireEvent.click(within(map).getByRole("button", { name: /^UPS-1/ }));
  expect(await screen.findByRole("button", { name: "Rotate" })).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
});
