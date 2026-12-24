import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { setSession } from "@/shared/api/session";
import { testSession } from "@/test-setup";

import { App } from "./App";
import { NAV_TABS } from "./layout/TopBar";
import { routes } from "./routes";

const TREE = [
  {
    id: 1, code: "HQ", name: "HQ Data Centre", level: "site", spaceType: "other", canContainAssets: false, status: "active", itemCount: 0, rackCount: 0,
    children: [
      { id: 4, code: "DH1", name: "Data Hall 1", level: "room", spaceType: "white", canContainAssets: true, status: "active", itemCount: 271, rackCount: 20, children: [] },
      { id: 5, code: "UPS", name: "UPS Room", level: "room", spaceType: "grey", canContainAssets: true, status: "active", itemCount: 5, rackCount: 0, children: [] },
    ],
  },
];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/locations/tree")) return json(TREE);
      if (url.includes("/api/health")) return json({ status: "Healthy", durationMs: 1, checks: [{ name: "postgres", status: "Healthy" }] });
      if (url.includes("/api/items?") && url.includes("search=ups")) {
        return json({ items: [{ id: 30, name: "UPS-1", itemClass: "ups", cabinetName: null, locationPath: "HQ Data Centre › UPS Room" }], total: 12, page: 1, pageSize: 8 });
      }
      if (url.includes("/api/models?") && url.includes("search=ups")) return json({ items: [{ id: 9, name: "Galaxy UPS", makeName: "APC", itemClass: "ups" }], total: 1, page: 1, pageSize: 4 });
      if (url.includes("/api/devices")) return json({ enabled: 2, online: 1 });
      return json({ title: "Not Found", status: 404 }, 404);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderAt(path: string) {
  return render(<App router={createMemoryRouter(routes, { initialEntries: [path] })} />);
}

test("the landing page is the floor map, the first tab", async () => {
  renderAt("/");
  expect(await screen.findByRole("heading", { level: 1, name: "Floor map" }, { timeout: 5000 })).toBeTruthy();
  const nav = screen.getByRole("navigation", { name: "Main" });
  expect(within(nav).getAllByRole("link")[0]?.textContent).toBe("Visualization");
  expect(screen.getByRole("link", { name: "RoyceDC" })).toBeTruthy();
});

test("the top bar has the eight tabs and each one navigates", async () => {
  renderAt("/visualization");
  const nav = screen.getByRole("navigation", { name: "Main" });
  expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(NAV_TABS.map((t) => t.label));

  const titles: Record<string, string> = {
    Dashboard: "Dashboard", Visualization: "Floor map", Assets: "Assets", Power: "Power",
    Monitoring: "Monitoring", Events: "Events", Reports: "Reports", Settings: "Settings",
  };
  for (const tab of NAV_TABS) {
    fireEvent.click(within(nav).getByRole("link", { name: tab.label }));
    expect(await screen.findByRole("heading", { level: 1, name: titles[tab.label] }, { timeout: 5000 })).toBeTruthy();
    expect(within(nav).getByRole("link", { name: tab.label }).className).toContain("active");
  }
}, 20_000); // loads every screen of the app: about 4 s alone, more beside the other test files

test("sub-tabs switch the settings section", async () => {
  renderAt("/settings");
  const tabs = await screen.findByRole("navigation", { name: "Settings sections" });
  expect(within(tabs).getByRole("link", { name: "Locations" }).className).toContain("active");
  fireEvent.click(within(tabs).getByRole("link", { name: "Audit log" }));
  // each settings screen draws its own tab strip, so look it up again
  expect(await screen.findByRole("heading", { level: 2, name: "Audit log" })).toBeTruthy();
  const strip = screen.getByRole("navigation", { name: "Settings sections" });
  expect(within(strip).getByRole("link", { name: "Audit log" }).className).toContain("active");
  expect(within(strip).getByRole("link", { name: "Locations" }).className).not.toContain("active");
});

test("the room picker lists rooms from the location tree and the status bar counts devices", async () => {
  renderAt("/visualization");
  await waitFor(() => expect(screen.getByLabelText("Location").textContent).not.toBe(""));
  fireEvent.click(screen.getByLabelText("Location")); // one box: none in the top bar
  const panel = within(await screen.findByRole("dialog", { name: "Choose location" }));
  const room = panel.getByLabelText("Room") as HTMLSelectElement;
  expect(within(room).getByRole("option", { name: "Data Hall 1" })).toBeTruthy();
  expect(within(room).getAllByRole("option")).toHaveLength(3); // two rooms and the empty one
  fireEvent.click(panel.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog", { name: "Choose location" })).toBeNull();
  expect(await screen.findByText(/1 \/ 2 online/)).toBeTruthy();
  expect(await screen.findByText(/API Online/)).toBeTruthy();
});

test("the top search finds assets, locations and models; only an administrator gets the models", async () => {
  renderAt("/dashboard");
  const box = screen.getByRole("combobox", { name: "Search" });
  fireEvent.change(box, { target: { value: "ups" } });
  const list = await screen.findByRole("listbox");
  await waitFor(() => expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual(["UPS-1UPSUPS Room", "UPS RoomRoomHQ Data Centre", "Galaxy UPSUPSAPC"]));
  expect([...list.querySelectorAll(".dropdown-head")].map((h) => h.textContent)).toEqual(["Assets12 matches", "Locations", "Models"]);

  // a location opens the list of what is in it
  fireEvent.keyDown(box, { key: "ArrowDown" });
  fireEvent.keyDown(box, { key: "Enter" });
  expect(await screen.findByRole("heading", { level: 1, name: "Assets" }, { timeout: 5000 })).toBeTruthy();
  expect(localStorage.getItem("dcim.location")).toBe("5");

  cleanup();
  setSession(testSession("editor"));
  renderAt("/dashboard");
  fireEvent.change(screen.getByRole("combobox", { name: "Search" }), { target: { value: "ups" } });
  await waitFor(() => expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["UPS-1UPSUPS Room", "UPS RoomRoomHQ Data Centre"]));
});
