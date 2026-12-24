import { mdiCheck, mdiCommentEditOutline, mdiFileDelimitedOutline, mdiRefresh } from "@mdi/js";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Link, Navigate, useParams } from "react-router";
import { toast } from "sonner";

import { Workspace } from "@/app/layout/AppLayout";
import { LocationFilter } from "@/app/layout/LocationFilter";
import { useLocationScope } from "@/app/layout/locations";
import { EVENTS_TABS } from "@/app/pages/sections";
import { useCan } from "@/shared/api/session";
import { errorMessage } from "@/shared/api/apiFetch";
import { formatDateTime, formatValue } from "@/shared/format";
import { DataTable } from "@/shared/table/DataTable";
import type { DataColumn } from "@/shared/table/DataTable";
import { Box } from "@/shared/ui/Box";
import { Button, ToolButton } from "@/shared/ui/Button";
import { Field, Select, TextArea, TextInput } from "@/shared/ui/Field";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { Icon } from "@/shared/ui/Icon";
import { Modal } from "@/shared/ui/Modal";
import { PageHeader } from "@/shared/ui/PageHeader";
import { StatusBadge } from "@/shared/ui/Status";
import { SubTabs } from "@/shared/ui/SubTabs";

import {
  ALARMS_KEY, ALARM_REFRESH_MS, EMPTY_FILTER, KINDS, SEVERITIES, SEVERITY_LEVEL, STATES, ackAlarm, alarmCsvUrl, commentAlarm, getActiveAlarms,
  getAlarmCounts, getAlarmHistory, kindLabel,
} from "../api";
import type { Alarm, AlarmFilter } from "../api";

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

/** Measured value; enum and flag points (no unit, whole number) without decimals. */
export const alarmValue = (a: Pick<Alarm, "value" | "unit">) =>
  a.value === null ? "—" : !a.unit && Number.isInteger(a.value) ? String(a.value) : formatValue(a.value, a.unit);

const lastPart = (path: string | null) => path?.split(" › ").at(-1) ?? "—";

function SeverityBadge({ alarm }: { alarm: Pick<Alarm, "severity" | "state"> }) {
  // A cleared alarm keeps its severity in grey; the Cleared column says when.
  return <StatusBadge level={alarm.state === "cleared" ? "off" : SEVERITY_LEVEL[alarm.severity]}>{alarm.severity === "critical" ? "Critical" : "Warning"}</StatusBadge>;
}

function ItemLink({ alarm }: { alarm: Alarm }) {
  if (!alarm.itemId) return <>{alarm.itemName ?? "—"}</>;
  return (
    <Link className="link" to={`/assets/${alarm.itemId}`}>
      {alarm.itemName}
    </Link>
  );
}

function EventsFrame({ crumb, children }: { crumb: string; children: ReactNode }) {
  return (
    <>
      <PageHeader title="Events" breadcrumb={[{ label: "Events" }, { label: crumb }]}>
        <LocationFilter />
      </PageHeader>
      <Workspace>
        <SubTabs tabs={EVENTS_TABS} label="Events sections" />
        {children}
      </Workspace>
    </>
  );
}

