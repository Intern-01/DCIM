import { mdiDownload, mdiFullscreen, mdiOpenInNew, mdiPlus, mdiRefresh } from "@mdi/js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Workspace } from "@/app/layout/AppLayout";
import { apiFetch, errorMessage } from "@/shared/api/apiFetch";
import type { Paged } from "@/shared/api/apiFetch";
import { AXIS, EChart } from "@/shared/charts/EChart";
import { formatDateTime, formatTime, humanize } from "@/shared/format";
import { DataTable } from "@/shared/table/DataTable";
import type { DataColumn, SortState } from "@/shared/table/DataTable";
import { DEFAULT_THRESHOLDS } from "@/shared/thresholds";
import { Box } from "@/shared/ui/Box";
import { Button, ButtonGroup, ToolButton } from "@/shared/ui/Button";
import { Drawer } from "@/shared/ui/Drawer";
import { Checkbox, Field, Select, TextArea, TextInput } from "@/shared/ui/Field";
import { Icon } from "@/shared/ui/Icon";
import { Modal } from "@/shared/ui/Modal";
import { PageHeader } from "@/shared/ui/PageHeader";
import { Led, StatusBadge } from "@/shared/ui/Status";
import { TemperatureScale, ThresholdLegend } from "@/shared/ui/ThresholdLegend";

interface ItemRow {
  id: number;
  name: string;
  itemClass: string;
  status: string;
  makeName: string | null;
  modelName: string | null;
  cabinetName: string | null;
  uPosition: number | null;
  ruHeight: number | null;
  serialNo: string | null;
  customer: string | null;
  createdAt: string;
}

interface Trend {
  series: Array<{ itemName: string; name: string; unit: string | null; values: Array<{ ts: string; avg: number | null }> }>;
}

const COLUMNS: ReadonlyArray<DataColumn<ItemRow>> = [
  { id: "name", header: "Name", sortable: true, hideable: false, cell: (r) => <strong>{r.name}</strong> },
  { id: "itemClass", header: "Class", sortable: true, cell: (r) => humanize(r.itemClass) },
  { id: "status", header: "Status", sortable: true, cell: (r) => <StatusBadge status={r.status} /> },
  { id: "makeName", header: "Make", cell: (r) => r.makeName ?? "" },
  { id: "modelName", header: "Model", cell: (r) => r.modelName ?? "" },
  { id: "cabinetName", header: "Cabinet", cell: (r) => r.cabinetName ?? "" },
  { id: "uPosition", header: "U", numeric: true, sortable: true, cell: (r) => r.uPosition ?? "" },
  { id: "ruHeight", header: "Height (U)", numeric: true, cell: (r) => r.ruHeight ?? "" },
  { id: "serialNo", header: "Serial no.", sortable: true, cell: (r) => r.serialNo ?? "" },
  { id: "customer", header: "Customer", defaultHidden: true, cell: (r) => r.customer ?? "" },
  { id: "createdAt", header: "Created", sortable: true, defaultHidden: true, cell: (r) => formatDateTime(r.createdAt, false) },
];

