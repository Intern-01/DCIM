import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";
import { setSession } from "@/shared/api/session";
import { testSession } from "@/test-setup";

import type { ChainNode, PowerLink, RackPower } from "./api";
import { connectFrom, partnerOf, sideOf } from "./chain";
import { LinkDialog } from "./components/LinkDialog";
import { PortsView } from "./components/PortsView";
import { changesOf, draftOf, outletChoices, plugAll, upsAbove } from "./rackEdit";

// ---------------------------------------------------------------- fixtures
const n = (itemId: number, name: string, itemClass: string, depth: number, parentId: number | null, parentName: string | null, extra: Partial<ChainNode> = {}): ChainNode => ({
  itemId, name, itemClass, status: "installed", depth, parentId, parentName, measuredKw: null, otherFailsKw: null, limit: null, limitUnit: "kW", outlets: 4, freeOutlets: 2, ...extra,
});
const chain = (): ChainNode[] => [
  n(1, "GEN-1", "generator", 0, null, null, { measuredKw: 0, limit: 400 }),
  n(2, "UPS-1", "ups", 1, 1, "GEN-1", { measuredKw: 86, otherFailsKw: 162, limit: 200 }),
  n(4, "FPDU-1", "floor_pdu", 2, 2, "UPS-1", { measuredKw: 54, otherFailsKw: 100, limit: 150, limitUnit: "kVA" }),
  n(3, "UPS-2", "ups", 1, 1, "GEN-1"),
  n(5, "FPDU-2", "floor_pdu", 2, 3, "UPS-2", { limit: 150, limitUnit: "kVA" }),
];
const RACKS = [
  { id: 8, name: "A01", status: "installed", room: "Hall", pdus: 2, feedA: "FPDU-1", feedB: "FPDU-2", notPlugged: 0 },
  { id: 9, name: "B05", status: "installed", room: "Hall", pdus: 2, feedA: "FPDU-1", feedB: "FPDU-1", notPlugged: 0 },
  { id: 10, name: "C01", status: "planned", room: "Hall", pdus: 2, feedA: null, feedB: null, notPlugged: 6 },
  { id: 11, name: "C02", status: "planned", room: "Hall", pdus: 0, feedA: null, feedB: null, notPlugged: 0 },
];

test("a floor PDU knows its side and its partner", () => {
  expect(sideOf([{ feed: "B" }, { feed: "B" }, { feed: "A" }, { feed: null }])).toBe("B");
  expect(sideOf([])).toBe("A");
  expect(partnerOf(4, "A", chain(), RACKS)).toBe(5);
  expect(partnerOf(5, "B", chain(), RACKS)).toBe(4);
  expect(partnerOf(5, "A", chain(), RACKS)).toBeNull();
});

test("connecting from a breaker fills in the feed its floor PDU gives", () => {
  expect(connectFrom(4, [{ feed: "A" }], 42)).toEqual({ a: 4, aPort: 42 });
  expect(connectFrom(5, [{ feed: "B" }])).toEqual({ b: 5, bPort: undefined });
});

test("two plugs can change places in the form, and only what changed is sent", () => {
  const rack = RACK as unknown as RackPower;
  const draft = draftOf(rack);
  expect(draft).toEqual({ feeds: { 90: { sourceId: 4, breakerId: 405 }, 91: { sourceId: 4, breakerId: 406 } }, plugs: { "30:301": "711", "30:302": "" } });
  expect(changesOf(rack, draft)).toEqual({ feeds: [], supplies: [] });
  // the outlet of PSU1 is free for PSU2 as soon as PSU1 lets go of it
  const choices = (d: typeof draft) => outletChoices(rack, d, "30:302", "B").map((g) => `${g.pduName}: ${g.outlets.map((o) => o.name).join(", ")}`);
  expect(choices(draft)).toEqual(["B05-PDU-B: Outlet 9", "B05-PDU-A: Outlet 9"]);
  expect(choices({ ...draft, plugs: { ...draft.plugs, "30:301": "700" } })).toEqual(["B05-PDU-B: Outlet 9", "B05-PDU-A: Outlet 1"]);
  expect(changesOf(rack, { feeds: { ...draft.feeds, 91: { sourceId: null, breakerId: 406 } }, plugs: { "30:301": "", "30:302": "701" } })).toEqual({
    feeds: [{ pduId: 91, sourceId: null, breakerId: null }],
    supplies: [{ deviceId: 30, inletId: 301, linkId: null, outletId: null }, { deviceId: 30, inletId: 302, linkId: null, outletId: 701 }],
  });
  // all open plugs at once, each on the rack PDU of its side
  expect(plugAll(rack, draft)).toEqual({ "30:301": "711", "30:302": "701" });
  expect(upsAbove(chain(), 5)).toEqual(["UPS-2"]);
});

