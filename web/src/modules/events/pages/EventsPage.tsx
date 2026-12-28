import { mdiCheck, mdiFileDelimitedOutline } from "@mdi/js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link, Navigate, useParams } from "react-router";

import { Workspace } from "@/app/layout/AppLayout";
import { LocationPicker } from "@/app/layout/LocationPicker";
import { useLocationScope } from "@/app/layout/locations";
import { EVENTS_TABS } from "@/app/pages/sections";
import { errorMessage } from "@/shared/api/apiFetch";
import { useCan } from "@/shared/api/session";
import { formatDateTime } from "@/shared/format";
import { DataTable } from "@/shared/table/DataTable";
import type { DataColumn } from "@/shared/table/DataTable";
import { usePage } from "@/shared/table/usePage";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { Select, TextInput } from "@/shared/ui/Field";
import { Icon } from "@/shared/ui/Icon";
import { PageHeader } from "@/shared/ui/PageHeader";
import { SubTabs } from "@/shared/ui/SubTabs";
import { useDebounced } from "@/shared/useDebounced";

import { ALARMS_KEY, ALARM_REFRESH_MS, EMPTY_FILTER, KINDS, SEVERITIES, STATES, alarmCsvUrl, getActiveAlarms, getAlarmHistory } from "../api";
import type { Alarm, AlarmFilter } from "../api";
import { AckDialog, AlarmDialog, SeverityBadge, alarmValue, alarmsText } from "../components/AlarmDialogs";

type HistoryFilter = Omit<AlarmFilter, "locationId">;
const NONE: Alarm[] = [];

/** "2 h 05 min" between two ISO times. */
export function durationText(fromIso: string, toIso: string): string {
  const s = Math.max(0, Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${String(m % 60).padStart(2, "0")} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

const lastPart = (path: string | null) => path?.split(" › ").at(-1) ?? "—";
const nowrap = (text: string) => <span className="whitespace-nowrap">{text}</span>;

/** Frame of both lists: header with the main button, the tab strip, and the list in the rest of the screen. */
function EventsFrame({ crumb, tools, children }: { crumb: string; tools?: ReactNode; children: ReactNode }) {
  return (
    <>
      <PageHeader title="Events" breadcrumb={[{ label: "Events" }, { label: crumb }]}>
        {tools}
      </PageHeader>
      <Workspace className="flex flex-col">
        <SubTabs tabs={EVENTS_TABS} label="Events sections" />
        <div className="report-body">{children}</div>
      </Workspace>
    </>
  );
}

// ---------------------------------------------------------------- filters
function LocationField() {
  const { locationId, setLocationId } = useLocationScope();
  return (
    <>
      <label className="control-label" htmlFor="alarms-location">
        Location
      </label>
      <LocationPicker id="alarms-location" className="w-[170px]" pick="filter" value={locationId} onChange={setLocationId} />
    </>
  );
}

function SeverityField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <>
      <label className="control-label ml-1" htmlFor="alarms-severity">
        Severity
      </label>
      <Select id="alarms-severity" className="auto" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All</option>
        {SEVERITIES.map((s) => (
          <option key={s} value={s}>
            {s === "critical" ? "Critical" : "Warning"}
          </option>
        ))}
      </Select>
    </>
  );
}

function SearchField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <TextInput type="search" className="auto ml-auto !w-[190px]" aria-label="Search" placeholder="Alarm or asset" value={value} onChange={(e) => onChange(e.target.value)} />;
}

