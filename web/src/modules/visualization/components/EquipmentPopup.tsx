import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { POWER_KEY, getDownstream, isSource } from "@/modules/power/api";
import { DownstreamTables } from "@/modules/power/components/PowerViews";
import { AXIS, CHART_COLORS, EChart } from "@/shared/charts/EChart";
import { errorMessage } from "@/shared/api/apiFetch";
import { formatNumber, formatTime, formatValue } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { ButtonGroup } from "@/shared/ui/Button";
import { Modal } from "@/shared/ui/Modal";
import { StatusBadge } from "@/shared/ui/Status";

import type { LiveValue, SceneObject } from "../api";
import { stateLevel } from "../scene3d";
import { RANGES, trendStats, useTrend } from "../trend";
import type { Range } from "../trend";

import { Kpi } from "./Kpi";
import { Unit3D } from "./Unit3D";

/** Readings that are a share of something: they get a bar. */
const SHARES = ["ups_load_pct", "ups_battery_pct", "gen_fuel_pct"];
const TREND_ROLES = ["crac_supply_temp", "crac_return_temp"];

function valueText(v: LiveValue): string {
  return v.text ?? formatValue(v.value, v.unit, v.unit === "kWh" || v.unit === "%" || v.unit === "min" ? 0 : 1);
}

/** The equipment right below a source (UPS below a generator, floor PDUs below a UPS) with the racks each one feeds, then the racks. */
function Feeds({ itemId, roomId, onRoom }: { itemId: number; roomId: number; onRoom: (roomId: number) => void }) {
  const below = (id: number) => ({ queryKey: [...POWER_KEY, "downstream", id], queryFn: ({ signal }: { signal: AbortSignal }) => getDownstream(id, signal) });
  const own = useQuery(below(itemId));
  const units = (own.data?.items ?? []).filter((i) => i.depth === 1 && (i.itemClass === "ups" || i.itemClass === "floor_pdu"));
  const racks = useQueries({ queries: units.map((u) => below(u.itemId)) });
  return (
    <div className="flex h-[610px] flex-col">
      <h3 className="section-title">Feeds</h3>
      {units.length > 0 ? (
        <table className="table mt-3 flex-none" aria-label="Feeds equipment">
          <thead>
            <tr>
              <th>Name</th>
              <th>Class</th>
              <th className="num">Racks</th>
            </tr>
          </thead>
          <tbody>
            {units.map((u, i) => (
              <tr key={u.itemId}>
                <td>
                  <Link to={`/assets/${u.itemId}`}>{u.name}</Link>
                </td>
                <td>{classLabel(u.itemClass)}</td>
                <td className="num">{racks[i]?.data?.racks.length ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <div className="mt-2 min-h-0 flex-1 overflow-auto">
        <DownstreamTables compact currentRoomId={roomId} itemId={itemId} onRoom={onRoom} />
      </div>
    </div>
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
      <div className="mb-3 flex items-center justify-between">
        <h3 className="section-title">Trend</h3>
        <ButtonGroup size="sm" label="Range" value={range} onChange={setRange} options={RANGES} />
      </div>
      {pointIds.length === 0 ? (
        <div className="table-empty">No points</div>
      ) : error && !data ? (
        <div className="table-empty">{errorMessage(error)}</div>
      ) : (
        <EChart option={option} height={300} label={`${unit.name} supply and return air, last ${RANGES.find((r) => r.value === range)!.label}`} loading={isFetching && !data} />
      )}
      <table className="table mt-3">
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

interface EquipmentPopupProps {
  unit: SceneObject;
  roomId: number;
  onRoom: (roomId: number) => void;
  onClose: () => void;
}

/** Pop-up of a UPS, cooling unit, generator or floor PDU, laid out like the rack's: values on the left, the machine in 3D in the middle, what it feeds (or its air) at the side. */
export default function EquipmentPopup({ unit, roomId, onRoom, onClose }: EquipmentPopupProps) {
  const values = unit.values ?? [];
  const lastRead = values.reduce<string | null>((last, v) => (v.ts !== null && (last === null || v.ts > last) ? v.ts : last), null);

  return (
    <Modal
      open
      onClose={onClose}
      title={`${classLabel(unit.itemClass)} ${unit.name}`}
      subtitle={unit.tiles ?? undefined}
      width={1340}
      sideWidth={350}
      side={isSource(unit.itemClass) ? <Feeds itemId={unit.id} roomId={roomId} onRoom={onRoom} /> : <AirTrend unit={unit} />}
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
          <div className="section-head">
            <h3 className="section-title">Asset</h3>
          </div>
          <dl className="props">
            <dt>Name</dt>
            <dd>
              <Link to={`/assets/${unit.id}`}>{unit.name}</Link>
            </dd>
            <dt>Model</dt>
            <dd>{[unit.makeName, unit.modelName].filter(Boolean).join(" ") || "—"}</dd>
            <dt>Status</dt>
            <dd>
              <StatusBadge status={unit.status} />
            </dd>
            {unit.customer ? (
              <>
                <dt>Customer</dt>
                <dd>{unit.customer}</dd>
              </>
            ) : null}
            {unit.commStatus !== "none" ? (
              <>
                <dt>Device</dt>
                <dd>
                  <StatusBadge status={unit.commStatus} />
                </dd>
              </>
            ) : null}
            {lastRead ? (
              <>
                <dt>Last read</dt>
                <dd>{formatTime(lastRead)}</dd>
              </>
            ) : null}
          </dl>
        </div>
        <Unit3D itemClass={unit.itemClass} make={unit.makeName} widthMm={unit.widthMm} heightMm={unit.heightMm} depthMm={unit.depthMm} views />
      </div>
    </Modal>
  );
}
