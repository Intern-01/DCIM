import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { POWER_KEY, getDownstream, getTrace } from "@/modules/power/api";
import { AXIS, CHART_COLORS, EChart } from "@/shared/charts/EChart";
import { errorMessage } from "@/shared/api/apiFetch";
import { formatNumber, formatTime, formatValue } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { levelFor } from "@/shared/thresholds";
import { mdiLightningBoltOutline } from "@mdi/js";
import { Button, ButtonGroup } from "@/shared/ui/Button";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { Modal } from "@/shared/ui/Modal";
import { StatusBadge } from "@/shared/ui/Status";

import type { LiveValue, SceneObject } from "../api";
import type { ModeThresholds } from "../colours";
import { coolingKw, withoutUnit } from "../cooling";
import { oneFeedKw, withLosses } from "../feeds";
import { fuelHours, fuelText, loadKw, loadToCarryKw } from "../generator";
import { stateLevel } from "../scene3d";
import { RANGES, trendStats, useTrend } from "../trend";
import type { Range } from "../trend";

import { Kpi } from "./Kpi";
import { Unit3D } from "./Unit3D";

/** Readings that are a share of something: they get a bar. */
const SHARES = ["ups_battery_pct", "gen_fuel_pct", "crac_fan_pct"];
/** Readings that stand beside their limit under the others, not in a box of their own. */
const BESIDE_LIMIT = ["ups_load_pct", "ups_output_kw", "ups_runtime_min", "gen_output_kw", "crac_cooling_pct", "pdu_kw"];
const TREND_ROLES = ["crac_supply_temp", "crac_return_temp"];

const WHOLE = ["kWh", "%", "min", "h"];

function valueText(v: LiveValue): string {
  return v.text ?? formatValue(v.value, v.unit, WHOLE.includes(v.unit ?? "") ? 0 : 1);
}

function reading(unit: SceneObject, role: string): number | null {
  return unit.values?.find((v) => v.role === role)?.value ?? null;
}

/** A load beside its limit, with a bar that turns orange, then red. */
function LoadKpi({ label, kw, limit, limitUnit = "kW", share, thresholds }: {
  label: string;
  kw: number | null;
  limit: number | null;
  /** A unit rated in kVA only: its kW stand beside that, which is nearly the same for servers. */
  limitUnit?: string;
  share?: number | null;
  thresholds: ModeThresholds;
}) {
  const pct = share ?? (kw !== null && limit ? (kw / limit) * 100 : null);
  return (
    <Kpi
      wide
      label={label}
      value={kw === null ? "—" : `${formatNumber(kw, 0)}${limit ? ` / ${formatNumber(limit, 0)} ${limitUnit}` : " kW"}`}
      note={pct === null ? undefined : `${formatNumber(pct, 0)} %`}
      pct={pct}
      level={pct === null ? undefined : levelFor(pct, thresholds.power)}
    />
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <div className="section-head">
        <h3 className="section-title">{title}</h3>
      </div>
      {children}
    </>
  );
}

/** The limit of a source: its kW, or its kVA when it has no kW. */
function limitOf(unit: SceneObject): { limit: number | null; limitUnit: string } {
  const { kw, kva } = unit.rating ?? { kw: null, kva: null };
  return { limit: kw ?? kva, limitUnit: kw === null && kva !== null ? "kVA" : "kW" };
}

/** What hangs right on a generator or UPS. */
function useFed(unitId: number) {
  const { data, error } = useQuery({
    queryKey: [...POWER_KEY, "downstream", unitId],
    queryFn: ({ signal }) => getDownstream(unitId, signal),
    refetchInterval: 15_000,
    meta: { silent: true },
  });
  const direct = (data?.items ?? []).filter((i) => i.depth === 1).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  return { data, error, direct };
}

/** Can the generator carry its load, and for how long: what it would take now, or what it does take while it carries it. */
function Standby({ unit, thresholds }: { unit: SceneObject; thresholds: ModeThresholds }) {
  const { direct } = useFed(unit.id);
  const output = reading(unit, "gen_output_kw");
  const carrying = output !== null && output > 0;
  const kw = carrying ? output : loadToCarryKw(direct);
  return (
    <Section title={carrying ? "Running now" : "If the mains fails"}>
      <div className="kpi-grid">
        <LoadKpi label={carrying ? "Output" : "Load to carry"} kw={kw} {...limitOf(unit)} thresholds={thresholds} />
        <Kpi wide label="Fuel lasts" value={fuelText(fuelHours(reading(unit, "gen_fuel_pct"), unit.rating?.fuelTankL, kw, unit.rating?.fuelUseLPerKwh))} />
      </div>
    </Section>
  );
}

