import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Link } from "react-router";

import type { ModeThresholds } from "@/modules/visualization/colours";
import { getTrend } from "@/modules/visualization/api";
import { errorMessage } from "@/shared/api/apiFetch";
import { AXIS, CHART_COLORS, EChart } from "@/shared/charts/EChart";
import { formatDateTime, formatNumber, humanize } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { LEVEL_COLOR, levelFor } from "@/shared/thresholds";
import type { Level } from "@/shared/thresholds";
import { Box } from "@/shared/ui/Box";
import { Led, StatusBadge, statusLevel } from "@/shared/ui/Status";

import {
  DASHBOARD_REFRESH_MS, dashboardKey, getAlarmsDash, getEnvironment, getInventory, getOverview, getPowerDash, getSpace, sumKnown,
} from "../api";
import type { AlarmCounts, DeviceCounts, GeneratorTile, RackRow, TrendValue, UpsTile } from "../api";
import { CoolingTable, CountBars, GeneratorBox, NoAlarmsYet, RackBars, RoomTable, StatTile, UpsBox, commLed } from "../components/widgets";

export interface BodyProps {
  locationId: number | null;
  thresholds: ModeThresholds;
  /** Trend range in hours (Power, Environment). */
  hours: number;
}

const live = { refetchInterval: DASHBOARD_REFRESH_MS, placeholderData: keepPreviousData };

function Loading({ error }: { error: unknown }) {
  return <div className="box box-body table-empty">{error ? errorMessage(error) : "Loading…"}</div>;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const pctOf = (part: number | null, whole: number | null) => (part !== null && whole ? Math.round((part / whole) * 1000) / 10 : null);

function SourceBoxes({ ups, generators, thresholds }: { ups: UpsTile[]; generators: GeneratorTile[]; thresholds: ModeThresholds }) {
  if (ups.length + generators.length === 0) return null;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(330px,1fr))] gap-[15px]">
      {ups.map((u) => <UpsBox key={u.itemId} ups={u} thresholds={thresholds} />)}
      {generators.map((g) => <GeneratorBox key={g.itemId} gen={g} />)}
    </div>
  );
}

function DevicesTile({ d }: { d: DeviceCounts }) {
  const enabled = d.total - d.disabled;
  return (
    <StatTile
      label="Devices online"
      value={enabled === 0 ? "—" : `${d.online} / ${enabled}`}
      sub={d.offline > 0 ? `${d.offline} offline` : d.unknown > 0 ? `${d.unknown} unknown` : d.disabled > 0 ? `${d.disabled} disabled` : "All online"}
      level={enabled === 0 ? undefined : d.offline > 0 ? "crit" : d.unknown > 0 ? "warn" : "ok"}
      to="/monitoring"
    />
  );
}

function AlarmsTile({ a }: { a: AlarmCounts }) {
  return (
    <StatTile
      label="Active alarms"
      value={a.active}
      sub={!a.anyEver ? "No alarms yet" : a.critical > 0 ? `${a.critical} critical` : `${a.unacknowledged} unacknowledged`}
      level={a.critical > 0 ? "crit" : a.warning > 0 ? "warn" : "ok"}
      to="/dashboard/alarms"
    />
  );
}

