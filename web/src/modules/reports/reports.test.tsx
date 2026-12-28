import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";

import { assetReportUrl } from "./api";
import { pointIdsOf, seriesStats, unitAxes } from "./pages/TrendReportPage";
import { idsUnder, rowNames, rowsOf } from "./racks";

vi.mock("@/shared/charts/EChart", async (original) => ({ ...(await original<object>()), EChart: ({ label }: { label: string }) => <div role="img" aria-label={label} /> }));

test("asset report URL carries only the filters that are set", () => {
  const url = new URL(assetReportUrl({ search: " srv ", itemClass: "server", status: "", locationId: 4 }, "csv"), "http://x");
  expect(url.pathname).toBe("/api/reports/assets.csv");
  expect(Object.fromEntries(url.searchParams)).toEqual({ search: "srv", class: "server", locationId: "4", access_token: "test-token-admin" });
  expect(new URL(assetReportUrl({ search: "", itemClass: "", status: "", locationId: null }, "xlsx"), "http://x").search).toBe("?access_token=test-token-admin");
});

test("trend statistics: last, min of mins, average of bucket averages, max of maxes", () => {
  const s = seriesStats({
    pointId: 1, itemId: 10, itemName: "UPS-1", name: "Load", unit: "%",
    values: [
      { ts: "t1", avg: 20, min: 18, max: 22 },
      { ts: "t2", avg: null, min: null, max: null },
      { ts: "t3", avg: 30, min: 25, max: 40 },
    ],
  });
  expect(s).toEqual({ last: 30, min: 18, avg: 25, max: 40 });
  expect(seriesStats(undefined)).toEqual({ last: null, min: null, avg: null, max: null });
});

test("one y axis per unit, at most two; the address of the page is read with care", () => {
  expect(unitAxes(["%", "kW", "%"])).toEqual(["%", "kW"]);
  expect(unitAxes(["°C", null, "%"])).toEqual(["°C", ""]);
  expect(unitAxes([])).toEqual([]);
  expect(pointIdsOf("3,3,x,-1,,7")).toEqual([3, 7]);
  expect(pointIdsOf(null)).toEqual([]);
});

test("racks: the locations under a filter, the rows in it, and what comes in one answer", () => {
  const node = (id: number, children: unknown[] = []) => ({ id, children }) as never;
  const tree = [node(1, [node(2, [node(3)]), node(4)])];
  expect(idsUnder(tree, null)).toBeNull();
  expect([...idsUnder(tree, 2)!]).toEqual([2, 3]);
  expect([...idsUnder(tree, 9)!]).toEqual([]);
  const rack = (locationId: number, rowName: string | null) => ({ locationId, rowName }) as never;
  expect(rowNames([rack(1, "B"), rack(1, "A10"), rack(1, "A2"), rack(1, null), rack(2, "B")])).toEqual(["A2", "A10", "B"]);
  expect(rowsOf([rack(1, "A"), rack(2, "A"), rack(1, null), rack(1, "A")]).map((r) => r.length)).toEqual([2, 1, 1]);
});

