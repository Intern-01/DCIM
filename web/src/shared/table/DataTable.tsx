import { columnVisibilityFeature, rowSortingFeature, tableFeatures, useTable } from "@tanstack/react-table";
import type { ColumnDef, ColumnVisibilityState, RowData, SortingState } from "@tanstack/react-table";
import { mdiMenuDown, mdiMenuUp, mdiViewColumn } from "@mdi/js";
import clsx from "clsx";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "@/shared/ui/Button";
import { Icon } from "@/shared/ui/Icon";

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
  onPageSizeChange?: (pageSize: number) => void;
  sort?: SortState | null;
  onSortChange?: (sort: SortState | null) => void;
  loading?: boolean;
  /** Shown in place of the rows when the request failed. */
  error?: string | null;
  emptyLabel?: string;
  /** Saves the column chooser's choices in localStorage under this key. */
  storageKey?: string;
  onRowClick?: (row: T) => void;
  selectedKey?: string | number | null;
  /** Filters and actions at the left of the bar above the table. */
  toolbar?: ReactNode;
}

const PAGE_SIZES = [25, 50, 100, 200];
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

/** Grid table with server paging and sorting, and a column chooser that remembers its choices. */
export function DataTable<T extends RowData>({
  columns, rows, rowKey, total, page, pageSize, onPageChange, onPageSizeChange, sort, onSortChange,
  loading, error, emptyLabel = "No records", storageKey, onRowClick, selectedKey, toolbar,
}: DataTableProps<T>) {
  const defaults = useMemo(() => Object.fromEntries(columns.filter((c) => c.defaultHidden).map((c) => [c.id, false])), [columns]);
  const [visibility, setVisibility] = useState<ColumnVisibilityState>(() => loadVisibility(storageKey, defaults));
  const [chooserOpen, setChooserOpen] = useState(false);
  const chooserRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (storageKey) localStorage.setItem(`dcim.columns.${storageKey}`, JSON.stringify(visibility));
  }, [storageKey, visibility]);

  useEffect(() => {
    if (!chooserOpen) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !chooserRef.current?.contains(e.target as Node)) setChooserOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [chooserOpen]);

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

  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const headers = table.getHeaderGroups()[0]?.headers ?? [];
  const bodyRows = table.getRowModel().rows;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 px-[10px] py-2">
        {toolbar}
        <div className="relative ml-auto" ref={chooserRef}>
          <Button size="sm" icon={mdiViewColumn} aria-haspopup="true" aria-expanded={chooserOpen} onClick={() => setChooserOpen((o) => !o)}>
            Columns
          </Button>
          {chooserOpen ? (
            <div className="dropdown-menu right-0">
              {table.getAllLeafColumns().filter((c) => c.getCanHide()).map((c) => (
                <label key={c.id}>
                  <input type="checkbox" checked={c.getIsVisible()} onChange={c.getToggleVisibilityHandler()} />
                  {byId.get(c.id)?.label ?? byId.get(c.id)?.header ?? c.id}
                </label>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <div className="overflow-x-auto" aria-busy={loading || undefined}>
        <table className="table table-hover">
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
                        <Icon path={sorted === "desc" ? mdiMenuDown : mdiMenuUp} size={16} className={sorted ? undefined : "opacity-25"} />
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
                  className={clsx(selectedKey !== null && selectedKey !== undefined && String(selectedKey) === row.id && "selected", onRowClick && "cursor-pointer")}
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

      <div className="flex flex-wrap items-center gap-3 px-[10px] py-2">
        <span>
          {from}–{to} of {total.toLocaleString("en-GB")}
        </span>
        {onPageSizeChange ? (
          <label className="inline-flex items-center gap-2">
            Rows
            <select className="form-control auto" value={pageSize} onChange={(e) => onPageSizeChange(Number(e.target.value))}>
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        ) : null}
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
      </div>
    </div>
  );
}
