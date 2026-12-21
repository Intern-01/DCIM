import { mdiRefresh } from "@mdi/js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { errorMessage } from "@/shared/api/apiFetch";
import { formatDateTime, humanize } from "@/shared/format";
import { DataTable } from "@/shared/table/DataTable";
import type { DataColumn } from "@/shared/table/DataTable";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { Select, TextInput } from "@/shared/ui/Field";
import type { Level } from "@/shared/thresholds";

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
  { id: "ts", header: "Time", width: 160, hideable: false, cell: (a) => formatDateTime(a.ts) },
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

/** Settings › Audit log: one row per changed field, newest first. */
export function AuditPage() {
  const [entityType, setEntityType] = useState("");
  const [entityId, setEntityId] = useState("");
  const [user, setUser] = useState("");
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const query = useMemo<AuditQuery>(
    () => ({ entityType, entityId: entityId.trim(), user, action, search, from, to, page, pageSize }),
    [entityType, entityId, user, action, search, from, to, page, pageSize],
  );
  const audit = useQuery({ queryKey: ["audit", query], queryFn: ({ signal }) => getAudit(query, signal), placeholderData: keepPreviousData, meta: { silent: true } });
  const facets = useQuery({ queryKey: ["audit", "facets"], queryFn: ({ signal }) => getAuditFacets(signal), staleTime: 60_000, meta: { silent: true } });
  const pick = (set: (v: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value);
    setPage(1);
  };
  const filtered = Boolean(entityType || entityId || user || action || from || to || searchText);

  return (
    <SettingsFrame crumbs={[{ label: "Audit log" }]}>
      <Box primary flush title="Audit log" tools={<Button size="sm" icon={mdiRefresh} busy={audit.isFetching} onClick={() => audit.refetch()}>Refresh</Button>}>
        <DataTable
          columns={COLUMNS}
          rows={audit.data?.items ?? []}
          rowKey={(a) => a.id}
          total={audit.data?.total ?? 0}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
          loading={audit.isFetching}
          error={audit.isError ? errorMessage(audit.error) : null}
          emptyLabel="No changes"
          storageKey="audit"
          toolbar={
            <>
              <label className="control-label" htmlFor="audit-table">
                Table
              </label>
              <Select id="audit-table" className="auto" value={entityType} onChange={pick(setEntityType)}>
                <option value="">All</option>
                {(facets.data?.entityTypes ?? []).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
              <label className="control-label ml-1" htmlFor="audit-record">
                Record
              </label>
              <TextInput id="audit-record" className="auto !w-[80px]" value={entityId} onChange={pick(setEntityId)} />
              <label className="control-label ml-1" htmlFor="audit-user">
                User
              </label>
              <Select id="audit-user" className="auto" value={user} onChange={pick(setUser)}>
                <option value="">All</option>
                {(facets.data?.users ?? []).map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </Select>
              <label className="control-label ml-1" htmlFor="audit-action">
                Action
              </label>
              <Select id="audit-action" className="auto" value={action} onChange={pick(setAction)}>
                <option value="">All</option>
                {ACTIONS.map((a) => (
                  <option key={a} value={a}>
                    {humanize(a)}
                  </option>
                ))}
              </Select>
              <label className="control-label ml-1" htmlFor="audit-from">
                From
              </label>
              <TextInput id="audit-from" type="datetime-local" className="auto" value={from} max={to || undefined} onChange={pick(setFrom)} />
              <label className="control-label ml-1" htmlFor="audit-to">
                To
              </label>
              <TextInput id="audit-to" type="datetime-local" className="auto" value={to} min={from || undefined} onChange={pick(setTo)} />
              <TextInput type="search" className="auto ml-1 !w-[190px]" placeholder="Search field or value" aria-label="Search field or value" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
              {filtered ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setEntityType("");
                    setEntityId("");
                    setUser("");
                    setAction("");
                    setFrom("");
                    setTo("");
                    setSearchText("");
                    setPage(1);
                  }}
                >
                  Clear
                </Button>
              ) : null}
            </>
          }
        />
      </Box>
    </SettingsFrame>
  );
}
