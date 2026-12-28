import { mdiRefresh } from "@mdi/js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";

import { errorMessage } from "@/shared/api/apiFetch";
import { formatDateTime, humanize } from "@/shared/format";
import { DataTable } from "@/shared/table/DataTable";
import type { DataColumn } from "@/shared/table/DataTable";
import { Filter } from "@/shared/table/Filter";
import { usePage } from "@/shared/table/usePage";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { TextInput } from "@/shared/ui/Field";
import type { Level } from "@/shared/thresholds";
import { useDebounced } from "@/shared/useDebounced";

import { getAudit, getAuditFacets } from "../api";
import type { AuditEntry, AuditQuery } from "../api";
import { SettingsFrame } from "../SettingsFrame";

const ACTION_LEVEL: Record<string, Level> = { create: "ok", update: "info", delete: "crit", login: "off" };
const ACTIONS = ["create", "update", "delete", "login"];

/** Where a record of this table can be opened; tables without a screen return null. */
export function recordLink(entry: Pick<AuditEntry, "entityType" | "entityId">): string | null {
  if (!entry.entityId) return null;
  switch (entry.entityType) {
    case "items":
    case "cabinet_details":
    case "power_equipment_details":
      return `/assets/${entry.entityId}`;
    case "locations":
      return `/settings/locations?id=${entry.entityId}`;
    case "models":
      return `/settings/models/${entry.entityId}`;
    default:
      return null;
  }
}

const value = (v: string | null) => (v === null || v === "" ? "—" : <span className="cell-clip" title={v}>{v}</span>);

const COLUMNS: ReadonlyArray<DataColumn<AuditEntry>> = [
  { id: "ts", header: "Time", width: 180, hideable: false, cell: (a) => <span className="whitespace-nowrap">{formatDateTime(a.ts)}</span> },
  { id: "username", header: "User", width: 110, cell: (a) => a.username },
  { id: "action", header: "Action", width: 80, cell: (a) => <span className={`label label-${ACTION_LEVEL[a.action] ?? "off"}`}>{humanize(a.action)}</span> },
  { id: "entityType", header: "Table", cell: (a) => a.entityType },
  {
    id: "entityId",
    header: "Record",
    cell: (a) => {
      const to = recordLink(a);
      return to ? <Link to={to}>{a.entityId}</Link> : (a.entityId ?? "—");
    },
  },
  { id: "field", header: "Field", cell: (a) => a.field ?? "—" },
  { id: "oldValue", header: "Old value", cell: (a) => value(a.oldValue) },
  { id: "newValue", header: "New value", cell: (a) => value(a.newValue) },
  { id: "ip", header: "IP address", defaultHidden: true, cell: (a) => a.ip ?? "—" },
];

const EMPTY = { entityType: "", entityId: "", user: "", action: "", from: "", to: "", search: "" };
const same = (v: string) => ({ value: v, label: v });

/** Settings › Audit log: one row per changed field, newest first. */
export function AuditPage() {
  const [filter, setFilter] = useState(EMPTY);
  const set = (key: keyof typeof EMPTY) => (value: string) => setFilter({ ...filter, [key]: value });
  const asked = { ...filter, entityId: useDebounced(filter.entityId.trim()), search: useDebounced(filter.search.trim()) };
  const { page, ...paging } = usePage(asked);
  const query: AuditQuery = { ...asked, page, pageSize: paging.pageSize };
  const audit = useQuery({ queryKey: ["audit", query], queryFn: ({ signal }) => getAudit(query, signal), placeholderData: keepPreviousData, meta: { silent: true } });
  const facets = useQuery({ queryKey: ["audit", "facets"], queryFn: ({ signal }) => getAuditFacets(signal), staleTime: 60_000, meta: { silent: true } });
  const filtered = Object.values(filter).some((v) => v !== "");

  return (
    <SettingsFrame
      fill
      crumbs={[{ label: "Audit log" }]}
      tools={
        <Button icon={mdiRefresh} busy={audit.isFetching} onClick={() => audit.refetch()}>
          Refresh
        </Button>
      }
    >
      <Box flush primary className="power-fill" bodyClassName="report-table">
        <DataTable
          fill
          label="Audit log"
          columns={COLUMNS}
          rows={audit.data?.items ?? []}
          rowKey={(a) => a.id}
          total={audit.data?.total ?? 0}
          page={page}
          {...paging}
          loading={audit.isFetching}
          error={audit.isError ? errorMessage(audit.error) : null}
          emptyLabel="No changes"
          storageKey="audit"
          toolbar={
            <>
              <span className="flex basis-full items-center gap-2">
                <Filter id="audit-table" label="Table" value={filter.entityType} options={(facets.data?.entityTypes ?? []).map(same)} onChange={set("entityType")} />
                <Filter id="audit-user" label="User" value={filter.user} options={(facets.data?.users ?? []).map(same)} onChange={set("user")} />
                <Filter id="audit-action" label="Action" value={filter.action} options={ACTIONS.map((a) => ({ value: a, label: humanize(a) }))} onChange={set("action")} />
                <label className="control-label ml-1" htmlFor="audit-record">
                  Record
                </label>
                <TextInput id="audit-record" className="auto !w-[90px]" value={filter.entityId} onChange={(e) => set("entityId")(e.target.value)} />
              </span>
              <label className="control-label ml-1" htmlFor="audit-from">
                From
              </label>
              <TextInput id="audit-from" type="datetime-local" className="auto" value={filter.from} max={filter.to || undefined} onChange={(e) => set("from")(e.target.value)} />
              <label className="control-label ml-1" htmlFor="audit-to">
                To
              </label>
              <TextInput id="audit-to" type="datetime-local" className="auto" value={filter.to} min={filter.from || undefined} onChange={(e) => set("to")(e.target.value)} />
              <Button disabled={!filtered} onClick={() => setFilter(EMPTY)}>
                Clear
              </Button>
              <TextInput type="search" className="auto ml-auto !w-[210px]" placeholder="Field or value" aria-label="Search" value={filter.search} onChange={(e) => set("search")(e.target.value)} />
            </>
          }
        />
      </Box>
    </SettingsFrame>
  );
}