/** Can the UPS carry its load on battery, and for how long; and can it carry its racks alone. */
function UpsLoad({ unit, objects, thresholds }: { unit: SceneObject; objects: ReadonlyArray<SceneObject>; thresholds: ModeThresholds }) {
  const { data, direct } = useFed(unit.id);
  const minutes = reading(unit, "ups_runtime_min");
  const output = reading(unit, "ups_output_kw");
  const alone = withLosses(oneFeedKw((data?.racks ?? []).map((r) => r.cabinetId), objects), output, loadToCarryKw(direct));
  return (
    <>
      <Section title={reading(unit, "ups_mode") === 2 ? "Running on battery" : "If the mains fails"}>
        <div className="kpi-grid">
          <LoadKpi label="Load to carry" kw={output} {...limitOf(unit)} share={reading(unit, "ups_load_pct")} thresholds={thresholds} />
          <Kpi wide label="Battery lasts" value={minutes === null ? "—" : `About ${formatNumber(minutes, 0)} min`} />
        </div>
      </Section>
      <Section title="If the other UPS fails">
        <div className="kpi-grid">
          <LoadKpi label="Load to carry" kw={alone} {...limitOf(unit)} thresholds={thresholds} />
        </div>
      </Section>
    </>
  );
}

/** What the floor PDU carries now, and what it has to carry when the other feed of its racks is off. */
function PduLoad({ unit, objects, thresholds }: { unit: SceneObject; objects: ReadonlyArray<SceneObject>; thresholds: ModeThresholds }) {
  const { data } = useFed(unit.id);
  return (
    <>
      <Section title="Load now">
        <div className="kpi-grid">
          <LoadKpi label="Load" kw={reading(unit, "pdu_kw")} {...limitOf(unit)} thresholds={thresholds} />
        </div>
      </Section>
      <Section title="If the other feed fails">
        <div className="kpi-grid">
          <LoadKpi label="Load to carry" kw={oneFeedKw((data?.racks ?? []).map((r) => r.cabinetId), objects)} {...limitOf(unit)} thresholds={thresholds} />
        </div>
      </Section>
    </>
  );
}

/** What the cooling unit delivers, and if the others of the room can do without it. */
function Cooling({ unit, objects, thresholds }: { unit: SceneObject; objects: ReadonlyArray<SceneObject>; thresholds: ModeThresholds }) {
  const others = withoutUnit(unit, objects);
  return (
    <>
      <Section title="Cooling now">
        <div className="kpi-grid">
          <LoadKpi label="Output" kw={coolingKw(unit)} limit={unit.rating?.kw ?? null} share={reading(unit, "crac_cooling_pct")} thresholds={thresholds} />
        </div>
      </Section>
      <Section title="If this CRAC fails">
        <div className="kpi-grid">
          {others && others.limitKw === 0 ? (
            <Kpi wide label="Other CRACs" value="None" />
          ) : (
            <LoadKpi label="Other CRACs" kw={others?.kw ?? null} limit={others?.limitKw ?? null} thresholds={thresholds} />
          )}
        </div>
      </Section>
    </>
  );
}

