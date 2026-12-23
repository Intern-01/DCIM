import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";

import { deviceBody, toDeviceWrite } from "./api";
import type { DeviceRow } from "./api";
import { filterDevices } from "./pages/MonitoringPage";

const device = (id: number, itemName: string, extra: Partial<DeviceRow> = {}): DeviceRow => ({
  id, itemId: id * 10, itemName, itemClass: "rack_pdu", protocol: "snmp", host: "10.0.0." + id, port: 161, snmpVersion: "v2c", hasCommunity: true,
  v3User: null, v3AuthProto: null, hasV3AuthSecret: false, v3PrivProto: null, hasV3PrivSecret: false, modbusUnitId: null, bacnetDeviceInstance: null,
  pollIntervalS: 30, timeoutMs: 3000, retries: 1, enabled: true, commStatus: "online", lastSuccessAt: "2026-12-22T01:00:00Z", lastError: null, pointCount: 4, ...extra,
});

const DEVICES = [
  device(1, "A01-PDU-A"),
  device(2, "UPS-1", { itemClass: "ups", protocol: "modbus", port: 502, snmpVersion: null, hasCommunity: false, modbusUnitId: 1, pointCount: 10 }),
  device(3, "B07-TH", { itemClass: "sensor", commStatus: "offline", lastError: "Timeout after 3000 ms" }),
  device(4, "OLD-PDU", { enabled: false, commStatus: "unknown" }),
];

test("device filter: search item / class / host, comm status, disabled on its own", () => {
  expect(filterDevices(DEVICES, "ups", "").map((d) => d.itemName)).toEqual(["UPS-1"]);
  expect(filterDevices(DEVICES, "10.0.0.3", "").map((d) => d.itemName)).toEqual(["B07-TH"]);
  expect(filterDevices(DEVICES, "sensor", "").map((d) => d.itemName)).toEqual(["B07-TH"]);
  expect(filterDevices(DEVICES, "", "online").map((d) => d.itemName)).toEqual(["A01-PDU-A", "UPS-1"]);
  expect(filterDevices(DEVICES, "", "unknown")).toEqual([]); // the disabled one is only under "disabled"
  expect(filterDevices(DEVICES, "", "disabled").map((d) => d.itemName)).toEqual(["OLD-PDU"]);
});

test("device body keeps stored secrets (null) and clears the fields of other protocols", () => {
  const w = toDeviceWrite(DEVICES[0]!);
  expect(w.community).toBeNull();
  expect(deviceBody({ ...w, host: " 10.0.0.9 " })).toMatchObject({ host: "10.0.0.9", snmpVersion: "v2c", community: null, v3AuthSecret: "", modbusUnitId: null });
  // switched to Modbus: SNMP fields go, the stored community is cleared
  expect(deviceBody({ ...w, protocol: "modbus", modbusUnitId: 3 })).toMatchObject({ snmpVersion: null, community: "", v3User: null, modbusUnitId: 3, bacnetDeviceInstance: null });
  // SNMPv3: no community, user trimmed, secrets passed through
  expect(deviceBody({ ...w, snmpVersion: "v3", v3User: " ops ", v3AuthProto: "SHA", v3AuthSecret: "s3cret" })).toMatchObject({
    community: "", v3User: "ops", v3AuthProto: "SHA", v3AuthSecret: "s3cret", v3PrivSecret: null,
  });
});

// ---------------------------------------------------------------- screens
let calls: Array<{ method: string; url: string; body: unknown }> = [];