/** Overview: UPS and generator first (grey space), then the totals, rooms, cooling and the hottest racks. */
export function OverviewBody({ locationId, thresholds }: BodyProps) {
  const { data, error } = useQuery({ queryKey: dashboardKey("overview", locationId), queryFn: ({ signal }) => getOverview(locationId, signal), ...live });
  if (!data) return <Loading error={error} />;
  const loadPct = pctOf(data.measuredKw, data.capacityKw);
  return (
    <div className="grid gap-[15px]">
      <SourceBoxes ups={data.ups} generators={data.generators} thresholds={thresholds} />
      <div className="grid grid-cols-6 gap-[15px]">
        <StatTile label="Racks" value={data.racks} sub={plural(data.items, "item")} to="/assets?class=cabinet" />
        <StatTile
          label="Space used"
          value={data.totalU === 0 ? "—" : formatNumber(data.usedPct)}
          unit={data.totalU === 0 ? undefined : "%"}
          sub={data.totalU === 0 ? "No racks" : `${data.usedU} / ${data.totalU} U`}
          level={data.totalU === 0 ? undefined : levelFor(data.usedPct, thresholds.space)}
          to="/dashboard/space"
        />
        <StatTile
          label="IT load measured"
          value={formatNumber(data.measuredKw)}
          unit="kW"
          sub={data.capacityKw ? `Limit ${formatNumber(data.capacityKw, 0)} kW` : "No rack limits"}
          level={loadPct === null ? undefined : levelFor(loadPct, thresholds.power)}
          to="/dashboard/power"
        />
        <StatTile label="IT load budget" value={formatNumber(data.budgetKw)} unit="kW" sub={data.capacityKw ? `${formatNumber(pctOf(data.budgetKw, data.capacityKw))} % of limit` : "\u00a0"} />
        <DevicesTile d={data.devices} />
        <AlarmsTile a={data.alarms} />
      </div>
      <div className="grid grid-cols-2 items-start gap-[15px]">
        <div className="grid gap-[15px]">
          <Box title="Rooms" flush tools={<Link to="/dashboard/environment" className="text-[12px]">Environment</Link>}>
            <RoomTable rooms={data.rooms} thresholds={thresholds} />
          </Box>
          <Box title="Cooling units" flush>
            <CoolingTable units={data.cooling} />
          </Box>
        </div>
        <Box title="Hottest racks" tools={<span className="text-muted text-[12px]">Inlet °C</span>}>
          {data.hottestRacks.length === 0 ? (
            <div className="table-empty">No inlet sensors</div>
          ) : (
            <RackBars racks={data.hottestRacks} metric="inlet" thresholds={thresholds} height={250} label="Hottest racks by inlet temperature" />
          )}
        </Box>
      </div>
    </div>
  );
}

const STATUS_ORDER = ["installed", "planned", "powered_off", "storage", "archived"];

