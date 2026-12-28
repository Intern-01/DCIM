import { mdiPrinter } from "@mdi/js";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { LocationPicker } from "@/app/layout/LocationPicker";
import { useLocationScope, useLocationTree } from "@/app/layout/locations";
import { getPlacedItems } from "@/modules/assets/api";
import type { ItemRow } from "@/modules/assets/api";
import { ASSET_COLUMNS } from "@/modules/assets/components/AssetTable";
import { useSystemThresholds } from "@/modules/visualization/useSystemThresholds";
import { errorMessage } from "@/shared/api/apiFetch";
import { DataTable } from "@/shared/table/DataTable";
import type { DataColumn, SortState } from "@/shared/table/DataTable";
import { usePage } from "@/shared/table/usePage";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { Select, TextInput } from "@/shared/ui/Field";
import { StatusBadge } from "@/shared/ui/Status";

import { ReportsFrame } from "../ReportsFrame";
import { PrintDialog } from "../components/PrintDialog";
import { byName, idsUnder, rowNames } from "../racks";

const RACKS = { search: "", itemClass: "cabinet", status: "", locationId: null };
const NONE: ItemRow[] = [];
const SPACE = ASSET_COLUMNS.find((c) => c.id === "space")!;
const POWER = ASSET_COLUMNS.find((c) => c.id === "power")!;
const roomOf = (r: ItemRow) => r.locationPath.split(" › ").at(-1) ?? "";
const compare = (a: string | number, b: string | number) => (typeof a === "number" && typeof b === "number" ? a - b : byName({ name: String(a) }, { name: String(b) }));
const SORT_BY: Record<string, (r: ItemRow) => string | number> = {
  name: (r) => r.name, rowName: (r) => r.rowName ?? "", location: roomOf, space: SPACE.sort!, power: POWER.sort!, status: (r) => r.status,
};
const racksText = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "rack" : "racks"}`;

/** Rack elevation: filter the list of racks, tick some, print their drawings. The drawings are only loaded for the print. */
export function ElevationReportPage() {
  const { locationId, setLocationId } = useLocationScope();
  const limits = useSystemThresholds();
  const locations = useLocationTree();
  const [wantedRow, setRow] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortState | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  const [printing, setPrinting] = useState(false);
  const list = useQuery({ queryKey: ["items", "by-location", RACKS], queryFn: ({ signal }) => getPlacedItems(RACKS, signal), meta: { silent: true } });
  const racks = list.data?.items ?? NONE;

  const here = useMemo(() => {
    const ids = idsUnder(locations.data ?? [], locationId);
    return ids ? racks.filter((r) => ids.has(r.locationId)) : racks;
  }, [racks, locations.data, locationId]);
  const rows = useMemo(() => rowNames(here), [here]);
  const row = rows.includes(wantedRow) ? wantedRow : "";
  const q = search.trim().toLowerCase();
  const shown = useMemo(() => {
    const value = SORT_BY[sort?.id ?? "name"]!;
    return here
      .filter((r) => (row === "" || r.rowName === row) && r.name.toLowerCase().includes(q))
      .sort((a, b) => compare(value(a), value(b)) * (sort?.desc ? -1 : 1) || byName(a, b));
  }, [here, row, q, sort]);
  const { page, ...paging } = usePage({ locationId, row, q });

  // only what the filter shows is counted and printed; ticks of hidden racks come back with them
  const picked = useMemo(() => shown.filter((r) => ticked.has(r.id)).sort(byName), [shown, ticked]);
  const all = shown.length > 0 && picked.length === shown.length;
  const tick = (ids: ReadonlyArray<number>, on: boolean) => {
    const next = new Set(ticked);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setTicked(next);
  };

  const columns: ReadonlyArray<DataColumn<ItemRow>> = [
    {
      id: "tick", label: "Tick", width: 40, hideable: false,
      header: <input type="checkbox" aria-label="Tick all" disabled={shown.length === 0} checked={all} onChange={() => tick(shown.map((r) => r.id), !all)} />,
      cell: (r) => <input type="checkbox" aria-label={`Tick ${r.name}`} checked={ticked.has(r.id)} onClick={(e) => e.stopPropagation()} onChange={() => tick([r.id], !ticked.has(r.id))} />,
    },
    {
      id: "name", header: "Rack", sortable: true, hideable: false,
      cell: (r) => (
        <Link className="link font-bold" to={`/assets/${r.id}`} onClick={(e) => e.stopPropagation()}>
          {r.name}
        </Link>
      ),
    },
    { id: "rowName", header: "Row", sortable: true, hideable: false, cell: (r) => r.rowName ?? "—" },
    { id: "location", header: "Location", sortable: true, hideable: false, cell: (r) => <span title={r.locationPath}>{roomOf(r)}</span> },
    { id: "space", header: "Space", sortable: true, hideable: false, cell: (r) => SPACE.cell!(r, limits) },
    { id: "power", header: "Power", sortable: true, hideable: false, cell: (r) => POWER.cell!(r, limits) || "—" },
    { id: "status", header: "Status", sortable: true, hideable: false, cell: (r) => <StatusBadge status={r.status} /> },
  ];

  return (
    <ReportsFrame
      crumb="Rack elevation"
      tools={
        <Button variant="primary" icon={mdiPrinter} disabled={picked.length === 0} title={picked.length === 0 ? "Tick the racks to print" : undefined} onClick={() => setPrinting(true)}>
          {picked.length === 0 ? "Print" : `Print ${racksText(picked.length)}`}
        </Button>
      }
    >
      <Box flush primary className="power-fill" bodyClassName="report-table">
        <DataTable
          fill
          label="Racks"
          columns={columns}
          rows={shown.slice((page - 1) * paging.pageSize, page * paging.pageSize)}
          rowKey={(r) => r.id}
          total={shown.length}
          page={page}
          {...paging}
          sort={sort}
          onSortChange={setSort}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error) : null}
          emptyLabel="No racks"
          onRowClick={(r) => tick([r.id], !ticked.has(r.id))}
          toolbar={
            <>
              <label className="control-label" htmlFor="report-location">
                Location
              </label>
              <LocationPicker id="report-location" className="w-[210px]" pick="filter" value={locationId} onChange={setLocationId} />
              <label className="control-label ml-3" htmlFor="report-row">
                Row
              </label>
              <Select id="report-row" className="auto" value={row} onChange={(e) => setRow(e.target.value)}>
                <option value="">All</option>
                {rows.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
              <span className="ml-auto">{racksText(picked.length)} ticked</span>
              <Button disabled={picked.length === 0} onClick={() => tick(picked.map((r) => r.id), false)}>
                Clear
              </Button>
              <TextInput type="search" className="auto ml-3 !w-[200px]" aria-label="Find rack" placeholder="Find rack" value={search} onChange={(e) => setSearch(e.target.value)} />
            </>
          }
        />
      </Box>
      {printing && picked.length > 0 ? <PrintDialog racks={picked} onClose={() => setPrinting(false)} /> : null}
    </ReportsFrame>
  );
}
