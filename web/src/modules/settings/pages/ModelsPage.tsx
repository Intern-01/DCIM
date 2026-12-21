import { mdiPlus } from "@mdi/js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";

import { errorMessage } from "@/shared/api/apiFetch";
import { formatNumber, humanize } from "@/shared/format";
import { ITEM_CLASSES, classLabel } from "@/shared/itemClasses";
import { DataTable } from "@/shared/table/DataTable";
import type { DataColumn, SortState } from "@/shared/table/DataTable";
import { Box } from "@/shared/ui/Box";
import { Select, TextInput } from "@/shared/ui/Field";
import { Icon } from "@/shared/ui/Icon";

import { getMakes, getModels, makesKey } from "../api";
import type { Model, ModelQuery } from "../api";
import { SettingsFrame } from "../SettingsFrame";

const dims = (m: Model) => (m.heightMm || m.widthMm || m.depthMm ? [m.heightMm, m.widthMm, m.depthMm].map((v) => (v === null ? "—" : formatNumber(v, 0))).join(" × ") : "—");

const COLUMNS: ReadonlyArray<DataColumn<Model>> = [
  { id: "makeName", header: "Make", sortable: true, cell: (m) => m.makeName },
  { id: "name", header: "Model", sortable: true, hideable: false, cell: (m) => <Link to={`/settings/models/${m.id}`} onClick={(e) => e.stopPropagation()}>{m.name}</Link> },
  { id: "itemClass", header: "Class", sortable: true, cell: (m) => classLabel(m.itemClass) },
  { id: "mounting", header: "Mounting", sortable: true, cell: (m) => humanize(m.mounting) },
  { id: "ruHeight", header: "RU", sortable: true, numeric: true, width: 60, cell: (m) => (m.itemClass === "cabinet" ? (m.totalU ?? "—") : (m.ruHeight ?? "—")) },
  { id: "dimensions", header: "H × W × D (mm)", numeric: true, cell: dims },
  { id: "weightKg", header: "Weight (kg)", sortable: true, numeric: true, cell: (m) => formatNumber(m.weightKg, 1) },
  { id: "nameplateW", header: "Nameplate (W)", sortable: true, numeric: true, cell: (m) => formatNumber(m.nameplateW, 0) },
  { id: "typicalW", header: "Typical (W)", sortable: true, numeric: true, defaultHidden: true, cell: (m) => formatNumber(m.typicalW, 0) },
  { id: "psuCount", header: "PSUs", sortable: true, numeric: true, defaultHidden: true, cell: (m) => m.psuCount ?? "—" },
  { id: "images", header: "Images", cell: (m) => [m.hasFrontImage ? "Front" : null, m.hasRearImage ? "Rear" : null].filter(Boolean).join(", ") || "—" },
  { id: "isCompanyStandard", header: "Standard", sortable: true, cell: (m) => (m.isCompanyStandard ? "Yes" : "—") },
  { id: "itemCount", header: "Items", sortable: true, numeric: true, cell: (m) => m.itemCount.toLocaleString("en-GB") },
];

/** Settings › Models: the models library. A model fixes an item's class, size, weight, power and its point and port templates. */
export function ModelsPage() {
  const navigate = useNavigate();
  const [itemClass, setItemClass] = useState("");
  const [makeId, setMakeId] = useState("");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [sort, setSort] = useState<SortState | null>({ id: "makeName", desc: false });

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const query = useMemo<ModelQuery>(
    () => ({ itemClass, makeId, search, page, pageSize, sort: sort ? `${sort.desc ? "-" : ""}${sort.id}` : "" }),
    [itemClass, makeId, search, page, pageSize, sort],
  );
  const models = useQuery({ queryKey: ["models", "list", query], queryFn: ({ signal }) => getModels(query, signal), placeholderData: keepPreviousData, meta: { silent: true } });
  const makes = useQuery({ queryKey: makesKey, queryFn: ({ signal }) => getMakes(signal), meta: { silent: true } });

  return (
    <SettingsFrame crumbs={[{ label: "Models" }]}>
      <Box primary flush title="Models library">
        <DataTable
          columns={COLUMNS}
          rows={models.data?.items ?? []}
          rowKey={(m) => m.id}
          total={models.data?.total ?? 0}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
          sort={sort}
          onSortChange={(s) => {
            setSort(s);
            setPage(1);
          }}
          loading={models.isFetching}
          error={models.isError ? errorMessage(models.error) : null}
          emptyLabel="No models"
          storageKey="models"
          onRowClick={(m) => navigate(`/settings/models/${m.id}`)}
          toolbar={
            <>
              <Link className="btn btn-primary btn-sm" to="/settings/models/new">
                <Icon path={mdiPlus} size={14} />
                Add model
              </Link>
              <label className="control-label ml-2" htmlFor="models-class">
                Class
              </label>
              <Select
                id="models-class"
                className="auto"
                value={itemClass}
                onChange={(e) => {
                  setItemClass(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All</option>
                {Object.entries(ITEM_CLASSES).map(([value, c]) => (
                  <option key={value} value={value}>
                    {c.label}
                  </option>
                ))}
              </Select>
              <label className="control-label ml-2" htmlFor="models-make">
                Make
              </label>
              <Select
                id="models-make"
                className="auto"
                value={makeId}
                onChange={(e) => {
                  setMakeId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All</option>
                {(makes.data ?? []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
              <TextInput type="search" className="auto ml-2 !w-[220px]" placeholder="Search make or model" aria-label="Search make or model" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
            </>
          }
        />
      </Box>
    </SettingsFrame>
  );
}
