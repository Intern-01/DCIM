import { mdiAutoFix, mdiPlus } from "@mdi/js";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDeferredValue, useMemo, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { LocationPicker } from "@/app/layout/LocationPicker";
import { useLocationScope } from "@/app/layout/locations";
import { RULES_KEY, SEVERITIES, SEVERITY_LEVEL, createDefaultRules, getAlarmRules, ruleText } from "@/modules/events/api";
import type { AlarmRule } from "@/modules/events/api";
import { errorMessage } from "@/shared/api/apiFetch";
import { formatValue } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { DataTable } from "@/shared/table/DataTable";
import type { DataColumn } from "@/shared/table/DataTable";
import { usePage } from "@/shared/table/usePage";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { Select, TextInput } from "@/shared/ui/Field";
import { StatusBadge } from "@/shared/ui/Status";

import { SettingsFrame } from "../SettingsFrame";
import { DeleteRulesDialog, RuleDialog, rulesText, severityText } from "../components/RuleDialogs";

const NONE: AlarmRule[] = [];
const names = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const stateOf = (r: AlarmRule) => (!r.enabled ? "disabled" : r.active ? "alarm" : "normal");
const STATES = [{ value: "alarm", label: "In alarm" }, { value: "normal", label: "Normal" }, { value: "disabled", label: "Disabled" }];
const ALL = { itemClass: "", reading: "", rule: "", severity: "", state: "" };

/** Each value once, by its label. */
const choices = (values: ReadonlyArray<string>, label = (v: string) => v) =>
  [...new Set(values)].map((value) => ({ value, label: label(value) })).sort((a, b) => names.compare(a.label, b.label));

function Filter({ id, label, value, options, onChange }: { id: string; label: string; value: string; options: ReadonlyArray<{ value: string; label: string }>; onChange: (v: string) => void }) {
  return (
    <>
      <label className="control-label ml-1" htmlFor={id}>
        {label}
      </label>
      <Select id={id} className="auto" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </>
  );
}