// ---------------------------------------------------------------- screen
let calls: Array<{ method: string; url: string; body: unknown }> = [];

function json(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const FREE = { linkId: null, otherItemId: null, otherItemName: null, otherPortName: null, feed: null, linkStatus: null, otherCabinetId: null, otherCabinetName: null, otherMeasuredKw: null };
const ports = (itemId: number) =>
  itemId === 4
    ? [
        { id: 41, name: "Breaker 1", portIndex: 1, kind: "outlet", connector: null, budgetedW: null, linkId: 40, otherItemId: 6, otherItemName: "A01-PDU-A", otherPortName: "Inlet 1", feed: "A", linkStatus: "installed", otherCabinetId: 8, otherCabinetName: "A01", otherMeasuredKw: 0.65 },
        { id: 42, name: "Breaker 2", portIndex: 2, kind: "outlet", connector: null, budgetedW: null, ...FREE },
      ]
    : itemId === 5
      ? [
          { id: 51, name: "Breaker 1", portIndex: 1, kind: "outlet", connector: null, budgetedW: null, ...FREE, linkId: 77, otherItemId: 7, otherItemName: "A01-PDU-B", feed: "B" },
          { id: 52, name: "Breaker 2", portIndex: 2, kind: "outlet", connector: null, budgetedW: null, ...FREE },
        ]
    : itemId === 6
    ? [
        { id: 61, name: "Inlet 1", portIndex: 1, kind: "inlet", connector: null, budgetedW: null, linkId: 40, otherItemId: 4, otherItemName: "FPDU-1", otherPortName: "Breaker 1", feed: "A", linkStatus: "installed" },
        { id: 62, name: "Outlet 1", portIndex: 1, kind: "outlet", connector: "C13", budgetedW: null, linkId: 200, otherItemId: 20, otherItemName: "SRV-A01-01", otherPortName: "PSU1", feed: "A", linkStatus: "installed" },
        { id: 63, name: "Outlet 2", portIndex: 2, kind: "outlet", connector: "C13", budgetedW: null, linkId: null, otherItemId: null, otherItemName: null, otherPortName: null, feed: null, linkStatus: null },
      ]
    : itemId === 1
      ? [
          { id: 11, name: "Output 1", portIndex: 1, kind: "outlet", connector: null, budgetedW: null, ...FREE, linkId: 40, otherItemId: 2, otherItemName: "UPS-1", feed: "A" },
          { id: 12, name: "Output 2", portIndex: 2, kind: "outlet", connector: null, budgetedW: null, ...FREE },
        ]
    : itemId === 2
      ? [{ id: 21, name: "Inlet 1", portIndex: 1, kind: "inlet", connector: null, budgetedW: null, ...FREE, linkId: 40, otherItemId: 1, otherItemName: "GEN-1", feed: "A" }]
    : itemId === 3
      ? [
          { id: 31, name: "Inlet 1", portIndex: 1, kind: "inlet", connector: null, budgetedW: null, ...FREE },
          { id: 32, name: "Output 1", portIndex: 1, kind: "outlet", connector: null, budgetedW: null, ...FREE, linkId: 60, otherItemId: 5, otherItemName: "FPDU-2", feed: "B" },
        ]
    : itemId === 30
      ? [
          { id: 301, name: "PSU1", portIndex: 1, kind: "inlet", connector: "C14", budgetedW: null, linkId: null, otherItemId: null, otherItemName: null, otherPortName: null, feed: null, linkStatus: null },
          { id: 302, name: "PSU2", portIndex: 2, kind: "inlet", connector: "C14", budgetedW: null, linkId: null, otherItemId: null, otherItemName: null, otherPortName: null, feed: null, linkStatus: null },
        ]
      : [];

const RACK = {
  id: 9, name: "B05", status: "installed", locationPath: "HQ › Hall", sharedUps: ["UPS-1"],
  feeds: ["A", "B"].map((feed, i) => ({
    feed, pduId: 90 + i, pduName: `B05-PDU-${feed}`, status: "installed", measuredKw: 0.6, sourceId: 4, sourceName: "FPDU-1", breakerId: 405 + i, breaker: `Breaker ${5 + i}`,
    paths: [[{ itemId: 1, name: "GEN-1", itemClass: "generator", port: "Output 1" }, { itemId: 2, name: "UPS-1", itemClass: "ups", port: "Output 1" }, { itemId: 4, name: "FPDU-1", itemClass: "floor_pdu", port: `Breaker ${5 + i}` }]],
    freeOutlets: [{ id: 700 + i, name: "Outlet 9" }],
  })),
  devices: [
    { id: 30, name: "SRV-NEW", itemClass: "server", status: "installed", supplies: [
      { inletId: 301, inlet: "PSU1", feed: "A", linkId: 91, sourceId: 90, sourceName: "B05-PDU-A", outletId: 711, outlet: "Outlet 1", linkStatus: "installed" },
      { inletId: 302, inlet: "PSU2", feed: "B", linkId: null, sourceId: null, sourceName: null, outletId: null, outlet: null, linkStatus: null },
    ] },
  ],
};
const NEW_RACK = {
  ...RACK, id: 10, name: "C01", sharedUps: [],
  feeds: RACK.feeds.map((f, i) => ({ ...f, pduId: 95 + i, pduName: `C01-PDU-${f.feed}`, sourceId: null, sourceName: null, breakerId: null, breaker: null, paths: [], freeOutlets: [{ id: 750 + i, name: "Outlet 1" }] })),
  devices: [{ id: 35, name: "SRV-C01", itemClass: "server", status: "planned", supplies: ["A", "B"].map((feed, i) => ({ inletId: 351 + i, inlet: `PSU${i + 1}`, feed, linkId: null, sourceId: null, sourceName: null, outletId: null, outlet: null, linkStatus: null })) }],
};
const LINK = { id: 40, sourceItemId: 1, sourceItemName: "GEN-1", sourceItemClass: "generator", sourcePortId: 11, sourcePortName: "Output 1", loadItemId: 2, loadItemName: "UPS-1", loadItemClass: "ups", loadPortId: 21, loadPortName: "Inlet 1", feed: "A", status: "installed" };
const gen = { id: 1, name: "GEN-1", itemClass: "generator", status: "installed" };

beforeEach(() => {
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
      const [url = "", search = ""] = full.split("?");
      const query = new URLSearchParams(search);
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      if (method !== "GET") calls.push({ method, url: full, body });

      if (url === "/api/locations/tree") return json([]);
      if (url === "/api/power/chain") return json(chain());
      if (url === "/api/power/racks") return json(RACKS);
      if (url === "/api/power/racks/9") return json(RACK);
      if (url === "/api/power/racks/10") return json(NEW_RACK);
      if (url === "/api/power/racks/11") return json({ ...NEW_RACK, id: 11, name: "C02", feeds: [], devices: [] });
      if (url === "/api/power/warnings") {
        return json([{ kind: "same_ups", severity: "critical", itemId: 9, itemName: "B05", itemClass: "cabinet", cabinetId: null, cabinetName: null, locationPath: "HQ › Data Hall 1", message: "A and B both on UPS-1", relatedItemIds: [2] }]);
      }
      if (url === "/api/power/trace") return json({ paths: [] });
      if (url === "/api/power/ports") return json(ports(Number(query.get("itemId"))));
      if (url.startsWith("/api/power/links") && method === "GET") return json([]);
      if (url === "/api/power/links/40") return json({ ...LINK, ...body });
      if (url === "/api/power/links/60") return json(null, 204);
      if (url === "/api/power/links/92") return json(null, method === "DELETE" ? 204 : 200);
      if (url === "/api/power/links" && method === "POST") {
        return json({ id: 900, ...body, sourceItemName: "A01-PDU-A", sourceItemClass: "rack_pdu", sourcePortName: "Outlet 2", loadItemName: "SRV-NEW", loadItemClass: "server", loadPortName: "PSU1" }, 201);
      }
      if (url === "/api/power/sources") {
        return json([{ id: 6, name: "A01-PDU-A", itemClass: "rack_pdu", status: "installed", cabinetId: 8, cabinetName: "A01", locationPath: "HQ › Data Hall 1", outlets: 2, freeOutlets: 1 }]);
      }
      if (url === "/api/items") {
        const of = query.get("class");
        if (of) return json({ items: chain().filter((x) => x.itemClass === of).map((x) => ({ id: x.itemId, name: x.name, itemClass: of, status: "installed" })), total: 0, page: 1, pageSize: 200 });
        return json({ items: [{ id: 30, name: "SRV-NEW", itemClass: "server", status: "planned", cabinetId: 8, cabinetName: "A01" }], total: 1, page: 1, pageSize: 50 });
      }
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

test("the page opens with the chain down to the floor PDUs, the warnings and both loads", async () => {
  renderAt("/power");
  const list = await screen.findByRole("list", { name: "Power chain" });
  await within(list).findByRole("link", { name: /FPDU-2/ });
  expect(within(list).getAllByRole("link").map((a) => a.textContent)).toEqual(["GEN-1", "UPS-143 %", "FPDU-136 %", "UPS-2", "FPDU-2"]);
  expect(await screen.findByText("A and B both on UPS-1")).toBeTruthy();
  // a warning is ticked, then solved in the pop-up of its rack
  expect(button("Connect").disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "Tick B05" }));
  fireEvent.click(button("Connect"));
  await screen.findByRole("heading", { name: "Edit B05" });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  const load = screen.getByRole("table", { name: "Load" });
  expect(within(load).getByText("86 / 200 kW")).toBeTruthy();
  expect(within(load).getByText("162 / 200 kW").parentElement!.className).toContain("usage-warn");
  expect(within(load).getByText("100 / 150 kVA")).toBeTruthy();
  expect(within(load).queryByText("GEN-1")).toBeNull();
});

test("a floor PDU opens to its breakers, as in the asset tree", async () => {
  renderAt("/power");
  const list = await screen.findByRole("list", { name: "Power chain" });
  const names = () => within(list).getAllByRole("link").map((a) => a.textContent);
  fireEvent.click(await within(list).findByRole("button", { name: "Expand FPDU-1" }));
  expect((await within(list).findByRole("link", { name: /^Breaker 1\s*A01$/ })).getAttribute("href")).toBe("/power?rack=8");
  fireEvent.click(within(list).getByRole("button", { name: /^Breaker 2\s*Free$/ }));
  await waitFor(() => expect((screen.getByLabelText("Feed A breaker") as HTMLSelectElement).value).toBe("42"));
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  // a closed UPS takes its floor PDUs with it
  fireEvent.click(within(list).getByRole("button", { name: "Collapse UPS-1" }));
  expect(names()).toEqual(["GEN-1", "UPS-143 %", "UPS-2", "FPDU-2"]);
  fireEvent.click(within(list).getByRole("button", { name: "Expand UPS-1" }));

  // opening one at the right opens it here too; a second click folds it
  fireEvent.click(within(list).getByRole("button", { name: "Collapse FPDU-1" }));
  expect(within(list).queryByText("Breaker 1")).toBeNull();
  fireEvent.click(within(list).getByRole("link", { name: /FPDU-1/ }));
  await within(list).findByText("Breaker 1");
  fireEvent.click(within(list).getByRole("link", { name: /FPDU-1/ }));
  expect(within(list).queryByText("Breaker 1")).toBeNull();
});

test("finding a device leads to its rack", async () => {
  renderAt("/power");
  fireEvent.change(await screen.findByLabelText("Find"), { target: { value: "SRV" } });
  const hit = await screen.findByRole("link", { name: /SRV-NEW/ });
  expect(hit.getAttribute("href")).toBe("/power?rack=8");
});

test("a free breaker connects a rack: the partner comes on the other feed and the servers are plugged in", async () => {
  renderAt("/power?item=4");
  const table = await screen.findByRole("table", { name: "Breakers" });
  expect((await within(table).findByRole("link", { name: "A01" })).getAttribute("href")).toBe("/power?rack=8");
  expect(within(table).getByText("0.65 kW")).toBeTruthy();
  // a breaker, its rack and its rack PDU; following a name does not tick the line
  expect([...within(table).getByText("0.65 kW").closest("tr")!.cells].map((c) => c.textContent)).toEqual(["", "1", "A01", "A01-PDU-A", "0.65 kW"]);
  expect(within(table).queryByRole("button")).toBeNull();
  fireEvent.click(within(table).getByRole("checkbox", { name: "Tick Breaker 2" }));
  expect(button("Disconnect").disabled).toBe(true);
  fireEvent.click(button("Connect"));

  const dialog = await screen.findByRole("dialog");
  const value = (label: string) => (within(dialog).getByLabelText(label) as HTMLSelectElement).value;
  // both feeds are there before the rack is chosen
  await waitFor(() => expect([value("Feed A floor PDU"), value("Feed A breaker"), value("Feed B floor PDU"), value("Feed B breaker")]).toEqual(["4", "42", "5", "52"]));
  const go = () => within(dialog).getByRole("button", { name: "Connect" }) as HTMLButtonElement;
  expect(go().disabled).toBe(true);
  const rack = within(dialog).getByLabelText("Rack") as HTMLSelectElement;
  expect([...rack.querySelectorAll("optgroup")].map((g) => `${g.label}: ${[...g.children].map((o) => o.textContent).join(", ")}`)).toEqual(["Not connected: C01, C02  (no rack PDU)", "Connected: A01, B05"]);

  // a rack that has power shows its own feeds: nothing moves by accident
  fireEvent.change(rack, { target: { value: "9" } });
  await waitFor(() => expect(value("Feed B floor PDU")).toBe("4"));
  expect(within(dialog).getByText("A and B both on UPS-1")).toBeTruthy();
  // one without rack PDUs leads to Add item
  fireEvent.change(rack, { target: { value: "11" } });
  expect((await within(dialog).findAllByRole("link", { name: "Add rack PDU" }))[0]!.getAttribute("href")).toBe("/assets/new?cabinetId=11");

  fireEvent.change(rack, { target: { value: "10" } });
  await waitFor(() => expect(go().disabled).toBe(false));
  expect(value("Feed A breaker")).toBe("42");
  expect(calls).toEqual([]);
  fireEvent.click(go());
  await waitFor(() => expect(calls).toEqual([{ method: "PUT", url: "/api/power/racks/10", body: {
    feeds: [{ pduId: 95, sourceId: 4, breakerId: 42 }, { pduId: 96, sourceId: 5, breakerId: 52 }],
    supplies: [{ deviceId: 35, inletId: 351, linkId: null, outletId: 750 }, { deviceId: 35, inletId: 352, linkId: null, outletId: 751 }],
  } }]));
  // the page behind has not moved
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("table", { name: "Breakers" })).toBeTruthy();
});

