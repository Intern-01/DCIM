import { mdiClose, mdiFileDelimitedOutline, mdiRefresh } from "@mdi/js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useDeferredValue, useMemo, useState } from "react";
import { useSearchParams } from "react-router";

import { getItem, getItemPoints, getItems } from "@/modules/assets/api";
import type { ItemPoint } from "@/modules/assets/api";
import { trendExportUrl } from "@/modules/monitoring/api";
import { getTrend } from "@/modules/visualization/api";
import type { TrendSeries } from "@/modules/visualization/api";
import { errorMessage } from "@/shared/api/apiFetch";
import { AXIS, CHART_COLORS, EChart } from "@/shared/charts/EChart";
import { formatDateTime, formatNumber, humanize } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { Box } from "@/shared/ui/Box";
import { ButtonGroup, ToolButton } from "@/shared/ui/Button";
import { Select, TextInput } from "@/shared/ui/Field";
import { Icon } from "@/shared/ui/Icon";

import { ReportsFrame } from "../ReportsFrame";
import { MAX_TREND_POINTS, TREND_RANGES } from "../api";
import type { TrendRange } from "../api";

interface Chosen {
  id: number;
  name: string;
  itemName: string;
  unit: string | null;
}

interface Stats {
  last: number | null;
  min: number | null;
  avg: number | null;
  max: number | null;
  buckets: number;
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
    buckets: avgs.length,
  };
}

/** One y axis per unit (at most two: left and right); a third unit shares the left axis. */
export function unitAxes(units: ReadonlyArray<string | null>): string[] {
  const distinct = [...new Set(units.map((u) => u ?? ""))];
  return distinct.slice(0, 2);
}

const windowFor = (range: TrendRange) => {
  const to = new Date();
  const hours = TREND_RANGES.find((r) => r.value === range)!.hours;
  return { from: new Date(to.getTime() - hours * 3_600_000), to };
};