/** Settings › Alarm rules: filter, tick, then edit or delete. Only the ticked rules that the filter shows count. */
export function AlarmRulesPage() {
  const queryClient = useQueryClient();
  const { locationId, setLocationId } = useLocationScope();
  const [filter, setFilter] = useState(ALL);
  const [search, setSearch] = useState("");
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  const [editing, setEditing] = useState<ReadonlyArray<AlarmRule> | null>(null);
  const [removing, setRemoving] = useState<ReadonlyArray<AlarmRule> | null>(null);
  const q = useDeferredValue(search.trim().toLowerCase());
  const list = useQuery({
    queryKey: [...RULES_KEY, locationId],
    queryFn: ({ signal }) => getAlarmRules(locationId, signal),
    placeholderData: keepPreviousData,
    meta: { silent: true },
  });
  const rules = list.data ?? NONE;

  // what is chosen stays in its list, also when the last rule of it is gone
  const { itemClass, reading, rule, severity, state } = filter;
  const classes = useMemo(() => choices([...rules.map((r) => r.itemClass), ...(itemClass ? [itemClass] : [])], classLabel), [rules, itemClass]);
  const ofClass = useMemo(() => (itemClass ? rules.filter((r) => r.itemClass === itemClass) : rules), [rules, itemClass]);
  const readings = useMemo(() => choices([...ofClass.map((r) => r.pointName), ...(reading ? [reading] : [])]), [ofClass, reading]);
  const ofReading = useMemo(() => (reading ? ofClass.filter((r) => r.pointName === reading) : ofClass), [ofClass, reading]);
  const texts = useMemo(() => choices([...ofReading.map(ruleText), ...(rule ? [rule] : [])]), [ofReading, rule]);
  /** Another class or reading: a reading or a rule that it does not have is let go. */
  const narrow = (nextClass: string, wanted: string) => {
    const inClass = rules.filter((r) => !nextClass || r.itemClass === nextClass);
    const nextReading = inClass.some((r) => r.pointName === wanted) ? wanted : "";
    const keeps = inClass.some((r) => (!nextReading || r.pointName === nextReading) && ruleText(r) === rule);
    setFilter({ ...filter, itemClass: nextClass, reading: nextReading, rule: keeps ? rule : "" });
  };
  const shown = useMemo(
    () =>
      ofReading.filter(
        (r) =>
          (!rule || ruleText(r) === rule) &&
          (!severity || r.severity === severity) &&
          (!state || stateOf(r) === state) &&
          (!q || `${r.itemName}\n${r.pointName}\n${r.message ?? ""}`.toLowerCase().includes(q)),
      ),
    [ofReading, rule, severity, state, q],
  );
  const { page, ...paging } = usePage({ locationId, itemClass, reading, rule, severity, state, q });

  const picked = useMemo(() => shown.filter((r) => ticked.has(r.id)), [shown, ticked]);
  const all = shown.length > 0 && picked.length === shown.length;
  const tick = (some: ReadonlyArray<AlarmRule>, on: boolean) => {
    const next = new Set(ticked);
    for (const r of some) {
      if (on) next.add(r.id);
      else next.delete(r.id);
    }
    setTicked(next);
  };

  const edited = (changed: ReadonlyArray<AlarmRule>) => {
    if (changed.length > 1) setTicked(new Set());
    // all that the Rule filter showed may read differently now: without it they stay in sight
    if (changed.length > 0 && changed.length === shown.length) setFilter({ ...filter, rule: "" });
  };

  const defaults = useMutation({
    mutationFn: createDefaultRules,
    onSuccess: async (r) => {
      toast.success(r.created === 0 ? "No default rules to add" : `${rulesText(r.created)} added`);
      await queryClient.invalidateQueries({ queryKey: RULES_KEY });
    },
  });

  const columns: ReadonlyArray<DataColumn<AlarmRule>> = [
    {
      id: "tick", label: "Tick", width: 40, hideable: false,
      header: <input type="checkbox" aria-label="Tick all" disabled={shown.length === 0} checked={all} onChange={() => tick(shown, !all)} />,
      cell: (r) => (
        <input type="checkbox" aria-label={`Tick ${r.itemName} ${r.pointName} ${ruleText(r)}`} checked={ticked.has(r.id)} onClick={(e) => e.stopPropagation()} onChange={() => tick([r], !ticked.has(r.id))} />
      ),
    },
    {
      id: "item", header: "Asset", hideable: false,
      cell: (r) => (
        <Link className="link whitespace-nowrap" to={`/assets/${r.itemId}`} title={r.locationPath ?? undefined} onClick={(e) => e.stopPropagation()}>
          {r.itemName}
        </Link>
      ),
    },
    { id: "reading", header: "Reading", hideable: false, cell: (r) => r.pointName },
    {
      id: "rule", header: "Rule", hideable: false,
      cell: (r) => (
        <button
          type="button"
          className="link whitespace-nowrap"
          title={r.message ?? undefined}
          onClick={(e) => {
            e.stopPropagation();
            setEditing([r]);
          }}
        >
          {ruleText(r)}
        </button>
      ),
    },
    { id: "delay", header: "Delay", numeric: true, hideable: false, cell: (r) => `${r.delayS} s` },
    { id: "severity", header: "Severity", hideable: false, cell: (r) => <StatusBadge level={SEVERITY_LEVEL[r.severity]}>{severityText(r.severity)}</StatusBadge> },
    { id: "last", header: "Last value", numeric: true, hideable: false, cell: (r) => formatValue(r.lastValue, r.unit) },
    {
      id: "state", header: "State", hideable: false,
      cell: (r) => (!r.enabled ? <StatusBadge level="off">Disabled</StatusBadge> : r.active ? <StatusBadge level={SEVERITY_LEVEL[r.severity]}>In alarm</StatusBadge> : <StatusBadge level="ok">Normal</StatusBadge>),
    },
  ];

  return (
    <SettingsFrame
      fill
      crumbs={[{ label: "Alarm rules" }]}
      tools={
        <>
          <Button icon={mdiAutoFix} busy={defaults.isPending} onClick={() => defaults.mutate()}>
            Create default rules
          </Button>
          <Button variant="primary" icon={mdiPlus} onClick={() => setEditing([])}>
            Add rule
          </Button>
        </>
      }
    >
      <div className="report-body">
        <Box flush primary className="power-fill" bodyClassName="report-table">
          <DataTable
            fill
            label="Alarm rules"
            columns={columns}
            rows={shown.slice((page - 1) * paging.pageSize, page * paging.pageSize)}
            rowKey={(r) => r.id}
            rowClassName={(r) => (r.enabled ? undefined : "text-muted")}
            total={shown.length}
            page={page}
            {...paging}
            loading={list.isPending || list.isPlaceholderData}
            error={list.isError ? errorMessage(list.error) : null}
            emptyLabel="No alarm rules"
            onRowClick={(r) => tick([r], !ticked.has(r.id))}
            toolbar={
              <>
                <label className="control-label" htmlFor="rules-location">
                  Location
                </label>
                <LocationPicker id="rules-location" className="w-[170px]" pick="filter" value={locationId} onChange={setLocationId} />
                <Filter id="rules-class" label="Class" value={itemClass} options={classes} onChange={(v) => narrow(v, reading)} />
                <Filter id="rules-reading" label="Reading" value={reading} options={readings} onChange={(v) => narrow(itemClass, v)} />
                <Filter id="rules-rule" label="Rule" value={rule} options={texts} onChange={(v) => setFilter({ ...filter, rule: v })} />
                <Filter id="rules-severity" label="Severity" value={severity} options={SEVERITIES.map((s) => ({ value: s, label: severityText(s) }))} onChange={(v) => setFilter({ ...filter, severity: v })} />
                <Filter id="rules-state" label="State" value={state} options={STATES} onChange={(v) => setFilter({ ...filter, state: v })} />
                <span className="flex basis-full items-center justify-end gap-2">
                  <span>{rulesText(picked.length)} ticked</span>
                  <Button disabled={picked.length === 0} onClick={() => setEditing(picked)}>
                    Edit
                  </Button>
                  <Button disabled={picked.length === 0} onClick={() => setRemoving(picked)}>
                    Delete
                  </Button>
                  <Button disabled={picked.length === 0} onClick={() => tick(picked, false)}>
                    Clear
                  </Button>
                  <TextInput type="search" className="auto ml-3 !w-[230px]" aria-label="Search" placeholder="Asset, reading or message" value={search} onChange={(e) => setSearch(e.target.value)} />
                </span>
              </>
            }
          />
        </Box>
      </div>
      {editing ? <RuleDialog rules={editing} onClose={() => setEditing(null)} onDone={() => edited(editing)} /> : null}
      {removing ? <DeleteRulesDialog rules={removing} onClose={() => setRemoving(null)} onDone={() => setTicked(new Set())} /> : null}
    </SettingsFrame>
  );
}
