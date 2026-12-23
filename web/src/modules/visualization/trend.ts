import { useQuery } from "@tanstack/react-query";

import { getTrend } from "./api";
import type { TrendSeries } from "./api";

export const RANGES = [
  { value: "1h", label: "1 h", hours: 1 },
  { value: "6h", label: "6 h", hours: 6 },
  { value: "24h", label: "24 h", hours: 24 },
  { value: "7d", label: "7 d", hours: 168 },
] as const;
export type Range = (typeof RANGES)[number]["value"];

/** Values of the points over the range up to now, read again every 30 s. */
export function useTrend(pointIds: ReadonlyArray<number>, range: Range) {
  const hours = RANGES.find((r) => r.value === range)!.hours;
  return useQuery({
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
}

export function trendStats(series: TrendSeries) {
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
