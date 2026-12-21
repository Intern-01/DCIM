import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { AXIS, CHART_COLORS, EChart } from "@/shared/charts/EChart";
import { errorMessage } from "@/shared/api/apiFetch";
import { formatNumber } from "@/shared/format";
import { LEVEL_COLOR } from "@/shared/thresholds";
import type { Thresholds } from "@/shared/thresholds";
import { ButtonGroup } from "@/shared/ui/Button";
import { Modal } from "@/shared/ui/Modal";

import { getTrend } from "../api";
import type { SceneObject, TrendSeries } from "../api";

const RANGES = [
  { value: "1h", label: "1 h", hours: 1 },
  { value: "6h", label: "6 h", hours: 6 },
  { value: "24h", label: "24 h", hours: 24 },
  { value: "7d", label: "7 d", hours: 168 },
] as const;
type Range = (typeof RANGES)[number]["value"];

function stats(series: TrendSeries) {
  const avg = series.values.flatMap((v) => (v.avg === null ? [] : [v.avg]));
  const min = series.values.flatMap((v) => (v.min === null ? [] : [v.min]));
  const max = series.values.flatMap((v) => (v.max === null ? [] : [v.max]));
  return {
    last: avg.at(-1) ?? null,
    min: min.length ? Math.min(...min) : null,
    avg: avg.length ? avg.reduce((a, b) => a + b, 0) / avg.length : null,
    max: max.length ? Math.max(...max) : null,
    count: avg.length,
  };
}

interface SensorTrendModalProps {
  sensor: SceneObject;
  /** Inlet temperature limits, drawn as lines on the chart. */
  limits: Thresholds;
  onClose: () => void;
}

/** Trend of a sensor's temperature and humidity. */
export function SensorTrendModal({ sensor, limits, onClose }: SensorTrendModalProps) {
  const [range, setRange] = useState<Range>("1h");
  const hours = RANGES.find((r) => r.value === range)!.hours;
  const pointIds = useMemo(() => (sensor.values ?? []).filter((v) => v.role === "temperature" || v.role === "humidity").map((v) => v.pointId), [sensor.values]);

  const { data, isFetching, error } = useQuery({
    queryKey: ["trend", pointIds, range],
    queryFn: ({ signal }) => {
      const to = new Date();
      return getTrend(pointIds, new Date(to.getTime() - hours * 3_600_000), to, signal);
    },
    enabled: pointIds.length > 0,
    refetchInterval: 30_000,
    placeholderData: (previous) => previous,
    meta: { silent: true },
  });

  const option = useMemo(() => {
    const series = data?.series ?? [];
    return {
      grid: { left: 46, right: 46, top: 30, bottom: 28 },
      xAxis: { type: "time", ...AXIS, splitLine: { show: false } },
      yAxis: [
        { type: "value", name: "°C", scale: true, ...AXIS, nameTextStyle: { color: "#646b72" } },
        { type: "value", name: "%", scale: true, ...AXIS, splitLine: { show: false }, nameTextStyle: { color: "#646b72" } },
      ],
      series: series.map((s, i) => {
        const temperature = s.unit !== "%";
        return {
          name: s.name,
          type: "line",
          yAxisIndex: temperature ? 0 : 1,
          showSymbol: false,
          lineStyle: { width: 1.6 },
          color: CHART_COLORS[temperature ? 0 : 2 + i] ?? CHART_COLORS[1],
          data: s.values.map((v) => [v.ts, v.avg === null ? null : Number(v.avg.toFixed(2))]),
          markLine: temperature
            ? {
                silent: true,
                symbol: "none",
                label: { position: "insideEndTop", fontSize: 10.5, formatter: "{b}" },
                data: [
                  { name: `Warning ${limits.warn}`, yAxis: limits.warn, lineStyle: { color: LEVEL_COLOR.warn, type: "dashed" } },
                  { name: `Critical ${limits.crit}`, yAxis: limits.crit, lineStyle: { color: LEVEL_COLOR.crit, type: "dashed" } },
                ],
              }
            : undefined,
        };
      }),
    };
  }, [data, limits.warn, limits.crit]);

  const title = [sensor.name, sensor.sensor?.cabinetName ? `Rack ${sensor.sensor.cabinetName}` : null].filter(Boolean).join("  ");

  return (
    <Modal open onClose={onClose} title={title} width={860}>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-muted">{data ? `Bucket ${data.bucket}` : ""}</span>
        <ButtonGroup size="sm" label="Range" value={range} onChange={setRange} options={RANGES} />
      </div>
      {pointIds.length === 0 ? (
        <div className="table-empty">No points</div>
      ) : error && !data ? (
        <div className="table-empty">{errorMessage(error)}</div>
      ) : (
        <EChart option={option} height={300} label={`${sensor.name} trend, last ${RANGES.find((r) => r.value === range)!.label}`} loading={isFetching && !data} />
      )}
      <table className="table table-bordered mt-3">
        <thead>
          <tr>
            <th>Point</th>
            <th className="num">Last</th>
            <th className="num">Min</th>
            <th className="num">Avg</th>
            <th className="num">Max</th>
            <th className="num">Buckets</th>
          </tr>
        </thead>
        <tbody>
          {(data?.series ?? []).map((s) => {
            const x = stats(s);
            const digits = s.unit === "%" ? 0 : 1;
            return (
              <tr key={s.pointId}>
                <td>
                  {s.name}
                  {s.unit ? ` (${s.unit})` : ""}
                </td>
                <td className="num">{formatNumber(x.last, digits)}</td>
                <td className="num">{formatNumber(x.min, digits)}</td>
                <td className="num">{formatNumber(x.avg, digits)}</td>
                <td className="num">{formatNumber(x.max, digits)}</td>
                <td className="num">{x.count}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Modal>
  );
}
