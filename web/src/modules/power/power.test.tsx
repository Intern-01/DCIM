import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";

import type { TreeNode } from "./api";
import { defaultOpen, treeRows } from "./pages/PowerPage";

// ---------------------------------------------------------------- fixtures
const n = (itemId: number, name: string, itemClass: string, children: TreeNode[] = [], extra: Partial<TreeNode> = {}): TreeNode => ({
  itemId, name, itemClass, status: "installed", cabinetId: null, cabinetName: null, linkId: itemId * 10, feed: "A", linkStatus: "installed",
  sourcePortName: "Out 1", loadPortName: "In 1", budgetW: 500, capacityKw: null, measuredKw: null, loads: 0, children, ...extra,
});

// GEN-1 → UPS-1 → FPDU-1 → A01-PDU-A → SRV-A01-01 (and SRV-A01-01 again under the B side)
const tree = (): TreeNode[] => [
  n(1, "GEN-1", "generator", [
    n(2, "UPS-1", "ups", [n(4, "FPDU-1", "floor_pdu", [n(6, "A01-PDU-A", "rack_pdu", [n(20, "SRV-A01-01", "server")])])], { capacityKw: 200, loads: 1 }),
    n(3, "UPS-2", "ups", [n(5, "FPDU-2", "floor_pdu", [n(7, "A01-PDU-B", "rack_pdu", [n(20, "SRV-A01-01", "server", [], { feed: "B" })])])], { feed: "B", loads: 1 }),
  ], { linkId: null, feed: null, sourcePortName: null, loadPortName: null, capacityKw: 400, loads: 1 }),
];

test("tree opens down to the floor PDUs by default; rack PDUs stay closed", () => {
  const roots = tree();
  const open = defaultOpen(roots);
  expect([...open].sort()).toEqual(["1", "1/2", "1/2/4", "1/3", "1/3/5"]);
  const rows = treeRows(roots, open);
  expect(rows.map((r) => r.node.name)).toEqual(["GEN-1", "UPS-1", "FPDU-1", "A01-PDU-A", "UPS-2", "FPDU-2", "A01-PDU-B"]);
  expect(rows.map((r) => r.depth)).toEqual([0, 1, 2, 3, 1, 2, 3]);
  expect(rows.find((r) => r.node.name === "A01-PDU-A")).toMatchObject({ hasChildren: true, open: false });
});

test("searching the tree shows each match with its parents, opened", () => {
  const rows = treeRows(tree(), new Set(), "srv-a01");
  // the server is under both feeds: both paths show, keyed by path
  expect(rows.filter((r) => r.match).map((r) => r.key)).toEqual(["1/2/4/6/20", "1/3/5/7/20"]);
  expect(rows).toHaveLength(9);
  expect(treeRows(tree(), new Set(), "nothing")).toEqual([]);
});

// ---------------------------------------------------------------- screen
let calls: Array<{ method: string; url: string; body: unknown }> = [];