/** Severity, type, state and time range of the history. */
function HistoryFields({ filter, onChange }: { filter: HistoryFilter; onChange: (f: HistoryFilter) => void }) {
  const set = <K extends keyof HistoryFilter>(k: K, v: HistoryFilter[K]) => onChange({ ...filter, [k]: v });
  return (
    <>
      <SeverityField value={filter.severity} onChange={(v) => set("severity", v)} />
      <label className="control-label ml-1" htmlFor="alarms-kind">
        Type
      </label>
      <Select id="alarms-kind" className="auto" value={filter.kind} onChange={(e) => set("kind", e.target.value)}>
        <option value="">All</option>
        {KINDS.map((k) => (
          <option key={k.value} value={k.value}>
            {k.label}
          </option>
        ))}
      </Select>
      <label className="control-label ml-1" htmlFor="alarms-state">
        State
      </label>
      <Select id="alarms-state" className="auto" value={filter.state} onChange={(e) => set("state", e.target.value)}>
        <option value="">All</option>
        {STATES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </Select>
      <span className="ml-1 inline-flex items-center gap-2">
        <label className="control-label" htmlFor="alarms-from">
          From
        </label>
        <TextInput id="alarms-from" type="datetime-local" className="auto" value={filter.from} max={filter.to || undefined} onChange={(e) => set("from", e.target.value)} />
        <label className="control-label ml-1" htmlFor="alarms-to">
          To
        </label>
        <TextInput id="alarms-to" type="datetime-local" className="auto" value={filter.to} min={filter.from || undefined} onChange={(e) => set("to", e.target.value)} />
      </span>
    </>
  );
}

// ---------------------------------------------------------------- columns of both lists
const SEVERITY: DataColumn<Alarm> = { id: "severity", header: "Severity", hideable: false, cell: (a) => <SeverityBadge alarm={a} /> };
const RAISED: DataColumn<Alarm> = { id: "raisedAt", header: "Raised", hideable: false, cell: (a) => nowrap(formatDateTime(a.raisedAt)) };
const ASSET: DataColumn<Alarm> = {
  id: "item", header: "Asset", hideable: false,
  cell: (a) =>
    a.itemId ? (
      <Link className="link whitespace-nowrap" to={`/assets/${a.itemId}`} onClick={(e) => e.stopPropagation()}>
        {a.itemName}
      </Link>
    ) : (
      (a.itemName ?? "—")
    ),
};
/** The text of the alarm opens it. */
const message = (onOpen: (a: Alarm) => void): DataColumn<Alarm> => ({
  id: "message", header: "Alarm", hideable: false,
  cell: (a) => (
    <button
      type="button"
      className="link link-quiet text-left"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(a);
      }}
    >
      {a.message}
    </button>
  ),
});
const ACKNOWLEDGED: DataColumn<Alarm> = {
  id: "ack", header: "Acknowledged", hideable: false,
  cell: (a) => (a.acknowledgedAt ? <span title={formatDateTime(a.acknowledgedAt)}>{`${formatDateTime(a.acknowledgedAt, false)} ${a.acknowledgedBy ?? ""}`}</span> : "—"),
};

// ---------------------------------------------------------------- active
/** Active alarms: filter, tick, acknowledge. Only the ticked alarms that the filter shows are acknowledged. */
function ActiveAlarms() {
  const { locationId } = useLocationScope();
  const canAck = useCan("editor");
  const [severity, setSeverity] = useState("");
  const [search, setSearch] = useState("");
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  const [opened, setOpened] = useState<Alarm | null>(null);
  // the alarms of the pop-up stay the same while the list behind it refreshes
  const [acking, setAcking] = useState<ReadonlyArray<Alarm> | null>(null);
  const active = useQuery({
    queryKey: [...ALARMS_KEY, "active", locationId],
    queryFn: ({ signal }) => getActiveAlarms(locationId, signal),
    refetchInterval: ALARM_REFRESH_MS,
    placeholderData: keepPreviousData,
    meta: { silent: true },
  });
  const alarms = active.data ?? NONE;
  const q = search.trim().toLowerCase();
  const shown = useMemo(
    () => alarms.filter((a) => (severity === "" || a.severity === severity) && (q === "" || `${a.message}\n${a.itemName ?? ""}`.toLowerCase().includes(q))),
    [alarms, severity, q],
  );
  const { page, ...paging } = usePage({ locationId, severity, q });

  const open = shown.filter((a) => !a.acknowledgedAt);
  const picked = open.filter((a) => ticked.has(a.id));
  const all = open.length > 0 && picked.length === open.length;
  const tick = (list: ReadonlyArray<Alarm>, on: boolean) => {
    const next = new Set(ticked);
    for (const a of list) {
      if (on) next.add(a.id);
      else next.delete(a.id);
    }
    setTicked(next);
  };

  const columns: ReadonlyArray<DataColumn<Alarm>> = [
    ...(canAck
      ? [{
          id: "tick", label: "Tick", width: 40, hideable: false,
          header: <input type="checkbox" aria-label="Tick all" disabled={open.length === 0} checked={all} onChange={() => tick(open, !all)} />,
          cell: (a: Alarm) =>
            a.acknowledgedAt ? null : (
              <input type="checkbox" aria-label={`Tick ${a.message}`} checked={ticked.has(a.id)} onClick={(e) => e.stopPropagation()} onChange={() => tick([a], !ticked.has(a.id))} />
            ),
        }]
      : []),
    SEVERITY,
    RAISED,
    ASSET,
    { id: "location", header: "Location", hideable: false, cell: (a) => <span title={a.locationPath ?? undefined}>{lastPart(a.locationPath)}</span> },
    message(setOpened),
    { id: "value", header: "Value", numeric: true, hideable: false, cell: (a) => nowrap(alarmValue(a)) },
    ACKNOWLEDGED,
  ];

  return (
    <EventsFrame
      crumb="Active alarms"
      tools={
        canAck ? (
          <Button variant="primary" icon={mdiCheck} disabled={picked.length === 0} title={picked.length === 0 ? "Tick the alarms to acknowledge" : undefined} onClick={() => setAcking(picked)}>
            {picked.length === 0 ? "Acknowledge" : `Acknowledge ${alarmsText(picked.length)}`}
          </Button>
        ) : null
      }
    >
      <Box flush primary className="power-fill" bodyClassName="report-table">
        <DataTable
          fill
          label="Active alarms"
          columns={columns}
          rows={shown.slice((page - 1) * paging.pageSize, page * paging.pageSize)}
          rowKey={(a) => a.id}
          rowClassName={(a) => (a.acknowledgedAt ? undefined : "row-unacked")}
          total={shown.length}
          page={page}
          {...paging}
          loading={active.isPending}
          error={active.isError ? errorMessage(active.error) : null}
          emptyLabel="No active alarms"
          onRowClick={canAck ? (a) => (a.acknowledgedAt ? undefined : tick([a], !ticked.has(a.id))) : undefined}
          toolbar={
            <>
              <LocationField />
              <SeverityField value={severity} onChange={setSeverity} />
              <SearchField value={search} onChange={setSearch} />
            </>
          }
        />
      </Box>
      {acking ? (
        <AckDialog
          alarms={acking}
          onClose={() => setAcking(null)}
          onDone={() => {
            setAcking(null);
            setTicked(new Set());
          }}
        />
      ) : null}
      {opened ? <AlarmDialog alarm={opened} onClose={() => setOpened(null)} /> : null}
    </EventsFrame>
  );
}

