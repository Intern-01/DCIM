import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { toast } from "sonner";

import { getItemPoints, placedItems } from "@/modules/assets/api";
import { ALARMS_KEY, CONDITIONS, RULES_KEY, SEVERITIES, changeAlarmRules, createAlarmRule, deleteAlarmRules, ruleText } from "@/modules/events/api";
import type { AlarmRule, RuleChanges } from "@/modules/events/api";
import { allDevices } from "@/modules/monitoring/api";
import { byRack } from "@/modules/monitoring/connectChoices";
import { ApiError } from "@/shared/api/apiFetch";
import { formatValue } from "@/shared/format";
import { Button } from "@/shared/ui/Button";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { Field, Select, TextInput } from "@/shared/ui/Field";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { Modal } from "@/shared/ui/Modal";

import { fieldError, formLine } from "../api";

const LABELS = { "--label-width": "110px" } as CSSProperties;
const NO_CHANGE = "No change";
const FIELDS = ["pointId", "condition", "threshold", "delayS", "severity", "message", "enabled"];

export const severityText = (s: string) => (s === "critical" ? "Critical" : "Warning");
export const rulesText = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "rule" : "rules"}`;

/** The fields of a rule as the form holds them. */
interface Draft {
  condition: string;
  threshold: string;
  delayS: string;
  severity: string;
  message: string;
  enabled: string;
}
type DraftKey = keyof Draft;

const NEW: Draft = { condition: "above", threshold: "", delayS: "60", severity: "warning", message: "", enabled: "yes" };
const draftOf = (r: AlarmRule): Draft => ({
  condition: r.condition, threshold: String(r.threshold), delayS: String(r.delayS), severity: r.severity, message: r.message ?? "", enabled: r.enabled ? "yes" : "no",
});

/** What the rules have in common; `mixed` names the fields in which they differ, which start empty. */
export function commonDraft(rules: ReadonlyArray<AlarmRule>): { draft: Draft; mixed: ReadonlySet<DraftKey> } {
  const [first, ...others] = rules.map(draftOf);
  const draft = { ...first! };
  const mixed = new Set<DraftKey>();
  for (const key of Object.keys(draft) as DraftKey[])
    if (others.some((o) => o[key] !== first![key])) {
      mixed.add(key);
      draft[key] = "";
    }
  return { draft, mixed };
}

/** A condition and a threshold only mean something on rules of one reading. */
export const sameReading = (rules: ReadonlyArray<AlarmRule>) => rules.every((r) => r.pointName === rules[0]!.pointName && r.role === rules[0]!.role && r.unit === rules[0]!.unit);

/** What was typed, for the server. A field that was emptied is wrong, except the message. */
export function changesOf(before: Draft, now: Draft): { changes: RuleChanges; errors: Record<string, string[]> } {
  const changes: RuleChanges = {};
  const errors: Record<string, string[]> = {};
  const number = (key: "threshold" | "delayS", text: string) => {
    const value = now[key].trim() === "" ? Number.NaN : Number(now[key]);
    if (Number.isFinite(value)) changes[key] = value;
    else errors[key] = [text];
  };
  if (now.condition !== before.condition) changes.condition = now.condition;
  if (now.threshold !== before.threshold) number("threshold", "Threshold must be a number.");
  if (now.delayS !== before.delayS) number("delayS", "Delay must be 0–86400 s.");
  if (now.severity !== before.severity) changes.severity = now.severity;
  if (now.message.trim() !== before.message) changes.message = now.message.trim();
  if (now.enabled !== before.enabled) changes.enabled = now.enabled === "yes";
  return { changes, errors };
}

function useRefreshRules() {
  const queryClient = useQueryClient();
  return () => Promise.all([queryClient.invalidateQueries({ queryKey: RULES_KEY }), queryClient.invalidateQueries({ queryKey: ALARMS_KEY })]);
}

/** Device and reading of a new rule. */
function ReadingFields({ itemId, pointId, error, onItem, onPoint }: {
  itemId: number; pointId: number; error: string | undefined; onItem: (id: number) => void; onPoint: (id: number, unit: string | null) => void;
}) {
  const placed = useQuery(placedItems());
  const devices = useQuery(allDevices);
  const points = useQuery({ queryKey: ["points", "item", itemId], queryFn: ({ signal }) => getItemPoints(itemId, signal), enabled: itemId > 0, meta: { silent: true } });
  const groups = useMemo(() => {
    if (!placed.data || !devices.data) return null;
    const read = new Set(devices.data.filter((d) => d.pointCount > 0).map((d) => d.itemId));
    return byRack(placed.data.items.filter((i) => read.has(i.id)));
  }, [placed.data, devices.data]);
  const point = points.data?.find((p) => p.id === pointId);
  return (
    <>
      <Field label="Device" required>
        {(id) => (
          <Select id={id} value={groups ? itemId || "" : ""} disabled={!groups} onChange={(e) => onItem(Number(e.target.value))}>
            <option value="">{groups ? "Select…" : "Loading…"}</option>
            {groups?.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Reading" required error={error}>
        {(id) => (
          <Select
            id={id}
            value={pointId || ""}
            disabled={!points.data}
            invalid={Boolean(error)}
            onChange={(e) => {
              const next = Number(e.target.value);
              onPoint(next, points.data?.find((p) => p.id === next)?.unit ?? null);
            }}
          >
            <option value="">{!itemId ? "Select the device first" : points.data ? "Select…" : "Loading…"}</option>
            {points.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Last value">{(id) => <TextInput id={id} disabled className="!w-[160px]" value={point ? (point.lastText ?? formatValue(point.lastValue, point.unit)) : "—"} />}</Field>
    </>
  );
}

/** Adds a rule (`rules` is empty), or changes one or many: only what is typed is changed. */
export function RuleDialog({ rules, onClose, onDone }: { rules: ReadonlyArray<AlarmRule>; onClose: () => void; onDone?: () => void }) {
  const refresh = useRefreshRules();
  const adding = rules.length === 0;
  const one = rules.length === 1 ? rules[0]! : null;
  const [{ draft: before, mixed }] = useState(() => (adding ? { draft: NEW, mixed: new Set<DraftKey>() } : commonDraft(rules)));
  const [draft, setDraft] = useState(before);
  const [itemId, setItemId] = useState(0);
  const [pointId, setPointId] = useState(0);
  const [newUnit, setNewUnit] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const comparable = adding || sameReading(rules);
  const unit = adding ? newUnit : comparable ? rules[0]!.unit : null;
  const corrected = (key: string) => setErrors(Object.fromEntries(Object.entries(errors).filter(([k]) => k !== key)));
  const set = (key: DraftKey) => (e: { target: { value: string } }) => {
    setDraft({ ...draft, [key]: e.target.value });
    corrected(key);
  };
  const err = (key: string) => fieldError(errors, key);
  const typed = changesOf(before, draft);
  const touched = adding || Object.keys(typed.changes).length + Object.keys(typed.errors).length > 0;

  const save = useMutation({
    mutationFn: async () => {
      if (!adding) return (await changeAlarmRules(rules.map((r) => r.id), typed.changes)).changed;
      await createAlarmRule({
        pointId, condition: draft.condition, threshold: Number(draft.threshold), delayS: Number(draft.delayS), severity: draft.severity,
        message: draft.message.trim() || null, enabled: draft.enabled === "yes",
      });
      return 1;
    },
    onSuccess: async (n) => {
      toast.success(adding ? "Alarm rule added" : `${rulesText(n)} saved`);
      await refresh();
      onDone?.();
      onClose();
    },
    onError: (error) => {
      setFormError(formLine(error, FIELDS));
      if (error instanceof ApiError) setErrors(error.fieldErrors);
    },
  });
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (save.isPending || !touched) return;
    // a new rule needs all of them, also the ones nobody typed in
    const wrong = adding ? { ...changesOf({ ...NEW, threshold: "-", delayS: "-" }, draft).errors, ...(pointId ? {} : { pointId: ["Choose a reading."] }) } : typed.errors;
    setErrors(wrong);
    setFormError(null);
    if (Object.keys(wrong).length === 0) save.mutate();
  };

  const choice = (key: DraftKey, options: ReadonlyArray<{ value: string; label: string }>, disabled = false) => (id: string) => (
    <Select id={id} className="!w-[180px]" value={draft[key]} disabled={disabled} invalid={Boolean(err(key))} onChange={set(key)}>
      {mixed.has(key) || disabled ? <option value="">{disabled ? "Different readings" : NO_CHANGE}</option> : null}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </Select>
  );
  const number = (key: "threshold" | "delayS", suffix: string, disabled = false) => (id: string) => (
    <span className="flex items-center gap-2">
      <TextInput
        id={id}
        type="number"
        step="any"
        className="!w-[180px]"
        value={disabled ? "" : draft[key]}
        disabled={disabled}
        placeholder={disabled ? "Different readings" : mixed.has(key) ? NO_CHANGE : undefined}
        invalid={Boolean(err(key))}
        onChange={set(key)}
      />
      <span className="text-muted">{suffix}</span>
    </span>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title={adding ? "Add rule" : one ? "Edit rule" : `Edit ${rulesText(rules.length)}`}
      width={560}
      footer={
        <>
          {formError ? (
            <span className="help-error !mt-0 mr-auto" role="alert">
              {formError}
            </span>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} disabled={!touched} onClick={() => submit()}>
            {adding || one ? "Save" : `Save ${rulesText(rules.length)}`}
          </Button>
        </>
      }
    >
      {one ? (
        <InfoTable label="Rule" className="mb-[12px]">
          <InfoRow label="Asset">{one.itemName}</InfoRow>
          <InfoRow label="Location">{one.locationPath ?? "—"}</InfoRow>
          <InfoRow label="Reading">{one.pointName}</InfoRow>
          <InfoRow label="Last value">{formatValue(one.lastValue, one.unit)}</InfoRow>
        </InfoTable>
      ) : null}
      <form className="form-horizontal" style={LABELS} onSubmit={submit}>
        {adding ? (
          <ReadingFields
            itemId={itemId}
            pointId={pointId}
            error={err("pointId")}
            onItem={(id) => {
              setItemId(id);
              setPointId(0);
              setNewUnit(null);
            }}
            onPoint={(id, u) => {
              setPointId(id);
              setNewUnit(u);
              corrected("pointId");
            }}
          />
        ) : null}
        <Field label="Condition" required={adding} error={err("condition")}>
          {choice("condition", CONDITIONS, !comparable)}
        </Field>
        <Field label="Threshold" required={adding} error={err("threshold")}>
          {number("threshold", unit ?? "", !comparable)}
        </Field>
        <Field label="Delay" error={err("delayS")}>
          {number("delayS", "s")}
        </Field>
        <Field label="Severity" required={adding} error={err("severity")}>
          {choice("severity", SEVERITIES.map((s) => ({ value: s, label: severityText(s) })))}
        </Field>
        <Field label="Message" error={err("message")}>
          {(id) => <TextInput id={id} maxLength={200} placeholder={mixed.has("message") ? NO_CHANGE : undefined} value={draft.message} onChange={set("message")} />}
        </Field>
        <Field label="Enabled">{choice("enabled", [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }])}</Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** Asks before one or many rules go; their active alarms are cleared. */
export function DeleteRulesDialog({ rules, onClose, onDone }: { rules: ReadonlyArray<AlarmRule>; onClose: () => void; onDone: () => void }) {
  const refresh = useRefreshRules();
  const remove = useMutation({
    mutationFn: () => deleteAlarmRules(rules.map((r) => r.id)),
    onSuccess: async ({ changed }) => {
      toast.success(`${rulesText(changed)} deleted`);
      await refresh();
      onDone();
      onClose();
    },
  });
  const one = rules.length === 1 ? rules[0]! : null;
  return (
    <ConfirmDialog
      open
      title={`Delete ${rulesText(rules.length)}`}
      confirmLabel={`Delete ${rulesText(rules.length)}`}
      busy={remove.isPending}
      onClose={onClose}
      onConfirm={() => remove.mutate()}
    >
      <InfoTable label="Rules to delete">
        {one ? <InfoRow label="Asset">{one.itemName}</InfoRow> : <InfoRow label="Assets">{new Set(rules.map((r) => r.itemId)).size.toLocaleString("en-GB")}</InfoRow>}
        <InfoRow label={sameReading(rules) ? "Reading" : "Readings"}>{sameReading(rules) ? rules[0]!.pointName : new Set(rules.map((r) => r.pointName)).size}</InfoRow>
        {one ? <InfoRow label="Rule">{ruleText(one)}</InfoRow> : null}
        <InfoRow label="Active alarms cleared">{rules.filter((r) => r.active).length}</InfoRow>
      </InfoTable>
    </ConfirmDialog>
  );
}
