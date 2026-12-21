import {
  mdiDownload,
  mdiPencilBoxMultipleOutline,
  mdiPlus,
  mdiUpload,
} from "@mdi/js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { Workspace } from "@/app/layout/AppLayout";
import { useLocationScope } from "@/app/layout/locations";
import { useCan } from "@/shared/api/session";
import { errorMessage } from "@/shared/api/apiFetch";
import { formatDateTime, formatNumber, humanize } from "@/shared/format";
import { ITEM_CLASSES, classLabel } from "@/shared/itemClasses";
import { DataTable } from "@/shared/table/DataTable";
import type { DataColumn, SortState } from "@/shared/table/DataTable";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { Select, TextInput } from "@/shared/ui/Field";
import { Icon } from "@/shared/ui/Icon";
import { PageHeader } from "@/shared/ui/PageHeader";
import { StatusBadge } from "@/shared/ui/Status";

import { STATUSES, exportUrl, getItems } from "../api";
import type { ItemQuery, ItemRow } from "../api";
import { BulkEditDialog } from "../components/BulkEditDialog";
import { ImportDialog } from "../components/ImportDialog";

const stop = (e: React.MouseEvent) => e.stopPropagation();
const room = (path: string) => path.split(" › ").pop() ?? path;
const uText = (r: ItemRow) =>
  r.uPosition === null
    ? "—"
    : r.ruHeight && r.ruHeight > 1
      ? `${r.uPosition}–${r.uPosition + r.ruHeight - 1}`
      : String(r.uPosition);

function columns(
  selected: Set<number>,
  pageIds: number[],
  toggle: (id: number) => void,
  togglePage: () => void,
): DataColumn<ItemRow>[] {
  const allOnPage =
    pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  return [
    {
      id: "select",
      label: "Select",
      hideable: false,
      width: 34,
      header: (
        <input
          type="checkbox"
          aria-label="Select all on this page"
          checked={allOnPage}
          onChange={togglePage}
        />
      ),
      cell: (r) => (
        <input
          type="checkbox"
          aria-label={`Select ${r.name}`}
          checked={selected.has(r.id)}
          onClick={stop}
          onChange={() => toggle(r.id)}
        />
      ),
    },
    {
      id: "name",
      header: "Name",
      sortable: true,
      hideable: false,
      cell: (r) => (
        <Link to={`/assets/${r.id}`} onClick={stop}>
          {r.name}
        </Link>
      ),
    },
    {
      id: "itemClass",
      header: "Class",
      sortable: true,
      cell: (r) => classLabel(r.itemClass),
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      cell: (r) => <StatusBadge status={r.status} />,
    },
    {
      id: "makeName",
      header: "Make",
      sortable: true,
      cell: (r) => r.makeName ?? "—",
    },
    {
      id: "modelName",
      header: "Model",
      sortable: true,
      cell: (r) => r.modelName ?? "—",
    },
    {
      id: "locationPath",
      header: "Location",
      cell: (r) => <span title={r.locationPath}>{room(r.locationPath)}</span>,
    },
    {
      id: "cabinetName",
      header: "Cabinet",
      sortable: true,
      cell: (r) =>
        r.cabinetId ? (
          <Link to={`/assets/${r.cabinetId}`} onClick={stop}>
            {r.cabinetName}
          </Link>
        ) : (
          "—"
        ),
    },
    {
      id: "uPosition",
      header: "U",
      sortable: true,
      numeric: true,
      width: 64,
      cell: uText,
    },
    {
      id: "face",
      header: "Face",
      defaultHidden: true,
      cell: (r) => humanize(r.face),
    },
    {
      id: "serialNo",
      header: "Serial number",
      sortable: true,
      cell: (r) => r.serialNo ?? "—",
    },
    {
      id: "assetTag",
      header: "Asset tag",
      sortable: true,
      cell: (r) => r.assetTag ?? "—",
    },
    {
      id: "hostname",
      header: "Hostname",
      sortable: true,
      defaultHidden: true,
      cell: (r) => r.hostname ?? "—",
    },
    {
      id: "mgmtIp",
      header: "Management IP",
      sortable: true,
      cell: (r) => r.mgmtIp ?? "—",
    },
    {
      id: "customer",
      header: "Customer",
      sortable: true,
      cell: (r) => r.customer ?? "—",
    },
    {
      id: "department",
      header: "Department",
      sortable: true,
      defaultHidden: true,
      cell: (r) => r.department ?? "—",
    },
    {
      id: "owner",
      header: "Owner",
      sortable: true,
      defaultHidden: true,
      cell: (r) => r.owner ?? "—",
    },
    {
      id: "budgetedW",
      header: "Budget (W)",
      sortable: true,
      numeric: true,
      defaultHidden: true,
      cell: (r) => formatNumber(r.budgetedW, 0),
    },
    {
      id: "updatedAt",
      header: "Updated",
      sortable: true,
      defaultHidden: true,
      cell: (r) => formatDateTime(r.updatedAt ?? r.createdAt, false),
    },
  ];
}

