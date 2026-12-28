import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { DataTable } from "./DataTable";
import { usePage } from "./usePage";

const COLUMNS = [{ id: "name", header: "Name", hideable: false, cell: (r: { id: number }) => `Row ${r.id}` }, { id: "x", header: "X", hideable: false, cell: () => "x" }];
let height = 0;
let resized: () => void = () => undefined;

beforeEach(() => {
  // 30 px for the heading, 40 px for every line
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => height);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return { height: this.tagName === "THEAD" ? 30 : 40 } as DOMRect;
  });
  vi.stubGlobal("ResizeObserver", class {
    constructor(run: () => void) {
      resized = run;
    }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function List({ total }: { total: number }) {
  const { page, ...paging } = usePage("");
  const all = Array.from({ length: total }, (_, i) => ({ id: i + 1 }));
  return <DataTable fill label="List" columns={COLUMNS} rows={all.slice((page - 1) * paging.pageSize, page * paging.pageSize)} rowKey={(r) => r.id} total={total} page={page} {...paging} />;
}
const shown = () => screen.getAllByText(/^Row /).map((c) => Number(c.textContent!.slice(4)));

test("a page has as many rows as fit; the first one stays in sight when the window changes", () => {
  height = 30 + 40 * 5 + 39; // five lines, and not quite a sixth
  const view = render(<List total={23} />);
  expect(shown()).toEqual([1, 2, 3, 4, 5]);
  expect(screen.getByText("1–5 of 23")).toBeTruthy();
  expect(screen.queryByRole("combobox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "3" }));
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(shown()).toEqual([16, 17, 18, 19, 20]);

  height = 30 + 40 * 10;
  act(resized);
  view.rerender(<List total={23} />);
  expect(shown()).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);

  // rows are gone: the last page there is, not an empty one
  view.rerender(<List total={8} />);
  expect(shown()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
});