/** Inventory: counts by class, status, room and make; class × status; devices by protocol. */
export function InventoryBody({ locationId }: BodyProps) {
  const { data, error } = useQuery({ queryKey: dashboardKey("inventory", locationId), queryFn: ({ signal }) => getInventory(locationId, signal), ...live });
  const statusPie = useMemo(
    () => ({
      tooltip: { trigger: "item", formatter: "{b}: {c} ({d} %)" },
      legend: { orient: "vertical", right: 0, top: "middle" },
      series: [
        {
          type: "pie",
          radius: ["45%", "72%"],
          center: ["36%", "50%"],
          label: { show: false },
          data: [...(data?.byStatus ?? [])]
            .sort((a, b) => STATUS_ORDER.indexOf(a.key) - STATUS_ORDER.indexOf(b.key))
            .map((s) => ({ name: humanize(s.key), value: s.count, itemStyle: { color: LEVEL_COLOR[statusLevel(s.key)] } })),
        },
      ],
    }),
    [data],
  );
  const protocolPie = useMemo(
    () => ({
      tooltip: { trigger: "item", formatter: "{b}: {c} ({d} %)" },
      legend: { orient: "vertical", right: 0, top: "middle" },
      series: [
        {
          type: "pie",
          radius: ["45%", "72%"],
          center: ["36%", "50%"],
          label: { show: false },
          data: (data?.devicesByProtocol ?? []).map((p) => ({ name: p.key === "snmp" ? "SNMP" : p.key === "modbus" ? "Modbus TCP" : p.key === "bacnet" ? "BACnet/IP" : p.key, value: p.count })),
        },
      ],
    }),
    [data],
  );
  if (!data) return <Loading error={error} />;
  const count = (k: string) => data.byStatus.find((s) => s.key === k)?.count ?? 0;
  return (
    <div className="grid gap-[15px]">
      <div className="grid grid-cols-6 gap-[15px]">
        <StatTile label="Items" value={data.items} sub={plural(data.byClass.length, "class", "classes")} to="/assets" />
        <StatTile label="Installed" value={count("installed")} level="ok" to="/assets?status=installed" />
        <StatTile label="Planned" value={count("planned")} level="info" to="/assets?status=planned" />
        <StatTile label="Powered off" value={count("powered_off")} level={count("powered_off") > 0 ? "warn" : undefined} to="/assets?status=powered_off" />
        <StatTile label="Storage" value={count("storage")} sub={`${count("archived")} archived`} to="/assets?status=storage" />
        <DevicesTile d={data.devices} />
      </div>
      <div className="grid grid-cols-3 items-start gap-[15px]">
        <Box title="By class">
          <CountBars rows={data.byClass} label="Items by class" format={classLabel} />
        </Box>
        <Box title="By status">
          <EChart option={statusPie} height={220} label="Items by status" />
        </Box>
        <Box title="By room">
          <CountBars rows={data.byRoom} label="Items by room" color={CHART_COLORS[2]} />
        </Box>
      </div>
      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)_minmax(0,2fr)] items-start gap-[15px]">
        <Box title="Class and status" flush>
          <table className="table table-bordered" aria-label="Class and status">
            <thead>
              <tr>
                <th>Class</th>
                <th className="text-right">Installed</th>
                <th className="text-right">Planned</th>
                <th className="text-right">Powered off</th>
                <th className="text-right">Storage</th>
                <th className="text-right">Archived</th>
                <th className="text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {data.classStatus.map((c) => (
                <tr key={c.itemClass}>
                  <td>
                    <Link to={`/assets?class=${c.itemClass}`}>{classLabel(c.itemClass)}</Link>
                  </td>
                  {[c.installed, c.planned, c.poweredOff, c.storage, c.archived].map((n, i) => (
                    <td key={i} className="text-right tabular-nums">{n || <span className="text-muted">0</span>}</td>
                  ))}
                  <td className="text-right font-semibold tabular-nums">{c.installed + c.planned + c.poweredOff + c.storage + c.archived}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Box>
        <Box title="Top makes">
          {data.byMake.length === 0 ? <div className="table-empty">No models</div> : <CountBars rows={data.byMake} label="Items by make, top 10" color={CHART_COLORS[3]} />}
        </Box>
        <Box title="Devices by protocol">
          {data.devicesByProtocol.length === 0 ? <div className="table-empty">No devices</div> : <EChart option={protocolPie} height={220} label="Device connections by protocol" />}
        </Box>
      </div>
    </div>
  );
}