function sortFrom(text: string | null): SortState | null {
  if (!text) return null;
  return { id: text.replace(/^-/, ""), desc: text.startsWith("-") };
}

/** Assets › Items: every asset, filtered by the top-bar location, class, status and search; bulk edit, export, import. */
export function AssetsPage() {
  const navigate = useNavigate();
  const canEdit = useCan("editor");
  const { locationId } = useLocationScope();
  const [params, setParams] = useSearchParams();
  const itemClass = params.get("class") ?? "";
  const status = params.get("status") ?? "";
  const search = params.get("q") ?? "";
  const page = Number(params.get("page")) || 1;
  const pageSize = Number(params.get("size")) || 50;
  const sort = sortFrom(params.get("sort") ?? "name");

  const [searchText, setSearchText] = useState(search);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  /** Changes some query-string values; any filter change goes back to page 1 and clears the selection. */
  const update = (
    changes: Record<string, string | number | null>,
    keepPage = false,
  ) => {
    setParams(
      (old) => {
        const next = new URLSearchParams(old);
        for (const [k, v] of Object.entries(changes)) {
          if (v === null || v === "" || (k === "page" && v === 1))
            next.delete(k);
          else next.set(k, String(v));
        }
        if (!keepPage) next.delete("page");
        return next;
      },
      { replace: true },
    );
    if (!keepPage) setSelected(new Set());
  };

  useEffect(() => {
    const t = setTimeout(() => {
      if (searchText.trim() !== search) update({ q: searchText.trim() });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText]);

  useEffect(() => {
    if (!exportOpen) return;
    const close = (e: MouseEvent) => {
      if (!exportRef.current?.contains(e.target as Node)) setExportOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [exportOpen]);

  const query = useMemo<ItemQuery>(
    () => ({
      search,
      itemClass,
      status,
      locationId,
      page,
      pageSize,
      sort: sort ? `${sort.desc ? "-" : ""}${sort.id}` : "",
    }),
    [search, itemClass, status, locationId, page, pageSize, sort],
  );
  const items = useQuery({
    queryKey: ["items", "list", query],
    queryFn: ({ signal }) => getItems(query, signal),
    placeholderData: keepPreviousData,
    meta: { silent: true },
  });
  const rows = items.data?.items ?? [];
  const pageIds = rows.map((r) => r.id);

  const toggle = (id: number) =>
    setSelected((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const togglePage = () =>
    setSelected((old) => {
      const next = new Set(old);
      const all = pageIds.every((id) => next.has(id));
      for (const id of pageIds) {
        if (all) next.delete(id);
        else next.add(id);
      }
      return next;
    });

  const filters = { search, itemClass, status, locationId };

  return (
    <>
      <PageHeader title="Assets" breadcrumb={[{ label: "Assets" }]} />
      <Workspace>
        <Box
          primary
          flush
          title="Items"
          tools={
            selected.size > 0 ? (
              <span className="text-muted">{selected.size} selected</span>
            ) : null
          }
        >
          <DataTable
            columns={canEdit ? columns(selected, pageIds, toggle, togglePage) : columns(selected, pageIds, toggle, togglePage).filter((c) => c.id !== "select")}
            rows={rows}
            rowKey={(r) => r.id}
            total={items.data?.total ?? 0}
            page={page}
            pageSize={pageSize}
            onPageChange={(p) => update({ page: p }, true)}
            onPageSizeChange={(n) => update({ size: n === 50 ? null : n })}
            sort={sort}
            onSortChange={(s) =>
              update({ sort: s ? `${s.desc ? "-" : ""}${s.id}` : null })
            }
            loading={items.isFetching}
            error={items.isError ? errorMessage(items.error) : null}
            emptyLabel="No items"
            storageKey="items"
            onRowClick={(r) => void navigate(`/assets/${r.id}`)}
            toolbar={
              <>
                {canEdit ? (
                  <Link className="btn btn-primary btn-sm" to="/assets/new">
                    <Icon path={mdiPlus} size={14} />
                    Add item
                  </Link>
                ) : null}
                <label className="control-label ml-2" htmlFor="items-class">
                  Class
                </label>
                <Select
                  id="items-class"
                  className="auto"
                  value={itemClass}
                  onChange={(e) => update({ class: e.target.value })}
                >
                  <option value="">All</option>
                  {Object.entries(ITEM_CLASSES).map(([value, c]) => (
                    <option key={value} value={value}>
                      {c.label}
                    </option>
                  ))}
                </Select>
                <label className="control-label ml-2" htmlFor="items-status">
                  Status
                </label>
                <Select
                  id="items-status"
                  className="auto"
                  value={status}
                  onChange={(e) => update({ status: e.target.value })}
                >
                  <option value="">All</option>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {humanize(s)}
                    </option>
                  ))}
                </Select>
                <TextInput
                  type="search"
                  className="auto ml-2 !w-[240px]"
                  placeholder="Name, serial, asset tag, IP"
                  aria-label="Search items"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                />
                <span className="mx-1 h-5 border-l border-[var(--color-line)]" />
                {canEdit ? (
                  <Button
                    size="sm"
                    icon={mdiPencilBoxMultipleOutline}
                    disabled={selected.size === 0}
                    onClick={() => setBulkOpen(true)}
                  >
                    Bulk edit
                  </Button>
                ) : null}
                <div className="relative" ref={exportRef}>
                  <Button
                    size="sm"
                    icon={mdiDownload}
                    aria-haspopup="true"
                    aria-expanded={exportOpen}
                    onClick={() => setExportOpen((o) => !o)}
                  >
                    Export
                  </Button>
                  {exportOpen ? (
                    <div className="dropdown-menu left-0">
                      <a
                        href={exportUrl(filters, "xlsx")}
                        download
                        onClick={() => setExportOpen(false)}
                      >
                        Excel (.xlsx)
                      </a>
                      <a
                        href={exportUrl(filters, "csv")}
                        download
                        onClick={() => setExportOpen(false)}
                      >
                        CSV (.csv)
                      </a>
                    </div>
                  ) : null}
                </div>
                {canEdit ? (
                  <Button
                    size="sm"
                    icon={mdiUpload}
                    onClick={() => setImportOpen(true)}
                  >
                    Import
                  </Button>
                ) : null}
              </>
            }
          />
        </Box>
      </Workspace>
      {bulkOpen ? (
        <BulkEditDialog
          ids={[...selected]}
          onClose={() => {
            setBulkOpen(false);
          }}
        />
      ) : null}
      {importOpen ? (
        <ImportDialog onClose={() => setImportOpen(false)} />
      ) : null}
    </>
  );
}
