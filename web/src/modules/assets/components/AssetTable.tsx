import clsx from "clsx";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import type { ModeThresholds } from "@/modules/visualization/colours";
import { useSystemThresholds } from "@/modules/visualization/useSystemThresholds";
import { formatDateTime, formatNumber, humanize } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { SortIcon } from "@/shared/table/SortIcon";
import { levelFor } from "@/shared/thresholds";
import { StatusBadge } from "@/shared/ui/Status";
import { UsageBar } from "@/shared/ui/UsageBar";

import type { ItemRow } from "../api";
import { useAssetPath } from "../useAssetPath";

/** "U10–11" for a 2 U item, "" for one without a U position. */
export const uRange = (r: Pick<ItemRow, "uPosition" | "ruHeight">) =>
  r.uPosition === null ? "" : r.ruHeight && r.ruHeight > 1 ? `U${r.uPosition}–${r.uPosition + r.ruHeight - 1}` : `U${r.uPosition}`;

/** Rack: how full it is. Device: its rack and U. */
export const spaceOf = (r: ItemRow) =>
  r.itemClass === "cabinet" ? (r.totalU ? `${r.usedU ?? 0} / ${r.totalU} U` : "") : [r.cabinetName, uRange(r)].filter(Boolean).join(", ");

/** Rack: power measured by its PDUs, else what is budgeted for it. */
const powerOf = (r: ItemRow) => r.measuredKw ?? r.budgetedKw ?? null;
export const powerText = (r: ItemRow) => {
  const kw = powerOf(r);
  if (kw === null) return "";
  return `${formatNumber(kw, 2)}${r.powerLimitKw ? ` / ${formatNumber(r.powerLimitKw, 1)}` : ""} kW${typeof r.measuredKw === "number" ? "" : " budget"}`;
};
const share = (value: number | null | undefined, of: number | null | undefined) => (typeof value === "number" && of ? (100 * value) / of : null);

interface AssetColumn {
  id: string;
  label: string;
  /** What is shown, and sorted by unless `sort` says otherwise. */
  text: (r: ItemRow) => string | null;
  cell?: (r: ItemRow, limits: ModeThresholds) => ReactNode;
  sort?: (r: ItemRow) => string | number;
  numeric?: boolean;
  /** Left out of a list without racks. */
  racksOnly?: boolean;
  /** Hidden until ticked in the list of columns. */
  defaultHidden?: boolean;
}

/** The figures of a rack on a bar, when there is a limit to fill up to. */
const barCell = (text: string, pct: number | null, limits: ModeThresholds["space"]) =>
  pct === null ? text : <UsageBar text={text} pct={pct} level={levelFor(pct, limits)} />;

const roomOf = (r: ItemRow) => r.locationPath.split(" › ").pop() ?? "";

/** The columns after Name. */
export const ASSET_COLUMNS: ReadonlyArray<AssetColumn> = [
  { id: "itemClass", label: "Class", text: (r) => classLabel(r.itemClass) },
  { id: "model", label: "Model", defaultHidden: true, text: (r) => [r.makeName, r.modelName].filter(Boolean).join(" ") },
  { id: "space", label: "Space", text: spaceOf, sort: (r) => (r.itemClass === "cabinet" ? (r.usedU ?? 0) / (r.totalU || 1) : `${r.cabinetName ?? ""} ${String(r.uPosition ?? 0).padStart(3, "0")}`), cell: (r, t) => barCell(spaceOf(r), share(r.usedU, r.totalU), t.space) },
  { id: "power", label: "Power", racksOnly: true, text: powerText, sort: (r) => share(powerOf(r), r.powerLimitKw) ?? -1, cell: (r, t) => barCell(powerText(r), share(powerOf(r), r.powerLimitKw), t.power) },
  { id: "status", label: "Status", text: (r) => humanize(r.status), cell: (r) => <StatusBadge status={r.status} /> },
  { id: "serialNo", label: "Serial number", defaultHidden: true, text: (r) => r.serialNo },
  { id: "assetTag", label: "Asset tag", defaultHidden: true, text: (r) => r.assetTag },
  { id: "face", label: "Face", defaultHidden: true, text: (r) => (r.face ? humanize(r.face) : null) },
  { id: "hostname", label: "Hostname", defaultHidden: true, text: (r) => r.hostname },
  { id: "mgmtIp", label: "Management IP", defaultHidden: true, text: (r) => r.mgmtIp },
  { id: "customer", label: "Customer", defaultHidden: true, text: (r) => r.customer },
  { id: "department", label: "Department", defaultHidden: true, text: (r) => r.department },
  { id: "owner", label: "Owner", defaultHidden: true, text: (r) => r.owner },
  { id: "budgetedW", label: "Budget (W)", numeric: true, defaultHidden: true, text: (r) => (r.budgetedW === null ? null : formatNumber(r.budgetedW, 0)), sort: (r) => r.budgetedW ?? -1 },
  { id: "updatedAt", label: "Updated", defaultHidden: true, text: (r) => formatDateTime(r.updatedAt ?? r.createdAt, false), sort: (r) => r.updatedAt ?? r.createdAt },
];
const NAME: AssetColumn = { id: "name", label: "Name", text: (r) => r.name };
/** Shown by itself when the list covers more than one room. */
const ROOM: AssetColumn = { id: "location", label: "Location", text: roomOf };

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const compare = (a: string | number, b: string | number) => (typeof a === "number" && typeof b === "number" ? a - b : collator.compare(String(a), String(b)));
/** Racks first, then class by class; devices by rack from the top down. */
const byPlace = (a: ItemRow, b: ItemRow) =>
  Number(b.itemClass === "cabinet") - Number(a.itemClass === "cabinet")
  || collator.compare(classLabel(a.itemClass), classLabel(b.itemClass))
  || collator.compare(a.cabinetName ?? "", b.cabinetName ?? "")
  || (b.uPosition ?? 0) - (a.uPosition ?? 0)
  || collator.compare(a.name, b.name);