/** Space: U used / reserved / free per rack and per room. */
export function SpaceBody({ locationId, thresholds }: BodyProps) {
  const { data, error } = useQuery({ queryKey: dashboardKey("space", locationId), queryFn: ({ signal }) => getSpace(locationId, signal), ...live });
  const byUse = useMemo(() => [...(data?.racks ?? [])].sort((a, b) => b.usedPct - a.usedPct || a.name.localeCompare(b.name)), [data]);
  if (!data) return <Loading error={error} />;
  const largest = data.racks.reduce<RackRow | null>((best, r) => (best === null || r.largestFreeBlockU > best.largestFreeBlockU ? r : best), null);
  return (
    <div className="grid gap-[15px]">
      <div className="grid grid-cols-6 gap-[15px]">
        <StatTile label="Racks" value={data.racks.length} sub={plural(data.rooms.length, "room")} />
        <StatTile label="Total" value={data.totalU} unit="U" />
        <StatTile label="Used" value={data.usedU} unit="U" sub={`${formatNumber(data.usedPct)} %`} level={levelFor(data.usedPct, thresholds.space)} />
        <StatTile label="Reserved" value={data.reservedU} unit="U" level={data.reservedU > 0 ? "info" : undefined} />
        <StatTile label="Free" value={data.freeU} unit="U" sub={data.totalU ? `${formatNumber(100 * (data.freeU / data.totalU))} %` : "\u00a0"} />
        <StatTile label="Largest free block" value={largest?.largestFreeBlockU ?? "—"} unit={largest ? "U" : undefined} sub={largest?.name} />
      </div>
      <Box title="U per rack">
        {data.racks.length === 0 ? <div className="table-empty">No racks</div> : <RackBars racks={data.racks} metric="space" thresholds={thresholds} height={290} label="U used, reserved and free per rack" />}
      </Box>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-[15px]">
        <Box title="Rooms" flush>
          <table className="table table-bordered" aria-label="Space by room">
            <thead>
              <tr>
                <th>Room</th>
                <th className="text-right">Racks</th>
                <th className="text-right">Total U</th>
                <th className="text-right">Used</th>
                <th className="text-right">Reserved</th>
                <th className="text-right">Free</th>
                <th className="text-right">Used %</th>
              </tr>
            </thead>
            <tbody>
              {data.rooms.map((r) => (
                <tr key={r.locationId}>
                  <td>{r.name}</td>
                  <td className="text-right tabular-nums">{r.racks}</td>
                  <td className="text-right tabular-nums">{r.totalU}</td>
                  <td className="text-right tabular-nums">{r.usedU}</td>
                  <td className="text-right tabular-nums">{r.reservedU}</td>
                  <td className="text-right tabular-nums">{r.freeU}</td>
                  <td className="text-right tabular-nums">
                    <StatusBadge level={levelFor(r.usedPct, thresholds.space)}>{formatNumber(r.usedPct)} %</StatusBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Box>
        <Box title="Racks by space used" flush className="max-h-[420px] overflow-auto">
          <table className="table table-bordered table-hover" aria-label="Racks by space used">
            <thead>
              <tr>
                <th>Rack</th>
                <th>Room</th>
                <th>Row</th>
                <th className="text-right">Used U</th>
                <th className="text-right">Reserved</th>
                <th className="text-right">Free</th>
                <th className="text-right">Largest block</th>
                <th className="text-right">Used %</th>
              </tr>
            </thead>
            <tbody>
              {byUse.map((r) => (
                <tr key={r.cabinetId}>
                  <td>
                    <Link to={`/assets/${r.cabinetId}`}>{r.name}</Link>
                  </td>
                  <td>{r.room}</td>
                  <td>{r.rowName ?? "—"}</td>
                  <td className="text-right tabular-nums">{r.usedU} / {r.totalU}</td>
                  <td className="text-right tabular-nums">{r.reservedU}</td>
                  <td className="text-right tabular-nums">{r.freeU - r.reservedU}</td>
                  <td className="text-right tabular-nums">{r.largestFreeBlockU}</td>
                  <td className="text-right">
                    <StatusBadge level={levelFor(r.usedPct, thresholds.space)}>{formatNumber(r.usedPct)} %</StatusBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Box>
      </div>
    </div>
  );
}

function TrendChart({ series, unit, label, height = 240 }: { series: Array<{ name: string; values: TrendValue[] }>; unit: string; label: string; height?: number }) {
  const option = useMemo(
    () => ({
      grid: { left: 48, right: 16, top: 36, bottom: 28 },
      legend: { top: 0, right: 0, type: "scroll" },
      tooltip: { trigger: "axis", valueFormatter: (v: number | null) => (v === null ? "—" : `${formatNumber(v)} ${unit}`) },
      xAxis: { type: "time", ...AXIS, axisLabel: { ...AXIS.axisLabel, hideOverlap: true } },
      yAxis: { type: "value", name: unit, scale: true, ...AXIS },
      series: series.map((s) => ({
        name: s.name,
        type: "line",
        showSymbol: false,
        lineStyle: { width: 1.6 },
        data: s.values.map((v) => [v.ts, v.avg]),
      })),
    }),
    [series, unit],
  );
  if (series.every((s) => s.values.length === 0)) return <div className="table-empty">No stored values in this range</div>;
  return <EChart option={option} height={height} label={label} />;
}

/** Power: UPS / generator readings, floor PDUs, UPS load trend, rack budget vs measured kW. */
export function PowerBody({ locationId, thresholds, hours }: BodyProps) {
  const { data, error } = useQuery({ queryKey: dashboardKey("power", locationId), queryFn: ({ signal }) => getPowerDash(locationId, signal), ...live });
  const loadIds = useMemo(() => (data?.ups ?? []).map((u) => u.loadPct?.pointId).filter((id): id is number => typeof id === "number"), [data]);
  const trend = useQuery({
    queryKey: ["dashboard", "ups-trend", loadIds, hours],
    queryFn: ({ signal }) => {
      const to = new Date();
      return getTrend(loadIds, new Date(to.getTime() - hours * 3_600_000), to, signal);
    },
    enabled: loadIds.length > 0,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });
  const upsSeries = useMemo(
    () => (trend.data?.series ?? []).map((s) => ({ name: s.itemName, values: s.values.filter((v) => v.avg !== null).map((v) => ({ ts: v.ts, avg: v.avg!, min: v.min ?? v.avg!, max: v.max ?? v.avg! })) })),
    [trend.data],
  );
  if (!data) return <Loading error={error} />;
  const upsKw = sumKnown(data.ups.map((u) => u.outputKw?.value));
  const upsRating = sumKnown(data.ups.map((u) => u.ratingKw));
  const measuredPct = pctOf(data.measuredKw, data.limitKw);
  return (
    <div className="grid gap-[15px]">
      <SourceBoxes ups={data.ups} generators={data.generators} thresholds={thresholds} />
      <div className="grid grid-cols-5 gap-[15px]">
        <StatTile label="UPS output" value={formatNumber(upsKw)} unit="kW" sub={upsRating ? `${formatNumber(pctOf(upsKw, upsRating))} % of ${formatNumber(upsRating, 0)} kW` : "\u00a0"} level={levelFor(pctOf(upsKw, upsRating), thresholds.power)} />
        <StatTile label="Rack load measured" value={formatNumber(data.measuredKw)} unit="kW" sub={measuredPct === null ? "\u00a0" : `${formatNumber(measuredPct)} % of limit`} level={measuredPct === null ? undefined : levelFor(measuredPct, thresholds.power)} />
        <StatTile label="Rack budget" value={formatNumber(data.budgetKw)} unit="kW" sub={data.limitKw ? `${formatNumber(pctOf(data.budgetKw, data.limitKw))} % of limit` : "\u00a0"} />
        <StatTile label="Rack limits" value={formatNumber(data.limitKw, 0)} unit="kW" sub={plural(data.racks.filter((r) => r.limitKw !== null).length, "rack")} />
        <StatTile label="Power chain warnings" value={data.powerWarnings} level={data.powerWarnings > 0 ? "warn" : "ok"} sub={data.powerWarnings > 0 ? "Power › power chain" : "None"} to="/power" />
      </div>
      <div className="grid grid-cols-2 items-start gap-[15px]">
        <Box title="UPS load" tools={<span className="text-muted text-[12px]">{trend.data ? `Bucket ${trend.data.bucket}` : ""}</span>}>
          {loadIds.length === 0 ? <div className="table-empty">No UPS load points</div> : trend.isError ? <div className="table-empty">{errorMessage(trend.error)}</div> : <TrendChart series={upsSeries} unit="%" label={`UPS load, last ${hours} h`} />}
        </Box>
        <Box title="Floor PDUs" flush>
          <table className="table table-bordered" aria-label="Floor PDUs">
            <thead>
              <tr>
                <th>PDU</th>
                <th>Room</th>
                <th className="text-right">kW</th>
                <th className="text-right">Load %</th>
                <th className="text-right">Current A</th>
                <th className="text-right">Voltage V</th>
                <th className="text-right">Energy kWh</th>
              </tr>
            </thead>
            <tbody>
              {data.floorPdus.length === 0 ? (
                <tr>
                  <td colSpan={7} className="table-empty">No floor PDUs</td>
                </tr>
              ) : (
                data.floorPdus.map((p) => {
                  const pct = pctOf(p.kw?.value ?? null, p.ratingKw);
                  return (
                    <tr key={p.itemId}>
                      <td>
                        <span className="inline-flex items-center gap-2">
                          {commLed(p.commStatus)}
                          <Link to={`/assets/${p.itemId}`}>{p.name}</Link>
                        </span>
                      </td>
                      <td>{p.room}</td>
                      <td className="text-right tabular-nums">{formatNumber(p.kw?.value)}</td>
                      <td className="text-right">{pct === null ? "—" : <StatusBadge level={levelFor(pct, thresholds.power)}>{formatNumber(pct)} %</StatusBadge>}</td>
                      <td className="text-right tabular-nums">{formatNumber(p.currentA?.value)}</td>
                      <td className="text-right tabular-nums">{formatNumber(p.voltageV?.value, 0)}</td>
                      <td className="text-right tabular-nums">{formatNumber(p.kwh?.value, 0)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </Box>
      </div>
      <Box title="Rack budget, measured and limit kW">
        {data.racks.length === 0 ? <div className="table-empty">No racks</div> : <RackBars racks={data.racks} metric="power" thresholds={thresholds} height={290} label="Budget and measured kW per rack against its limit" />}
      </Box>
    </div>
  );
}

/** Environment: room temperature / humidity now and over the range, rack inlets, cooling units. */
export function EnvironmentBody({ locationId, thresholds, hours }: BodyProps) {
  const { data, error } = useQuery({
    queryKey: dashboardKey("environment", locationId, hours),
    queryFn: ({ signal }) => getEnvironment(locationId, hours, signal),
    ...live,
    refetchInterval: 60_000,
  });
  const temps = useMemo(() => (data?.trends ?? []).map((t) => ({ name: t.name, values: t.temperature })), [data]);
  const hums = useMemo(() => (data?.trends ?? []).map((t) => ({ name: t.name, values: t.humidity })), [data]);
  if (!data) return <Loading error={error} />;
  const inlets = data.racks.map((r) => r.maxInletC).filter((v): v is number => v !== null);
  const over = data.racks.filter((r) => r.maxInletC !== null && r.maxInletC >= thresholds.temperature.warn).length;
  const sensors = data.rooms.reduce((n, r) => n + r.sensorCount, 0);
  const avg = (vals: Array<number | null>) => {
    const k = vals.filter((v): v is number => v !== null);
    return k.length ? k.reduce((a, b) => a + b, 0) / k.length : null;
  };
  const cracOn = data.cooling.filter((c) => (c.status?.value ?? 0) !== 0).length;
  const hottest = inlets.length ? Math.max(...inlets) : null;
  const level: Level = levelFor(hottest, thresholds.temperature);
  return (
    <div className="grid gap-[15px]">
      <div className="grid grid-cols-6 gap-[15px]">
        <StatTile label="Room temperature" value={formatNumber(avg(data.rooms.map((r) => r.avgTempC)))} unit="°C" sub="Average of rooms" />
        <StatTile label="Hottest inlet" value={formatNumber(hottest)} unit="°C" sub={data.racks.find((r) => r.maxInletC === hottest)?.name} level={hottest === null ? undefined : level} />
        <StatTile label="Racks over warning" value={over} sub={`Inlet ≥ ${thresholds.temperature.warn} °C`} level={over > 0 ? "warn" : "ok"} />
        <StatTile label="Humidity" value={formatNumber(avg(data.rooms.map((r) => r.avgHumidityPct)))} unit="% RH" sub="Average of rooms" />
        <StatTile label="Sensors" value={sensors} sub={plural(data.rooms.length, "room")} />
        <StatTile label="Cooling units on" value={`${cracOn} / ${data.cooling.length}`} level={data.cooling.length === 0 ? undefined : cracOn === data.cooling.length ? "ok" : "warn"} />
      </div>
      <div className="grid grid-cols-2 items-start gap-[15px]">
        <Box title="Room temperature" tools={<span className="text-muted text-[12px]">Bucket {data.bucket}</span>}>
          <TrendChart series={temps} unit="°C" label={`Room temperature, last ${hours} h`} />
        </Box>
        <Box title="Room humidity" tools={<span className="text-muted text-[12px]">Bucket {data.bucket}</span>}>
          <TrendChart series={hums} unit="% RH" label={`Room humidity, last ${hours} h`} />
        </Box>
      </div>
      <Box title="Rack inlet temperature" tools={<span className="text-muted text-[12px]">Hottest front sensor</span>}>
        {inlets.length === 0 ? (
          <div className="table-empty">No inlet sensors</div>
        ) : (
          <RackBars racks={data.racks.filter((r) => r.maxInletC !== null)} metric="inlet" thresholds={thresholds} height={270} label="Hottest inlet temperature per rack" />
        )}
      </Box>
      <div className="grid grid-cols-2 items-start gap-[15px]">
        <Box title="Rooms" flush>
          <RoomTable rooms={data.rooms} thresholds={thresholds} />
        </Box>
        <Box title="Cooling units" flush>
          <CoolingTable units={data.cooling} />
        </Box>
      </div>
    </div>
  );
}

/** Alarms: counts, by room, newest active. Alarms are raised from phase 14 on. */
export function AlarmsBody({ locationId }: BodyProps) {
  const { data, error } = useQuery({ queryKey: dashboardKey("alarms", locationId), queryFn: ({ signal }) => getAlarmsDash(locationId, signal), ...live });
  if (!data) return <Loading error={error} />;
  const c = data.counts;
  return (
    <div className="grid gap-[15px]">
      <div className="grid grid-cols-4 gap-[15px]">
        <StatTile label="Active alarms" value={c.active} level={c.active > 0 ? (c.critical > 0 ? "crit" : "warn") : "ok"} sub={!c.anyEver ? "No alarms yet" : undefined} />
        <StatTile label="Critical" value={c.critical} level={c.critical > 0 ? "crit" : undefined} />
        <StatTile label="Warning" value={c.warning} level={c.warning > 0 ? "warn" : undefined} />
        <StatTile label="Unacknowledged" value={c.unacknowledged} level={c.unacknowledged > 0 ? "warn" : undefined} />
      </div>
      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,1fr)] items-start gap-[15px]">
        <Box title="Active alarms" flush tools={<Link to="/events/active" className="text-[12px]">Events</Link>}>
          {data.recent.length === 0 ? (
            <NoAlarmsYet />
          ) : (
            <table className="table table-bordered table-hover" aria-label="Active alarms">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Raised</th>
                  <th>Item</th>
                  <th>Message</th>
                  <th>Ack</th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <StatusBadge status={a.severity} />
                    </td>
                    <td className="tabular-nums">{formatDateTime(a.raisedAt)}</td>
                    <td>{a.itemId ? <Link to={`/assets/${a.itemId}`}>{a.itemName}</Link> : "—"}</td>
                    <td>{a.message}</td>
                    <td>{a.acknowledged ? <Led level="ok" label="Acknowledged" /> : <Led level="warn" label="Not acknowledged" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Box>
        <Box title="By room">
          {data.byRoom.length === 0 ? <NoAlarmsYet /> : <CountBars rows={data.byRoom} label="Active alarms by room" color={LEVEL_COLOR.crit} />}
        </Box>
      </div>
    </div>
  );
}

export const DASHBOARD_BODIES = {
  overview: OverviewBody,
  inventory: InventoryBody,
  space: SpaceBody,
  power: PowerBody,
  environment: EnvironmentBody,
  alarms: AlarmsBody,
} as const;
export type DashboardPageKey = keyof typeof DASHBOARD_BODIES;

/** Pages that use the trend range. */
export const RANGE_PAGES: ReadonlyArray<DashboardPageKey> = ["power", "environment"];

