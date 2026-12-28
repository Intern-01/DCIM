import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";

import { deviceBody, toDeviceWrite } from "./api";
import type { DeviceRow } from "./api";
import { connectChoices } from "./connectChoices";
import { addressText, countsByClass, deviceState, matches, problemsOf } from "./deviceState";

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

// the assets of the tree: rack A01 with a PDU and a switch, UPS-1 on the floor, B07 with a sensor
const item = (id: number, name: string, itemClass: string, cabinet: [number, string] | null = null, extra = {}) => ({
  id, name, itemClass, status: "installed", makeName: null, modelName: null, ruHeight: null, locationId: 1, locationPath: "Hall", cabinetId: cabinet?.[0] ?? null, cabinetName: cabinet?.[1] ?? null,
  rowName: null, uPosition: null, face: null, serialNo: null, assetTag: null, hostname: null, mgmtIp: null, customer: null, department: null, owner: null, budgetedW: null, createdAt: "", updatedAt: null, ...extra,
});
const ITEMS = [
  item(100, "A01", "cabinet"),
  item(10, "A01-PDU-A", "rack_pdu", [100, "A01"]),
  item(101, "SW-A01-01", "network", [100, "A01"], { uPosition: 42 }),
  item(20, "UPS-1", "ups"),
  item(200, "B07", "cabinet"),
  item(30, "B07-TH", "sensor", [200, "B07"]),
  item(40, "OLD-PDU", "rack_pdu", [200, "B07"]),
  item(41, "BLANK", "passive", [200, "B07"]),
  item(50, "UPS-9", "ups"),
];

test("state of a device: disabled and offline before the last error, which means a reading failed", () => {
  const states = [...DEVICES, device(5, "X", { lastError: "1 of 4 points: no such name" }), device(6, "Y", { commStatus: "unknown" })].map((d) => deviceState(d).text);
  expect(states).toEqual(["Online", "Online", "Offline", "Disabled", "Reading failed", "Not read yet"]);
  const failing = device(5, "A00", { lastError: "1 of 4 points: no such name" });
  expect(problemsOf([failing, ...DEVICES]).map((d) => d.itemName)).toEqual(["B07-TH", "A00"]); // offline first
  expect(countsByClass(DEVICES)).toEqual([
    { itemClass: "rack_pdu", online: 1, total: 1 }, // the disabled one is not counted
    { itemClass: "sensor", online: 0, total: 1 },
    { itemClass: "ups", online: 1, total: 1 },
  ]);
});

test("search finds the name, the rack, the class and the address", () => {
  const found = (q: string) => DEVICES.filter((d) => matches(d, d.itemName.startsWith("B07") ? "B07" : null, q)).map((d) => d.itemName);
  expect(found("ups")).toEqual(["UPS-1"]);
  expect(found("10.0.0.3")).toEqual(["B07-TH"]);
  expect(found("sensor")).toEqual(["B07-TH"]);
  expect(found("b07")).toEqual(["B07-TH"]);
  expect(addressText(DEVICES[1]!)).toBe("10.0.0.2:502  unit 1");
  expect(addressText(DEVICES[0]!)).toBe("10.0.0.1:161");
});

