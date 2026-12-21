import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";

import { gridLabels } from "../geometry";

const TREE = [{ id: 4, code: "DH1", name: "Data Hall 1", level: "room", spaceType: "white", canContainAssets: true, status: "active", itemCount: 3, children: [] }];
const GRID = { cols: 10, rows: 8, tileSizeM: 0.6, lengthM: 6, widthM: 4.8, originCorner: "top_left", ...gridLabels(10, 8, "top_left") };
const A01 = {
  id: 13, name: "A01", itemClass: "cabinet", status: "installed", makeName: "APC", modelName: "NetShelter", customer: null,
  gridCol: 2, gridRow: 1, rotationDeg: 0, footprintCols: 1, footprintRows: 2, widthMm: 600, depthMm: 1200, heightMm: 1991, tiles: "C2–C3",
  commStatus: "none", alarm: { state: "none", count: 0 },
  rack: { totalU: 42, usedU: 10, usedPct: 23.8, budgetedKw: 1.5, measuredKw: 4.2, powerLimitKw: 6, budgetPct: 25, measuredPct: 70, maxInletTempC: 23.9, rowName: "A", aisleType: null, itemCount: 11, sensorCount: 1 },
};
const C01 = { id: 276, name: "C01", itemClass: "cabinet", status: "planned", makeName: "APC", modelName: "NetShelter", modelId: 1, rowName: "C", customer: null, footprint: { cols: 1, rows: 2, widthMm: 600, depthMm: 1200 } };

let placed: Array<Record<string, unknown>> = [];
let calls: Array<{ method: string; url: string; body: unknown }> = [];
/** When set, every placement is refused with this message (a rule only the server knows). */
let refusal: string | null = null;

function json(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  placed = [];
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
      if (url.endsWith("/api/floorplans/4/scene")) return json({ roomId: 4, roomName: "Data Hall 1", spaceType: "white", grid: GRID, background: null, objects: [A01, ...placed], unplacedCount: placed.length ? 0 : 1, generatedAt: "2026-12-21T00:00:00Z", environment: null });
      if (url.endsWith("/api/floorplans/4/unplaced")) return json(placed.length ? [] : [C01]);
      if (url.endsWith("/api/floorplans/4/placements") && method === "POST") {
        if (refusal) return json({ title: "Conflict", status: 409, detail: refusal }, 409);
        if (body.gridCol === 2 && body.gridRow === 1) return json({ title: "Conflict", status: 409, detail: "C2–C3 is taken: it overlaps A01 (C2–C3)." }, 409);
        placed = [{ ...A01, id: 276, name: "C01", status: "planned", gridCol: body.gridCol, gridRow: body.gridRow, rotationDeg: body.rotationDeg, tiles: "F5–F6", rack: undefined }];
        return json({ itemId: 276, name: "C01", itemClass: "cabinet", roomId: 4, gridCol: body.gridCol, gridRow: body.gridRow, rotationDeg: body.rotationDeg, footprintCols: 1, footprintRows: 2, tiles: "F5–F6", created: false });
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
