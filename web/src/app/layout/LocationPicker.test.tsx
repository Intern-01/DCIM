import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { LocationPicker } from "./LocationPicker";
import type { LocationNode } from "./locations";

const node = (id: number, name: string, level: string, children: LocationNode[] = []): LocationNode => ({
  id, name, code: name, level, spaceType: "other", canContainAssets: level === "room", status: "active", itemCount: 0, rackCount: 0, children,
});
const TREE = [node(1, "HQ", "site", [node(2, "Main", "building", [node(3, "L1", "floor", [node(4, "Hall", "room"), node(5, "Battery", "room")])]), node(6, "Annex", "building")])];

function show(props: Partial<Parameters<typeof LocationPicker>[0]>) {
  const onChange = vi.fn();
  const client = new QueryClient();
  client.setQueryData(["locations", "tree"], TREE);
  render(
    <QueryClientProvider client={client}>
      <LocationPicker aria-label="Place" pick="filter" value={null} onChange={onChange} {...props} />
      <p>elsewhere</p>
    </QueryClientProvider>,
  );
  return onChange;
}
const box = () => screen.getByLabelText("Place");
const panel = () => within(screen.getByRole("dialog", { name: "Choose location" }));
const values = () => ["Facility", "Building", "Floor", "Room"].map((l) => (panel().getByLabelText(l) as HTMLSelectElement).value);
afterEach(cleanup);

test("a room: choosing it is enough, ×, Esc and a click elsewhere change nothing", () => {
  const onChange = show({ pick: "room", value: 5 });
  expect(box().textContent).toBe("Battery");
  expect(screen.queryByRole("button", { name: "Clear location" })).toBeNull(); // these pages need a room
  for (const leave of [
    () => fireEvent.click(panel().getByRole("button", { name: "Cancel" })),
    () => fireEvent.keyDown(panel().getByLabelText("Room"), { key: "Escape" }),
    () => fireEvent.mouseDown(screen.getByText("elsewhere")),
  ]) {
    fireEvent.click(box());
    expect(values()).toEqual(["1", "2", "3", "5"]);
    fireEvent.change(panel().getByLabelText("Floor"), { target: { value: "" } });
    leave();
    expect(screen.queryByRole("dialog")).toBeNull();
  }
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(box());
  // a building without rooms is not offered, so there is one way down to the floor
  fireEvent.click(panel().getByRole("button", { name: "Clear facility" }));
  expect(values()).toEqual(["", "", "", ""]);
  expect(panel().queryByRole("button", { name: /^Clear/ })).toBeNull();
  fireEvent.change(panel().getByLabelText("Facility"), { target: { value: "1" } });
  expect(values()).toEqual(["1", "2", "3", ""]);
  fireEvent.change(panel().getByLabelText("Room"), { target: { value: "4" } });
  expect(onChange).toHaveBeenCalledExactlyOnceWith(4);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a filter: any level with Apply, and × in the box for all locations", () => {
  const onChange = show({ value: 4 });
  fireEvent.click(box());
  fireEvent.change(panel().getByLabelText("Room"), { target: { value: "" } });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(panel().getByRole("button", { name: "Apply" }));
  expect(onChange).toHaveBeenLastCalledWith(3);
  fireEvent.click(screen.getByRole("button", { name: "Clear location" }));
  expect(onChange).toHaveBeenLastCalledWith(null);
});

test("a parent: only what is allowed, never none", () => {
  const onChange = show({ pick: "parent", value: 3, allowed: new Set([1, 2, 6]) });
  fireEvent.click(box());
  expect(panel().queryByLabelText("Room")).toBeNull();
  expect(panel().queryByLabelText("Floor")).toBeNull();
  const apply = panel().getByRole("button", { name: "Apply" }) as HTMLButtonElement;
  expect(apply.disabled).toBe(true);
  fireEvent.change(panel().getByLabelText("Facility"), { target: { value: "1" } });
  fireEvent.change(panel().getByLabelText("Building"), { target: { value: "6" } });
  fireEvent.click(apply);
  expect(onChange).toHaveBeenCalledExactlyOnceWith(6);
});
