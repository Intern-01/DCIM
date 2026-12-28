import { useEffect, useLayoutEffect, useRef } from "react";

/** Height of a line in `.table-fit`, until real ones are there to measure. */
const LINE = 32;

/**
 * For the box around a table with pages: says how many rows fit in its height, now and whenever that changes.
 * The rows never scroll; the pages are turned instead.
 */
export function useFitRows(onFit?: (rows: number) => void) {
  const box = useRef<HTMLDivElement>(null);
  // the tallest line so far: pages must not change size from one to the next
  const tallest = useRef(0);
  const told = useRef(0);

  const measure = () => {
    const table = box.current?.querySelector("table");
    if (!onFit || !box.current || !table || box.current.clientHeight === 0) return;
    for (const row of table.tBodies[0]?.rows ?? []) {
      if (row.cells.length > 1) tallest.current = Math.max(tallest.current, row.getBoundingClientRect().height);
    }
    const room = box.current.clientHeight - (table.tHead?.getBoundingClientRect().height ?? 0);
    const rows = Math.max(1, Math.floor(room / (tallest.current || LINE)));
    if (rows === told.current) return;
    told.current = rows;
    onFit(rows);
  };
  const latest = useRef(measure);
  // before the browser paints, so nobody sees a list with too many rows
  useLayoutEffect(() => {
    latest.current = measure;
    measure();
  });
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => latest.current());
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  return box;
}
