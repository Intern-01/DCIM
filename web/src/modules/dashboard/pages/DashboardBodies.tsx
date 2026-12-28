import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { useLocationScope } from "@/app/layout/locations";
import { protocolLabel } from "@/modules/monitoring/api";
import { getTrend } from "@/modules/visualization/api";
import type { ModeThresholds } from "@/modules/visualization/colours";
import { errorMessage } from "@/shared/api/apiFetch";
import { useCan } from "@/shared/api/session";
import { formatNumber, formatValue, humanize } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { levelFor } from "@/shared/thresholds";
import type { Level } from "@/shared/thresholds";
import { Led, StatusBadge } from "@/shared/ui/Status";
import { UsageBar } from "@/shared/ui/UsageBar";
import { convertTemperature } from "@/shared/units";

import {
  DASHBOARD_REFRESH_MS, byRow, dashboardKey, fillGroups, getAlarmsDash, getEnvironment, getInventory, getOverview, getPowerDash, getPowerTrend, getSpace, inletGroups,
  lowLevel, modeLevel, sumKnown,
} from "../api";
import type { AlarmRow, CoolingTile, Count, GeneratorTile, RackRow, RoomTrend, TrendValue, UpsTile } from "../api";
import { CountBar, DashBox, DashColumns, DashLines, StatTile, TrendChart } from "../components/widgets";
import type { DashLine } from "../components/widgets";

export interface BodyProps {
  locationId: number | null;
  thresholds: ModeThresholds;
  /** Trend range in hours (Power, Environment). */
  hours: number;
}

const live = { refetchInterval: DASHBOARD_REFRESH_MS, placeholderData: keepPreviousData };
/** Figures that hardly change within a minute, and charts over hours. */
const slow = { refetchInterval: 60_000, placeholderData: keepPreviousData };

const STATUSES = ["installed", "planned", "powered_off", "storage", "archived"];
const FREE_BLOCKS = [5, 10, 20, 30, 42];
const NO_HISTORY = "No stored values";

const pctOf = (part: number | null, whole: number | null) => (part !== null && whole ? (part / whole) * 100 : null);
const whole = (v: number | null) => formatNumber(v, 0);
const uText = (used: number, total: number) => `${whole(used)} / ${whole(total)} U`;
/** By name as people count: FPDU-2 before FPDU-10. */
const byName = <T extends { name: string }>(items: ReadonlyArray<T>) => [...items].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
const average = (values: Array<number | null>) => {
  const known = values.filter((v): v is number => v !== null);
  return known.length > 0 ? known.reduce((a, b) => a + b, 0) / known.length : null;
};
/** A temperature as a tile shows it: the figure and its unit apart, in the unit chosen in the user menu. */
const degrees = (celsius: number | null) => {
  const { value, unit } = convertTemperature(celsius ?? 0, "°C");
  return { value: celsius === null ? "—" : formatNumber(value), unit };
};
const degreeUnit = () => degrees(0).unit;

const onMap = (colour: "temperature" | "power" | "space", roomId?: number) => `/visualization?${roomId ? `room=${roomId}&` : ""}colour=${colour}`;
const inTrends = (points: ReadonlyArray<number>, hours: number) => {
  const range = { 1: "1h", 6: "6h", 24: "24h", 168: "7d", 720: "30d" }[hours] ?? "24h";
  return points.length > 0 ? `/reports/trends?points=${points.slice(0, 20).join(",")}&range=${range}` : "/reports/trends";
};

function Loading({ error }: { error: unknown }) {
  return <div className="box dash-wait">{error ? errorMessage(error) : "Loading…"}</div>;
}

// ---------------------------------------------------------------- lines that more than one tab shows
const TROUBLE: Record<Level, number> = { crit: 0, warn: 1, off: 2, info: 2, ok: 2 };