test("what can be connected: the open rack first, nothing that is connected or passive", () => {
  const groups = connectChoices(ITEMS, DEVICES, 100);
  expect(groups.map((g) => [g.label, g.items.map((i) => i.label)])).toEqual([
    ["A01", ["SW-A01-01  (Network)"]],
    ["Not in a rack", ["UPS-9  (UPS)"]],
    ["Racks", ["A01  (Rack)", "B07  (Rack)"]],
  ]);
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
let points = POINTS;

beforeEach(() => {
  devices = DEVICES;
  points = POINTS;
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
      if (url === "/api/devices/2" && method === "DELETE") return new Response(null, { status: 204 });
      if (url === "/api/points/21" && method === "PUT") return json({ ...POINTS[0], ...body });
      if (url === "/api/points/22" && method === "DELETE") {
        points = points.filter((p) => p.id !== 22);
        return new Response(null, { status: 204 });
      }
      if (url === "/api/points" && method === "POST" && !body.role) return json({ title: "Invalid", status: 400, errors: { role: ["Role is required."] } }, 400);
      if (url === "/api/points" && method === "POST") {
        points = [...points, { ...POINTS[0]!, ...body, id: 23 }];
        return json(points.at(-1), 201);
      }
      if (url === "/api/items/by-location") return json({ items: ITEMS, total: ITEMS.length });
      if (url === "/api/devices/2" && method === "PUT") return json({ ...DEVICES[1], ...body });
      if (url === "/api/devices/2/test") {
        return json({ reached: true, error: null, durationMs: 14, points: [
          { pointId: 21, name: "Load", address: "40002", value: 24, text: null, unit: "%", error: null },
          { pointId: 22, name: "Output power", address: "40010", value: null, text: null, unit: "kW", error: "Illegal data address" },
        ] });
      }
      if (url === "/api/points") return json(full.includes("cabinetId") ? [{ ...POINTS[0], id: 31, deviceConnectionId: 1, itemId: 10, itemName: "A01-PDU-A", name: "Power", unit: "kW", lastValue: 3.3 }] : points);
      if (url === "/api/devices/template") return json({ protocols: ["modbus"], needsIndex: false, readings: ["Mode", "Load"] });
      if (url === "/api/devices" && method === "POST" && body.host === "10.0.0.300") return json({ title: "Invalid", status: 400, errors: { host: ["Not a valid IP address or name."] } }, 400);
      if (url === "/api/devices" && method === "POST") {
        devices = [...DEVICES, { ...DEVICES[1]!, ...body, id: 9, itemName: "UPS-9", pointCount: 2 }];
        return json(devices.at(-1), 201);
      }
      if (url === "/api/devices/9/test") return json({ reached: false, error: "Timeout after 3000 ms", durationMs: 3000, points: [] });
      if (url === "/api/locations/tree") return json([{ id: 1, code: "H", name: "Hall", level: "room", spaceType: "hall", canContainAssets: true, status: "active", itemCount: 9, rackCount: 2, children: [] }]);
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

const tree = async () => within(await screen.findByRole("list", { name: "Assets by location" }));

test("overview: problems first, devices per class, and a tree with only what is monitored", async () => {
  renderAt("/monitoring");
  const problems = within(await screen.findByRole("table", { name: "Problems" }));
  const row = (await problems.findByRole("link", { name: "B07-TH" })).closest("tr")!;
  expect(row.textContent).toContain("OfflineTimeout after 3000 ms");
  const counts = within(screen.getByRole("table", { name: "Devices" }));
  expect(counts.getByText("Sensor").closest("tr")!.textContent).toBe("Sensor0 / 1");

  // closed, the room shows that something in it is wrong; open it to the rack
  const list = await tree();
  expect(list.getByRole("img", { name: "Offline" })).toBeTruthy();
  fireEvent.click(list.getByRole("button", { name: /Hall/ }));
  fireEvent.click(list.getByRole("button", { name: /Racks/ }));
  expect(list.getByRole("link", { name: /A01/ })).toBeTruthy();
  fireEvent.click(list.getByRole("button", { name: "Expand A01" }));
  expect(list.getByRole("link", { name: /A01-PDU-A/ })).toBeTruthy();
  expect(list.queryByRole("link", { name: /SW-A01-01/ })).toBeNull();

  // a problem is solved in the pop-up, over the same page
  fireEvent.click(problems.getByRole("button", { name: "Edit B07-TH" }));
  expect(await screen.findByRole("heading", { name: "Edit B07-TH" })).toBeTruthy();
});

test("search opens the tree down to the device", async () => {
  renderAt("/monitoring");
  await tree();
  fireEvent.change(screen.getByLabelText("Find device"), { target: { value: "10.0.0.3" } });
  const list = await tree();
  expect(await list.findByRole("link", { name: /B07-TH/ })).toBeTruthy();
  expect(list.queryByRole("link", { name: /UPS-1/ })).toBeNull();
  fireEvent.change(screen.getByLabelText("Find device"), { target: { value: "nothing" } });
  expect(await screen.findByText("Nothing found")).toBeTruthy();
});

test("a device: its readings, a test in their table, and the connection edited in a pop-up", async () => {
  renderAt("/monitoring?item=20");
  const readings = within(await screen.findByRole("table", { name: "Readings" }));
  expect(await readings.findByRole("button", { name: "Load" })).toBeTruthy();
  expect(readings.getByText("41.20 kW")).toBeTruthy();
  expect((await tree()).getByRole("link", { name: /UPS-1/ }).getAttribute("aria-current")).toBe("true");

  fireEvent.click(screen.getByRole("button", { name: "Test" }));
  expect(await readings.findByRole("columnheader", { name: "Test" })).toBeTruthy();
  expect(readings.getByText("24 %")).toBeTruthy();
  expect(readings.getByText("Illegal data address")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  fireEvent.change(await screen.findByLabelText("Unit ID"), { target: { value: "7" } });
  expect(screen.queryByLabelText("Read every (s)")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "More settings" }));
  fireEvent.change(screen.getByLabelText("Read every (s)"), { target: { value: "15" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
  expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({
    itemId: 20, protocol: "modbus", host: "10.0.0.2", port: 502, modbusUnitId: 7, pollIntervalS: 15, snmpVersion: null, community: "", bacnetDeviceInstance: null,
  });
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Edit UPS-1" })).toBeNull());
});

test("one Edit button: readings are changed, removed and added on the second tab, and one Save sends it all", async () => {
  renderAt("/monitoring?item=20");
  await within(await screen.findByRole("table", { name: "Readings" })).findByRole("button", { name: "Load" });
  expect(screen.getAllByRole("button", { name: /edit/i })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  const save = (await screen.findByRole("button", { name: "Save" })) as HTMLButtonElement;
  expect(save.disabled).toBe(true); // nothing changed yet
  fireEvent.click(screen.getByRole("tab", { name: "Readings" }));
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Load");
  fireEvent.change(screen.getByLabelText("Scale"), { target: { value: "0.5" } });

  fireEvent.change(screen.getByLabelText("Reading"), { target: { value: "22" } });
  fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  expect(screen.getByRole("option", { name: "Output power (removed on save)" })).toBeTruthy();
  expect(calls).toHaveLength(0);

  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Runtime" } });
  fireEvent.change(screen.getByLabelText("Address"), { target: { value: "40004" } });
  fireEvent.click(screen.getByRole("tab", { name: "Connection" }));
  fireEvent.click(save);

  // the new one lacks its role: its tab opens with the reason, and what went before is not sent twice
  expect(await screen.findByText("Role is required.")).toBeTruthy();
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Runtime");
  fireEvent.change(screen.getByLabelText("Role"), { target: { value: "ups_runtime_min" } });
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Edit UPS-1" })).toBeNull());
  expect(calls.filter((c) => c.method === "DELETE").map((c) => c.url)).toEqual(["/api/points/22"]);
  expect(calls.find((c) => c.url === "/api/points/21")?.body).toMatchObject({ deviceConnectionId: 2, address: "40002", scale: 0.5 });
  expect(calls.filter((c) => c.url === "/api/points").at(-1)?.body).toMatchObject({ deviceConnectionId: 2, name: "Runtime", role: "ups_runtime_min", address: "40004", dataType: "int16" });
  expect(calls.some((c) => c.url === "/api/devices/2")).toBe(false); // the connection was not touched
});

test("a reading that was marked to go can be kept, and a new one is dropped", async () => {
  renderAt("/monitoring?item=20");
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
  fireEvent.click(await screen.findByRole("tab", { name: "Readings" }));
  await screen.findByRole("option", { name: "Load" });
  const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
  fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  expect(save.disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Keep" }));
  expect(save.disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(screen.getByRole("option", { name: "New reading" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  expect(screen.queryByRole("option", { name: "New reading" })).toBeNull();
  expect(save.disabled).toBe(true);
});

test("Disconnect asks first and goes back to the overview", async () => {
  renderAt("/monitoring?item=20");
  await screen.findByRole("table", { name: "Connection" });
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
  expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  expect(await screen.findByText("10 deleted")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
  expect(await screen.findByRole("table", { name: "Problems" })).toBeTruthy();
  expect(calls.at(-1)).toMatchObject({ method: "DELETE", url: "/api/devices/2" });
});

test("a rack lists every device in it with its readings", async () => {
  renderAt("/monitoring?rack=100");
  const inside = within(await screen.findByRole("table", { name: "Devices in the rack" }));
  expect((await inside.findByText("3.30 kW")).closest("tr")!.textContent).toContain("A01-PDU-ARack PDUOnlinePower 3.30 kW");
  expect(inside.getAllByRole("row")).toHaveLength(2);
});

test("Connect device: chosen from a list, the protocol follows the model, and it opens at the right", async () => {
  renderAt("/monitoring");
  fireEvent.click(await screen.findByRole("button", { name: "Connect device" }));
  await screen.findByRole("option", { name: "UPS-9 (UPS)" });
  expect(screen.queryByRole("option", { name: "UPS-1 (UPS)" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Device"), { target: { value: "50" } });
  expect(await screen.findByText("Mode, Load")).toBeTruthy();
  expect((screen.getByLabelText("Protocol") as HTMLSelectElement).value).toBe("modbus");
  expect((screen.getByLabelText("Port") as HTMLInputElement).value).toBe("502");
  expect(screen.queryByLabelText("Device number")).toBeNull();
  const connect = screen.getByRole("button", { name: "Connect" }) as HTMLButtonElement;
  expect(connect.disabled).toBe(true);
  // a typing mistake is told under the box, and the pop-up stays open
  fireEvent.change(screen.getByLabelText("IP address"), { target: { value: "10.0.0.300" } });
  fireEvent.click(connect);
  expect(await screen.findByText("Not a valid IP address or name.")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("IP address"), { target: { value: "10.0.0.21" } });
  fireEvent.click(connect);
  const posts = () => calls.filter((c) => c.method === "POST" && c.url.startsWith("/api/devices?")); // without the test read that follows
  await waitFor(() => expect(posts()).toHaveLength(2));
  const post = posts()[1]!;
  expect(post.url).toContain("applyTemplate=true");
  expect(post.body).toMatchObject({ itemId: 50, protocol: "modbus", host: "10.0.0.21", port: 502, modbusUnitId: 1 });
  const connection = within(await screen.findByRole("table", { name: "Connection" }));
  expect(connection.getByText(/10\.0\.0\.21:502/)).toBeTruthy();
});
