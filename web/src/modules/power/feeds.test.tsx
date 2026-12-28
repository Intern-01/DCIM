import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, test, vi } from "vitest";

import { DownstreamTables } from "./components/PowerViews";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const rack = (cabinetId: number, name: string, feeds: string[], losesPower: boolean) => ({ cabinetId, name, locationId: 4, locationName: "Hall", feeds, items: 3, losesPower });
const server = (itemId: number, losesPower: boolean) => ({ itemId, name: `SRV-${itemId}`, itemClass: "server", status: "installed", cabinetId: 1, cabinetName: "A01", depth: 3, feed: "A", losesPower, budgetW: 500 });

async function show(itemClass: string) {
  const body = { itemId: 9, name: "X", itemClass, items: [server(1, false), server(2, true)], racks: [rack(1, "A01", ["A"], false), rack(2, "B05", ["A", "B"], true)], budgetW: 1000, budgetLostW: 500 };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } })));
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><DownstreamTables compact currentRoomId={4} itemId={9} /></MemoryRouter></QueryClientProvider>);
  await screen.findByText("A01");
  return ["A01", "B05"].map((n) => screen.getByText(n).closest("tr")!.textContent);
}

test("a UPS says which racks keep their power, a generator only which racks there are", async () => {
  expect(await show("ups")).toEqual(["A01APower on", "B05A, BPower off"]);
  expect(screen.getByRole("columnheader", { name: "If UPS fails" })).toBeTruthy();
  expect(screen.getByText("Devices affected").closest("tr")!.textContent).toBe("Devices affected1");
  cleanup();
  expect(await show("generator")).toEqual(["A013", "B053"]); // rack and items
  expect(screen.queryByText("Feed")).toBeNull();
  expect(screen.queryByText("Devices affected")).toBeNull();
});
