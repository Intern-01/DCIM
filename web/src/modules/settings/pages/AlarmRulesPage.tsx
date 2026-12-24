import { mdiAutoFix, mdiDeleteOutline, mdiPencil, mdiPlus } from "@mdi/js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDeferredValue, useMemo, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { LocationPicker } from "@/app/layout/LocationPicker";
import { useLocationScope } from "@/app/layout/locations";
import {
  ALARMS_KEY, CONDITIONS, RULES_KEY, SEVERITIES, SEVERITY_LEVEL, createAlarmRule, createDefaultRules, deleteAlarmRule, getAlarmRules, ruleText, updateAlarmRule,
} from "@/modules/events/api";
import type { AlarmRule, AlarmRuleWrite } from "@/modules/events/api";
import { MONITORING_KEY, getDevicePoints, getDevices } from "@/modules/monitoring/api";
import { ApiError, errorMessage } from "@/shared/api/apiFetch";
import { formatValue } from "@/shared/format";
import { Box } from "@/shared/ui/Box";
import { Button, ToolButton } from "@/shared/ui/Button";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { Checkbox, Field, Select, TextInput } from "@/shared/ui/Field";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { Modal } from "@/shared/ui/Modal";
import { StatusBadge } from "@/shared/ui/Status";

import { fieldError, formLine } from "../api";
import { SettingsFrame } from "../SettingsFrame";

const LABELS = { "--label-width": "110px" } as CSSProperties;
const severityText = (s: string) => (s === "critical" ? "Critical" : "Warning");

