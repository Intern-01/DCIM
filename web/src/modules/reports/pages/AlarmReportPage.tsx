import { mdiFileDelimitedOutline } from "@mdi/js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";
import type { CSSProperties } from "react";
import { Link } from "react-router";

import { LocationPicker } from "@/app/layout/LocationPicker";
import { useLocationScope } from "@/app/layout/locations";
import { ALARMS_KEY, EMPTY_FILTER, KINDS, SEVERITIES, SEVERITY_LEVEL, STATES, alarmCsvUrl, getAlarmHistory } from "@/modules/events/api";
import type { AlarmFilter } from "@/modules/events/api";
import { durationText } from "@/modules/events/pages/EventsPage";
import { errorMessage } from "@/shared/api/apiFetch";
import { formatDateTime, formatNumber } from "@/shared/format";
import { Box } from "@/shared/ui/Box";
import { Field, Select, TextInput } from "@/shared/ui/Field";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { Icon } from "@/shared/ui/Icon";
import { StatusBadge } from "@/shared/ui/Status";

import { ReportsFrame } from "../ReportsFrame";

const PREVIEW = 25;
const LABELS = { "--label-width": "90px" } as CSSProperties;

/** Alarm report: alarm history filters → row count, first rows, CSV download. */
export function AlarmReportPage() {
  const scope = useLocationScope();
  const [filter, setFilter] = useState<AlarmFilter>({ ...EMPTY_FILTER, locationId: scope.locationId });
  const deferred = useDeferredValue(filter);
  const set = <K extends keyof AlarmFilter>(k: K, v: AlarmFilter[K]) => setFilter((f) => ({ ...f, [k]: v }));

  const alarms = useQuery({
    queryKey: [...ALARMS_KEY, "report", deferred],
    queryFn: ({ signal }) => getAlarmHistory(deferred, 1, PREVIEW, signal),
    placeholderData: keepPreviousData,
  });
  const total = alarms.data?.total ?? 0;
  const rows = alarms.data?.rows ?? [];

  const select = (k: "severity" | "kind" | "state", label: string, options: ReadonlyArray<{ value: string; label: string }>) => (
    <Field label={label}>
      {(id) => (
        <Select id={id} value={filter[k]} onChange={(e) => set(k, e.target.value)}>
          <option value="">All</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );

  return (
    <ReportsFrame crumb="Alarms">
      <div className="flex items-start gap-[15px]">
        <Box primary title="Filter" className="w-[340px] shrink-0">
          <div className="form-horizontal" style={LABELS}>
            <Field label="Location">
              {(id) => <LocationPicker id={id} pick="filter" value={filter.locationId ?? null} onChange={(next) => set("locationId", next)} />}
            </Field>
            {select("severity", "Severity", SEVERITIES.map((s) => ({ value: s, label: s === "critical" ? "Critical" : "Warning" })))}
            {select("kind", "Type", KINDS)}
            {select("state", "State", STATES)}
            <Field label="From">{(id) => <TextInput id={id} type="datetime-local" value={filter.from} max={filter.to || undefined} onChange={(e) => set("from", e.target.value)} />}</Field>
            <Field label="To">{(id) => <TextInput id={id} type="datetime-local" value={filter.to} min={filter.from || undefined} onChange={(e) => set("to", e.target.value)} />}</Field>
            <Field label="Search">{(id) => <TextInput id={id} placeholder="Alarm or item" value={filter.search} onChange={(e) => set("search", e.target.value)} />}</Field>
          </div>
          <InfoTable head={false} className="mt-[14px]">
            <InfoRow label="Rows">{alarms.data ? formatNumber(total, 0) : "—"}</InfoRow>
          </InfoTable>
          <div className="mt-[14px] flex gap-2">
            <a className="btn btn-primary" href={alarmCsvUrl(filter)} download aria-disabled={total === 0 || undefined}>
              <Icon path={mdiFileDelimitedOutline} size={16} />
              CSV
            </a>
          </div>
        </Box>

        <Box
          flush
          className="min-w-0 flex-1"
          title={
            <span className="inline-flex items-center gap-2">
              Preview
              <StatusBadge level="info">{total > PREVIEW ? `first ${PREVIEW} of ${formatNumber(total, 0)}` : `${total} rows`}</StatusBadge>
            </span>
          }
        >
          <table className="table table-hover" aria-label="Alarm report preview">
            <thead>
              <tr>
                <th>Severity</th>
                <th>Raised</th>
                <th>Cleared</th>
                <th>Duration</th>
                <th>Item</th>
                <th>Alarm</th>
                <th>Acknowledged</th>
              </tr>
            </thead>
            <tbody>
              {alarms.isError ? (
                <tr>
                  <td colSpan={7} className="table-empty">
                    {errorMessage(alarms.error)}
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="table-empty">
                    {alarms.isPending ? "Loading…" : "No alarms"}
                  </td>
                </tr>
              ) : null}
              {rows.map((a) => (
                <tr key={a.id}>
                  <td>
                    <StatusBadge level={a.state === "cleared" ? "off" : SEVERITY_LEVEL[a.severity]}>{a.severity === "critical" ? "Critical" : "Warning"}</StatusBadge>
                  </td>
                  <td className="whitespace-nowrap">{formatDateTime(a.raisedAt)}</td>
                  <td className="whitespace-nowrap">{a.clearedAt ? formatDateTime(a.clearedAt) : "—"}</td>
                  <td className="whitespace-nowrap">{a.clearedAt ? durationText(a.raisedAt, a.clearedAt) : "—"}</td>
                  <td>
                    {a.itemId ? (
                      <Link className="link" to={`/assets/${a.itemId}`}>
                        {a.itemName}
                      </Link>
                    ) : (
                      (a.itemName ?? "—")
                    )}
                  </td>
                  <td>{a.message}</td>
                  <td className="whitespace-nowrap">{a.acknowledgedAt ? `${formatDateTime(a.acknowledgedAt, false)} ${a.acknowledgedBy ?? ""}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Box>
      </div>
    </ReportsFrame>
  );
}
