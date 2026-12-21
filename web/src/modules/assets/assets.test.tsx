import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";
import { DEFAULT_THRESHOLDS } from "@/shared/thresholds";

import type { Item, RackElevation, RackItem, RackSummary } from "./api";
import { blockedFaces, conflictAt, uAt, uTop } from "./components/RackElevation";
import { summaryRows } from "./components/RackSummaryTable";
import { bodyFrom, fitFor, formFrom } from "./itemForm";

// ---------------------------------------------------------------- fixtures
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
});

const item = (extra: Partial<Item> = {}): Item => ({
  id: 10, name: "SRV-01", alias: null, itemClass: "server", modelId: 2, modelName: "PowerEdge R750", makeName: "Dell", mounting: "rackable", ruHeight: 2,
  locationId: 4, locationPath: "HQ Data Centre › Data Hall 1", cabinetId: 5, cabinetName: "A04", uPosition: 10, face: "front", rails: null, zeroUSide: null,
  sensorPosition: null, gridCol: null, gridRow: null, rotationDeg: 0, serialNo: "SN1", assetTag: null, function: null, owner: null, department: null,
  customer: null, hostname: null, mgmtIp: null, budgetedW: 400, status: "installed", poNo: null, purchaseDate: null, installDate: "2025-03-01",
  warrantyExpiry: null, vendor: null, customFields: {}, cabinet: null, power: null, powerPorts: [], contentCount: 0, attachmentCount: 0,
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

test("the item body drops placement fields the model cannot use", () => {
  const f = { ...formFrom(item()), uPosition: "12", zeroUSide: "right", rails: "both" };
  expect(bodyFrom(f, "rackable")).toMatchObject({ cabinetId: 5, uPosition: 12, face: "front", rails: "both", zeroUSide: null, sensorPosition: null });
  expect(bodyFrom(f, "zero_u")).toMatchObject({ cabinetId: 5, uPosition: null, face: null, rails: null, zeroUSide: "right" });
  expect(bodyFrom(f, "free_standing")).toMatchObject({ cabinetId: null, uPosition: null });
  expect(bodyFrom({ ...formFrom(null, { itemClass: "sensor", locationId: 4 }) }, "sensor")).toMatchObject({ cabinetId: null, sensorPosition: "room" });
  expect(bodyFrom({ ...f, customFields: { "7": "", "8": false, "9": "Gold" } }, "rackable").customFields).toEqual({ "9": "Gold" });

  expect(fitFor("server", null)).toBe("rack");
  expect(fitFor("rack_pdu", null)).toBe("zero_u");
  expect(fitFor("ups", null)).toBe("floor");
  expect(fitFor("cabinet", "free_standing")).toBe("cabinet");
});

test("rack summary LEDs use the Settings › System limits", () => {
  const t = { temperature: DEFAULT_THRESHOLDS.inletTempC, power: DEFAULT_THRESHOLDS.powerPct, space: DEFAULT_THRESHOLDS.uUsedPct };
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

// ---------------------------------------------------------------- screens
let calls: Array<{ method: string; url: string; body: unknown }> = [];
let current: Item = item();

const node = (id: number, name: string, level: string, children: unknown[] = [], canContainAssets = false) => ({
  id, code: name.slice(0, 3).toUpperCase(), name, level, spaceType: "white", canContainAssets, status: "active", itemCount: 0, children,
});

function json(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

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

      if (url === "/api/locations/tree") return json([node(1, "HQ Data Centre", "site", [node(4, "Data Hall 1", "room", [], true)])]);
      if (url === "/api/items" && method === "GET") {
        const rows = [
          { ...current, ruHeight: 2 },
          { ...item({ id: 11, name: "SRV-02", uPosition: 20 }) },
          { ...item({ id: 5, name: "A04", itemClass: "cabinet", cabinetId: null, cabinetName: null, uPosition: null, face: null }) },
        ].filter((r) => !query.get("class") || r.itemClass === query.get("class"));
        return json({ items: rows, total: rows.length, page: 1, pageSize: 50 });
      }
      if (url === "/api/items/bulk" && method === "PATCH") return json({ updated: body.ids.length });
      if (url === "/api/items/10" && method === "GET") return json(current);
      if (url === "/api/items/10" && method === "PUT") {
        current = { ...current, ...body, updatedAt: "2026-12-22T01:00:00Z" };
        return json(current);
      }
      if (url === "/api/items/10/history") return json({ items: [], total: 0, page: 1, pageSize: 25 });
      if (url === "/api/racks/5/elevation") return json(elevation());
      if (url === "/api/models") {
        return json({ items: [{ id: 2, name: "PowerEdge R750", makeName: "Dell", makeId: 1, itemClass: "server", mounting: "rackable", ruHeight: 2, nameplateW: 1400 }], total: 1, page: 1, pageSize: 500 });
      }
      if (url === "/api/custom-fields") return json([{ id: 7, label: "Contract no.", fieldType: "text", options: [], itemClasses: ["server"], isRequired: false, isUnique: true, displayOrder: 1, usedBy: 0 }]);
      if (url === "/api/picklists") return json([{ id: 1, listType: "department", value: "Infrastructure", sortOrder: 1 }]);
      if (url === "/api/settings/display") return json({});
      if (url === "/api/health") return json({ status: "Healthy", checks: [] });
      if (url === "/api/devices") return json([]);
      return json({ title: "Not Found", status: 404 }, 404);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderAt = (path: string) => render(<App router={createMemoryRouter(routes, { initialEntries: [path] })} />);

test("assets list: rows link to their item page; bulk edit sends only the changed fields", async () => {
  renderAt("/assets");
  const table = await screen.findByRole("table");
  expect(await within(table).findByRole("link", { name: "SRV-01" })).toBeTruthy();
  expect(within(table).getByRole("link", { name: "SRV-01" }).getAttribute("href")).toBe("/assets/10");

  const bulk = screen.getByRole("button", { name: /Bulk edit/ }) as HTMLButtonElement;
  expect(bulk.disabled).toBe(true);
  fireEvent.click(within(table).getByLabelText("Select SRV-01"));
  fireEvent.click(within(table).getByLabelText("Select SRV-02"));
  expect(bulk.disabled).toBe(false);
  fireEvent.click(bulk);
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Department"), { target: { value: "Infrastructure" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Apply" }));
  await waitFor(() => expect(calls.some((c) => c.url === "/api/items/bulk")).toBe(true));
  const patch = calls.find((c) => c.url === "/api/items/bulk");
  expect(patch?.body).toEqual({ ids: [10, 11], changes: { department: "Infrastructure" } });
});

test("item page: view mode, edit and save sends the full item; the rack shows it highlighted", async () => {
  renderAt("/assets/10");
  expect(await screen.findByRole("heading", { level: 2, name: /SRV-01/ })).toBeTruthy();
  const name = screen.getByLabelText("Name") as HTMLInputElement;
  expect(name.value).toBe("SRV-01");
  expect(name.matches(":disabled")).toBe(true); // the panels' fieldset is disabled in view mode
  // rack box with the item outlined
  expect(await screen.findByRole("link", { name: "SRV-01, U10–11" })).toBeTruthy();
  expect(screen.getByText("U used")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  await waitFor(() => expect(screen.getByLabelText("Name").matches(":disabled")).toBe(false));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "SRV-01-NEW" } });
  fireEvent.change(screen.getByLabelText("Department"), { target: { value: "Infrastructure" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() => expect(calls.some((c) => c.method === "PUT" && c.url === "/api/items/10")).toBe(true));
  const put = calls.find((c) => c.method === "PUT")!;
  expect(put.body).toMatchObject({ name: "SRV-01-NEW", department: "Infrastructure", itemClass: "server", modelId: 2, locationId: 4, cabinetId: 5, uPosition: 10, face: "front", status: "installed", installDate: "2025-03-01" });
  expect(await screen.findByRole("button", { name: "Edit" })).toBeTruthy();
});