// ---------------------------------------------------------------- screens
let asked: string[] = [];
const askedFor = (path: string) => asked.filter((u) => u.split("?")[0] === path);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const item = (id: number, name: string, itemClass: string, extra = {}) => ({
  id, name, itemClass, status: "installed", makeName: null, modelName: null, ruHeight: null, locationId: 1, locationPath: "HQ › Hall", cabinetId: null, cabinetName: null,
  rowName: null, uPosition: null, face: null, serialNo: null, assetTag: null, hostname: null, mgmtIp: null, customer: null, department: null, owner: null, budgetedW: null, createdAt: "", updatedAt: null, ...extra,
});
const RACKS = [item(1, "A01", "cabinet", { rowName: "A" }), item(2, "A02", "cabinet", { rowName: "A" }), item(3, "B01", "cabinet", { rowName: "B" })];
const UPS = item(20, "UPS-1", "ups");
const elevation = (id: number) => ({
  cabinetId: id, name: RACKS.find((r) => r.id === id)!.name, locationPath: "HQ › Hall", rowName: "A", totalU: 42, items: [], unpositioned: [], reservations: [], status: "installed",
  zeroU: [{ id: 50 + id, name: `STRIP-${id}`, itemClass: "rack_pdu", status: "installed", mounting: "zero_u", zeroUSide: "left", uPosition: null, ruHeight: 0, face: null, rails: null, modelId: null }],
  summary: {
    cabinetId: id, name: "", totalU: 42, usedU: 0, freeU: 42, reservedU: 0, usedPct: 0, largestFreeBlockU: 42, budgetedW: 0, powerLimitKw: null, budgetPct: null, measuredKw: null,
    budgetedAmps: 0, ampsCapacity: null, measuredAmps: null, budgetedBtu: 0, measuredBtu: null, weightKg: 0, maxWeightKg: null, maxInletC: null, itemCount: 1, deviceCount: 0,
  },
});
const POINTS = [
  { id: 21, itemId: 20, itemName: "UPS-1", name: "Load", unit: "%", enabled: true },
  { id: 22, itemId: 20, itemName: "UPS-1", name: "Output power", unit: "kW", enabled: true },
];

