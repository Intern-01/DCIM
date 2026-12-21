import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "./App";
import { NAV_TABS } from "./layout/TopBar";
import { routes } from "./routes";

const TREE = [
  {
    id: 1, code: "HQ", name: "HQ Data Centre", level: "site", spaceType: "other", canContainAssets: false, status: "active", itemCount: 0,
    children: [
      { id: 4, code: "DH1", name: "Data Hall 1", level: "room", spaceType: "white", canContainAssets: true, status: "active", itemCount: 271, children: [] },
      { id: 5, code: "UPS", name: "UPS Room", level: "room", spaceType: "grey", canContainAssets: true, status: "active", itemCount: 5, children: [] },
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
      if (url.includes("/api/devices")) return json([{ enabled: true, commStatus: "online" }, { enabled: true, commStatus: "offline" }]);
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

test("the landing page is the dashboard (phase 13)", async () => {
  renderAt("/");
  expect(await screen.findByRole("heading", { level: 1, name: "Dashboard" }, { timeout: 5000 })).toBeTruthy();
  expect(await screen.findByRole("navigation", { name: "Dashboard sections" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "DCIM" })).toBeTruthy();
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
    expect(await screen.findByRole("heading", { level: 1, name: titles[tab.label] })).toBeTruthy();
    expect(within(nav).getByRole("link", { name: tab.label }).className).toContain("active");
  }
});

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
  const room = (await screen.findByLabelText("Room")) as HTMLSelectElement;
  expect(await within(room).findByRole("option", { name: "Data Hall 1" })).toBeTruthy();
  expect(within(room).getAllByRole("option")).toHaveLength(2);
  expect(await screen.findByText(/1 \/ 2 online/)).toBeTruthy();
  expect(await screen.findByText(/API Online/)).toBeTruthy();
});