test("a UPS on the Power page: the way to it, its outlets only, found by name and disconnected by tick", async () => {
  renderAt("/power?item=3");
  const table = within(await screen.findByRole("table", { name: "Outlets" }));
  expect((await table.findByRole("link", { name: "FPDU-2" })).getAttribute("href")).toBe("/power?item=5");
  expect(table.queryByText("Inlet 1")).toBeNull();
  expect(await screen.findByRole("table", { name: "Fed from" })).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText("Outlet or asset"), { target: { value: "nothing" } });
  expect(table.getByText("No match")).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText("Outlet or asset"), { target: { value: "fpdu" } });
  fireEvent.click(table.getByRole("checkbox", { name: "Tick all" }));
  fireEvent.click(button("Disconnect"));
  const ask = within(await screen.findByRole("dialog", { name: "Disconnect port" }));
  expect(ask.getByText("Output 1")).toBeTruthy();
  fireEvent.click(ask.getByRole("button", { name: "Disconnect" }));
  await waitFor(() => expect(calls.map((c) => [c.method, c.url])).toEqual([["DELETE", "/api/power/links/60"]]));
});

test("breakers are found by their rack, and a generator has no way to show", async () => {
  const { unmount } = renderAt("/power?item=4");
  const table = within(await screen.findByRole("table", { name: "Breakers" }));
  await table.findByRole("link", { name: "A01" });
  fireEvent.change(screen.getByPlaceholderText("Breaker or rack"), { target: { value: "a01" } });
  expect(table.queryByText("Free")).toBeNull();
  expect(table.getByRole("link", { name: "A01" })).toBeTruthy();
  unmount();
  renderAt("/power?item=1");
  await screen.findByRole("table", { name: "Outlets" });
  expect(screen.queryByRole("table", { name: "Fed from" })).toBeNull();
});

