import { mdiPlus, mdiRefresh } from "@mdi/js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { Workspace } from "@/app/layout/AppLayout";
import { useCan } from "@/shared/api/session";
import { errorMessage } from "@/shared/api/apiFetch";
import { formatDateTime, humanize } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { Pages } from "@/shared/table/DataTable";
import { Box } from "@/shared/ui/Box";
import { Button, ToolButton } from "@/shared/ui/Button";
import { Select, TextInput } from "@/shared/ui/Field";
import { PageHeader } from "@/shared/ui/PageHeader";
import { Led, StatusBadge, statusLevel } from "@/shared/ui/Status";

import { COMM_STATUSES, MONITORING_KEY, PROTOCOLS, getDevices, protocolLabel } from "../api";
import type { DeviceRow } from "../api";

const PAGE_SIZE = 100;

export function commCell(d: Pick<DeviceRow, "enabled" | "commStatus" | "lastError">) {
  return (
    <span className="inline-flex items-center gap-2" title={d.lastError ?? undefined}>
      <Led level={d.enabled ? statusLevel(d.commStatus) : "off"} />
      {d.enabled ? humanize(d.commStatus) : "Disabled"}
    </span>
  );
}

/** Rows matching the search (item, class, host) and the status filter; "disabled" is its own status here. */
export function filterDevices(rows: ReadonlyArray<DeviceRow>, search: string, status: string): DeviceRow[] {
  const q = search.trim().toLowerCase();
  return rows.filter((d) => {
    if (status === "disabled" ? d.enabled : status && (!d.enabled || d.commStatus !== status)) return false;
    if (!q) return true;
    return d.itemName.toLowerCase().includes(q) || d.host.toLowerCase().includes(q) || classLabel(d.itemClass).toLowerCase().includes(q);
  });
}

/** Monitoring: every device connection with its comm status; a row opens the device page. */
export function MonitoringPage() {
  const isAdmin = useCan("admin");
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const protocol = params.get("protocol") ?? "";
  const status = params.get("status") ?? "";
  const search = params.get("search") ?? "";
  const [typed, setTyped] = useState(search); // the address follows a moment later, so the box keeps its own text
  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page"); // another filter starts at the first page
    setParams(next, { replace: true });
  };

  const devices = useQuery({
    queryKey: [...MONITORING_KEY, "devices", protocol],
    queryFn: ({ signal }) => getDevices({ protocol }, signal),
    refetchInterval: 10_000,
    placeholderData: keepPreviousData,
    meta: { silent: true },
  });
  const all = useMemo(() => devices.data ?? [], [devices.data]);
  const rows = useMemo(() => filterDevices(all, search, status), [all, search, status]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number(params.get("page")) || 1));
  const count = (s: string) => all.filter((d) => d.enabled && d.commStatus === s).length;
  const disabled = all.filter((d) => !d.enabled).length;

  return (
    <>
      <PageHeader title="Monitoring" breadcrumb={[{ label: "Devices" }]}>
        {isAdmin ? (
          <Button variant="primary" icon={mdiPlus} onClick={() => navigate("/monitoring/devices/new")}>
            Device
          </Button>
        ) : null}
      </PageHeader>
      <Workspace>
        <Box
          primary
          flush
          title={
            <span className="inline-flex items-center gap-2">
              Devices
              <StatusBadge level="ok">{count("online")} online</StatusBadge>
              {count("offline") > 0 ? <StatusBadge level="crit">{count("offline")} offline</StatusBadge> : null}
              {count("unknown") > 0 ? <StatusBadge level="off">{count("unknown")} unknown</StatusBadge> : null}
              {disabled > 0 ? <StatusBadge level="off">{disabled} disabled</StatusBadge> : null}
            </span>
          }
          tools={
            <div className="flex items-center gap-1">
              <TextInput
                aria-label="Search devices"
                placeholder="Item, class, host"
                className="!w-[200px]"
                value={typed}
                onChange={(e) => {
                  setTyped(e.target.value);
                  setParam("search", e.target.value);
                }}
              />
              <Select aria-label="Protocol" className="!w-[130px]" value={protocol} onChange={(e) => setParam("protocol", e.target.value)}>
                <option value="">All protocols</option>
                {PROTOCOLS.map((p) => (
                  <option key={p} value={p}>
                    {protocolLabel(p)}
                  </option>
                ))}
              </Select>
              <Select aria-label="Comm status" className="!w-[130px]" value={status} onChange={(e) => setParam("status", e.target.value)}>
                <option value="">All status</option>
                {COMM_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {humanize(s)}
                  </option>
                ))}
                <option value="disabled">Disabled</option>
              </Select>
              <ToolButton icon={mdiRefresh} label="Refresh" onClick={() => void devices.refetch()} />
            </div>
          }
          footer={
            <div className="flex items-center">
              <span className="text-muted">{rows.length === all.length ? `${all.length} devices` : `${rows.length} of ${all.length} devices`}</span>
              {pages > 1 ? <Pages page={page} pages={pages} onPageChange={(p) => setParam("page", p > 1 ? String(p) : "")} /> : null}
            </div>
          }
        >
          <table className="table table-hover" aria-label="Devices">
            <thead>
              <tr>
                <th>Item</th>
                <th>Class</th>
                <th>Protocol</th>
                <th>Address</th>
                <th className="num">Poll</th>
                <th className="num">Points</th>
                <th>Comm</th>
                <th>Last good read</th>
                <th>Last error</th>
              </tr>
            </thead>
            <tbody>
              {devices.isError && !devices.data ? (
                <tr>
                  <td colSpan={9} className="table-empty">
                    {errorMessage(devices.error)}
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="table-empty">
                    {devices.isPending ? "Loading…" : "No devices"}
                  </td>
                </tr>
              ) : null}
              {rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((d) => (
                <tr key={d.id} className={clsx("cursor-pointer", !d.enabled && "text-muted")} onClick={() => navigate(`/monitoring/devices/${d.id}`)}>
                  <td>
                    <Link className="link" to={`/monitoring/devices/${d.id}`} onClick={(e) => e.stopPropagation()}>
                      {d.itemName}
                    </Link>
                  </td>
                  <td>{classLabel(d.itemClass)}</td>
                  <td>{protocolLabel(d.protocol)}</td>
                  <td>
                    {d.host}:{d.port}
                    {d.protocol === "modbus" && d.modbusUnitId !== null ? <span className="text-muted">  unit {d.modbusUnitId}</span> : null}
                    {d.protocol === "bacnet" && d.bacnetDeviceInstance !== null ? <span className="text-muted">  device {d.bacnetDeviceInstance}</span> : null}
                  </td>
                  <td className="num">{d.pollIntervalS} s</td>
                  <td className="num">{d.pointCount}</td>
                  <td>{commCell(d)}</td>
                  <td>{formatDateTime(d.lastSuccessAt)}</td>
                  <td className="max-w-[280px] truncate" title={d.lastError ?? undefined}>
                    {d.lastError ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Box>
      </Workspace>
    </>
  );
}