/** UPS load and mode, generator fuel and state. Each opens on the Power page. */
function sourceLines(ups: UpsTile[], generators: GeneratorTile[], thresholds: ModeThresholds): DashLine[] {
  const state = (comm: string, text: string | null | undefined): { level: Level; text: string } =>
    comm === "offline" ? { level: "crit", text: "Offline" } : text ? { level: modeLevel(text), text } : { level: "off", text: "No data" };
  const lines = [
    ...byName(ups).map((u) => {
      const load = u.loadPct?.value ?? null;
      return { id: u.itemId, name: u.name, room: u.room, share: load, bar: levelFor(load, thresholds.power), text: load === null ? "No data" : `Load ${whole(load)} %`, state: state(u.commStatus, u.mode?.text) };
    }),
    ...byName(generators).map((g) => {
      const fuel = g.fuelPct?.value ?? null;
      const s = state(g.commStatus, g.status?.text);
      // a generator at rest is no news, one that runs does its job
      const calm: Level | null = /stopped|standby|ready|off$/i.test(s.text) ? "off" : /running/i.test(s.text) ? "ok" : null;
      return { id: g.itemId, name: g.name, room: g.room, share: fuel, bar: lowLevel(fuel), text: fuel === null ? "No data" : `Fuel ${whole(fuel)} %`, state: s.level === "crit" || calm === null ? s : { ...s, level: calm } };
    }),
  ];
  return lines
    .map((l, i) => ({ l, i }))
    .sort((a, b) => TROUBLE[a.l.state.level] - TROUBLE[b.l.state.level] || a.i - b.i)
    .map(({ l }) => ({
      key: l.id,
      to: `/power?item=${l.id}`,
      title: l.room,
      cells: [l.name, <UsageBar key="bar" text={l.text} pct={l.share ?? 0} level={l.bar} />, <StatusBadge key="state" level={l.state.level}>{l.state.text}</StatusBadge>],
    }));
}

/** Bar of an inlet temperature: from 15 °C, where supply air starts, to 30 °C. */
const inletShare = (celsius: number) => ((celsius - 15) / 15) * 100;

const hottestLines = (racks: ReadonlyArray<RackRow>, thresholds: ModeThresholds): DashLine[] =>
  racks
    .filter((r) => r.maxInletC !== null)
    .sort((a, b) => b.maxInletC! - a.maxInletC!)
    .map((r) => ({
      key: r.cabinetId,
      to: `/monitoring?rack=${r.cabinetId}`,
      title: r.room,
      cells: [r.name, <UsageBar key="bar" text={formatValue(r.maxInletC, "°C")} pct={inletShare(r.maxInletC!)} level={levelFor(r.maxInletC, thresholds.temperature)} />],
    }));

const spaceLines = (racks: ReadonlyArray<RackRow>, thresholds: ModeThresholds): DashLine[] =>
  racks.map((r) => ({
    key: r.cabinetId,
    to: `/assets/${r.cabinetId}`,
    title: r.room,
    cells: [r.name, <UsageBar key="bar" text={uText(r.usedU, r.totalU)} pct={r.usedPct} level={levelFor(r.usedPct, thresholds.space)} />],
  }));

const alarmLines = (alarms: ReadonlyArray<AlarmRow>): DashLine[] =>
  [...alarms]
    .sort((a, b) => Number(b.severity === "critical") - Number(a.severity === "critical"))
    .map((a) => {
      // the message starts with the name, which has its own place on the line
      const text = a.itemName && a.message.startsWith(`${a.itemName} `) ? a.message.slice(a.itemName.length + 1) : a.message;
      return { key: a.id, to: a.itemId ? `/assets/${a.itemId}` : "/events/active", title: a.message, cells: [<StatusBadge key="severity" status={a.severity} />, a.itemName ?? "—", text] };
    });

const FillColumns = ({ racks, to }: { racks: RackRow[]; to: string }) => (
  <DashColumns label="Racks by space used" empty="No racks" columns={racks.length === 0 ? [] : fillGroups(racks).map((g) => ({ key: g.label, label: g.label, to, bars: [{ value: g.count, text: whole(g.count) }] }))} />
);

/** One line per room that has values. */
const roomSeries = (trends: ReadonlyArray<RoomTrend> | undefined, of: (t: RoomTrend) => TrendValue[], convert: (v: number) => number = (v) => v) =>
  (trends ?? []).map((t) => ({ name: t.name, values: of(t).map((v) => ({ ts: v.ts, value: convert(v.avg) })) })).filter((s) => s.values.length > 0);
const toDegrees = (celsius: number) => convertTemperature(celsius, "°C").value;

