import { mdiClose, mdiFileDelimitedOutline, mdiPlus, mdiRefresh } from "@mdi/js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { trendExportUrl } from "@/modules/monitoring/api";
import { getTrend } from "@/modules/visualization/api";
import type { TrendSeries } from "@/modules/visualization/api";
import { errorMessage } from "@/shared/api/apiFetch";
import { AXIS, CHART_COLORS, EChart } from "@/shared/charts/EChart";
import { formatValue } from "@/shared/format";
import { Box } from "@/shared/ui/Box";
import { Button, ButtonGroup, ToolButton } from "@/shared/ui/Button";
import { Icon } from "@/shared/ui/Icon";

import { ReportsFrame } from "../ReportsFrame";
import { MAX_TREND_POINTS, TREND_RANGES } from "../api";
import type { TrendRange } from "../api";
import { AddReadingDialog } from "../components/AddReadingDialog";

interface Stats {
  last: number | null;
  min: number | null;
  avg: number | null;
  max: number | null;
}

/** last / min / avg / max over a series' buckets (avg of bucket averages). */
export function seriesStats(s: TrendSeries | undefined): Stats {
  const values = s?.values ?? [];
  const avgs = values.flatMap((v) => (v.avg === null ? [] : [v.avg]));
  const mins = values.flatMap((v) => (v.min === null ? [] : [v.min]));
  const maxs = values.flatMap((v) => (v.max === null ? [] : [v.max]));
  return {
    last: avgs.at(-1) ?? null,
    min: mins.length ? Math.min(...mins) : null,
    avg: avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : null,
    max: maxs.length ? Math.max(...maxs) : null,
  };
}

/** One y axis per unit (at most two: left and right); a third unit shares the left axis. */
export function unitAxes(units: ReadonlyArray<string | null>): string[] {
  const distinct = [...new Set(units.map((u) => u ?? ""))];
  return distinct.slice(0, 2);
}