// ---------------------------------------------------------------- acknowledge / comment
/** Acknowledge (records time and user) or edit the comment of an alarm. */
export function AlarmDialog({ alarm, mode, onClose }: { alarm: Alarm; mode: "ack" | "comment"; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [comment, setComment] = useState(alarm.comment ?? "");
  const save = useMutation({
    mutationFn: () => (mode === "ack" ? ackAlarm(alarm.id, comment) : commentAlarm(alarm.id, comment)),
    onSuccess: async () => {
      toast.success(mode === "ack" ? "Alarm acknowledged" : "Comment saved");
      await queryClient.invalidateQueries({ queryKey: ALARMS_KEY });
      await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      onClose();
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={mode === "ack" ? "Acknowledge alarm" : "Alarm comment"}
      width={560}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={mode === "ack" ? mdiCheck : undefined} busy={save.isPending} onClick={() => save.mutate()}>
            {mode === "ack" ? "Acknowledge" : "Save"}
          </Button>
        </>
      }
    >
      <InfoTable>
        <InfoRow label="Severity">
          <SeverityBadge alarm={alarm} />
        </InfoRow>
        <InfoRow label="Item">{alarm.itemName ?? "—"}</InfoRow>
        <InfoRow label="Location">{alarm.locationPath ?? "—"}</InfoRow>
        <InfoRow label="Alarm">{alarm.message}</InfoRow>
        <InfoRow label="Raised">{formatDateTime(alarm.raisedAt)}</InfoRow>
        {alarm.acknowledgedAt ? (
          <InfoRow label="Acknowledged">
          {formatDateTime(alarm.acknowledgedAt)} {alarm.acknowledgedBy}
          </InfoRow>
        ) : null}
      </InfoTable>
      <div className="form-horizontal mt-[12px]" style={{ "--label-width": "110px" } as CSSProperties}>
        <Field label="Comment">
          {(id) => <TextArea id={id} rows={3} maxLength={1000} autoFocus value={comment} onChange={(e) => setComment(e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}

function AckCell({ alarm, onAck }: { alarm: Alarm; onAck: (a: Alarm) => void }) {
  const canAck = useCan("editor");
  if (alarm.acknowledgedAt)
    return (
      <span title={`${formatDateTime(alarm.acknowledgedAt)} ${alarm.acknowledgedBy ?? ""}`}>
        {formatDateTime(alarm.acknowledgedAt, false)} <span className="text-muted">{alarm.acknowledgedBy}</span>
      </span>
    );
  if (alarm.state === "cleared" || !canAck) return <>—</>;
  return (
    <Button size="sm" icon={mdiCheck} onClick={() => onAck(alarm)}>
      Ack
    </Button>
  );
}

function CommentCell({ alarm, onEdit }: { alarm: Alarm; onEdit: (a: Alarm) => void }) {
  return (
    <span className="flex items-center gap-1">
      <span className="cell-clip flex-1" title={alarm.comment ?? undefined}>
        {alarm.comment ?? "—"}
      </span>
      <ToolButton icon={mdiCommentEditOutline} label={`Comment on alarm ${alarm.id}`} onClick={() => onEdit(alarm)} />
    </span>
  );
}

// ---------------------------------------------------------------- active
function ActiveAlarms() {
  const { locationId } = useLocationScope();
  const active = useQuery({
    queryKey: [...ALARMS_KEY, "active", locationId],
    queryFn: ({ signal }) => getActiveAlarms(locationId, signal),
    refetchInterval: ALARM_REFRESH_MS,
    placeholderData: keepPreviousData,
    meta: { silent: true },
  });
  const counts = useQuery({ queryKey: [...ALARMS_KEY, "counts", locationId], queryFn: ({ signal }) => getAlarmCounts(locationId, signal), refetchInterval: ALARM_REFRESH_MS, meta: { silent: true } });
  const [dialog, setDialog] = useState<{ alarm: Alarm; mode: "ack" | "comment" } | null>(null);
  const rows = active.data ?? [];
  const c = counts.data;

  return (
    <EventsFrame crumb="Active alarms">
      <Box
        primary
        flush
        title={
          <span className="inline-flex items-center gap-2">
            Active alarms
            {c ? (
              <>
                <StatusBadge level={c.critical > 0 ? "crit" : "off"}>{c.critical} critical</StatusBadge>
                <StatusBadge level={c.warning > 0 ? "warn" : "off"}>{c.warning} warning</StatusBadge>
                <StatusBadge level={c.unacknowledged > 0 ? "info" : "off"}>{c.unacknowledged} not acknowledged</StatusBadge>
              </>
            ) : null}
          </span>
        }
        tools={
          <Button size="sm" icon={mdiRefresh} busy={active.isFetching} onClick={() => void active.refetch()}>
            Refresh
          </Button>
        }
      >
        <table className="table table-hover" aria-label="Active alarms">
          <thead>
            <tr>
              <th style={{ width: 80 }}>Severity</th>
              <th style={{ width: 150 }}>Raised</th>
              <th>Item</th>
              <th>Location</th>
              <th>Point</th>
              <th className="num">Value</th>
              <th>Alarm</th>
              <th style={{ width: 170 }}>Acknowledged</th>
              <th style={{ width: 220 }}>Comment</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} className={a.acknowledgedAt ? undefined : "row-unacked"}>
                <td>
                  <SeverityBadge alarm={a} />
                </td>
                <td>{formatDateTime(a.raisedAt)}</td>
                <td>
                  <ItemLink alarm={a} />
                </td>
                <td title={a.locationPath ?? undefined}>{lastPart(a.locationPath)}</td>
                <td>{a.kind === "comm_loss" ? kindLabel(a.kind) : (a.pointName ?? "—")}</td>
                <td className="num">{alarmValue(a)}</td>
                <td>
                  <span className="cell-clip" title={a.message}>
                    {a.message}
                  </span>
                </td>
                <td>
                  <AckCell alarm={a} onAck={(alarm) => setDialog({ alarm, mode: "ack" })} />
                </td>
                <td>
                  <CommentCell alarm={a} onEdit={(alarm) => setDialog({ alarm, mode: "comment" })} />
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="table-empty" role={active.isError ? "alert" : undefined}>
                  {active.isPending ? "Loading…" : active.isError ? errorMessage(active.error) : "No active alarms"}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Box>
      {dialog ? <AlarmDialog key={`${dialog.alarm.id}-${dialog.mode}`} alarm={dialog.alarm} mode={dialog.mode} onClose={() => setDialog(null)} /> : null}
    </EventsFrame>
  );
}

// ---------------------------------------------------------------- history
/** Severity, kind, state, time range and search, shared by Alarm history and Reports › Alarms. */
export function AlarmFilterFields({ filter, onChange, idPrefix }: { filter: AlarmFilter; onChange: (f: AlarmFilter) => void; idPrefix: string }) {
  const set = <K extends keyof AlarmFilter>(k: K, v: AlarmFilter[K]) => onChange({ ...filter, [k]: v });
  return (
    <>
      <label className="control-label" htmlFor={`${idPrefix}-severity`}>
        Severity
      </label>
      <Select id={`${idPrefix}-severity`} className="auto" value={filter.severity} onChange={(e) => set("severity", e.target.value)}>
        <option value="">All</option>
        {SEVERITIES.map((s) => (
          <option key={s} value={s}>
            {s === "critical" ? "Critical" : "Warning"}
          </option>
        ))}
      </Select>
      <label className="control-label ml-1" htmlFor={`${idPrefix}-kind`}>
        Type
      </label>
      <Select id={`${idPrefix}-kind`} className="auto" value={filter.kind} onChange={(e) => set("kind", e.target.value)}>
        <option value="">All</option>
        {KINDS.map((k) => (
          <option key={k.value} value={k.value}>
            {k.label}
          </option>
        ))}
      </Select>
      <label className="control-label ml-1" htmlFor={`${idPrefix}-state`}>
        State
      </label>
      <Select id={`${idPrefix}-state`} className="auto" value={filter.state} onChange={(e) => set("state", e.target.value)}>
        <option value="">All</option>
        {STATES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </Select>
      <label className="control-label ml-1" htmlFor={`${idPrefix}-from`}>
        From
      </label>
      <TextInput id={`${idPrefix}-from`} type="datetime-local" className="auto" value={filter.from} max={filter.to || undefined} onChange={(e) => set("from", e.target.value)} />
      <label className="control-label ml-1" htmlFor={`${idPrefix}-to`}>
        To
      </label>
      <TextInput id={`${idPrefix}-to`} type="datetime-local" className="auto" value={filter.to} min={filter.from || undefined} onChange={(e) => set("to", e.target.value)} />
    </>
  );
}

function AlarmHistory() {
  const { locationId } = useLocationScope();
  const [filter, setFilter] = useState<Omit<AlarmFilter, "locationId">>(EMPTY_FILTER);
  const [searchText, setSearchText] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [dialog, setDialog] = useState<{ alarm: Alarm; mode: "ack" | "comment" } | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setFilter((f) => ({ ...f, search: searchText }));
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const full = useMemo<AlarmFilter>(() => ({ ...filter, locationId }), [filter, locationId]);
  const history = useQuery({
    queryKey: [...ALARMS_KEY, "history", full, page, pageSize],
    queryFn: ({ signal }) => getAlarmHistory(full, page, pageSize, signal),
    placeholderData: keepPreviousData,
    meta: { silent: true },
  });
  const filtered = Boolean(filter.severity || filter.kind || filter.state || filter.from || filter.to || searchText);

  const columns = useMemo<ReadonlyArray<DataColumn<Alarm>>>(
    () => [
      { id: "severity", header: "Severity", width: 80, hideable: false, cell: (a) => <SeverityBadge alarm={a} /> },
      { id: "raisedAt", header: "Raised", width: 150, cell: (a) => formatDateTime(a.raisedAt) },
      { id: "clearedAt", header: "Cleared", width: 150, cell: (a) => (a.clearedAt ? formatDateTime(a.clearedAt) : "—") },
      { id: "duration", header: "Duration", width: 90, cell: (a) => (a.clearedAt ? durationText(a.raisedAt, a.clearedAt) : "—") },
      { id: "kind", header: "Type", width: 90, defaultHidden: true, cell: (a) => kindLabel(a.kind) },
      { id: "item", header: "Item", cell: (a) => <ItemLink alarm={a} /> },
      { id: "location", header: "Location", cell: (a) => <span title={a.locationPath ?? undefined}>{lastPart(a.locationPath)}</span> },
      { id: "message", header: "Alarm", cell: (a) => <span className="cell-clip" title={a.message}>{a.message}</span> },
      { id: "ack", header: "Acknowledged", width: 170, cell: (a) => <AckCell alarm={a} onAck={(alarm) => setDialog({ alarm, mode: "ack" })} /> },
      { id: "comment", header: "Comment", width: 220, cell: (a) => <CommentCell alarm={a} onEdit={(alarm) => setDialog({ alarm, mode: "comment" })} /> },
    ],
    [],
  );

  return (
    <EventsFrame crumb="Alarm history">
      <Box
        primary
        flush
        title="Alarm history"
        tools={
          <a className="btn btn-sm" href={alarmCsvUrl(full)} download>
            <Icon path={mdiFileDelimitedOutline} size={16} />
            CSV
          </a>
        }
      >
        <DataTable
          columns={columns}
          rows={history.data?.rows ?? []}
          rowKey={(a) => a.id}
          total={history.data?.total ?? 0}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
          loading={history.isFetching}
          error={history.isError ? errorMessage(history.error) : null}
          emptyLabel="No alarms"
          storageKey="alarm-history"
          toolbar={
            <>
              <AlarmFilterFields
                idPrefix="history"
                filter={full}
                onChange={(f) => {
                  setFilter({ severity: f.severity, kind: f.kind, state: f.state, from: f.from, to: f.to, search: filter.search });
                  setPage(1);
                }}
              />
              <TextInput type="search" className="auto ml-1 !w-[190px]" placeholder="Search alarm or item" aria-label="Search alarm or item" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
              {filtered ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setFilter(EMPTY_FILTER);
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
      {dialog ? <AlarmDialog key={`${dialog.alarm.id}-${dialog.mode}`} alarm={dialog.alarm} mode={dialog.mode} onClose={() => setDialog(null)} /> : null}
    </EventsFrame>
  );
}

/** Events: Active alarms (ack, comment) and Alarm history (filters, CSV). */
export function EventsPage() {
  const { page } = useParams();
  if (page === "active") return <ActiveAlarms />;
  if (page === "history") return <AlarmHistory />;
  return <Navigate to="/events/active" replace />;
}