function coolingTile(units: ReadonlyArray<CoolingTile>, to: string) {
  const on = units.filter(isOn).length;
  return <StatTile label="Cooling units on" value={units.length === 0 ? "—" : `${on} / ${units.length}`} sub={units.length === 0 ? "None" : on === units.length ? "All on" : `${units.length - on} not on`} level={units.length === 0 ? undefined : on === units.length ? "ok" : "warn"} to={to} />;
}
const isOn = (c: CoolingTile) => c.commStatus !== "offline" && (c.status?.value ?? 0) !== 0;

function hottestTile(rack: RackRow | undefined, thresholds: ModeThresholds) {
  const t = degrees(rack?.maxInletC ?? null);
  return <StatTile label="Hottest rack" {...t} sub={rack?.name ?? "No data"} level={rack ? levelFor(rack.maxInletC, thresholds.temperature) : undefined} to={rack ? `/monitoring?rack=${rack.cabinetId}` : "/monitoring"} />;
}

function loadTile(kw: number | null, limit: number | null, thresholds: ModeThresholds, to: string) {
  const pct = pctOf(kw, limit);
  return <StatTile label="IT load" value={whole(kw)} unit="kW" sub={pct === null ? undefined : `${whole(pct)} % of ${whole(limit)} kW`} level={pct === null ? undefined : levelFor(pct, thresholds.power)} to={to} />;
}

/** Measured load of the racks over time, as one line. */
function LoadChart({ locationId, hours }: { locationId: number | null; hours: number }) {
  const trend = useQuery({ queryKey: dashboardKey("power-trend", locationId, hours), queryFn: ({ signal }) => getPowerTrend(locationId, hours, signal), ...slow });
  const series = useMemo(() => [{ name: "IT load", values: (trend.data?.values ?? []).map((v) => ({ ts: v.ts, value: v.kw })) }], [trend.data]);
  return <TrendChart series={series} unit="kW" zero label={`IT load, last ${hours} h`} empty={trend.isPending ? "Loading…" : trend.isError ? errorMessage(trend.error) : NO_HISTORY} />;
}

// ---------------------------------------------------------------- the five tabs
/** Overview: the state of everything, last 24 hours. Its boxes lead to the other tabs and pages. */
export function OverviewBody({ locationId, thresholds }: BodyProps) {
  const { data, error } = useQuery({ queryKey: dashboardKey("overview", locationId), queryFn: ({ signal }) => getOverview(locationId, signal), ...live });
  const alarms = useQuery({ queryKey: dashboardKey("alarms", locationId), queryFn: ({ signal }) => getAlarmsDash(locationId, signal), ...live });
  const space = useQuery({ queryKey: dashboardKey("space", locationId), queryFn: ({ signal }) => getSpace(locationId, signal), ...slow });
  const env = useQuery({ queryKey: dashboardKey("environment", locationId, 24), queryFn: ({ signal }) => getEnvironment(locationId, 24, signal), ...slow });
  const temperature = useMemo(() => roomSeries(env.data?.trends, (t) => t.temperature, toDegrees), [env.data]);
  if (!data) return <Loading error={error} />;
  const a = data.alarms;
  const d = data.devices;
  const enabled = d.total - d.disabled;
  return (
    <div className="dash">
      <div className="dash-tiles">
        <StatTile label="Active alarms" value={a.active} sub={a.critical > 0 ? `${a.critical} critical` : a.warning > 0 ? `${a.warning} warning` : a.anyEver ? "None" : "No alarms yet"} level={a.critical > 0 ? "crit" : a.warning > 0 ? "warn" : "ok"} to="/events/active" />
        {hottestTile(data.hottestRacks[0], thresholds)}
        {loadTile(data.measuredKw, data.capacityKw, thresholds, "/dashboard/power")}
        <StatTile label="Space used" value={whole(data.usedPct)} unit="%" sub={`${whole(data.usedU)} of ${whole(data.totalU)} U`} level={data.totalU === 0 ? undefined : levelFor(data.usedPct, thresholds.space)} to="/dashboard/space" />
        {coolingTile(data.cooling, "/dashboard/environment")}
        <StatTile
          label="Devices online"
          value={enabled === 0 ? "—" : `${whole(d.online)} / ${whole(enabled)}`}
          sub={enabled === 0 ? "None" : d.offline > 0 ? `${d.offline} offline` : d.unknown > 0 ? `${d.unknown} not read yet` : "All online"}
          level={enabled === 0 ? undefined : d.offline > 0 ? "crit" : d.unknown > 0 ? "warn" : "ok"}
          to="/monitoring"
        />
      </div>
      <div className="dash-boxes">
        <DashBox title="UPS and generators" to="/power" page="Power">
          <DashLines label="UPS and generators" lines={sourceLines(data.ups, data.generators, thresholds)} columns="fit-content(36%) minmax(0,1fr) max-content" empty="No UPS or generator" more="/power" />
        </DashBox>
        <DashBox title="Power, 24 h (kW)" to="/dashboard/power" page="Power">
          <LoadChart locationId={locationId} hours={24} />
        </DashBox>
        <DashBox title="Alarms" to="/events/active" page="Events">
          <DashLines label="Alarms" top lines={alarmLines(alarms.data?.recent ?? [])} columns="max-content fit-content(36%) minmax(0,1fr)" empty={alarms.isPending ? "Loading…" : "No active alarms"} />
        </DashBox>
        <DashBox title="Racks by space used" to="/dashboard/space" page="Space">
          <FillColumns racks={space.data?.racks ?? []} to="/dashboard/space" />
        </DashBox>
        <DashBox title={`Temperature, 24 h (${degreeUnit()})`} to="/dashboard/environment" page="Environment">
          <TrendChart series={temperature} unit={degreeUnit()} label="Room temperature, last 24 h" empty={env.isPending ? "Loading…" : NO_HISTORY} />
        </DashBox>
        <DashBox title="Hottest racks" to="/dashboard/environment" page="Environment">
          <DashLines label="Hottest racks" top lines={hottestLines(data.hottestRacks, thresholds)} empty="No rack sensors" />
        </DashBox>
      </div>
    </div>
  );
}

