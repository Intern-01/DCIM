import clsx from "clsx";
import { lazy, Suspense, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import type { ModeThresholds } from "@/modules/visualization/colours";
import { AXIS, EChart } from "@/shared/charts/EChart";
import { formatNumber, formatValue, humanize } from "@/shared/format";
import { LEVEL_COLOR, levelFor } from "@/shared/thresholds";
import type { Level } from "@/shared/thresholds";
import { Box } from "@/shared/ui/Box";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { Led, StatusBadge } from "@/shared/ui/Status";

import { lowLevel, modeLevel, rackPopupObject } from "../api";
import type { CoolingTile, GeneratorTile, Live, RackRow, RoomEnv, UpsTile } from "../api";

const RackPopup = lazy(() => import("@/modules/visualization/components/RackPopup"));

const COMM_LEVEL: Record<string, Level> = { online: "ok", offline: "crit", unknown: "off", none: "off" };

export const commLed = (comm: string) => <Led level={COMM_LEVEL[comm] ?? "off"} label={`Comm ${humanize(comm)}`} />;

/** Bar fill: the series blue while normal, the level colour once over a limit. */
const barColor = (level: Level) => (level === "ok" || level === "off" ? "#2b78b0" : LEVEL_COLOR[level]);

const liveValue = (v: Live | null | undefined) => v?.value ?? null;
const liveText = (v: Live | null | undefined) => v?.text ?? (v?.value !== null && v?.value !== undefined ? formatNumber(v.value, 0) : null);
const fmt = (v: Live | null | undefined, digits = 1) => formatValue(v?.value, v?.unit, digits);

/** Value tile: upper-case label, large value with a unit, one line under it; the top border carries the level. */
export function StatTile({ label, value, unit, sub, level, to }: {
  label: string;
  value: ReactNode;
  unit?: string;
  sub?: ReactNode;
  level?: Level;
  to?: string;
}) {
  const body = (
    <>
      <div className="stat-label">{label}</div>
      <div className="stat-value">
        {value}
        {unit ? <small>{unit}</small> : null}
      </div>
      <div className="stat-sub">{sub ?? "\u00a0"}</div>
    </>
  );
  return (
    <div className={clsx("stat", level && `stat-${level}`)} role="group" aria-label={label}>
      {to ? <Link to={to} className="stat-link">{body}</Link> : body}
    </div>
  );
}

/** Half-ring gauge 0–100 % with level colour bands. `low` marks a reading where low is bad (battery, fuel). */
export function Gauge({ value, label, warn, crit, low, height = 124 }: {
  value: number | null;
  label: string;
  warn: number;
  crit: number;
  low?: boolean;
  height?: number;
}) {
  const option = useMemo(() => {
    const level = low ? lowLevel(value) : levelFor(value, { warn, crit });
    return {
      tooltip: { show: false },
      series: [
        {
          type: "gauge",
          startAngle: 210,
          endAngle: -30,
          min: 0,
          max: 100,
          radius: "92%",
          center: ["50%", "56%"],
          axisLine: { roundCap: false, lineStyle: { width: 11, color: [[1, "#e4e7eb"]] } },
          progress: { show: value !== null, width: 11, itemStyle: { color: LEVEL_COLOR[level] } },
          pointer: { show: false },
          anchor: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          title: { offsetCenter: [0, "58%"], fontSize: 13, color: "#646b72" },
          detail: {
            offsetCenter: [0, "4%"],
            fontSize: 20,
            fontWeight: 600,
            color: "#1d2327",
            formatter: () => (value === null ? "—" : `${formatNumber(value, 0)} %`),
          },
          data: [{ value: value ?? 0, name: label }],
        },
      ],
    };
  }, [value, label, warn, crit, low]);
  return <EChart option={option} height={height} label={`${label} ${value === null ? "no data" : `${formatNumber(value, 0)} %`}`} />;
}

function Props({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <InfoTable head={false}>
      {rows.map(([k, v]) => (
        <InfoRow key={k} label={k}>
          {v}
        </InfoRow>
      ))}
    </InfoTable>
  );
}

function AlarmBadge({ alarm }: { alarm: Live | null }) {
  if (!alarm) return null;
  const on = (alarm.value ?? 0) !== 0;
  return on ? <StatusBadge level="crit">{liveText(alarm) ?? "Alarm"}</StatusBadge> : null;
}

/** One UPS: mode, load and battery gauges, runtime, output against rating. */
export function UpsBox({ ups, thresholds }: { ups: UpsTile; thresholds: ModeThresholds }) {
  const mode = liveText(ups.mode);
  return (
    <Box
      title={
        <span className="flex items-center gap-2">
          {commLed(ups.commStatus)}
          <Link to={`/assets/${ups.itemId}`}>{ups.name}</Link>
        </span>
      }
      tools={
        <>
          <AlarmBadge alarm={ups.alarm} />
          {mode ? <StatusBadge level={modeLevel(mode)}>{mode}</StatusBadge> : null}
        </>
      }
      className="dash-device"
    >
      <div className="grid grid-cols-2 gap-1">
        <Gauge value={liveValue(ups.loadPct)} label="Load" warn={thresholds.power.warn} crit={thresholds.power.crit} />
        <Gauge value={liveValue(ups.batteryPct)} label="Battery" warn={50} crit={20} low />
      </div>
      <Props
        rows={[
          ["Output", <>{fmt(ups.outputKw)}{ups.ratingKw ? <span className="text-muted"> / {formatNumber(ups.ratingKw, 0)} kW</span> : null}</>],
          ["Runtime", fmt(ups.runtimeMin, 0)],
          ["Room", ups.room],
        ]}
      />
    </Box>
  );
}

/** One generator: status and mode, fuel gauge, output, starter battery, run hours. */
export function GeneratorBox({ gen }: { gen: GeneratorTile }) {
  const status = liveText(gen.status);
  const mode = liveText(gen.mode);
  const fuel = liveValue(gen.fuelPct);
  return (
    <Box
      title={
        <span className="flex items-center gap-2">
          {commLed(gen.commStatus)}
          <Link to={`/assets/${gen.itemId}`}>{gen.name}</Link>
        </span>
      }
      tools={
        <>
          <AlarmBadge alarm={gen.alarm} />
          {status ? <StatusBadge level={modeLevel(status)}>{status}</StatusBadge> : null}
        </>
      }
      className="dash-device"
    >
      <div className="grid grid-cols-[1fr_2fr] items-center gap-1">
        <Gauge value={fuel} label="Fuel" warn={50} crit={20} low />
        <Props
          rows={[
            ["Mode", mode ?? "—"],
            ["Output", <>{fmt(gen.outputKw)}{gen.ratingKw ? <span className="text-muted"> / {formatNumber(gen.ratingKw, 0)} kW</span> : null}</>],
            ["Battery", fmt(gen.batteryV)],
            ["Run hours", fmt(gen.runHours, 0)],
            ["Room", gen.room],
          ]}
        />
      </div>
    </Box>
  );
}

/** Room temperature / humidity now, coloured by the inlet temperature limits. */
export function RoomTable({ rooms, thresholds }: { rooms: RoomEnv[]; thresholds: ModeThresholds }) {
  return (
    <table className="table table-bordered" aria-label="Rooms">
      <thead>
        <tr>
          <th>Room</th>
          <th className="text-right">Avg °C</th>
          <th className="text-right">Max °C</th>
          <th className="text-right">Avg RH %</th>
          <th className="text-right">Max RH %</th>
          <th className="text-right">Sensors</th>
        </tr>
      </thead>
      <tbody>
        {rooms.length === 0 ? (
          <tr>
            <td colSpan={6} className="table-empty">No room sensors</td>
          </tr>
        ) : (
          rooms.map((r) => (
            <tr key={r.locationId}>
              <td>{r.name}</td>
              <td className="text-right tabular-nums">{formatNumber(r.avgTempC)}</td>
              <td className="text-right tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <Led level={levelFor(r.maxTempC, thresholds.temperature)} />
                  {formatNumber(r.maxTempC)}
                </span>
              </td>
              <td className="text-right tabular-nums">{formatNumber(r.avgHumidityPct)}</td>
              <td className="text-right tabular-nums">{formatNumber(r.maxHumidityPct)}</td>
              <td className="text-right tabular-nums">{r.sensorCount}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}

export function CoolingTable({ units }: { units: CoolingTile[] }) {
  return (
    <table className="table table-bordered" aria-label="Cooling units">
      <thead>
        <tr>
          <th>Unit</th>
          <th>Room</th>
          <th>Status</th>
          <th className="text-right">Supply °C</th>
          <th className="text-right">Return °C</th>
          <th className="text-right">ΔT</th>
        </tr>
      </thead>
      <tbody>
        {units.length === 0 ? (
          <tr>
            <td colSpan={6} className="table-empty">No cooling units</td>
          </tr>
        ) : (
          units.map((u) => {
            const s = liveText(u.status);
            const sup = liveValue(u.supplyC);
            const ret = liveValue(u.returnC);
            const alarm = (u.alarm?.value ?? 0) !== 0;
            return (
              <tr key={u.itemId}>
                <td>
                  <span className="inline-flex items-center gap-2">
                    {commLed(u.commStatus)}
                    <Link to={`/assets/${u.itemId}`}>{u.name}</Link>
                  </span>
                </td>
                <td>{u.room}</td>
                <td>
                  {alarm ? <StatusBadge level="crit">{liveText(u.alarm) ?? "Alarm"}</StatusBadge> : s ? <StatusBadge level={modeLevel(s)}>{s}</StatusBadge> : "—"}
                </td>
                <td className="text-right tabular-nums">{formatNumber(sup)}</td>
                <td className="text-right tabular-nums">{formatNumber(ret)}</td>
                <td className="text-right tabular-nums">{sup !== null && ret !== null ? formatNumber(ret - sup) : "—"}</td>
              </tr>
            );
          })
        )}
      </tbody>
    </table>
  );
}

export type RackMetric = "inlet" | "power" | "space";

/**
 * Bar per rack. inlet: hottest inlet °C; power: budget and measured kW against the limit; space: U used / reserved / free.
 * Clicking a bar opens the rack pop-up.
 */
export function RackBars({ racks, metric, thresholds, height = 260, label }: {
  racks: RackRow[];
  metric: RackMetric;
  thresholds: ModeThresholds;
  height?: number;
  label: string;
}) {
  const [open, setOpen] = useState<RackRow | null>(null);
  const option = useMemo(() => {
    const names = racks.map((r) => r.name);
    const rotate = racks.length > 14 ? 45 : 0;
    const xAxis = { type: "category", data: names, ...AXIS, axisLabel: { ...AXIS.axisLabel, rotate, interval: 0 } };
    const grid = { left: 48, right: 16, top: 30, bottom: rotate ? 48 : 28 };
    if (metric === "inlet") {
      return {
        grid,
        legend: { show: false },
        tooltip: { trigger: "axis", valueFormatter: (v: number | null) => (v === null ? "No data" : `${formatNumber(v)} °C`) },
        xAxis,
        yAxis: { type: "value", name: "°C", min: (v: { min: number }) => Math.max(0, Math.floor(v.min - 2)), ...AXIS },
        series: [
          {
            name: "Hottest inlet",
            type: "bar",
            barMaxWidth: 28,
            data: racks.map((r) => ({ value: r.maxInletC, itemStyle: { color: LEVEL_COLOR[levelFor(r.maxInletC, thresholds.temperature)] } })),
            markLine: {
              silent: true,
              symbol: "none",
              label: { formatter: "{b}", position: "insideEndTop", fontSize: 12 },
              data: [
                { name: "Warning", yAxis: thresholds.temperature.warn, lineStyle: { color: LEVEL_COLOR.warn, type: "dashed" } },
                { name: "Critical", yAxis: thresholds.temperature.crit, lineStyle: { color: LEVEL_COLOR.crit, type: "dashed" } },
              ],
            },
          },
        ],
      };
    }
    if (metric === "power") {
      return {
        grid,
        legend: { top: 0, right: 0 },
        tooltip: { trigger: "axis", valueFormatter: (v: number | null) => (v === null ? "No data" : `${formatNumber(v, 2)} kW`) },
        xAxis,
        yAxis: { type: "value", name: "kW", ...AXIS },
        series: [
          { name: "Budget", type: "bar", barMaxWidth: 16, data: racks.map((r) => r.budgetKw), itemStyle: { color: "#9fbfd8" } },
          {
            name: "Measured",
            type: "bar",
            barMaxWidth: 16,
            data: racks.map((r) => ({ value: r.measuredKw, itemStyle: { color: barColor(levelFor(r.measuredPct, thresholds.power)) } })),
          },
          { name: "Limit", type: "line", symbol: "rect", symbolSize: [14, 2], lineStyle: { opacity: 0 }, itemStyle: { color: "#3a4148" }, data: racks.map((r) => r.limitKw) },
        ],
      };
    }
    return {
      grid,
      legend: { top: 0, right: 0 },
      tooltip: { trigger: "axis", valueFormatter: (v: number) => `${v} U` },
      xAxis,
      yAxis: { type: "value", name: "U", max: Math.max(1, ...racks.map((r) => r.totalU)), ...AXIS },
      series: [
        { name: "Used", type: "bar", stack: "u", barMaxWidth: 28, data: racks.map((r) => ({ value: r.usedU, itemStyle: { color: barColor(levelFor(r.usedPct, thresholds.space)) } })) },
        { name: "Reserved", type: "bar", stack: "u", data: racks.map((r) => r.reservedU), itemStyle: { color: "#8e5ea2" } },
        { name: "Free", type: "bar", stack: "u", data: racks.map((r) => r.freeU - r.reservedU), itemStyle: { color: "#dfe3e8" } },
      ],
    };
  }, [racks, metric, thresholds]);

  return (
    <>
      <EChart option={option} height={height} label={`${label}. Select a bar for the rack.`} onClick={(index) => setOpen(racks[index] ?? null)} />
      {open ? (
        <Suspense fallback={null}>
          <RackPopup rack={rackPopupObject(open)} thresholds={thresholds} onClose={() => setOpen(null)} />
        </Suspense>
      ) : null}
    </>
  );
}

/** Horizontal bar per category, largest first (counts). */
export function CountBars({ rows, label, height, color = "#2b78b0", format = (k: string) => k }: {
  rows: Array<{ key: string; count: number }>;
  label: string;
  height?: number;
  color?: string;
  format?: (key: string) => string;
}) {
  const option = useMemo(() => {
    const list = [...rows].reverse();
    return {
      grid: { left: 110, right: 36, top: 6, bottom: 6 },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      xAxis: { type: "value", show: false },
      yAxis: { type: "category", data: list.map((r) => format(r.key)), ...AXIS, axisTick: { show: false } },
      series: [{ type: "bar", data: list.map((r) => r.count), barMaxWidth: 16, itemStyle: { color }, label: { show: true, position: "right", color: "#333", fontSize: 11.5 } }],
    };
  }, [rows, color, format]);
  return <EChart option={option} height={height ?? Math.max(90, rows.length * 26 + 12)} label={label} />;
}

/** Shown in alarm widgets until phase 14 raises alarms. */
export function NoAlarmsYet() {
  return <div className="table-empty">No alarms yet</div>;
}