beforeEach(() => {
  asked = [];
  localStorage.clear();
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const full = String(input).replace(/^https?:\/\/[^/]+/, "");
      asked.push(full);
      const [url = "", text = ""] = full.split("?");
      const query = new URLSearchParams(text);
      if (url === "/api/items") return json({ items: [item(Number(query.get("page")) * 100, `SRV-${query.get("page")}`, "server")], total: 120, page: 1, pageSize: 50 });
      if (url === "/api/items/by-location") return json(query.get("class") === "cabinet" ? { items: RACKS, total: 3 } : { items: [...RACKS, UPS], total: 4 });
      if (url === "/api/devices") return json([{ id: 2, itemId: 20, itemName: "UPS-1", itemClass: "ups", pointCount: 2 }]);
      if (url === "/api/points") return json(POINTS);
      if (url === "/api/telemetry/trend") {
        const ids = query.get("pointIds")!.split(",").map(Number);
        return json({ from: "", to: "", bucket: "10m", series: POINTS.filter((p) => ids.includes(p.id)).map((p) => ({ pointId: p.id, ...p, values: [{ ts: "2026-12-22T01:00:00Z", avg: 40, min: 30, max: 50 }] })) });
      }
      const rack = /^\/api\/racks\/(\d+)\/(elevation|row)$/.exec(url);
      if (rack) return json(rack[2] === "elevation" ? elevation(Number(rack[1])) : { rowName: "A", locationPath: "HQ › Hall", racks: [elevation(2), elevation(1)] });
      if (url === "/api/locations/tree") return json([{ id: 1, code: "H", name: "Hall", level: "room", spaceType: "hall", canContainAssets: true, status: "active", itemCount: 4, rackCount: 3, children: [] }]);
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

test("assets: a page at a time, one request after typing, and the export has the filters", async () => {
  renderAt("/reports/assets");
  const table = within(await screen.findByRole("table", { name: "Asset report" }));
  expect(await table.findByRole("link", { name: "SRV-1" })).toBeTruthy();
  expect(askedFor("/api/items")).toHaveLength(1);
  expect(askedFor("/api/items")[0]).toContain("pageSize=50");
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(await table.findByRole("link", { name: "SRV-2" })).toBeTruthy();

  const box = screen.getByPlaceholderText("Name, serial, asset tag, IP");
  for (const text of ["d", "de", "del", "dell"]) fireEvent.change(box, { target: { value: text } });
  await waitFor(() => expect(askedFor("/api/items")).toHaveLength(3));
  const last = new URLSearchParams(askedFor("/api/items")[2]!.split("?")[1]);
  expect([last.get("search"), last.get("page")]).toEqual(["dell", "1"]); // the first page of what was found

  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(screen.getByRole("link", { name: "Excel" }).getAttribute("href")).toContain("/api/reports/assets.xlsx?search=dell");
});

test("trends: a reading is added from two drop-downs, kept in the address, and taken out", async () => {
  const router = renderAt("/reports/trends");
  expect(await screen.findByText("No readings in the chart")).toBeTruthy();
  expect(askedFor("/api/telemetry/trend")).toHaveLength(0);

  const addOne = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Add reading" }));
    const dialog = within(await screen.findByRole("dialog"));
    return dialog;
  };
  let dialog = await addOne();
  expect((dialog.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);
  await dialog.findByRole("option", { name: "UPS-1 (UPS)" });
  fireEvent.change(dialog.getByLabelText("Device"), { target: { value: "20" } });
  await dialog.findByRole("option", { name: "Load" });
  fireEvent.click(dialog.getByRole("button", { name: "Add" }));

  const table = within(await screen.findByRole("table", { name: "Readings in the chart" }));
  expect(await table.findByText("Load")).toBeTruthy();
  expect(router.state.location.search).toContain("points=21");
  // the next one starts at the same device, without what is already there
  dialog = await addOne();
  await dialog.findByRole("option", { name: "Output power" });
  expect(dialog.queryByRole("option", { name: "Load" })).toBeNull();
  fireEvent.click(dialog.getByRole("button", { name: "Add" }));
  expect(await table.findByText("Output power")).toBeTruthy();
  expect(table.getByText("Load").closest("tr")!.textContent).toBe("UPS-1Load40 %30 %40 %50 %");

  fireEvent.click(table.getByRole("button", { name: "Remove UPS-1 Load" }));
  await waitFor(() => expect(table.queryByText("Load")).toBeNull());
  expect(decodeURIComponent(router.state.location.search)).toContain("points=22");
});

test("rack elevation: a list to tick racks in; the ticked ones that the filter shows are loaded, to be printed", async () => {
  const print = vi.fn();
  vi.stubGlobal("print", print);
  renderAt("/reports/elevation");
  const table = within(await screen.findByRole("table", { name: "Racks" }));
  expect((await table.findByRole("link", { name: "A01" })).getAttribute("href")).toBe("/assets/1");
  const main = () => screen.getByRole("button", { name: /^Print/ }) as HTMLButtonElement;
  expect(main().disabled).toBe(true);

  // a click on the line ticks it too
  fireEvent.click(table.getByRole("checkbox", { name: "Tick B01" }));
  fireEvent.click(table.getByText("A01").closest("tr")!);
  expect(main().textContent).toBe("Print 2 racks");
  fireEvent.click(table.getByText("A01").closest("tr")!);
  expect(main().textContent).toBe("Print 1 rack");

  // row A: B01 is out of sight, so it is not counted; it is again without the filter
  fireEvent.change(screen.getByLabelText("Row"), { target: { value: "A" } });
  expect(table.queryByText("B01")).toBeNull();
  expect(main().disabled).toBe(true);
  fireEvent.click(table.getByRole("checkbox", { name: "Tick all" }));
  expect(main().textContent).toBe("Print 2 racks");
  fireEvent.change(screen.getByLabelText("Row"), { target: { value: "" } });
  expect(screen.getByText("3 racks ticked")).toBeTruthy();
  expect(asked.filter((u) => u.startsWith("/api/racks/"))).toEqual([]);

  fireEvent.click(main());
  const dialog = within(await screen.findByRole("dialog"));
  expect(document.querySelector(".print-sheets")).toBeNull();
  fireEvent.click(dialog.getByRole("button", { name: "Print 3 pages" }));
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  expect([...document.querySelectorAll(".print-sheet")].map((s) => s.getAttribute("aria-label"))).toEqual(["Rack A01", "Rack A02", "Rack B01"]);
  expect(asked.filter((u) => u.startsWith("/api/racks/"))).toEqual(["/api/racks/1/row", "/api/racks/3/elevation"]);
  // the printer's window is closed: the sheets are gone again, the ticks are not
  act(() => void window.dispatchEvent(new Event("afterprint")));
  await waitFor(() => expect(document.querySelector(".print-sheets")).toBeNull());
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(main().disabled).toBe(true);
});