/** Power: load, budget and UPS output, with the two charts over the chosen range. */
export function PowerBody({ locationId, thresholds, hours }: BodyProps) {
  const { data, error } = useQuery({ queryKey: dashboardKey("power", locationId), queryFn: ({ signal }) => getPowerDash(locationId, signal), ...live });
  const loadIds = (data?.ups ?? []).map((u) => u.loadPct?.pointId).filter((id): id is number => typeof id === "number").slice(0, 20);
  const trend = useQuery({
    queryKey: ["dashboard", "ups-trend", loadIds, hours],
    queryFn: ({ signal }) => {
      const to = new Date();
      return getTrend(loadIds, new Date(to.getTime() - hours * 3_600_000), to, signal);
    },
    enabled: loadIds.length > 0,
    ...slow,
  });
  const upsSeries = useMemo(() => (trend.data?.series ?? []).map((s) => ({ name: s.itemName, values: s.values.flatMap((v) => (v.avg === null ? [] : [{ ts: v.ts, value: v.avg }])) })), [trend.data]);
  if (!data) return <Loading error={error} />;

  const upsKw = sumKnown(data.ups.map((u) => u.outputKw?.value));
  const upsRating = sumKnown(data.ups.map((u) => u.ratingKw));
  const upsPct = pctOf(upsKw, upsRating);
  const budgetPct = pctOf(data.budgetKw, data.limitKw);
  // measured where a rack is metered, its budget otherwise: as the floor map colours it
  const loads = data.racks.flatMap((r) => (r.measuredPct ?? r.budgetPct) === null ? [] : [{ rack: r, pct: (r.measuredPct ?? r.budgetPct)! }]);
  const over = loads.filter((l) => l.pct >= thresholds.power.warn);
  const highest = [...loads].sort((a, b) => b.pct - a.pct);
  const outputs = data.ups.map((u) => u.outputKw?.pointId).filter((id): id is number => typeof id === "number");
  const pdus = byName(data.floorPdus).map((p) => ({ ...p, load: p.kw?.value ?? null }));
  const mostKw = Math.max(0, ...pdus.map((p) => p.load ?? 0));
  return (
    <div className="dash">
      <div className="dash-tiles">
        {loadTile(data.measuredKw, data.limitKw, thresholds, onMap("power"))}
        <StatTile label="Power budget" value={whole(data.budgetKw)} unit="kW" sub={budgetPct === null ? undefined : `${whole(budgetPct)} % of ${whole(data.limitKw)} kW`} to="/power" />
        <StatTile label="UPS output" value={whole(upsKw)} unit="kW" sub={upsPct === null ? undefined : `${whole(upsPct)} % of ${whole(upsRating)} kW`} level={upsPct === null ? undefined : levelFor(upsPct, thresholds.power)} to="/power" />
        <StatTile label="Racks over warning" value={over.length} sub={`of ${loads.length} racks`} level={loads.length === 0 ? undefined : over.some((l) => l.pct >= thresholds.power.crit) ? "crit" : over.length > 0 ? "warn" : "ok"} to={onMap("power")} />
        <StatTile label="Power warnings" value={data.powerWarnings} sub={data.powerWarnings > 0 ? undefined : "None"} level={data.powerWarnings > 0 ? "warn" : "ok"} to="/power" />
      </div>
      <div className="dash-boxes">
        <DashBox title="Power (kW)" to={inTrends(outputs, hours)} page="Reports">
          <LoadChart locationId={locationId} hours={hours} />
        </DashBox>
        <DashBox title="UPS load (%)" to={inTrends(loadIds, hours)} page="Reports">
          <TrendChart series={upsSeries} unit="%" label={`UPS load, last ${hours} h`} empty={loadIds.length === 0 ? "No UPS readings" : trend.isPending ? "Loading…" : trend.isError ? errorMessage(trend.error) : NO_HISTORY} />
        </DashBox>
        <DashBox title="UPS and generators" to="/power" page="Power">
          <DashLines label="UPS and generators" lines={sourceLines(data.ups, data.generators, thresholds)} columns="fit-content(36%) minmax(0,1fr) max-content" empty="No UPS or generator" more="/power" />
        </DashBox>
        <DashBox title="Power by row (kW)" to={onMap("power")} page="Visualization">
          <DashColumns
            label="Power by row"
            empty="No rows"
            legend={[{ label: "Measured" }, { label: "Budget", tone: "second" }]}
            columns={byRow(data.racks).map((r) => {
              const kw = sumKnown(r.racks.map((x) => x.measuredKw));
              const budget = r.racks.reduce((n, x) => n + x.budgetKw, 0);
              return { key: r.key, label: r.name, to: onMap("power", r.roomId), title: `${r.room}: ${formatValue(kw, "kW")} measured, ${formatValue(budget, "kW")} budget`, bars: [{ value: kw }, { value: budget, tone: "second" as const }] };
            })}
          />
        </DashBox>
        <DashBox title="Floor PDUs (kW)" to="/power" page="Power">
          <DashLines
            label="Floor PDUs"
            empty="No floor PDUs"
            more="/power"
            lines={pdus.map((p) => ({ key: p.itemId, to: `/power?item=${p.itemId}`, title: p.room, cells: [p.name, <CountBar key="bar" value={p.load ?? 0} max={mostKw} text={formatNumber(p.load)} />] }))}
          />
        </DashBox>
        <DashBox title="Highest load racks" to="/power" page="Power">
          <DashLines
            label="Highest load racks"
            top
            empty="No rack readings"
            lines={highest.map(({ rack: r, pct }) => ({
              key: r.cabinetId,
              to: `/power?rack=${r.cabinetId}`,
              title: r.room,
              cells: [r.name, <UsageBar key="bar" text={`${formatNumber(r.measuredKw ?? r.budgetKw, 2)} / ${formatNumber(r.limitKw)} kW`} pct={pct} level={levelFor(pct, thresholds.power)} />],
            }))}
          />
        </DashBox>
      </div>
    </div>
  );
}