/** Development-only page (/dev/kit) that shows every shared component against the running API. */
export function KitPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState<SortState | null>({ id: "name", desc: false });
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<ItemRow | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [view, setView] = useState<"front" | "back">("front");

  const items = useQuery({
    queryKey: ["kit-items", page, pageSize, sort, search],
    queryFn: ({ signal }) =>
      apiFetch<Paged<ItemRow>>("/api/items", { query: { page, pageSize, search, sort: sort ? `${sort.desc ? "-" : ""}${sort.id}` : undefined }, signal }),
    placeholderData: keepPreviousData,
  });

  const trend = useQuery({
    queryKey: ["kit-trend"],
    queryFn: ({ signal }) => apiFetch<Trend>("/api/telemetry/trend", { query: { pointIds: [99] }, signal }),
    refetchInterval: 60_000,
    meta: { silent: true },
  });
  const series = trend.data?.series[0];
  const chart = useMemo(
    () => ({
      xAxis: { type: "category", data: (series?.values ?? []).map((v) => formatTime(v.ts).slice(0, 5)), boundaryGap: false, ...AXIS },
      yAxis: { type: "value", scale: true, name: series?.unit ?? "", nameTextStyle: { color: "#646b72" }, ...AXIS },
      series: [
        {
          type: "line",
          name: series ? `${series.itemName} ${series.name}` : "",
          data: (series?.values ?? []).map((v) => v.avg),
          showSymbol: false,
          lineStyle: { width: 1.5 },
          markLine: {
            symbol: "none",
            silent: true,
            label: { formatter: "{b}", position: "insideEndTop", fontSize: 11 },
            data: [
              { yAxis: DEFAULT_THRESHOLDS.inletTempC.warn, name: "Warning", lineStyle: { color: "#f39c12", type: "dashed" } },
              { yAxis: DEFAULT_THRESHOLDS.inletTempC.crit, name: "Critical", lineStyle: { color: "#dd4b39", type: "dashed" } },
            ],
          },
        },
      ],
    }),
    [series],
  );

  return (
    <>
      <PageHeader title="Component kit" breadcrumb={[{ label: "Development" }, { label: "Component kit" }]}>
        <label htmlFor="kit-refresh">Refresh interval</label>
        <Select id="kit-refresh" className="auto" defaultValue="60">
          <option value="30">30 seconds</option>
          <option value="60">1 minute</option>
          <option value="300">5 minutes</option>
        </Select>
        <ButtonGroup label="Face" value={view} onChange={setView} options={[{ value: "front", label: "Front" }, { value: "back", label: "Back" }]} />
      </PageHeader>
      <Workspace className="grid grid-cols-[minmax(0,1fr)_330px] content-start gap-[15px]">
        <Box
          primary
          flush
          title="Items"
          tools={
            <>
              <ToolButton icon={mdiRefresh} label="Refresh" onClick={() => void items.refetch()} />
              <ToolButton icon={mdiDownload} label="Download" />
              <ToolButton icon={mdiFullscreen} label="Full screen" />
              <ToolButton icon={mdiOpenInNew} label="Open in new window" />
            </>
          }
        >
          <DataTable
            columns={COLUMNS}
            rows={items.data?.items ?? []}
            rowKey={(r) => r.id}
            total={items.data?.total ?? 0}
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
            loading={items.isFetching}
            error={items.isError ? errorMessage(items.error) : null}
            storageKey="kit-items"
            selectedKey={selected?.id}
            onRowClick={setSelected}
            toolbar={
              <>
                <TextInput
                  type="search"
                  className="auto w-[220px]"
                  placeholder="Search"
                  aria-label="Search items"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
                <Button variant="primary" icon={mdiPlus} onClick={() => setModalOpen(true)}>
                  Add item
                </Button>
              </>
            }
          />
        </Box>

        <div className="flex flex-col gap-[15px]">
          <Box title="A04-TH temperature" tools={<ToolButton icon={mdiDownload} label="Download" />}>
            <EChart option={chart} height={190} label="A04-TH temperature, last hour" loading={trend.isLoading} />
          </Box>
          <Box title="Status">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status="online" />
              <StatusBadge status="stale" />
              <StatusBadge status="offline" />
              <StatusBadge status="planned" />
              <StatusBadge status="storage" />
            </div>
            <dl className="props mt-3">
              <dt>UPS-1</dt>
              <dd className="flex items-center gap-2">
                <Led level="ok" label="Online" /> Online
              </dd>
              <dt>GEN-1</dt>
              <dd className="flex items-center gap-2">
                <Led level="off" label="Stopped" /> Stopped
              </dd>
              <dt>CRAC-2</dt>
              <dd className="flex items-center gap-2">
                <Led level="crit" label="Alarm" /> Alarm
              </dd>
            </dl>
          </Box>
          <Box title="Inlet temperature">
            <ThresholdLegend label="Inlet temperature" thresholds={DEFAULT_THRESHOLDS.inletTempC} unit="°C" />
            <div className="mt-3">
              <TemperatureScale />
            </div>
          </Box>
          <Box title="Buttons">
            <div className="flex flex-wrap items-center gap-2">
              <Button>Cancel</Button>
              <Button variant="primary">Save</Button>
              <Button variant="danger">Delete</Button>
              <Button disabled>Disabled</Button>
              <Button size="sm" onClick={() => toast.success("Saved")}>
                Toast
              </Button>
              <button type="button" className="btn-tile">
                <Icon path={mdiPlus} size={22} />
                Add New
              </button>
            </div>
          </Box>
        </div>
      </Workspace>

      <Drawer
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.name ?? ""}
        footer={
          <>
            <Button onClick={() => setSelected(null)}>Close</Button>
            <Button variant="primary">Edit</Button>
          </>
        }
      >
        {selected ? (
          <dl className="props">
            <dt>Class</dt>
            <dd>{humanize(selected.itemClass)}</dd>
            <dt>Status</dt>
            <dd>
              <StatusBadge status={selected.status} />
            </dd>
            <dt>Make</dt>
            <dd>{selected.makeName ?? "—"}</dd>
            <dt>Model</dt>
            <dd>{selected.modelName ?? "—"}</dd>
            <dt>Cabinet</dt>
            <dd>{selected.cabinetName ?? "—"}</dd>
            <dt>U position</dt>
            <dd>{selected.uPosition ?? "—"}</dd>
            <dt>Serial no.</dt>
            <dd>{selected.serialNo ?? "—"}</dd>
            <dt>Created</dt>
            <dd>{formatDateTime(selected.createdAt)}</dd>
          </dl>
        ) : null}
      </Drawer>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Add item"
        width={860}
        side={
          <>
            <div className="control-label mb-2">Location</div>
            <ul className="m-0 list-none p-0 leading-6">
              <li>HQ Data Centre</li>
              <li className="pl-4">Main</li>
              <li className="pl-8">L1</li>
              <li className="pl-12 font-bold">Data Hall 1</li>
              <li className="pl-12">UPS Room</li>
            </ul>
          </>
        }
        footer={
          <>
            <Button onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => setModalOpen(false)}>
              Save
            </Button>
          </>
        }
      >
        <form className="form-horizontal" onSubmit={(e) => e.preventDefault()}>
          <Field label="Name" required error="Name is required">
            {(id) => <TextInput id={id} invalid />}
          </Field>
          <Field label="Class" required>
            {(id) => (
              <Select id={id} defaultValue="server">
                <option value="server">Server</option>
                <option value="network">Network</option>
                <option value="rack_pdu">Rack PDU</option>
              </Select>
            )}
          </Field>
          <Field label="Serial no.">{(id) => <TextInput id={id} />}</Field>
          <Field label="Asset tag">{(id) => <TextInput id={id} disabled value="AT-000123" readOnly />}</Field>
          <Field label="Notes">{(id) => <TextArea id={id} rows={3} />}</Field>
          <Field label="Options">{() => <Checkbox label="Powered on" defaultChecked />}</Field>
        </form>
      </Modal>
    </>
  );
}
