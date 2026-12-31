import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import type { ComponentProps } from "react";
import { afterEach, expect, test, vi } from "vitest";

import type { SceneObject } from "../api";

import { RackList as Controlled } from "./RackList";

/** The list with its search text kept here, as the page keeps it. */
function RackList(props: Omit<ComponentProps<typeof Controlled>, "search" | "onSearch">) {
  const [search, setSearch] = useState("");
  return <Controlled {...props} search={search} onSearch={setSearch} />;
}

const rack = (id: number, name: string, tiles: string, measuredKw: number | null, usedPct: number) =>
  ({ id, name, tiles, itemClass: "cabinet", rack: { measuredKw, usedPct } }) as unknown as SceneObject;
const RACKS = [rack(1, "A02", "F4–F5", 3.8, 10), rack(2, "A01", "E10–E11", null, 30), rack(3, "B01", "E9–E10", 4.1, 20)];
const names = () => within(screen.getByRole("table", { name: "Racks" })).getAllByRole("row").slice(1).map((r) => r.querySelector("td")!.textContent);
afterEach(cleanup);

test("the rack list has a count, a search box and headings that sort; a new colour mode starts with its own order", () => {
  const onSelect = vi.fn();
  const props = { racks: RACKS, selectedId: null, onSelect };
  const { rerender } = render(<RackList {...props} mode="status" />);
  expect(screen.getByRole("heading", { name: "Racks (3)" })).toBeTruthy();
  expect(names()).toEqual(["A01", "A02", "B01"]);

  fireEvent.click(screen.getByRole("button", { name: "kW" }));
  expect(names()).toEqual(["B01", "A02", "A01"]); // highest first, nothing measured last
  fireEvent.click(screen.getByRole("button", { name: "kW" }));
  expect(names()).toEqual(["A02", "B01", "A01"]);
  fireEvent.click(screen.getByRole("button", { name: "Tile" }));
  expect(names()).toEqual(["B01", "A01", "A02"]); // E9 before E10

  rerender(<RackList {...props} mode="space" />);
  expect(names()).toEqual(["A01", "B01", "A02"]);

  fireEvent.change(screen.getByLabelText("Search racks"), { target: { value: "b0" } });
  expect(names()).toEqual(["B01"]);
  fireEvent.click(screen.getByRole("button", { name: "B01" }));
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(RACKS[2]);
  fireEvent.change(screen.getByLabelText("Search racks"), { target: { value: "zz" } });
  expect(screen.getByText("No match")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Racks (0 of 3)" })).toBeTruthy();
});

test("while a make or model is found the list shows only those racks, most first, with Found in place of the value", () => {
  const found = new Map([
    [1, { cabinetId: 1, count: 2, models: [{ name: "NetApp FAS8300", count: 2 }] }],
    [3, { cabinetId: 3, count: 5, models: [{ name: "NetApp DS224C", count: 5 }] }],
  ]);
  render(<Controlled racks={RACKS} mode="space" selectedId={null} onSelect={vi.fn()} search="netapp" onSearch={vi.fn()} found={found} />);
  expect(screen.getByRole("heading", { name: "Racks (2 of 3)" })).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Found" })).toBeTruthy();
  expect(screen.queryByRole("columnheader", { name: "U used %" })).toBeNull();
  expect(names()).toEqual(["B01", "A02"]);
  expect(screen.getByRole("button", { name: "B01" }).closest("tr")!.textContent).toBe("B01E9–E105");
});

test("a legend line that was clicked leaves only its racks in the list", () => {
  render(<RackList racks={RACKS} mode="status" selectedId={null} onSelect={vi.fn()} only={new Set([2])} />);
  expect(screen.getByRole("heading", { name: "Racks (1 of 3)" })).toBeTruthy();
  expect(names()).toEqual(["A01"]);
});