/** Trend report: choose points of any items, a range; chart, statistics table, CSV of the raw values. */
export function TrendReportPage() {
  const [params] = useSearchParams();
  const [range, setRange] = useState<TrendRange>("24h");
  const [span, setSpan] = useState(() => windowFor("24h"));
  const [chosen, setChosen] = useState<Chosen[]>([]);
  const [itemId, setItemId] = useState<number>(Number(params.get("itemId")) || 0);
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search.trim());

  const query = { search: deferred, itemClass: "", status: "", locationId: null, page: 1, pageSize: 50, sort: "name" };
  const items = useQuery({ queryKey: ["items", "list", query], queryFn: ({ signal }) => getItems(query, signal), enabled: deferred.length > 0, meta: { silent: true } });
  const current = useQuery({ queryKey: ["items", "detail", itemId], queryFn: ({ signal }) => getItem(itemId, signal), enabled: itemId > 0 });
  const points = useQuery({ queryKey: ["points", "item", itemId], queryFn: ({ signal }) => getItemPoints(itemId, signal), enabled: itemId > 0 });

  const ids = chosen.map((c) => c.id);
  const trend = useQuery({
    queryKey: ["trend", ids, span.from.toISOString(), span.to.toISOString()],
    queryFn: ({ signal }) => getTrend(ids, span.from, span.to, signal),
    enabled: ids.length > 0,
    placeholderData: keepPreviousData,
  });

  const toggle = (p: ItemPoint) =>
    setChosen((c) =>
      c.some((x) => x.id === p.id) ? c.filter((x) => x.id !== p.id) : c.length >= MAX_TREND_POINTS ? c : [...c, { id: p.id, name: p.name, itemName: p.itemName, unit: p.unit }],
    );

  const series = useMemo(() => (trend.data?.series ?? []).filter((s) => ids.includes(s.pointId)), [trend.data, ids]);
  const axes = unitAxes(chosen.map((c) => c.unit));
  const option = useMemo(
    () => ({
      grid: { left: 56, right: axes.length > 1 ? 56 : 20, top: 52, bottom: 28 },
      tooltip: { trigger: "axis" },
      legend: { top: 0, left: 0, type: "scroll" },
      xAxis: { type: "time", ...AXIS, splitLine: { show: false } },
      yAxis: (axes.length ? axes : [""]).map((u, i) => ({ type: "value", name: u, scale: true, position: i === 0 ? "left" : "right", ...AXIS, nameTextStyle: { color: "#646b72" } })),
      series: series.map((s, i) => ({
        name: `${s.itemName} ${s.name}`,
        type: "line",
        showSymbol: false,
        color: CHART_COLORS[i % CHART_COLORS.length],
        lineStyle: { width: 1.5 },
        yAxisIndex: Math.max(0, axes.indexOf(s.unit ?? "")),
        data: s.values.map((v) => [v.ts, v.avg]),
      })),
    }),
    [series, axes],
  );

  const options = items.data?.items ?? [];
  return (
    <ReportsFrame crumb="Trends">
      <div className="flex items-start gap-[15px]">
        <div className="flex w-[340px] shrink-0 flex-col gap-[15px]">
          <Box primary title="Points" flush>
            <div className="flex flex-col gap-1 p-[10px]">
              <TextInput aria-label="Find item" placeholder="Name, serial, asset tag, IP" value={search} onChange={(e) => setSearch(e.target.value)} />
              <Select aria-label="Item" value={itemId || ""} onChange={(e) => setItemId(Number(e.target.value) || 0)}>
                <option value="">{deferred ? `${options.length} found` : "Type to search"}</option>
                {current.data && !options.some((o) => o.id === itemId) ? <option value={current.data.id}>{current.data.name}</option> : null}
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}  ({classLabel(o.itemClass)})
                  </option>
                ))}
              </Select>
            </div>
            <table className="table table-hover" aria-label="Item points">
              <tbody>
                {itemId > 0 && points.data?.length === 0 ? (
                  <tr>
                    <td className="table-empty">No points</td>
                  </tr>
                ) : null}
                {(points.data ?? []).map((p) => (
                  <tr key={p.id} className="cursor-pointer" onClick={() => toggle(p)}>
                    <td className="w-[28px]">
                      <input type="checkbox" aria-label={`${p.itemName} ${p.name}`} checked={ids.includes(p.id)} onChange={() => toggle(p)} onClick={(e) => e.stopPropagation()} />
                    </td>
                    <td>{p.name}</td>
                    <td className="text-muted">{humanize(p.role)}</td>
                    <td className="text-muted">{p.unit ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Box>
          <Box title={`Chosen  ${chosen.length} / ${MAX_TREND_POINTS}`} flush tools={chosen.length ? <ToolButton icon={mdiClose} label="Clear all" onClick={() => setChosen([])} /> : null}>
            <table className="table" aria-label="Chosen points">
              <tbody>
                {chosen.length === 0 ? (
                  <tr>
                    <td className="table-empty">None</td>
                  </tr>
                ) : null}
                {chosen.map((c, i) => (
                  <tr key={c.id}>
                    <td className="w-[14px]">
                      <i className="inline-block h-[10px] w-[10px] rounded-[2px]" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />
                    </td>
                    <td>{c.itemName}</td>
                    <td>{c.name}</td>
                    <td className="w-[30px] text-right">
                      <ToolButton icon={mdiClose} label={`Remove ${c.itemName} ${c.name}`} onClick={() => setChosen((x) => x.filter((y) => y.id !== c.id))} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Box>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-[15px]">
          <Box
            title="Trend"
            tools={
              <div className="flex items-center gap-1">
                <span className="text-muted mr-2">{trend.data ? `Bucket ${trend.data.bucket}` : ""}</span>
                <ButtonGroup
                  size="sm"
                  label="Range"
                  value={range}
                  onChange={(r) => {
                    setRange(r);
                    setSpan(windowFor(r));
                  }}
                  options={TREND_RANGES}
                />
                <ToolButton icon={mdiRefresh} label="Refresh" onClick={() => setSpan(windowFor(range))} />
                <a
                  className="btn btn-sm ml-1"
                  href={ids.length ? trendExportUrl(ids, span.from, span.to) : undefined}
                  download
                  aria-disabled={ids.length === 0 || undefined}
                >
                  <Icon path={mdiFileDelimitedOutline} size={14} />
                  CSV
                </a>
              </div>
            }
          >
            {ids.length === 0 ? (
              <div className="table-empty">No points chosen</div>
            ) : trend.isError ? (
              <div className="table-empty">{errorMessage(trend.error)}</div>
            ) : (
              <EChart option={option} height={340} label="Trend of the chosen points" loading={trend.isFetching && !trend.data} />
            )}
          </Box>
          <Box title="Statistics" flush footer={<span className="text-muted">{`${formatDateTime(span.from, false)} – ${formatDateTime(span.to, false)}`}</span>}>
            <table className="table table-hover" aria-label="Trend statistics">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Point</th>
                  <th>Unit</th>
                  <th className="num">Last</th>
                  <th className="num">Min</th>
                  <th className="num">Avg</th>
                  <th className="num">Max</th>
                  <th className="num">Buckets</th>
                </tr>
              </thead>
              <tbody>
                {chosen.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="table-empty">
                      —
                    </td>
                  </tr>
                ) : null}
                {chosen.map((c) => {
                  const s = seriesStats(series.find((x) => x.pointId === c.id));
                  const digits = c.unit === "%" || c.unit === "W" ? 0 : 2;
                  return (
                    <tr key={c.id}>
                      <td>{c.itemName}</td>
                      <td>{c.name}</td>
                      <td>{c.unit ?? "—"}</td>
                      <td className="num">{formatNumber(s.last, digits)}</td>
                      <td className="num">{formatNumber(s.min, digits)}</td>
                      <td className="num">{formatNumber(s.avg, digits)}</td>
                      <td className="num">{formatNumber(s.max, digits)}</td>
                      <td className="num">{s.buckets}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Box>
        </div>
      </div>
    </ReportsFrame>
  );
}