function json(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const POINTS = [
  { id: 21, deviceConnectionId: 2, itemId: 20, itemName: "UPS-1", name: "Load", role: "ups_load_pct", address: "40002", dataType: "uint16", scale: 1, offset: 0, unit: "%", logIntervalS: 60, enabled: true, lastValue: 23, lastText: null, lastTs: "2026-12-22T01:00:00Z", quality: "good" },
  { id: 22, deviceConnectionId: 2, itemId: 20, itemName: "UPS-1", name: "Output power", role: "ups_output_kw", address: "40010", dataType: "uint16", scale: 0.1, offset: 0, unit: "kW", logIntervalS: 60, enabled: true, lastValue: 41.2, lastText: null, lastTs: "2026-12-22T01:00:00Z", quality: "good" },
];

let devices = DEVICES;

beforeEach(() => {
  devices = DEVICES;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
  calls = [];
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const full = String(input).replace(/^https?:\/\/[^/]+/, "");
      const [url = ""] = full.split("?");
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      if (method !== "GET") calls.push({ method, url: full, body });

      if (url === "/api/devices" && method === "GET") return json(devices);
      if (url === "/api/devices/2" && method === "GET") return json(DEVICES[1]);
      if (url === "/api/devices/2" && method === "PUT") return json({ ...DEVICES[1], ...body });
      if (url === "/api/devices/2/test") {
        return json({ reached: true, error: null, durationMs: 14, points: [
          { pointId: 21, name: "Load", address: "40002", value: 24, text: null, unit: "%", error: null },
          { pointId: 22, name: "Output power", address: "40010", value: null, text: null, unit: "kW", error: "Illegal data address" },
        ] });
      }
      if (url === "/api/points") return json(POINTS);
      if (url === "/api/devices/template") return json({ protocols: ["modbus"], needsIndex: false, readings: ["Mode", "Load"] });
      if (url === "/api/devices" && method === "POST") return json({ ...DEVICES[1], ...body, id: 2, pointCount: 2 }, 201);
      if (url === "/api/items/20") return json({ id: 20, name: "UPS-1", itemClass: "ups" });
      if (url === "/api/locations/tree") return json([]);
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

const renderAt = (path: string) => render(<App router={createMemoryRouter(routes, { initialEntries: [path] })} />);

test("monitoring page lists devices with comm status and counts; filters narrow the list", async () => {
  renderAt("/monitoring");
  const table = await screen.findByRole("table", { name: "Devices" });
  expect(await within(table).findByRole("link", { name: "UPS-1" })).toBeTruthy();
  expect(screen.getByText("2 online")).toBeTruthy();
  expect(screen.getByText("1 offline")).toBeTruthy();
  expect(screen.getByText("1 disabled")).toBeTruthy();
  expect(within(table).getByText("Timeout after 3000 ms")).toBeTruthy();
  expect(within(table).getByText("Modbus TCP")).toBeTruthy();

  fireEvent.change(screen.getByLabelText("Comm status"), { target: { value: "offline" } });
  await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(2));
  expect(within(table).getByRole("link", { name: "B07-TH" })).toBeTruthy();
  expect(screen.getByText("1 of 4 devices")).toBeTruthy();
});

test("monitoring page shows a long list in pages of 100; a search starts at the first page", async () => {
  devices = Array.from({ length: 250 }, (_, i) => ({ ...DEVICES[0]!, id: 1000 + i, itemName: `SRV-${String(i + 1).padStart(3, "0")}` }));
  renderAt("/monitoring");
  const table = await screen.findByRole("table", { name: "Devices" });
  expect(await within(table).findByRole("link", { name: "SRV-001" })).toBeTruthy();
  expect(within(table).getAllByRole("row")).toHaveLength(101);
  fireEvent.click(screen.getByRole("button", { name: "3" }));
  expect(await within(table).findByRole("link", { name: "SRV-250" })).toBeTruthy();
  expect(within(table).getAllByRole("row")).toHaveLength(51);
  fireEvent.change(screen.getByLabelText("Search devices"), { target: { value: "SRV-00" } });
  expect(await within(table).findByRole("link", { name: "SRV-001" })).toBeTruthy();
  expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
});

test("device page: live points, test read column and errors, edit + save sends the connection", async () => {
  renderAt("/monitoring/devices/2");
  const points = await screen.findByRole("table", { name: "Points" });
  expect(await within(points).findByRole("button", { name: "Load" })).toBeTruthy();
  expect(within(points).getByText("41.20 kW")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Test read" }));
  expect(await within(points).findByRole("columnheader", { name: "Test read" })).toBeTruthy();
  expect(within(points).getByText("24 %")).toBeTruthy();
  expect(within(screen.getByRole("table", { name: "Test errors" })).getByText("Illegal data address")).toBeTruthy();
  expect(screen.getByText("Partly read")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  fireEvent.change(await screen.findByLabelText("Unit id"), { target: { value: "7" } });
  fireEvent.change(screen.getByLabelText("Poll every (s)"), { target: { value: "15" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
  expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({
    itemId: 20, protocol: "modbus", host: "10.0.0.2", port: 502, modbusUnitId: 7, pollIntervalS: 15, snmpVersion: null, community: "", bacnetDeviceInstance: null,
  });
});

test("+ Device: the protocol follows the model, and saving asks for its readings in the same step", async () => {
  renderAt("/monitoring/devices/new?itemId=20");
  expect(await screen.findByText("Mode, Load")).toBeTruthy();
  expect((screen.getByLabelText("Protocol") as HTMLSelectElement).value).toBe("modbus");
  expect((screen.getByLabelText("Port") as HTMLInputElement).value).toBe("502");
  expect((screen.getByLabelText("Number {n}") as HTMLInputElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Host"), { target: { value: "10.0.0.21" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
  const post = calls.find((c) => c.method === "POST")!;
  expect(post.url).toContain("applyTemplate=true");
  expect(post.body).toMatchObject({ itemId: 20, protocol: "modbus", host: "10.0.0.21", port: 502, modbusUnitId: 1 });
});
