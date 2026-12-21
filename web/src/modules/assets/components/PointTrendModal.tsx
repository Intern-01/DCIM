import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { getTrend } from "@/modules/visualization/api";
import { errorMessage } from "@/shared/api/apiFetch";
import { AXIS, CHART_COLORS, EChart } from "@/shared/charts/EChart";
import { formatNumber } from "@/shared/format";
import { ButtonGroup } from "@/shared/ui/Button";
import { Modal } from "@/shared/ui/Modal";

import type { ItemPoint } from "../api";

const RANGES = [
  { value: "1h", label: "1 h", hours: 1 },
  { value: "6h", label: "6 h", hours: 6 },
  { value: "24h", label: "24 h", hours: 24 },
  { value: "7d", label: "7 d", hours: 168 },
] as const;
type Range = (typeof RANGES)[number]["value"];

/** Trend of one monitoring point: avg line with the min–max band, and last / min / avg / max. */
export function PointTrendModal({ point, itemName, onClose }: { point: ItemPoint; itemName: string; onClose: () => void }) {
  const [range, setRange] = useState<Range>("1h");
  const hours = RANGES.find((r) => r.value === range)!.hours;
  const { data, isFetching, error } = useQuery({
    queryKey: ["trend", [point.id], range],
    queryFn: ({ signal }) => {
      const to = new Date();
      return getTrend([point.id], new Date(to.getTime() - hours * 3_600_000), to, signal);
    },
    refetchInterval: 30_000,
    placeholderData: (previous) => previous,
    meta: { silent: true },
  });
  const series = data?.series[0];
  const digits = point.unit === "%" || point.unit === "W" ? 0 : 2;

  const option = useMemo(() => {
    const values = series?.values ?? [];
    return {
      grid: { left: 52, right: 20, top: 24, bottom: 28 },
      tooltip: { trigger: "axis" },
      xAxis: { type: "time", ...AXIS, splitLine: { show: false } },
      yAxis: { type: "value", name: point.unit ?? "", scale: true, ...AXIS, nameTextStyle: { color: "#646b72" } },
      series: [
        { name: "Min", type: "line", stack: "band", symbol: "none", lineStyle: { opacity: 0 }, data: values.map((v) => [v.ts, v.min]) },
        {
          name: "Range",
          type: "line",
          stack: "band",
          symbol: "none",
          lineStyle: { opacity: 0 },
          areaStyle: { color: "rgb(43 120 176 / 0.15)" },
          data: values.map((v) => [v.ts, v.max === null || v.min === null ? null : v.max - v.min]),
        },
        { name: point.name, type: "line", showSymbol: false, color: CHART_COLORS[0], lineStyle: { width: 1.6 }, data: values.map((v) => [v.ts, v.avg]) },
      ],
    };
  }, [series, point.name, point.unit]);

  const avg = (series?.values ?? []).flatMap((v) => (v.avg === null ? [] : [v.avg]));
  const mins = (series?.values ?? []).flatMap((v) => (v.min === null ? [] : [v.min]));
  const maxs = (series?.values ?? []).flatMap((v) => (v.max === null ? [] : [v.max]));

  return (
    <Modal open onClose={onClose} title={`${itemName}  ${point.name}`} width={820}>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-muted">{data ? `Bucket ${data.bucket}` : ""}</span>
        <ButtonGroup size="sm" label="Range" value={range} onChange={setRange} options={RANGES} />
      </div>
      {error && !data ? (
        <div className="table-empty">{errorMessage(error)}</div>
      ) : (
        <EChart option={option} height={280} label={`${point.name} trend`} loading={isFetching && !data} />
      )}
      <table className="table table-bordered mt-3">
        <thead>
          <tr>
            <th>Unit</th>
            <th className="num">Last</th>
            <th className="num">Min</th>
            <th className="num">Avg</th>
            <th className="num">Max</th>
            <th className="num">Buckets</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{point.unit ?? "—"}</td>
            <td className="num">{formatNumber(avg.at(-1) ?? null, digits)}</td>
            <td className="num">{formatNumber(mins.length ? Math.min(...mins) : null, digits)}</td>
            <td className="num">{formatNumber(avg.length ? avg.reduce((a, b) => a + b, 0) / avg.length : null, digits)}</td>
            <td className="num">{formatNumber(maxs.length ? Math.max(...maxs) : null, digits)}</td>
            <td className="num">{avg.length}</td>
          </tr>
        </tbody>
      </table>
    </Modal>
  );
}
