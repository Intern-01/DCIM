import { mdiPlus, mdiTrayArrowDown } from "@mdi/js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { errorMessage } from "@/shared/api/apiFetch";
import { formatDate, formatNumber, humanize } from "@/shared/format";
import { ITEM_CLASSES, classLabel } from "@/shared/itemClasses";
import { DataTable } from "@/shared/table/DataTable";
import type { DataColumn, SortState } from "@/shared/table/DataTable";
import { Filter } from "@/shared/table/Filter";
import { usePage } from "@/shared/table/usePage";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { TextInput } from "@/shared/ui/Field";
import { Icon } from "@/shared/ui/Icon";
import { StatusBadge } from "@/shared/ui/Status";
import { useDebounced } from "@/shared/useDebounced";

import { getMakes, getModels, isPast, makesKey } from "../api";
import type { Model, ModelQuery } from "../api";
import { CatalogueDialog } from "../components/CatalogueDialog";
import { SettingsFrame } from "../SettingsFrame";

const dims = (m: Model) => (m.heightMm || m.widthMm || m.depthMm ? [m.heightMm, m.widthMm, m.depthMm].map((v) => (v === null ? "—" : formatNumber(v, 0))).join(" × ") : "—");

const COLUMNS: ReadonlyArray<DataColumn<Model>> = [
  { id: "makeName", header: "Make", sortable: true, cell: (m) => m.makeName },
  { id: "name", header: "Model", sortable: true, hideable: false, cell: (m) => <Link to={`/settings/models/${m.id}`} onClick={(e) => e.stopPropagation()}>{m.name}</Link> },
  { id: "partNumber", header: "Part number", sortable: true, cell: (m) => m.partNumber ?? "—" },
  { id: "itemClass", header: "Class", sortable: true, cell: (m) => classLabel(m.itemClass) },
  { id: "mounting", header: "Mounting", sortable: true, cell: (m) => humanize(m.mounting) },
  { id: "ruHeight", header: "RU", sortable: true, numeric: true, width: 60, cell: (m) => (m.itemClass === "cabinet" ? (m.totalU ?? "—") : (m.ruHeight ?? "—")) },
  { id: "fullDepth", header: "Full depth", sortable: true, cell: (m) => (m.mounting === "rackable" || m.mounting === "shelf" ? (m.fullDepth ? "Yes" : "No") : "—") },
  { id: "dimensions", header: "H × W × D (mm)", numeric: true, cell: dims },
  { id: "weightKg", header: "Weight (kg)", sortable: true, numeric: true, cell: (m) => formatNumber(m.weightKg, 1) },
  { id: "nameplateW", header: "Nameplate (W)", sortable: true, numeric: true, cell: (m) => formatNumber(m.nameplateW, 0) },
  { id: "typicalW", header: "Typical (W)", sortable: true, numeric: true, defaultHidden: true, cell: (m) => formatNumber(m.typicalW, 0) },
  { id: "psuCount", header: "PSUs", sortable: true, numeric: true, defaultHidden: true, cell: (m) => m.psuCount ?? "—" },
  {
    id: "endOfLife", header: "End of life", sortable: true,
    cell: (m) => (
      <span className="inline-flex items-center gap-2 whitespace-nowrap">
        {formatDate(m.endOfLife)}
        {isPast(m.endOfLife) ? <StatusBadge level="warn">Ended</StatusBadge> : null}
      </span>
    ),
  },
  { id: "images", header: "Images", cell: (m) => [m.hasFrontImage ? "Front" : null, m.hasRearImage ? "Rear" : null].filter(Boolean).join(", ") || "—" },
  { id: "itemCount", header: "Items", sortable: true, numeric: true, cell: (m) => m.itemCount.toLocaleString("en-GB") },
];

const CLASSES = Object.entries(ITEM_CLASSES).map(([value, c]) => ({ value, label: c.label }));

/** Settings › Models: the models library. A model fixes an item's class, size, weight, power and its point and port templates. */
export function ModelsPage() {
  const navigate = useNavigate();
  const [itemClass, setItemClass] = useState("");
  const [params] = useSearchParams();
  // a make on the dashboard opens this list with its models
  const [makeId, setMakeId] = useState(params.get("make") ?? "");
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed.trim());
  const [importing, setImporting] = useState(false);
  const [sort, setSort] = useState<SortState | null>({ id: "makeName", desc: false });
  const asked = { itemClass, makeId, search, sort: sort ? `${sort.desc ? "-" : ""}${sort.id}` : "" };
  const { page, ...paging } = usePage(asked);
  const query: ModelQuery = { ...asked, page, pageSize: paging.pageSize };
  const models = useQuery({ queryKey: ["models", "list", query], queryFn: ({ signal }) => getModels(query, signal), placeholderData: keepPreviousData, meta: { silent: true } });
  const makes = useQuery({ queryKey: makesKey, queryFn: ({ signal }) => getMakes(signal), meta: { silent: true } });

  return (
    <SettingsFrame
      fill
      crumbs={[{ label: "Models" }]}
      tools={
        <>
          <Button icon={mdiTrayArrowDown} onClick={() => setImporting(true)}>
            Import from catalogue
          </Button>
          <Link className="btn btn-primary" to="/settings/models/new">
            <Icon path={mdiPlus} size={16} />
            Add model
          </Link>
        </>
      }
    >
      <Box flush primary className="power-fill" bodyClassName="report-table">
        <DataTable
          fill
          label="Models"
          columns={COLUMNS}
          rows={models.data?.items ?? []}
          rowKey={(m) => m.id}
          total={models.data?.total ?? 0}
          page={page}
          {...paging}
          sort={sort}
          onSortChange={setSort}
          loading={models.isFetching}
          error={models.isError ? errorMessage(models.error) : null}
          emptyLabel="No models"
          storageKey="models"
          onRowClick={(m) => navigate(`/settings/models/${m.id}`)}
          toolbar={
            <>
              <Filter id="models-class" label="Class" value={itemClass} options={CLASSES} onChange={setItemClass} />
              <Filter id="models-make" label="Make" value={makeId} options={(makes.data ?? []).map((m) => ({ value: String(m.id), label: m.name }))} onChange={setMakeId} />
              <TextInput type="search" className="auto ml-auto !w-[250px]" placeholder="Make, model or part number" aria-label="Search" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </>
          }
        />
      </Box>
      {importing ? <CatalogueDialog onClose={() => setImporting(false)} /> : null}
    </SettingsFrame>
  );
}