// ---------------------------------------------------------------- history
/** Alarm history: filter, export. The export has every alarm that matches, not only the page on screen. */
function AlarmHistory() {
  const { locationId, setLocationId } = useLocationScope();
  const [filter, setFilter] = useState<HistoryFilter>(EMPTY_FILTER);
  const [opened, setOpened] = useState<Alarm | null>(null);
  const asked: AlarmFilter = { ...filter, locationId, search: useDebounced(filter.search.trim()) };
  const paging = usePage(asked);
  const history = useQuery({
    queryKey: [...ALARMS_KEY, "history", asked, paging.page, paging.pageSize],
    queryFn: ({ signal }) => getAlarmHistory(asked, paging.page, paging.pageSize, signal),
    placeholderData: keepPreviousData,
    meta: { silent: true },
  });
  const filtered = locationId !== null || Object.values(filter).some((v) => v !== "");

  const columns: ReadonlyArray<DataColumn<Alarm>> = [
    SEVERITY,
    RAISED,
    { id: "clearedAt", header: "Cleared", hideable: false, cell: (a) => nowrap(a.clearedAt ? formatDateTime(a.clearedAt) : "—") },
    { id: "duration", header: "Duration", hideable: false, cell: (a) => nowrap(a.clearedAt ? durationText(a.raisedAt, a.clearedAt) : "—") },
    ASSET,
    message(setOpened),
    ACKNOWLEDGED,
    { id: "comment", header: "Comment", hideable: false, cell: (a) => (a.comment ? <span className="cell-clip !max-w-[180px]" title={a.comment}>{a.comment}</span> : "—") },
  ];

  return (
    <EventsFrame
      crumb="Alarm history"
      tools={
        <a className="btn btn-primary" href={alarmCsvUrl({ ...filter, locationId })} download>
          <Icon path={mdiFileDelimitedOutline} size={16} />
          Export CSV
        </a>
      }
    >
      <Box flush primary className="power-fill" bodyClassName="report-table">
        <DataTable
          fill
          label="Alarm history"
          columns={columns}
          rows={history.data?.rows ?? NONE}
          rowKey={(a) => a.id}
          total={history.data?.total ?? 0}
          {...paging}
          loading={history.isFetching}
          error={history.isError ? errorMessage(history.error) : null}
          emptyLabel="No alarms"
          toolbar={
            <>
              <LocationField />
              <HistoryFields filter={filter} onChange={setFilter} />
              <Button
                disabled={!filtered}
                onClick={() => {
                  setFilter(EMPTY_FILTER);
                  setLocationId(null);
                }}
              >
                Clear
              </Button>
              <SearchField value={filter.search} onChange={(search) => setFilter({ ...filter, search })} />
            </>
          }
        />
      </Box>
      {opened ? <AlarmDialog alarm={opened} onClose={() => setOpened(null)} /> : null}
    </EventsFrame>
  );
}

/** Events: Active alarms (tick, acknowledge) and Alarm history (filter, export). */
export function EventsPage() {
  const { page } = useParams();
  if (page === "active") return <ActiveAlarms />;
  if (page === "history") return <AlarmHistory />;
  return <Navigate to="/events/active" replace />;
}