/** Environment: rooms and rack inlets, cooling units, with the two charts over the chosen range. */
export function EnvironmentBody({ locationId, thresholds, hours }: BodyProps) {
  const { data, error } = useQuery({ queryKey: dashboardKey("environment", locationId, hours), queryFn: ({ signal }) => getEnvironment(locationId, hours, signal), ...slow });
  const temperature = useMemo(() => roomSeries(data?.trends, (t) => t.temperature, toDegrees), [data]);
  const humidity = useMemo(() => roomSeries(data?.trends, (t) => t.humidity), [data]);
  if (!data) return <Loading error={error} />;
  const limits = thresholds.temperature;
  const racks = data.racks.filter((r) => r.maxInletC !== null);
  const over = racks.filter((r) => r.maxInletC! >= limits.warn);
  const room = degrees(average(data.rooms.map((r) => r.avgTempC)));
  const edge = (celsius: number) => String(Math.round(toDegrees(celsius) * 10) / 10);
  const rows = byRow(racks).map((r) => ({ ...r, hottest: Math.max(...r.racks.map((x) => x.maxInletC!)) }));
  const several = data.rooms.length > 1 ? "Average of rooms" : "Average";
  return (
    <div className="dash">
      <div className="dash-tiles">
        <StatTile label="Room temperature" {...room} sub={several} to={inTrends(data.temperaturePoints, hours)} />
        <StatTile label="Humidity" value={formatNumber(average(data.rooms.map((r) => r.avgHumidityPct)))} unit="% RH" sub={several} to={inTrends(data.humidityPoints, hours)} />
        {hottestTile(racks[0], thresholds)}
        <StatTile label="Racks over warning" value={over.length} sub={`of ${racks.length} racks`} level={racks.length === 0 ? undefined : over.some((r) => r.maxInletC! >= limits.crit) ? "crit" : over.length > 0 ? "warn" : "ok"} to={onMap("temperature")} />
        {coolingTile(data.cooling, "/monitoring")}
      </div>
      <div className="dash-boxes">
        <DashBox title={`Room temperature (${degreeUnit()})`} to={inTrends(data.temperaturePoints, hours)} page="Reports">
          <TrendChart series={temperature} unit={degreeUnit()} label={`Room temperature, last ${hours} h`} empty={NO_HISTORY} />
        </DashBox>
        <DashBox title="Room humidity (% RH)" to={inTrends(data.humidityPoints, hours)} page="Reports">
          <TrendChart series={humidity} unit="% RH" label={`Room humidity, last ${hours} h`} empty={NO_HISTORY} />
        </DashBox>
        <DashBox title={`Racks by temperature (${degreeUnit()})`} to={onMap("temperature")} page="Visualization">
          <DashColumns
            label="Racks by temperature"
            empty="No rack sensors"
            columns={racks.length === 0 ? [] : inletGroups(racks, limits).map((g) => ({
              key: g.from ?? "low",
              label: g.from === null ? `Under ${edge(g.to!)}` : g.to === null ? `Over ${edge(g.from)}` : `${edge(g.from)}–${edge(g.to)}`,
              to: onMap("temperature"),
              bars: [{ value: g.count, tone: g.level, text: whole(g.count) }],
            }))}
          />
        </DashBox>
        <DashBox title="Hottest racks" to="/monitoring" page="Monitoring">
          <DashLines label="Hottest racks" top lines={hottestLines(racks, thresholds)} empty="No rack sensors" />
        </DashBox>
        <DashBox title={`Hottest rack in each row (${degreeUnit()})`} to={onMap("temperature")} page="Visualization">
          <DashColumns
            label="Hottest rack in each row"
            empty="No rows"
            from={15}
            columns={rows.map((r) => {
              const level = levelFor(r.hottest, limits);
              return { key: r.key, label: r.name, to: onMap("temperature", r.roomId), title: r.room, bars: [{ value: r.hottest, tone: level === "info" ? "ok" : level, text: formatNumber(toDegrees(r.hottest)) }] };
            })}
          />
        </DashBox>
        <DashBox title={`Cooling units, supply and return (${degreeUnit()})`} to="/monitoring" page="Monitoring">
          <DashLines
            label="Cooling units"
            pairs
            empty="No cooling units"
            more="/monitoring"
            lines={byName(data.cooling).map((c) => {
              const alarm = (c.alarm?.value ?? 0) !== 0;
              const text = c.commStatus === "offline" ? "Offline" : alarm ? (c.alarm?.text ?? "Alarm") : (c.status?.text ?? "No data");
              const [supply, back] = [c.supplyC, c.returnC].map((v) => (v?.value === null || v?.value === undefined ? "—" : formatNumber(toDegrees(v.value))));
              return {
                key: c.itemId,
                to: `/monitoring?item=${c.itemId}`,
                title: c.room,
                cells: [
                  c.name,
                  <span key="air" className="dash-air">
                    <Led level={c.commStatus === "offline" || alarm ? "crit" : c.status?.value === undefined || c.status.value === null ? "off" : isOn(c) ? "ok" : "warn"} label={text} />
                    {`${supply} › ${back}`}
                  </span>,
                ],
              };
            })}
          />
        </DashBox>
      </div>
    </div>
  );
}

