import { columnVisibilityFeature, rowSortingFeature, tableFeatures, useTable } from "@tanstack/react-table";
import type { ColumnDef, ColumnVisibilityState, RowData, SortingState } from "@tanstack/react-table";
import clsx from "clsx";
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { ColumnChooser } from "./ColumnChooser";
import { SortIcon } from "./SortIcon";
import { useFitRows } from "./useFitRows";

export interface DataColumn<T extends RowData> {
  /** Also the sort key sent to the API. */
  id: string;
  /** Text, or a control such as a select-all box (then give `label`). */
  header: ReactNode;
  /** Name in the column chooser when the header is not text. */
  label?: string;
  cell: (row: T) => ReactNode;
  sortable?: boolean;
  /** Right-aligned numbers. */
  numeric?: boolean;
  /** Fixed width in px. */
  width?: number;
  /** false = always shown and left out of the column chooser. */
  hideable?: boolean;
  /** Hidden until the user ticks it in the column chooser. */
  defaultHidden?: boolean;
}

export interface SortState {
  id: string;
  desc: boolean;
}

interface DataTableProps<T extends RowData> {
  columns: ReadonlyArray<DataColumn<T>>;
  /** Rows of the current page (the server pages and sorts). */
  rows: ReadonlyArray<T>;
  rowKey: (row: T) => string | number;
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  /** With `fill`: how many rows fit, so that a page never scrolls (`usePage`). */
  onFit?: (rows: number) => void;
  sort?: SortState | null;
  onSortChange?: (sort: SortState | null) => void;
  loading?: boolean;
  /** Shown in place of the rows when the request failed. */
  error?: string | null;
  emptyLabel?: string;
  /** Saves the column chooser's choices in localStorage under this key. */
  storageKey?: string;
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string | undefined;
  selectedKey?: string | number | null;
  /** Filters and actions at the left of the bar above the table. */
  toolbar?: ReactNode;
  /** Takes the height of its box: the bar above and the pages below stay, and between them are as many rows as fit. */
  fill?: boolean;
  /** Name of the table for screen readers. */
  label?: string;
}

const features = tableFeatures({ rowSortingFeature, columnVisibilityFeature });

function loadVisibility(storageKey: string | undefined, defaults: ColumnVisibilityState): ColumnVisibilityState {
  if (!storageKey) return defaults;
  try {
    const saved = JSON.parse(localStorage.getItem(`dcim.columns.${storageKey}`) ?? "null") as ColumnVisibilityState | null;
    return saved && typeof saved === "object" ? { ...defaults, ...saved } : defaults;
  } catch {
    return defaults;
  }
}

/** Page numbers to show: first, last and two either side of the current page; 0 marks a gap. */
export function pageWindow(page: number, pages: number): number[] {
  const out: number[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - page) <= 2) out.push(p);
    else if (out[out.length - 1] !== 0) out.push(0);
  }
  return out;
}

/** Previous, page numbers, Next. */
export function Pages({ page, pages, onPageChange }: { page: number; pages: number; onPageChange: (page: number) => void }) {
  return (
    <nav className="pagination ml-auto" aria-label="Pages">
      <button type="button" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
        Previous
      </button>
      {pageWindow(page, pages).map((p, i) =>
        p === 0 ? (
          <button type="button" key={`gap${i}`} disabled>
            …
          </button>
        ) : (
          <button type="button" key={p} className={p === page ? "active" : undefined} aria-current={p === page ? "page" : undefined} onClick={() => onPageChange(p)}>
            {p}
          </button>
        ),
      )}
      <button type="button" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>
        Next
      </button>
    </nav>
  );
}

/** Below a list: which rows these are, and the pages. */
export function PageBar({ page, pageSize, total, onPageChange, className }: { page: number; pageSize: number; total: number; onPageChange: (page: number) => void; className?: string }) {
  return (
    <div className={clsx("flex flex-wrap items-center gap-3 px-[10px] py-2", className)}>
      <span>
        {(total === 0 ? 0 : (page - 1) * pageSize + 1).toLocaleString("en-GB")}–{Math.min(total, page * pageSize).toLocaleString("en-GB")} of {total.toLocaleString("en-GB")}
      </span>
      <Pages page={page} pages={Math.max(1, Math.ceil(total / pageSize))} onPageChange={onPageChange} />
    </div>
  );
}