const PAGE = 200;

interface AssetTableProps {
  rows: ReadonlyArray<ItemRow>;
  hiddenColumns: ReadonlyArray<string>;
  /** Ticked items; null when nothing is being picked. */
  ticked: ReadonlySet<number> | null;
  onTick: (ids: number[], on: boolean) => void;
  busy: boolean;
  /** Shown in place of the rows. */
  message: string | null;
}

/** Assets of a room, a row or a filter. A click on a line opens the asset, or ticks it while assets are being picked. */
export function AssetTable({ rows, hiddenColumns, ticked, onTick, busy, message }: AssetTableProps) {
  const navigate = useNavigate();
  const limits = useSystemThresholds();
  const assetPath = useAssetPath();
  const [sort, setSort] = useState<{ id: string; desc: boolean } | null>(null);
  const [wantedPage, setPage] = useState(1);
  const rooms = useMemo(() => new Set(rows.map((r) => r.locationId)).size, [rows]);
  const racks = useMemo(() => rows.some((r) => r.itemClass === "cabinet"), [rows]);
  const columns = [NAME, ...(rooms > 1 ? [ROOM] : []), ...ASSET_COLUMNS.filter((c) => !hiddenColumns.includes(c.id) && (racks || !c.racksOnly))];
  const sorted = useMemo(() => {
    const by = [NAME, ROOM, ...ASSET_COLUMNS].find((c) => c.id === sort?.id);
    if (!by) return rows.toSorted(byPlace);
    const value = by.sort ?? ((r: ItemRow) => by.text(r) ?? "");
    return rows.toSorted((a, b) => compare(value(a), value(b)) * (sort?.desc ? -1 : 1) || collator.compare(a.name, b.name));
  }, [rows, sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE));
  const page = Math.min(wantedPage, pages);
  const shown = sorted.slice((page - 1) * PAGE, page * PAGE);
  const all = ticked !== null && sorted.length > 0 && sorted.every((r) => ticked.has(r.id));

  return (
    <>
      <table className="table table-hover asset-table" aria-label="Assets" aria-busy={busy || undefined}>
        <thead>
          <tr>
            {ticked ? (
              <th style={{ width: 34 }}>
                <input type="checkbox" aria-label="Select all" checked={all} onChange={() => onTick(sorted.map((r) => r.id), !all)} />
              </th>
            ) : null}
            {columns.map((c) => {
              const on = sort?.id === c.id;
              return (
                <th key={c.id} className={clsx("sortable", c.numeric && "num")} aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined}>
                  <button type="button" className="inline-flex items-center font-bold" onClick={() => setSort(!on ? { id: c.id, desc: false } : sort.desc ? null : { id: c.id, desc: true })}>
                    {c.label}
                    <SortIcon sorted={!on ? false : sort.desc ? "desc" : "asc"} />
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className={clsx(busy && "opacity-60")}>
          {message ? (
            <tr>
              <td colSpan={columns.length + (ticked ? 1 : 0)} className="table-empty">
                {message}
              </td>
            </tr>
          ) : (
            shown.map((r) => (
              <tr key={r.id} className="cursor-pointer" onClick={() => (ticked ? onTick([r.id], !ticked.has(r.id)) : void navigate(assetPath(r.id)))}>
                {ticked ? (
                  <td>
                    <input type="checkbox" aria-label={`Select ${r.name}`} checked={ticked.has(r.id)} onClick={(e) => e.stopPropagation()} onChange={() => onTick([r.id], !ticked.has(r.id))} />
                  </td>
                ) : null}
                {columns.map((c) => (
                  <td key={c.id} className={clsx(c.numeric && "num")}>
                    {c === NAME && !ticked ? (
                      <Link to={assetPath(r.id)} onClick={(e) => e.stopPropagation()}>
                        {r.name}
                      </Link>
                    ) : (
                      (c.cell?.(r, limits) ?? c.text(r))
                    )}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
      {pages > 1 ? (
        <div className="flex items-center gap-3 px-[16px] py-2">
          <nav className="pagination ml-auto" aria-label="Pages">
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <button type="button" className="active" aria-current="page">
              {page} / {pages}
            </button>
            <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </nav>
        </div>
      ) : null}
    </>
  );
}