/** Space: U used and free, by rack, row and room. */
export function SpaceBody({ locationId, thresholds }: BodyProps) {
  const { setLocationId } = useLocationScope();
  const { data, error } = useQuery({ queryKey: dashboardKey("space", locationId), queryFn: ({ signal }) => getSpace(locationId, signal), ...slow });
  if (!data) return <Loading error={error} />;
  const block = data.racks.reduce<RackRow | null>((best, r) => (best === null || r.largestFreeBlockU > best.largestFreeBlockU ? r : best), null);
  const fullest = [...data.racks].sort((a, b) => b.usedPct - a.usedPct);
  const emptiest = [...data.racks].sort((a, b) => a.usedPct - b.usedPct);
  const rows = byRow(data.racks).map((r) => ({ ...r, usedU: r.racks.reduce((n, x) => n + x.usedU, 0), totalU: r.racks.reduce((n, x) => n + x.totalU, 0) }));
  const mostU = Math.max(0, ...rows.map((r) => r.usedU));
  const freePct = pctOf(data.freeU, data.totalU);
  return (
    <div className="dash">
      <div className="dash-tiles">
        <StatTile label="Used" value={whole(data.usedU)} unit="U" sub={data.totalU === 0 ? undefined : `${whole(data.usedPct)} %`} level={data.totalU === 0 ? undefined : levelFor(data.usedPct, thresholds.space)} to={onMap("space")} />
        <StatTile label="Free" value={whole(data.freeU)} unit="U" sub={freePct === null ? undefined : `${whole(freePct)} %`} to={onMap("space")} />
        <StatTile label="Reserved" value={whole(data.reservedU)} unit="U" to="/reports/elevation" />
        <StatTile label="Largest free block" value={block ? block.largestFreeBlockU : "—"} unit={block ? "U" : undefined} sub={block?.name} to={block ? `/assets/${block.cabinetId}` : "/assets?class=cabinet"} />
        <StatTile label="Racks" value={whole(data.racks.length)} sub={`${data.rooms.length} ${data.rooms.length === 1 ? "room" : "rooms"}`} to="/assets?class=cabinet" />
      </div>
      <div className="dash-boxes">
        <DashBox title="Racks by space used" to={onMap("space")} page="Visualization">
          <FillColumns racks={data.racks} to={onMap("space")} />
        </DashBox>
        <DashBox title="Racks with a free block of" to="/reports/elevation" page="Reports">
          <DashColumns
            label="Racks with a free block of"
            empty="No racks"
            columns={data.racks.length === 0 ? [] : FREE_BLOCKS.map((u) => {
              const count = data.racks.filter((r) => r.largestFreeBlockU >= u).length;
              return { key: u, label: `${u} U`, to: "/reports/elevation", bars: [{ value: count, text: whole(count) }] };
            })}
          />
        </DashBox>
        <DashBox title="Space by room" to="/assets?class=cabinet" page="Assets">
          <DashLines
            label="Space by room"
            empty="No racks"
            more="/assets?class=cabinet"
            lines={data.rooms.map((r) => ({
              key: r.locationId,
              to: "/assets?class=cabinet",
              onOpen: () => setLocationId(r.locationId),
              cells: [r.name, <UsageBar key="bar" text={uText(r.usedU, r.totalU)} pct={r.usedPct} level={levelFor(r.usedPct, thresholds.space)} />],
            }))}
          />
        </DashBox>
        <DashBox title="Space by row" to={onMap("space")} page="Visualization">
          <DashLines
            label="Space by row"
            empty="No rows"
            more={onMap("space")}
            lines={rows.map((r) => ({ key: r.key, to: onMap("space", r.roomId), title: r.room, cells: [`Row ${r.name}`, <CountBar key="bar" value={r.usedU} max={mostU} text={uText(r.usedU, r.totalU)} />] }))}
          />
        </DashBox>
        <DashBox title="Fullest racks" to="/assets?class=cabinet" page="Assets">
          <DashLines label="Fullest racks" top lines={spaceLines(fullest, thresholds)} empty="No racks" />
        </DashBox>
        <DashBox title="Emptiest racks" to="/assets?class=cabinet" page="Assets">
          <DashLines label="Emptiest racks" top lines={spaceLines(emptiest, thresholds)} empty="No racks" />
        </DashBox>
      </div>
    </div>
  );
}