test("a viewer reads the Power page without boxes and buttons", async () => {
  setSession(testSession("viewer"));
  for (const [at, table] of [["/power", "Warnings"], ["/power?item=4", "Breakers"]] as const) {
    const { unmount } = renderAt(at);
    await screen.findByRole("table", { name: table });
    await screen.findAllByRole("link", { name: /B05|^A01$/ });
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
    unmount();
  }
});

test("Connect rack is on every view and opens over it", async () => {
  for (const at of ["/power", "/power?rack=9", "/power?item=4"]) {
    const { unmount } = renderAt(at);
    fireEvent.click(await screen.findByRole("button", { name: "Connect rack" }));
    await screen.findByRole("heading", { name: "Connect rack" });
    unmount();
  }
});

test("a rack is read first; Edit changes breakers and outlets together, and only Save saves", async () => {
  renderAt("/power?rack=9");
  const feeds = await screen.findByRole("table", { name: "Feeds" });
  expect(within(feeds).getAllByRole("link", { name: "UPS-1" }).every((a) => a.className.includes("text-crit"))).toBe(true);
  expect(within(feeds).getByText("Breaker 6")).toBeTruthy();
  expect(within(screen.getByRole("table", { name: "Devices" })).getByText("Outlet 1")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  const dialog = await screen.findByRole("dialog");
  const pdu = (await within(dialog).findByLabelText("Feed B floor PDU")) as HTMLSelectElement;
  await waitFor(() => expect(pdu.value).toBe("4"));
  const save = () => within(dialog).getByRole("button", { name: "Save" }) as HTMLButtonElement;
  expect(save().disabled).toBe(true);
  await within(dialog).findByText("A and B both on UPS-1");

  // the first free breaker of the other floor PDU is filled in, and the conflict is gone at once
  fireEvent.change(pdu, { target: { value: "5" } });
  await waitFor(() => expect((within(dialog).getByLabelText("Feed B breaker") as HTMLSelectElement).value).toBe("52"));
  expect(within(dialog).queryByText("A and B both on UPS-1")).toBeNull();
  fireEvent.change(within(dialog).getByLabelText("Outlet for SRV-NEW PSU2"), { target: { value: "701" } });
  expect(calls).toEqual([]);
  fireEvent.click(save());
  await waitFor(() => expect(calls).toEqual([{ method: "PUT", url: "/api/power/racks/9", body: { feeds: [{ pduId: 91, sourceId: 5, breakerId: 52 }], supplies: [{ deviceId: 30, inletId: 302, linkId: null, outletId: 701 }] } }]));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

const showPorts = (id: number, name: string, itemClass: string, cabinetId: number | null = null) =>
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><PortsView item={{ id, name, itemClass, status: "installed", cabinetId }} /></MemoryRouter></QueryClientProvider>);
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

test("everything in a rack opens the same pop-up from the asset's Power tab", async () => {
  showPorts(30, "SRV-NEW", "server", 9);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Tick PSU1" }));
  expect(screen.queryByLabelText("Show")).toBeNull(); // two plugs need no filter
  expect(screen.queryByRole("columnheader", { name: "Load" })).toBeNull();
  fireEvent.click(button("Connect"));
  await screen.findByRole("heading", { name: "Edit B05" });
});

test("ports of a floor PDU: one tick connects, ticks disconnect, and only what the filter shows counts", async () => {
  showPorts(4, "FPDU-1", "floor_pdu");
  const table = within(await screen.findByRole("table", { name: "Ports" }));
  const line = (await table.findByRole("link", { name: "A01-PDU-A" })).closest("tr")!;
  expect([...line.cells].map((c) => c.textContent)).toEqual(["", "Breaker 1", "—", "A01-PDU-A", "Inlet 1", "A", "0.65 kW", "Installed"]);
  expect(["Connect", "Disconnect", "Clear"].map((b) => button(b).disabled)).toEqual([true, true, true]);

  // a free one has nothing to disconnect; the pop-up starts with its breaker
  fireEvent.click(table.getByText("Breaker 2"));
  expect(["Connect", "Disconnect"].map((b) => button(b).disabled)).toEqual([false, true]);
  fireEvent.click(button("Connect"));
  const connect = await screen.findByRole("dialog", { name: "Connect rack" });
  fireEvent.click(within(connect).getByRole("button", { name: "Cancel" }));

  fireEvent.click(table.getByRole("checkbox", { name: "Tick all" }));
  expect(screen.getByText("2 ticked")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Show"), { target: { value: "free" } });
  expect(screen.getByText("1 ticked")).toBeTruthy();
  expect(table.queryByText("Breaker 1")).toBeNull();
  fireEvent.change(screen.getByLabelText("Show"), { target: { value: "" } });
  fireEvent.change(screen.getByLabelText("Search"), { target: { value: "a01" } });
  expect(table.queryByText("Breaker 2")).toBeNull();
  fireEvent.change(screen.getByLabelText("Search"), { target: { value: "" } });

  // both ticked: only the one that is connected is asked about and sent
  fireEvent.click(button("Disconnect"));
  const ask = within(await screen.findByRole("dialog", { name: "Disconnect port" }));
  expect(ask.getByText("Breaker 1")).toBeTruthy();
  expect(ask.getByText("A01-PDU-A")).toBeTruthy();
  fireEvent.click(ask.getByRole("button", { name: "Disconnect" }));
  await waitFor(() => expect(calls.map((c) => [c.method, c.url])).toEqual([["DELETE", "/api/power/links/40"]]));
  await waitFor(() => expect(screen.getByText("0 ticked")).toBeTruthy());
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a viewer sees the ports without boxes and buttons", async () => {
  setSession(testSession("viewer"));
  showPorts(4, "FPDU-1", "floor_pdu");
  expect(await screen.findByText("Breaker 2")).toBeTruthy();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
  expect(screen.queryByText("0 ticked")).toBeNull();
});

test("a generator is connected with two choices: outlet and item", async () => {
  render(<QueryClientProvider client={new QueryClient()}><LinkDialog item={gen} side="feeds" onClose={() => undefined} /></QueryClientProvider>);
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getAllByRole("combobox").length).toBe(2);
  // Output 1 is taken, so Output 2 is chosen
  await waitFor(() => expect((within(dialog).getByLabelText("Outlet") as HTMLSelectElement).value).toBe("12"));
  expect((within(dialog).getByRole("option", { name: /Output 1/ }) as HTMLOptionElement).disabled).toBe(true);
  const go = within(dialog).getByRole("button", { name: "Connect" }) as HTMLButtonElement;

  await within(dialog).findByRole("option", { name: "UPS-1" });
  fireEvent.change(within(dialog).getByLabelText("Feeds"), { target: { value: "2" } });
  await within(dialog).findByText("Already fed from GEN-1");
  expect(go.disabled).toBe(true);

  // the inlet is found, and the feed is the side UPS-2 gives on
  fireEvent.change(within(dialog).getByLabelText("Feeds"), { target: { value: "3" } });
  await waitFor(() => expect(go.disabled).toBe(false));
  fireEvent.click(go);
  await waitFor(() => expect(calls.map((c) => c.body)).toEqual([{ sourceItemId: 1, sourcePortId: 12, loadItemId: 3, loadPortId: 31, feed: "B", status: "installed" }]));
});

test("an existing link keeps its inlet and feed when only the outlet changes", async () => {
  render(<QueryClientProvider client={new QueryClient()}><LinkDialog item={gen} side="feeds" link={LINK as PowerLink} onClose={() => undefined} /></QueryClientProvider>);
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: "Output 2" });
  expect((within(dialog).getByLabelText("Feeds") as HTMLSelectElement).value).toBe("2");
  fireEvent.change(within(dialog).getByLabelText("Outlet"), { target: { value: "12" } });
  const save = within(dialog).getByRole("button", { name: "Save" }) as HTMLButtonElement;
  await waitFor(() => expect(save.disabled).toBe(false));
  fireEvent.click(save);
  await waitFor(() => expect(calls).toEqual([{ method: "PUT", url: "/api/power/links/40", body: { sourceItemId: 1, sourcePortId: 12, loadItemId: 2, loadPortId: 21, feed: "A", status: "installed" } }]));
});