function json(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const ports = (itemId: number) =>
  itemId === 6
    ? [
        { id: 61, name: "Inlet 1", portIndex: 1, kind: "inlet", connector: null, budgetedW: null, linkId: 40, otherItemId: 4, otherItemName: "FPDU-1", otherPortName: "Breaker 1", feed: "A", linkStatus: "installed" },
        { id: 62, name: "Outlet 1", portIndex: 1, kind: "outlet", connector: "C13", budgetedW: null, linkId: 200, otherItemId: 20, otherItemName: "SRV-A01-01", otherPortName: "PSU1", feed: "A", linkStatus: "installed" },
        { id: 63, name: "Outlet 2", portIndex: 2, kind: "outlet", connector: "C13", budgetedW: null, linkId: null, otherItemId: null, otherItemName: null, otherPortName: null, feed: null, linkStatus: null },
      ]
    : itemId === 30
      ? [
          { id: 301, name: "PSU1", portIndex: 1, kind: "inlet", connector: "C14", budgetedW: null, linkId: null, otherItemId: null, otherItemName: null, otherPortName: null, feed: null, linkStatus: null },
          { id: 302, name: "PSU2", portIndex: 2, kind: "inlet", connector: "C14", budgetedW: null, linkId: null, otherItemId: null, otherItemName: null, otherPortName: null, feed: null, linkStatus: null },
        ]
      : [];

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
      if (url === "/api/power/tree") return json({ roots: tree(), links: 8 });
      if (url === "/api/power/warnings") {
        return json([{ kind: "same_ups", severity: "critical", itemId: 9, itemName: "B05", itemClass: "cabinet", cabinetId: null, cabinetName: null, locationPath: "HQ › Data Hall 1", message: "A and B both on UPS-1", relatedItemIds: [2] }]);
      }
      if (url === "/api/power/trace/20") {
        const hop = (itemId: number, name: string, itemClass: string, src: string | null, load: string | null) => ({ itemId, name, itemClass, status: "installed", linkId: src ? itemId : null, sourcePortName: src, loadPortName: load, linkStatus: src ? "installed" : null });
        return json({
          itemId: 20, name: "SRV-A01-01", itemClass: "server",
          paths: [
            { feed: "A", upsId: 2, upsName: "UPS-1", planned: false, hops: [hop(20, "SRV-A01-01", "server", null, null), hop(6, "A01-PDU-A", "rack_pdu", "Outlet 1", "PSU1"), hop(4, "FPDU-1", "floor_pdu", "Breaker 1", "Inlet 1"), hop(2, "UPS-1", "ups", "Output 1", "Input 1"), hop(1, "GEN-1", "generator", "Output 1", "Input 1")] },
          ],
        });
      }
      if (url === "/api/power/ports") return json(ports(Number(query.get("itemId"))));
      if (url === "/api/power/links" && method === "GET") return json([]);
      if (url === "/api/power/links" && method === "POST") {
        return json({ id: 900, ...body, sourceItemName: "A01-PDU-A", sourceItemClass: "rack_pdu", sourcePortName: "Outlet 2", loadItemName: "SRV-NEW", loadItemClass: "server", loadPortName: "PSU1" }, 201);
      }
      if (url === "/api/power/sources") {
        return json([{ id: 6, name: "A01-PDU-A", itemClass: "rack_pdu", status: "installed", cabinetId: 8, cabinetName: "A01", locationPath: "HQ › Data Hall 1", outlets: 2, freeOutlets: 1 }]);
      }
      if (url === "/api/items") {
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

test("power page: warnings, tree with load %, and the trace of a selected server", async () => {
  renderAt("/power");
  const chain = await screen.findByRole("table", { name: "Power chain" });
  expect(await within(chain).findByRole("button", { name: "GEN-1" })).toBeTruthy();
  // GEN-1 400 kW and UPS-1 200 kW with a 500 W budget: both 0 %; UPS-2 has no rating
  expect(within(chain).getAllByText("0 %")).toHaveLength(2);
  expect(within(chain).getByText("400.0 kW")).toBeTruthy();
  expect(await screen.findByText("A and B both on UPS-1")).toBeTruthy();
  expect(screen.getByText("A and B on one UPS")).toBeTruthy();

  // open the rack PDU, select the server: the trace shows the way up
  fireEvent.click(within(chain).getByRole("button", { name: "Expand A01-PDU-A" }));
  fireEvent.click(await within(chain).findByRole("button", { name: "SRV-A01-01" }));
  const panel = await screen.findByRole("tabpanel");
  expect(await within(panel).findByRole("link", { name: "GEN-1" })).toBeTruthy();
  expect(within(panel).getByText("Outlet 1 → PSU1")).toBeTruthy();
  expect(within(panel).getAllByRole("link").map((a) => a.textContent)).toEqual(["A01-PDU-A", "FPDU-1", "UPS-1", "GEN-1"]);
});

test("link dialog: the first free outlet and inlet are picked and the link is saved", async () => {
  renderAt("/power");
  fireEvent.click(await screen.findByRole("button", { name: "Link" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: /A01-PDU-A\s+\(1\/2 free\)/ });
  fireEvent.change(within(dialog).getAllByLabelText("Item")[0]!, { target: { value: "6" } });
  // Outlet 1 is taken, so Outlet 2 is chosen; the feed follows the PDU's own feed (A)
  await waitFor(() => expect((within(dialog).getByLabelText("Outlet") as HTMLSelectElement).value).toBe("63"));
  expect((within(dialog).getByRole("option", { name: /Outlet 1/ }) as HTMLOptionElement).disabled).toBe(true);
  expect((within(dialog).getByLabelText("Feed") as HTMLSelectElement).value).toBe("A");

  fireEvent.change(within(dialog).getByPlaceholderText("Name, serial, asset tag, IP"), { target: { value: "SRV" } });
  await within(dialog).findByRole("option", { name: /SRV-NEW/ });
  fireEvent.change(within(dialog).getByLabelText("Load item"), { target: { value: "30" } });
  await waitFor(() => expect((within(dialog).getByLabelText("Inlet") as HTMLSelectElement).value).toBe("301"));

  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
  expect(calls.find((c) => c.method === "POST")?.body).toEqual({ sourceItemId: 6, sourcePortId: 63, loadItemId: 30, loadPortId: 301, feed: "A", status: "installed" });
});