function RuleDialog({ rule, onClose }: { rule: AlarmRule | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [deviceId, setDeviceId] = useState<number | null>(null);
  const [pointId, setPointId] = useState<number | null>(rule?.pointId ?? null);
  const [condition, setCondition] = useState(rule?.condition ?? "above");
  const [threshold, setThreshold] = useState(rule ? String(rule.threshold) : "");
  const [delayS, setDelayS] = useState(String(rule?.delayS ?? 60));
  const [severity, setSeverity] = useState(rule?.severity ?? "warning");
  const [message, setMessage] = useState(rule?.message ?? "");
  const [enabled, setEnabled] = useState(rule?.enabled ?? true);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const err = (key: string) => fieldError(errors, key);

  const devices = useQuery({ queryKey: [...MONITORING_KEY, "devices", "all"], queryFn: ({ signal }) => getDevices({}, signal), enabled: rule === null });
  const points = useQuery({
    queryKey: [...MONITORING_KEY, "points", deviceId],
    queryFn: ({ signal }) => getDevicePoints(deviceId!, signal),
    enabled: rule === null && deviceId !== null,
  });
  const point = points.data?.find((p) => p.id === pointId);

  const save = useMutation({
    mutationFn: () => {
      const body: AlarmRuleWrite = {
        pointId: pointId ?? 0, condition, threshold: threshold.trim() === "" ? Number.NaN : Number(threshold), delayS: Number(delayS) || 0,
        severity, message: message.trim() || null, enabled,
      };
      return rule ? updateAlarmRule(rule.id, body) : createAlarmRule(body);
    },
    onMutate: () => {
      setErrors({});
      setFormError(null);
    },
    onSuccess: async () => {
      toast.success(rule ? "Alarm rule saved" : "Alarm rule added");
      await Promise.all([queryClient.invalidateQueries({ queryKey: RULES_KEY }), queryClient.invalidateQueries({ queryKey: ALARMS_KEY })]);
      onClose();
    },
    onError: (error) => {
      setFormError(formLine(error, ["pointId", "condition", "threshold", "delayS", "severity", "message"]));
      if (error instanceof ApiError) setErrors(error.fieldErrors);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!save.isPending) save.mutate();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={rule ? "Edit alarm rule" : "Add alarm rule"}
      width={560}
      footer={
        <>
          {formError ? (
            <span className="help-error !mt-0 mr-auto" role="alert">
              {formError}
            </span>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <form className="form-horizontal" style={LABELS} onSubmit={submit}>
        {rule ? (
          <>
            <Field label="Item">{() => <div className="pt-[6px]">{rule.itemName}</div>}</Field>
            <Field label="Point">{() => <div className="pt-[6px]">{rule.pointName}</div>}</Field>
          </>
        ) : (
          <>
            <Field label="Device" required>
              {(id) => (
                <Select
                  id={id}
                  value={deviceId ?? ""}
                  onChange={(e) => {
                    setDeviceId(Number(e.target.value) || null);
                    setPointId(null);
                  }}
                >
                  <option value="">Select</option>
                  {(devices.data ?? [])
                    .toSorted((a, b) => a.itemName.localeCompare(b.itemName))
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.itemName}
                      </option>
                    ))}
                </Select>
              )}
            </Field>
            <Field label="Point" required error={err("pointId")}>
              {(id) => (
                <Select id={id} value={pointId ?? ""} disabled={deviceId === null} invalid={Boolean(err("pointId"))} onChange={(e) => setPointId(Number(e.target.value) || null)}>
                  <option value="">Select</option>
                  {(points.data ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.unit ? ` (${p.unit})` : ""}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {point ? <Field label="Last value">{() => <div className="pt-[6px]">{point.lastText ?? formatValue(point.lastValue, point.unit)}</div>}</Field> : null}
          </>
        )}
        <Field label="Condition" required error={err("condition")}>
          {(id) => (
            <Select id={id} className="!w-[160px]" value={condition} onChange={(e) => setCondition(e.target.value)}>
              {CONDITIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Threshold" required error={err("threshold")}>
          {(id) => (
            <span className="flex items-center gap-2">
              <TextInput id={id} type="number" step="any" className="!w-[120px]" value={threshold} invalid={Boolean(err("threshold"))} onChange={(e) => setThreshold(e.target.value)} />
              <span className="text-muted">{rule?.unit ?? point?.unit ?? ""}</span>
            </span>
          )}
        </Field>
        <Field label="Delay" error={err("delayS")}>
          {(id) => (
            <span className="flex items-center gap-2">
              <TextInput id={id} type="number" min={0} className="!w-[90px]" value={delayS} invalid={Boolean(err("delayS"))} onChange={(e) => setDelayS(e.target.value)} />
              <span className="text-muted">s</span>
            </span>
          )}
        </Field>
        <Field label="Severity" required error={err("severity")}>
          {(id) => (
            <Select id={id} className="!w-[160px]" value={severity} onChange={(e) => setSeverity(e.target.value)}>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {severityText(s)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Message" error={err("message")}>
          {(id) => <TextInput id={id} maxLength={200} placeholder="e.g. On battery" value={message} onChange={(e) => setMessage(e.target.value)} />}
        </Field>
        <Field label="Enabled">
          {() => (
            <div className="pt-[5px]">
              <Checkbox label="Evaluate after each poll" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            </div>
          )}
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** Settings › Alarm rules: one row per rule; the evaluator raises after the delay and clears when the condition is false. */
export function AlarmRulesPage() {
  const queryClient = useQueryClient();
  const { locationId, setLocationId } = useLocationScope();
  const rules = useQuery({ queryKey: [...RULES_KEY, locationId], queryFn: ({ signal }) => getAlarmRules(locationId, signal), meta: { silent: true } });
  const [search, setSearch] = useState("");
  const [severity, setSeverity] = useState("");
  const [activeOnly, setActiveOnly] = useState(false);
  const [editing, setEditing] = useState<AlarmRule | "new" | null>(null);
  const [removing, setRemoving] = useState<AlarmRule | null>(null);
  const deferred = useDeferredValue(search.trim().toLowerCase());

  const rows = useMemo(
    () =>
      (rules.data ?? []).filter(
        (r) =>
          (!severity || r.severity === severity) &&
          (!activeOnly || r.active) &&
          (!deferred || r.itemName.toLowerCase().includes(deferred) || r.pointName.toLowerCase().includes(deferred) || (r.message ?? "").toLowerCase().includes(deferred)),
      ),
    [rules.data, severity, activeOnly, deferred],
  );

  const defaults = useMutation({
    mutationFn: createDefaultRules,
    onSuccess: async (r) => {
      toast.success(r.created === 0 ? "Every point already has rules" : `${r.created} default rule${r.created === 1 ? "" : "s"} added`);
      await queryClient.invalidateQueries({ queryKey: RULES_KEY });
    },
  });
  const remove = useMutation({
    mutationFn: (id: number) => deleteAlarmRule(id),
    onSuccess: async () => {
      toast.success("Alarm rule deleted");
      setRemoving(null);
      await Promise.all([queryClient.invalidateQueries({ queryKey: RULES_KEY }), queryClient.invalidateQueries({ queryKey: ALARMS_KEY })]);
    },
    onError: () => setRemoving(null),
  });

  return (
    <SettingsFrame crumbs={[{ label: "Alarm rules" }]}>
      <Box
        primary
        flush
        title={
          <span className="inline-flex items-center gap-2">
            Alarm rules
            <StatusBadge level="info">{rules.data ? `${rows.length} of ${rules.data.length}` : "—"}</StatusBadge>
          </span>
        }
        tools={
          <>
            <Button size="sm" icon={mdiAutoFix} busy={defaults.isPending} onClick={() => defaults.mutate()}>
              Create default rules
            </Button>
            <Button size="sm" variant="primary" icon={mdiPlus} onClick={() => setEditing("new")}>
              Add rule
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-line-soft)] px-[10px] py-2">
          <label className="control-label" htmlFor="rules-location">
            Location
          </label>
          <LocationPicker id="rules-location" className="w-[210px]" pick="filter" value={locationId} onChange={setLocationId} />
          <label className="control-label ml-1" htmlFor="rules-severity">
            Severity
          </label>
          <Select id="rules-severity" className="auto" value={severity} onChange={(e) => setSeverity(e.target.value)}>
            <option value="">All</option>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {severityText(s)}
              </option>
            ))}
          </Select>
          <TextInput type="search" className="auto ml-1 !w-[220px]" placeholder="Search item, point or message" aria-label="Search item, point or message" value={search} onChange={(e) => setSearch(e.target.value)} />
          <span className="ml-1">
            <Checkbox label="In alarm" checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} />
          </span>
        </div>
        <table className="table table-hover" aria-label="Alarm rules">
          <thead>
            <tr>
              <th>Item</th>
              <th>Location</th>
              <th>Point</th>
              <th>Rule</th>
              <th className="num">Delay</th>
              <th>Severity</th>
              <th>Message</th>
              <th className="num">Last value</th>
              <th>State</th>
              <th style={{ width: 76 }} />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.enabled ? undefined : "text-muted"}>
                <td>
                  <Link className="link" to={`/assets/${r.itemId}`}>
                    {r.itemName}
                  </Link>
                </td>
                <td title={r.locationPath ?? undefined}>{r.locationPath?.split(" › ").at(-1) ?? "—"}</td>
                <td>{r.pointName}</td>
                <td className="whitespace-nowrap">{ruleText(r)}</td>
                <td className="num">{r.delayS} s</td>
                <td>
                  <StatusBadge level={SEVERITY_LEVEL[r.severity]}>{severityText(r.severity)}</StatusBadge>
                </td>
                <td>{r.message ?? "—"}</td>
                <td className="num">{formatValue(r.lastValue, r.unit)}</td>
                <td>{!r.enabled ? <StatusBadge level="off">Disabled</StatusBadge> : r.active ? <StatusBadge level={SEVERITY_LEVEL[r.severity]}>In alarm</StatusBadge> : <StatusBadge level="ok">Normal</StatusBadge>}</td>
                <td className="actions">
                  <ToolButton icon={mdiPencil} label={`Edit rule ${r.itemName} ${r.pointName}`} onClick={() => setEditing(r)} />
                  <ToolButton icon={mdiDeleteOutline} label={`Delete rule ${r.itemName} ${r.pointName}`} onClick={() => setRemoving(r)} />
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={10} className="table-empty" role={rules.isError ? "alert" : undefined}>
                  {rules.isPending ? "Loading…" : rules.isError ? errorMessage(rules.error) : "No alarm rules"}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Box>

      {editing ? <RuleDialog key={editing === "new" ? "new" : editing.id} rule={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
      <ConfirmDialog open={removing !== null} title="Delete alarm rule" busy={remove.isPending} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing.id)}>
        <InfoTable>
          <InfoRow label="Item">{removing?.itemName}</InfoRow>
          <InfoRow label="Point">{removing?.pointName}</InfoRow>
          <InfoRow label="Rule">{removing ? ruleText(removing) : ""}</InfoRow>
          <InfoRow label="Active alarm">{removing?.active ? "Cleared on delete" : "—"}</InfoRow>
        </InfoTable>
      </ConfirmDialog>
    </SettingsFrame>
  );
}
