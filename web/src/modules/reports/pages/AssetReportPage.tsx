import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";

import { LocationPicker } from "@/app/layout/LocationPicker";
import { useLocationScope } from "@/app/layout/locations";
import { DEVICES, STATUSES, getItems } from "@/modules/assets/api";
import type { ItemRow } from "@/modules/assets/api";
import { errorMessage } from "@/shared/api/apiFetch";
import { humanize } from "@/shared/format";
import { ITEM_CLASSES, classLabel } from "@/shared/itemClasses";
import { DataTable } from "@/shared/table/DataTable";
import type { DataColumn, SortState } from "@/shared/table/DataTable";
import { usePage } from "@/shared/table/usePage";
import { Box } from "@/shared/ui/Box";
import { Select, TextInput } from "@/shared/ui/Field";
import { MenuButton } from "@/shared/ui/MenuButton";
import { StatusBadge } from "@/shared/ui/Status";
import { useDebounced } from "@/shared/useDebounced";

import { ReportsFrame } from "../ReportsFrame";
import { assetReportUrl } from "../api";

const COLUMNS: ReadonlyArray<DataColumn<ItemRow>> = [
  {
    id: "name", header: "Name", sortable: true, hideable: false,
    cell: (r) => (
      <Link className="link" to={`/assets/${r.id}`}>
        {r.name}
      </Link>
    ),
  },
  { id: "itemClass", header: "Class", sortable: true, hideable: false, cell: (r) => classLabel(r.itemClass) },
  { id: "status", header: "Status", sortable: true, hideable: false, cell: (r) => <StatusBadge status={r.status} /> },
  { id: "makeName", header: "Make", sortable: true, hideable: false, cell: (r) => r.makeName ?? "—" },
  { id: "modelName", header: "Model", sortable: true, hideable: false, cell: (r) => r.modelName ?? "—" },
  { id: "location", header: "Location", hideable: false, cell: (r) => <span title={r.locationPath}>{r.locationPath.split(" › ").at(-1)}</span> },
  { id: "cabinetName", header: "Rack", sortable: true, hideable: false, cell: (r) => r.cabinetName ?? "—" },
  { id: "uPosition", header: "U", numeric: true, sortable: true, hideable: false, cell: (r) => r.uPosition ?? "—" },
  { id: "serialNo", header: "Serial", sortable: true, hideable: false, cell: (r) => r.serialNo ?? "—" },
];

/** Asset report: filters in one line, the assets a page at a time, and the whole list as Excel or CSV. */
export function AssetReportPage() {
  const { locationId, setLocationId } = useLocationScope();
  const [itemClass, setItemClass] = useState("");
  const [status, setStatus] = useState("");
  const [typed, setTyped] = useState("");
  const [sort, setSort] = useState<SortState | null>({ id: "name", desc: false });
  const search = useDebounced(typed.trim());

  const filters = { search, itemClass, status, locationId };
  const paging = usePage(filters);
  const query = { ...filters, page: paging.page, pageSize: paging.pageSize, sort: sort ? `${sort.desc ? "-" : ""}${sort.id}` : "name" };
  const items = useQuery({ queryKey: ["items", "list", query], queryFn: ({ signal }) => getItems(query, signal), placeholderData: keepPreviousData, meta: { silent: true } });
  const total = items.data?.total ?? 0;
  const wanted = { ...filters, search: typed };

  return (
    <ReportsFrame
      crumb="Assets"
      tools={
        <MenuButton label="Export" variant="primary" size="md">
          {(close) => (
            <>
              <a href={assetReportUrl(wanted, "xlsx")} download onClick={close}>
                Excel
              </a>
              <a href={assetReportUrl(wanted, "csv")} download onClick={close}>
                CSV
              </a>
            </>
          )}
        </MenuButton>
      }
    >
      <Box flush primary className="power-fill" bodyClassName="report-table">
        <DataTable
          fill
          label="Asset report"
          columns={COLUMNS}
          rows={items.data?.items ?? []}
          rowKey={(r) => r.id}
          total={total}
          {...paging}
          sort={sort}
          onSortChange={setSort}
          loading={items.isFetching}
          error={items.isError ? errorMessage(items.error) : null}
          emptyLabel="No assets"
          toolbar={
            <>
              <label className="control-label" htmlFor="report-location">
                Location
              </label>
              <LocationPicker id="report-location" className="w-[210px]" pick="filter" value={locationId} onChange={setLocationId} />
              <label className="control-label ml-3" htmlFor="report-class">
                Class
              </label>
              <Select id="report-class" className="auto" value={itemClass} onChange={(e) => setItemClass(e.target.value)}>
                <option value="">All</option>
                <option value={DEVICES}>All devices</option>
                {Object.keys(ITEM_CLASSES).map((c) => (
                  <option key={c} value={c}>
                    {classLabel(c)}
                  </option>
                ))}
              </Select>
              <label className="control-label ml-3" htmlFor="report-status">
                Status
              </label>
              <Select id="report-status" className="auto" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">All</option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {humanize(s)}
                  </option>
                ))}
              </Select>
              <TextInput type="search" className="auto ml-auto !w-[250px]" aria-label="Search" placeholder="Name, serial, asset tag, IP" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </>
          }
        />
      </Box>
    </ReportsFrame>
  );
}