/** What hangs right on a generator or UPS, and the load of each. */
function FedLoads({ unitId, title }: { unitId: number; title: string }) {
  const { data, error, direct } = useFed(unitId);
  const kind = new Set(direct.map((i) => i.itemClass));
  return (
    <Section title={title}>
      <table className="table" aria-label={title}>
        <thead>
          <tr>
            <th>{kind.size === 1 ? classLabel(direct[0]!.itemClass) : "Name"}</th>
            <th className="num">Load</th>
          </tr>
        </thead>
        <tbody>
          {direct.length === 0 ? (
            <tr>
              <td colSpan={2} className="table-empty">
                {data ? "Nothing connected" : error ? errorMessage(error) : "Loading…"}
              </td>
            </tr>
          ) : null}
          {direct.map((i) => {
            const load = loadKw(i);
            return (
              <tr key={i.itemId}>
                <td>
                  <Link to={`/assets/${i.itemId}`}>{i.name}</Link>
                </td>
                <td className="num">{load === null ? "—" : `${formatNumber(load, 0)} kW`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Section>
  );
}

/** Racks with devices that have no other feed than this source; a device outside a rack stands for itself. */
function OffWithout({ unitId, title }: { unitId: number; title: string }) {
  const { data, error } = useFed(unitId);
  const rows = useMemo(() => {
    const byPlace = new Map<number, { id: number; name: string; devices: number }>();
    for (const i of data?.items ?? []) {
      if (!i.losesPower || i.budgetW === null) continue;
      const id = i.cabinetId ?? i.itemId;
      const row = byPlace.get(id) ?? { id, name: i.cabinetName ?? i.name, devices: 0 };
      row.devices += 1;
      byPlace.set(id, row);
    }
    return [...byPlace.values()].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  }, [data]);
  return (
    <Section title={title}>
      <table className="table" aria-label={title}>
        <thead>
          <tr>
            <th>Rack</th>
            <th className="num">Devices</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={2} className="table-empty">
                {data ? "None" : error ? errorMessage(error) : "Loading…"}
              </td>
            </tr>
          ) : null}
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <Link to={`/assets/${r.id}`}>{r.name}</Link>
              </td>
              <td className="num">{r.devices}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

/** Supply and return air of a cooling unit over time. */
function AirTrend({ unit }: { unit: SceneObject }) {
  const [range, setRange] = useState<Range>("24h");
  const pointIds = useMemo(() => (unit.values ?? []).filter((v) => TREND_ROLES.includes(v.role)).map((v) => v.pointId), [unit.values]);
  const { data, isFetching, error } = useTrend(pointIds, range);
  const option = useMemo(
    () => ({
      grid: { left: 40, right: 12, top: 34, bottom: 28 },
      legend: { top: 0, left: 0, itemWidth: 14, itemHeight: 3, icon: "rect" },
      xAxis: { type: "time", ...AXIS, splitLine: { show: false }, splitNumber: 4 },
      yAxis: { type: "value", scale: true, ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: "{value}°" } },
      series: (data?.series ?? []).map((s) => ({
        name: s.name,
        type: "line",
        showSymbol: false,
        lineStyle: { width: 1.6 },
        color: CHART_COLORS[pointIds.indexOf(s.pointId)] ?? CHART_COLORS[0],
        data: s.values.map((v) => [v.ts, v.avg === null ? null : Number(v.avg.toFixed(2))]),
      })),
    }),
    [data, pointIds],
  );
  return (
    <>
      <div className="mb-2 mt-4 flex items-center justify-between">
        <h3 className="section-title">Trend</h3>
        <ButtonGroup size="sm" label="Range" value={range} onChange={setRange} options={RANGES} />
      </div>
      {pointIds.length === 0 ? (
        <div className="table-empty">No points</div>
      ) : error && !data ? (
        <div className="table-empty">{errorMessage(error)}</div>
      ) : (
        <EChart option={option} height={200} label={`${unit.name} supply and return air, last ${RANGES.find((r) => r.value === range)!.label}`} loading={isFetching && !data} />
      )}
      <table className="table mt-2">
        <thead>
          <tr>
            <th>°C</th>
            <th className="num">Min</th>
            <th className="num">Avg</th>
            <th className="num">Max</th>
          </tr>
        </thead>
        <tbody>
          {(data?.series ?? []).map((s) => {
            const x = trendStats(s);
            return (
              <tr key={s.pointId}>
                <td>{s.name}</td>
                <td className="num">{formatNumber(x.min, 1)}</td>
                <td className="num">{formatNumber(x.avg, 1)}</td>
                <td className="num">{formatNumber(x.max, 1)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

/** Readings at the left, without those beside a limit. Where the power of a generator comes from always has its place. */
function readingsOf(unit: SceneObject): LiveValue[] {
  const shown = (unit.values ?? []).filter((v) => !BESIDE_LIMIT.includes(v.role));
  if (unit.itemClass !== "generator" || shown.length === 0 || shown.some((v) => v.role === "gen_ats_position")) return shown;
  const at = shown.findIndex((v) => v.role !== "gen_status" && v.role !== "gen_mode");
  const none: LiveValue = { pointId: 0, role: "gen_ats_position", name: "Power from", value: null, text: null, unit: null, ts: null, quality: "stale" };
  return at < 0 ? [...shown, none] : [...shown.slice(0, at), none, ...shown.slice(at)];
}

/** What a floor PDU hangs on. */
function FedFrom({ unitId }: { unitId: number }) {
  const { data } = useQuery({ queryKey: [...POWER_KEY, "trace", unitId], queryFn: ({ signal }) => getTrace(unitId, signal), meta: { silent: true } });
  const sources = new Map((data?.paths ?? []).flatMap((p) => (p.hops[1] ? [[p.hops[1].itemId, p.hops[1].name] as const] : [])));
  return (
    <InfoRow label="Fed from">
      {sources.size === 0
        ? "—"
        : [...sources].map(([id, name], i) => (
            <span key={id}>
              {i > 0 ? ", " : null}
              <Link to={`/assets/${id}`}>{name}</Link>
            </span>
          ))}
    </InfoRow>
  );
}

function AssetInfo({ unit, lastRead }: { unit: SceneObject; lastRead: string | null }) {
  const rating = unit.rating;
  return (
    <InfoTable>
      <InfoRow label="Name">
        <Link to={`/assets/${unit.id}`}>{unit.name}</Link>
      </InfoRow>
      <InfoRow label="Model">{[unit.makeName, unit.modelName].filter(Boolean).join(" ") || "—"}</InfoRow>
      {unit.itemClass === "crac" ? (
        rating?.kw ? <InfoRow label="Cooling capacity">{formatNumber(rating.kw, 0)} kW</InfoRow> : null
      ) : rating?.kva ? (
        <InfoRow label="Rating">{formatNumber(rating.kva, 0)} kVA</InfoRow>
      ) : null}
      {rating?.redundancyGroup ? <InfoRow label="Redundancy group">{rating.redundancyGroup}</InfoRow> : null}
      {unit.itemClass === "floor_pdu" ? <FedFrom unitId={unit.id} /> : null}
      {unit.status !== "installed" ? (
        <InfoRow label="Status">
          <StatusBadge status={unit.status} />
        </InfoRow>
      ) : null}
      {unit.customer ? <InfoRow label="Customer">{unit.customer}</InfoRow> : null}
      {unit.commStatus !== "none" ? (
        <InfoRow label="Device">
          <StatusBadge status={unit.commStatus} />
        </InfoRow>
      ) : null}
      {lastRead ? <InfoRow label="Last read">{formatTime(lastRead)}</InfoRow> : null}
    </InfoTable>
  );
}

interface EquipmentPopupProps {
  unit: SceneObject;
  /** Everything in the room: the other cooling units stand in for this one, the racks have their load. */
  objects: ReadonlyArray<SceneObject>;
  thresholds: ModeThresholds;
  onClose: () => void;
  /** Closes the pop-up and draws on the map what feeds this unit and what it feeds. Absent for a unit that is not part of the power chain. */
  onPowerPath?: () => void;
}

/**
 * Pop-up of a UPS, cooling unit, generator or floor PDU, laid out like the rack's: values on the left, the machine in 3D in the middle.
 * Under the values stands what the unit carries against what it can, now and when something fails; at the side the asset, and what hangs on it (or its air).
 */
export default function EquipmentPopup({ unit, objects, thresholds, onClose, onPowerPath }: EquipmentPopupProps) {
  const values = readingsOf(unit);
  const lastRead = (unit.values ?? []).reduce<string | null>((last, v) => (v.ts !== null && (last === null || v.ts > last) ? v.ts : last), null);

  return (
    <Modal
      open
      onClose={onClose}
      actions={
        onPowerPath ? (
          <Button variant="soft" icon={mdiLightningBoltOutline} onClick={onPowerPath}>
            Power path
          </Button>
        ) : undefined
      }
      title={`${classLabel(unit.itemClass)} ${unit.name}`}
      subtitle={unit.tiles ?? undefined}
      width={1340}
      sideWidth={350}
      side={
        <div className="flex h-[610px] flex-col overflow-auto">
          <h3 className="section-title mb-2">Asset</h3>
          <AssetInfo unit={unit} lastRead={lastRead} />
          {unit.itemClass === "generator" ? <FedLoads unitId={unit.id} title="Backs up" /> : null}
          {unit.itemClass === "ups" ? (
            <>
              <FedLoads unitId={unit.id} title="Feeds" />
              <OffWithout unitId={unit.id} title="Off if this UPS fails" />
            </>
          ) : null}
          {unit.itemClass === "floor_pdu" ? <OffWithout unitId={unit.id} title="Off if this floor PDU fails" /> : null}
          {unit.itemClass === "crac" ? <AirTrend unit={unit} /> : null}
        </div>
      }
    >
      <div className="grid h-[610px] grid-cols-[360px_minmax(0,1fr)] gap-[15px]">
        <div className="flex min-h-0 flex-col overflow-auto">
          {values.length > 0 ? (
            <div className="kpi-grid">
              {values.map((v, i) => (
                <Kpi
                  key={v.pointId}
                  label={v.name}
                  value={valueText(v)}
                  led={stateLevel(v) ?? undefined}
                  pct={SHARES.includes(v.role) ? v.value : undefined}
                  wide={i === values.length - 1 && i % 2 === 0}
                />
              ))}
            </div>
          ) : (
            <div className="table-empty">No readings</div>
          )}
          {unit.itemClass === "generator" ? <Standby unit={unit} thresholds={thresholds} /> : null}
          {unit.itemClass === "ups" ? <UpsLoad unit={unit} objects={objects} thresholds={thresholds} /> : null}
          {unit.itemClass === "crac" ? <Cooling unit={unit} objects={objects} thresholds={thresholds} /> : null}
          {unit.itemClass === "floor_pdu" ? <PduLoad unit={unit} objects={objects} thresholds={thresholds} /> : null}
        </div>
        <Unit3D itemClass={unit.itemClass} make={unit.makeName} widthMm={unit.widthMm} heightMm={unit.heightMm} depthMm={unit.depthMm} views />
      </div>
    </Modal>
  );
}
