import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";

import { flattenLocations, useLocationScope, useLocationTree } from "@/app/layout/locations";
import { errorMessage } from "@/shared/api/apiFetch";
import { useCan } from "@/shared/api/session";
import { humanize } from "@/shared/format";
import { ITEM_CLASSES } from "@/shared/itemClasses";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { Checkbox, Select } from "@/shared/ui/Field";
import { MenuButton } from "@/shared/ui/MenuButton";
import { Modal } from "@/shared/ui/Modal";
import { useStoredState } from "@/shared/useStoredState";

import { STATUSES, exportUrl, getPlacedItems } from "../api";
import type { ItemRow } from "../api";
import { ASSET_COLUMNS, AssetTable } from "./AssetTable";
import { BulkEditDialog } from "./BulkEditDialog";
import { ImportDialog } from "./ImportDialog";

const NO_ROWS: ItemRow[] = [];
const DEFAULT_HIDDEN = ASSET_COLUMNS.filter((c) => c.defaultHidden).map((c) => c.id);

/** All assets, or those of one location, class or status: the start of the page, with everything that is done to many assets at once. */
export function AssetList() {
  const canEdit = useCan("editor");
  const { locationId, setLocationId } = useLocationScope();
  const locations = useLocationTree();
  const [params, setParams] = useSearchParams();
  const itemClass = params.get("class") ?? "";
  const status = params.get("status") ?? "";
  const [hiddenColumns, setHiddenColumns] = useStoredState<string[]>("assets.tableHidden", DEFAULT_HIDDEN);
  const [ticked, setTicked] = useState<ReadonlySet<number> | null>(null);
  const [dialog, setDialog] = useState<"bulk" | "import" | "columns" | null>(null);

  const filters = { search: "", itemClass, status, locationId };
  const list = useQuery({
    queryKey: ["items", "by-location", filters],
    queryFn: ({ signal }) => getPlacedItems(filters, signal),
    placeholderData: keepPreviousData,
    meta: { silent: true },
  });
  const rows = list.data?.items ?? NO_ROWS;
  const total = list.data?.total ?? 0;

  // a tick never carries over to a list that may not show it
  const filterKey = `${locationId}/${itemClass}/${status}`;
  const [tickedFor, setTickedFor] = useState(filterKey);
  if (tickedFor !== filterKey) {
    setTickedFor(filterKey);
    setTicked(null);
  }
  const tick = (ids: number[], on: boolean) =>
    setTicked((old) => {
      const next = new Set(old);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  const filter = (key: "class" | "status", value: string) =>
    setParams(
      (old) => {
        const next = new URLSearchParams(old);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  const message = list.isError ? errorMessage(list.error) : rows.length > 0 ? null : list.isFetching ? "Loading…" : "No assets";

  return (
    <Box
      primary
      flush
      className="asset-panel"
      bodyClassName="flex min-h-0 flex-1 flex-col"
      title="All assets"
      tools={
        ticked ? (
          <>
            <span className="text-muted">{ticked.size} selected</span>
            <Button size="sm" variant="primary" disabled={ticked.size === 0} onClick={() => setDialog("bulk")}>
              Edit selected
            </Button>
            <Button size="sm" onClick={() => setTicked(null)}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            <MenuButton label="More">
              {(close) => (
                <>
                  {canEdit ? (
                    <button
                      type="button"
                      disabled={rows.length === 0}
                      onClick={() => {
                        close();
                        setTicked(new Set());
                      }}
                    >
                      Bulk edit
                    </button>
                  ) : null}
                  <a href={exportUrl(filters, "xlsx")} download onClick={close}>
                    Export to Excel
                  </a>
                  <a href={exportUrl(filters, "csv")} download onClick={close}>
                    Export to CSV
                  </a>
                  {canEdit ? (
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        setDialog("import");
                      }}
                    >
                      Import
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      setDialog("columns");
                    }}
                  >
                    Columns
                  </button>
                </>
              )}
            </MenuButton>
          </>
        )
      }
      footer={
        <span className="text-muted">
          {rows.length < total ? `First ${rows.length.toLocaleString("en-GB")} of ${total.toLocaleString("en-GB")} assets` : `${total.toLocaleString("en-GB")} ${total === 1 ? "asset" : "assets"}`}
        </span>
      }
    >
      <div className="flex flex-wrap items-center gap-2 px-[16px] py-[12px]">
        <label className="control-label" htmlFor="items-location">
          Location
        </label>
        <Select id="items-location" className="auto" value={locationId ?? ""} onChange={(e) => setLocationId(e.target.value ? Number(e.target.value) : null)}>
          <option value="">All</option>
          {flattenLocations(locations.data ?? []).map((l) => (
            <option key={l.id} value={l.id}>
              {"\u00a0\u00a0".repeat(l.depth)}
              {l.name}
            </option>
          ))}
        </Select>
        <label className="control-label ml-3" htmlFor="items-class">
          Class
        </label>
        <Select id="items-class" className="auto" value={itemClass} onChange={(e) => filter("class", e.target.value)}>
          <option value="">All</option>
          {Object.entries(ITEM_CLASSES).map(([value, c]) => (
            <option key={value} value={value}>
              {c.label}
            </option>
          ))}
        </Select>
        <label className="control-label ml-3" htmlFor="items-status">
          Status
        </label>
        <Select id="items-status" className="auto" value={status} onChange={(e) => filter("status", e.target.value)}>
          <option value="">All</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </Select>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <AssetTable rows={rows} hiddenColumns={hiddenColumns} ticked={ticked} onTick={tick} busy={list.isPlaceholderData} message={message} />
      </div>
      {dialog === "bulk" && ticked ? <BulkEditDialog ids={[...ticked]} onClose={() => setDialog(null)} /> : null}
      {dialog === "import" ? <ImportDialog onClose={() => setDialog(null)} /> : null}
      {dialog === "columns" ? (
        <Modal open onClose={() => setDialog(null)} title="Columns" width={420} footer={<Button variant="primary" onClick={() => setDialog(null)}>Done</Button>}>
          <div className="grid grid-cols-2 gap-x-6 gap-y-2">
            {ASSET_COLUMNS.map((c) => (
              <Checkbox
                key={c.id}
                label={c.label}
                checked={!hiddenColumns.includes(c.id)}
                onChange={(e) => setHiddenColumns(e.target.checked ? hiddenColumns.filter((x) => x !== c.id) : [...hiddenColumns, c.id])}
              />
            ))}
          </div>
        </Modal>
      ) : null}
    </Box>
  );
}