/** The readings in the address of the page: whole numbers, once each. */
export const pointIdsOf = (text: string | null): number[] =>
  [...new Set((text ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX_TREND_POINTS);

const colorOf = (i: number) => CHART_COLORS[i % CHART_COLORS.length]!;

/** Trend report: readings of any devices in one chart, with their figures below. What is in the chart is in the address, so it is still there on return. */
export function TrendReportPage() {
  const [params, setParams] = useSearchParams();
  const pointsText = params.get("points");
  const ids = useMemo(() => pointIdsOf(pointsText), [pointsText]);
  const range: TrendRange = TREND_RANGES.find((r) => r.value === params.get("range"))?.value ?? "24h";
  const hours = TREND_RANGES.find((r) => r.value === range)!.hours;
  const [until, setUntil] = useState(() => Date.now());
  const [adding, setAdding] = useState(false);
  const [lastItem, setLastItem] = useState<number | null>(null);
  const from = new Date(until - hours * 3_600_000);
  const to = new Date(until);

  const change = (next: { points?: ReadonlyArray<number>; range?: TrendRange }) =>
    setParams(
      (old) => {
        const p = new URLSearchParams(old);
        const points = next.points ?? ids;
        if (points.length > 0) p.set("points", points.join(","));
        else p.delete("points");
        p.set("range", next.range ?? range);
        return p;
      },
      { replace: true },
    );

  const trend = useQuery({
    queryKey: ["trend", ids, range, until],
    queryFn: ({ signal }) => getTrend(ids, from, to, signal),
    enabled: ids.length > 0,
    placeholderData: keepPreviousData,
    meta: { silent: true },
  });
  const rows = useMemo(() => ids.map((id, i) => ({ id, color: colorOf(i), series: trend.data?.series.find((s) => s.pointId === id) })), [ids, trend.data]);

  const option = useMemo(() => {
    const shown = rows.flatMap((r) => (r.series ? [{ color: r.color, s: r.series }] : []));
    const axes = unitAxes(shown.map((x) => x.s.unit));
    return {
      grid: { left: 60, right: axes.length > 1 ? 60 : 20, top: 30, bottom: 28 },
      tooltip: { trigger: "axis" },
      legend: { show: false },
      xAxis: { type: "time", ...AXIS, splitLine: { show: false } },
      yAxis: (axes.length ? axes : [""]).map((u, i) => ({ type: "value", name: u, scale: true, position: i === 0 ? "left" : "right", ...AXIS, nameTextStyle: { color: "#646b72" } })),
      series: shown.map(({ color, s }) => ({
        name: `${s.itemName} ${s.name}`,
        type: "line",
        showSymbol: false,
        color,
        lineStyle: { width: 1.5 },
        yAxisIndex: Math.max(0, axes.indexOf(s.unit ?? "")),
        data: s.values.map((v) => [v.ts, v.avg]),
      })),
    };
  }, [rows]);

  return (
    <ReportsFrame
      crumb="Trends"
      tools={
        <Button variant="primary" icon={mdiPlus} disabled={ids.length >= MAX_TREND_POINTS} onClick={() => setAdding(true)}>
          Add reading
        </Button>
      }
    >
      <Box flush primary className="power-fill" bodyClassName="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-none items-center gap-2 px-[16px] py-[12px]">
          <span className="control-label">Range</span>
          <ButtonGroup
            label="Range"
            value={range}
            onChange={(r) => {
              setUntil(Date.now());
              change({ range: r });
            }}
            options={TREND_RANGES}
          />
          <ToolButton icon={mdiRefresh} label="Refresh" onClick={() => setUntil(Date.now())} />
          <a className="btn ml-auto" href={ids.length ? trendExportUrl(ids, from, to) : undefined} download aria-disabled={ids.length === 0 || undefined}>
            <Icon path={mdiFileDelimitedOutline} size={16} />
            Export CSV
          </a>
        </div>
        {ids.length === 0 ? (
          <div className="table-empty">No readings in the chart</div>
        ) : trend.isError ? (
          <div className="table-empty" role="alert">
            {errorMessage(trend.error)}
          </div>
        ) : (
          <EChart className="report-chart" option={option} height="auto" label="Trend of the chosen readings" loading={trend.isFetching} />
        )}
        {ids.length > 0 ? (
          <div className="report-figures">
            <table className="table table-hover table-sticky" aria-label="Readings in the chart">
              <thead>
                <tr>
                  <th>Device</th>
                  <th>Reading</th>
                  <th className="num">Last</th>
                  <th className="num">Min</th>
                  <th className="num">Average</th>
                  <th className="num">Max</th>
                  <th className="w-[44px]">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ id, color, series: s }) => {
                  const stats = seriesStats(s);
                  const digits = s?.unit === "%" || s?.unit === "W" ? 0 : 2;
                  const name = s ? `${s.itemName} ${s.name}` : `reading ${id}`;
                  return (
                    <tr key={id}>
                      <td>
                        <i className="report-key" style={{ background: color }} />
                        {s ? (
                          <Link className="link" to={`/assets/${s.itemId}`}>
                            {s.itemName}
                          </Link>
                        ) : trend.isFetching ? (
                          "Loading…"
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>{s?.name ?? "—"}</td>
                      <td className="num">{formatValue(stats.last, s?.unit ?? null, digits)}</td>
                      <td className="num">{formatValue(stats.min, s?.unit ?? null, digits)}</td>
                      <td className="num">{formatValue(stats.avg, s?.unit ?? null, digits)}</td>
                      <td className="num">{formatValue(stats.max, s?.unit ?? null, digits)}</td>
                      <td>
                        <ToolButton icon={mdiClose} label={`Remove ${name}`} onClick={() => change({ points: ids.filter((x) => x !== id) })} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </Box>
      {adding ? (
        <AddReadingDialog
          startItemId={lastItem}
          chosen={ids}
          onClose={() => setAdding(false)}
          onAdd={(pointId, itemId) => {
            setLastItem(itemId);
            change({ points: [...ids, pointId] });
          }}
        />
      ) : null}
    </ReportsFrame>
  );
}