const countLines = (counts: ReadonlyArray<Count>, name: (c: Count) => string, open: (c: Count) => Pick<DashLine, "to" | "onOpen">): DashLine[] => {
  const max = Math.max(0, ...counts.map((c) => c.count));
  return counts.map((c) => ({ key: c.id ?? c.key, title: name(c), ...open(c), cells: [name(c), <CountBar key="bar" value={c.count} max={max} />] }));
};

/** Inventory: what there is, counted by class, status, room, make, model and protocol. */
export function InventoryBody({ locationId }: BodyProps) {
  const isAdmin = useCan("admin");
  const { setLocationId } = useLocationScope();
  const { data, error } = useQuery({ queryKey: dashboardKey("inventory", locationId), queryFn: ({ signal }) => getInventory(locationId, signal), ...slow });
  if (!data) return <Loading error={error} />;
  const of = (status: string) => data.byStatus.find((c) => c.key === status)?.count ?? 0;
  // the models library is part of Settings, which only administrators open
  const models = isAdmin ? { to: "/settings/models", page: "Models" } : { to: "/assets", page: "Assets" };
  return (
    <div className="dash">
      <div className="dash-tiles">
        <StatTile label="Assets" value={whole(data.items)} sub={`${data.byClass.length} ${data.byClass.length === 1 ? "class" : "classes"}`} to="/assets" />
        {["installed", "planned", "powered_off", "storage"].map((s) => <StatTile key={s} label={humanize(s)} value={whole(of(s))} level={s === "installed" ? "ok" : s === "planned" ? "info" : undefined} to={`/assets?status=${s}`} />)}
      </div>
      <div className="dash-boxes">
        <DashBox title="By class" to="/assets" page="Assets">
          <DashLines label="By class" lines={countLines(data.byClass, (c) => classLabel(c.key), (c) => ({ to: `/assets?class=${c.key}` }))} empty="No assets" more="/assets" />
        </DashBox>
        <DashBox title="By status" to="/assets" page="Assets">
          <DashLines label="By status" lines={countLines(STATUSES.map((key) => ({ key, count: of(key), id: null })), (c) => humanize(c.key), (c) => ({ to: `/assets?status=${c.key}` }))} empty="No assets" />
        </DashBox>
        <DashBox title="By room" to="/assets" page="Assets">
          <DashLines label="By room" lines={countLines(data.byRoom, (c) => c.key, (c) => ({ to: "/assets", onOpen: () => c.id !== null && setLocationId(c.id) }))} empty="No assets" more="/assets" />
        </DashBox>
        <DashBox title="By make" {...models}>
          <DashLines label="By make" lines={countLines(data.byMake, (c) => c.key, (c) => (isAdmin && c.id !== null ? { to: `/settings/models?make=${c.id}` } : {}))} empty="No models in use" top />
        </DashBox>
        <DashBox title="By model" {...models}>
          <DashLines label="By model" lines={countLines(data.byModel, (c) => c.key, (c) => (isAdmin && c.id !== null ? { to: `/settings/models/${c.id}` } : {}))} empty="No models in use" top />
        </DashBox>
        <DashBox title="Connected devices" to="/monitoring" page="Monitoring">
          <DashLines label="Connected devices" lines={countLines(data.devicesByProtocol, (c) => protocolLabel(c.key), () => ({ to: "/monitoring" }))} empty="No devices" />
        </DashBox>
      </div>
    </div>
  );
}

export const DASHBOARD_BODIES = {
  overview: OverviewBody,
  power: PowerBody,
  environment: EnvironmentBody,
  space: SpaceBody,
  inventory: InventoryBody,
} as const;
export type DashboardPageKey = keyof typeof DASHBOARD_BODIES;

/** Tabs whose two charts follow the chosen range. */
export const RANGE_PAGES: ReadonlyArray<DashboardPageKey> = ["power", "environment"];