/** Grid table with server paging and sorting, and a column chooser that remembers its choices. */
export function DataTable<T extends RowData>({
  columns, rows, rowKey, total, page, pageSize, onPageChange, onFit, sort, onSortChange,
  loading, error, emptyLabel = "No records", storageKey, onRowClick, rowClassName, selectedKey, toolbar, fill, label,
}: DataTableProps<T>) {
  const defaults = useMemo(() => Object.fromEntries(columns.filter((c) => c.defaultHidden).map((c) => [c.id, false])), [columns]);
  const [visibility, setVisibility] = useState<ColumnVisibilityState>(() => loadVisibility(storageKey, defaults));

  useEffect(() => {
    if (storageKey) localStorage.setItem(`dcim.columns.${storageKey}`, JSON.stringify(visibility));
  }, [storageKey, visibility]);

  const defs = useMemo<Array<ColumnDef<typeof features, T>>>(
    () =>
      columns.map((c) => ({
        id: c.id,
        header: typeof c.header === "string" ? c.header : (c.label ?? c.id),
        cell: (ctx) => c.cell(ctx.row.original),
        enableSorting: Boolean(c.sortable && onSortChange),
        enableHiding: c.hideable !== false,
      })),
    [columns, onSortChange],
  );
  const byId = useMemo(() => new Map(columns.map((c) => [c.id, c])), [columns]);
  const sorting = useMemo<SortingState>(() => (sort ? [{ id: sort.id, desc: sort.desc }] : []), [sort]);
  const data = useMemo(() => [...rows], [rows]);

  const table = useTable({
    features,
    columns: defs,
    data,
    getRowId: (row) => String(rowKey(row)),
    manualSorting: true,
    enableSortingRemoval: true,
    state: { sorting, columnVisibility: visibility },
    onSortingChange: (updater) => {
      const next = typeof updater === "function" ? updater(sorting) : updater;
      const first = next[0];
      onSortChange?.(first ? { id: first.id, desc: first.desc } : null);
    },
    onColumnVisibilityChange: (updater) => setVisibility((old) => (typeof updater === "function" ? updater(old) : updater)),
  });

  const box = useFitRows(fill ? onFit : undefined);
  // the list became shorter than this page
  const last = Math.max(1, Math.ceil(total / pageSize));
  const beyond = !loading && total > 0 && page > last;
  useEffect(() => {
    if (beyond) onPageChange(last);
  }, [beyond, last, onPageChange]);
  const headers = table.getHeaderGroups()[0]?.headers ?? [];
  const bodyRows = table.getRowModel().rows;

  const choosable = table.getAllLeafColumns().filter((c) => c.getCanHide());

  return (
    <div className={clsx(fill && "flex min-h-0 flex-1 flex-col")}>
      <div className="flex flex-none flex-wrap items-center gap-2 px-[16px] py-[12px]">
        {toolbar}
        {choosable.length > 0 ? (
          <>
            <span className="toolbar-sep ml-auto" aria-hidden="true" />
            <ColumnChooser
              columns={choosable.map((c) => ({
                id: c.id, label: byId.get(c.id)?.label ?? byId.get(c.id)?.header ?? c.id, visible: c.getIsVisible(), onToggle: () => c.toggleVisibility(),
              }))}
            />
          </>
        ) : null}
      </div>

      <div ref={box} className={fill ? "table-scroll table-fit" : "overflow-x-auto"} aria-busy={loading || undefined}>
        <table className={clsx("table table-hover", fill && "table-sticky")} aria-label={label}>
          <thead>
            <tr>
              {headers.map((h) => {
                const col = byId.get(h.column.id);
                const sorted = h.column.getIsSorted();
                const canSort = h.column.getCanSort();
                return (
                  <th
                    key={h.id}
                    className={clsx(canSort && "sortable", col?.numeric && "num")}
                    style={col?.width ? { width: col.width } : undefined}
                    aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                  >
                    {canSort ? (
                      <button type="button" className="inline-flex items-center font-bold" onClick={h.column.getToggleSortingHandler()}>
                        {col?.header}
                        <SortIcon sorted={sorted} />
                      </button>
                    ) : (
                      col?.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className={clsx(loading && bodyRows.length > 0 && "opacity-60")}>
            {error ? (
              <tr>
                <td colSpan={headers.length} className="table-empty" role="alert">
                  {error}
                </td>
              </tr>
            ) : bodyRows.length === 0 ? (
              <tr>
                <td colSpan={headers.length} className="table-empty">
                  {loading ? "Loading…" : emptyLabel}
                </td>
              </tr>
            ) : (
              bodyRows.map((row) => (
                <tr
                  key={row.id}
                  className={clsx(selectedKey !== null && selectedKey !== undefined && String(selectedKey) === row.id && "selected", onRowClick && "cursor-pointer", rowClassName?.(row.original))}
                  onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className={clsx(byId.get(cell.column.id)?.numeric && "num")}>
                      <table.FlexRender cell={cell} />
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <PageBar page={page} pageSize={pageSize} total={total} onPageChange={onPageChange} className={fill ? "table-pages" : undefined} />
    </div>
  );
}
