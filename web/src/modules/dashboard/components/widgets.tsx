import { mdiChevronRight } from "@mdi/js";
import clsx from "clsx";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { AXIS, EChart } from "@/shared/charts/EChart";
import { formatNumber } from "@/shared/format";
import type { Level } from "@/shared/thresholds";
import { Icon } from "@/shared/ui/Icon";

/** One figure at the top of a tab; the whole tile opens where the figure comes from. */
export function StatTile({ label, value, unit, sub, level, to }: { label: string; value: ReactNode; unit?: string; sub?: ReactNode; level?: Level; to: string }) {
  return (
    <Link to={to} className={clsx("stat", level && `stat-${level}`)}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">
        {value}
        {unit ? <small>{unit}</small> : null}
      </div>
      <div className="stat-sub">{sub ?? "\u00a0"}</div>
    </Link>
  );
}

/** One of the six boxes of a tab. Its title row opens the page named at the right. */
export function DashBox({ title, to, page, children }: { title: string; to: string; page: string; children: ReactNode }) {
  return (
    <section className="box dash-box" aria-label={title}>
      <Link to={to} className="box-header">
        <h2 className="box-title">{title}</h2>
        <span className="dash-go">
          {page}
          <Icon path={mdiChevronRight} size={16} />
        </span>
      </Link>
      <div className="dash-in">{children}</div>
    </section>
  );
}

/** Height of the space an element was given, now and whenever it changes. */
function useHeight() {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setHeight(el.clientHeight);
    read();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, height] as const;
}

/** Line heights in px: as drawn, the least for a list that shows its top few, the least for a list that shows everything. */
const LINE = 32;
const LINE_TOP = 27;
const LINE_ALL = 16;

export interface DashLine {
  key: string | number;
  cells: ReactNode[];
  /** Where a click on the line goes; without it the line is only text. */
  to?: string;
  onOpen?: () => void;
  title?: string;
}

interface DashLinesProps {
  label: string;
  lines: DashLine[];
  /** Widths of the cells of a line, as CSS grid columns; the same for every line. */
  columns?: string;
  empty: string;
  /** A ranking: as many lines as fit, the rest is left out. Otherwise the lines get lower until all of them fit. */
  top?: boolean;
  /** Two lines next to each other when one below the other does not fit. */
  pairs?: boolean;
  /** The page with the whole list, for the last line when even low lines do not all fit. */
  more?: string;
}

/** Lines that never scroll. Each opens its asset or its part of a list. */
export function DashLines({ label, lines, columns = "fit-content(48%) minmax(0,1fr)", empty, top, pairs, more }: DashLinesProps) {
  const [ref, height] = useHeight();
  const sets = pairs && lines.length * LINE > height && height > 0 ? 2 : 1;
  // before the first measurement everything is there
  const room = height === 0 ? lines.length : sets * (top ? Math.max(Math.floor(height / LINE), Math.min(6, Math.floor(height / LINE_TOP))) : Math.floor(height / LINE_ALL));
  const cut = lines.length > room;
  const shown = lines.slice(0, cut && !top ? Math.max(0, room - 1) : room);
  const count = shown.length + (cut && !top ? 1 : 0);
  const rows = Math.ceil(count / sets);
  return (
    <div
      ref={ref}
      role="list"
      aria-label={label}
      className={clsx("dash-lines", height > 0 && rows * LINE_TOP > height && "dash-lines-low")}
      style={{ gridTemplateColumns: sets === 2 ? `repeat(2, ${columns})` : columns, gridTemplateRows: `repeat(${rows}, minmax(0, ${LINE}px))`, gridAutoFlow: "column" }}
    >
      {lines.length === 0 ? <div className="dash-none">{empty}</div> : null}
      {shown.map((l) => {
        const cells = l.cells.map((c, i) => <span key={i}>{c}</span>);
        const span = { gridColumn: `span ${l.cells.length}` };
        return (
          <div key={l.key} role="listitem" className="dash-line" style={span} title={l.title}>
            {l.to ? (
              <Link to={l.to} onClick={l.onOpen}>
                {cells}
              </Link>
            ) : (
              <div>{cells}</div>
            )}
          </div>
        );
      })}
      {cut && !top ? (
        <div role="listitem" className="dash-line" style={{ gridColumn: `span ${lines[0]!.cells.length}` }}>
          {more ? <Link to={more}><span>{lines.length - shown.length} more</span></Link> : <div><span>{lines.length - shown.length} more</span></div>}
        </div>
      ) : null}
    </div>
  );
}

/** A blue bar with its figure behind it. */
export function CountBar({ value, max, text }: { value: number; max: number; text?: string }) {
  return (
    <span className="dash-count">
      <i style={{ minWidth: value > 0 ? 2 : 0, width: `calc((100% - ${text && text.length > 6 ? 90 : 52}px) * ${max > 0 ? Math.max(0, value) / max : 0})` }} />
      {text ?? formatNumber(value, 0)}
    </span>
  );
}

export interface DashColumn {
  key: string | number;
  label: string;
  to: string;
  title?: string;
  bars: Array<{ value: number | null; tone?: "ok" | "warn" | "crit" | "off" | "second"; text?: string }>;
}

/** More columns than this and their names run into each other. */
const MAX_COLUMNS = 14;

/** Upright bars: the figure above, the name below. With too many, the highest ones stay, in their own order. */
export function DashColumns({ label, columns, from = 0, empty, legend }: {
  label: string;
  columns: DashColumn[];
  /** Value at the foot of the bars. */
  from?: number;
  empty: string;
  legend?: ReadonlyArray<{ label: string; tone?: "second" }>;
}) {
  if (columns.length === 0) return <div className="dash-none">{empty}</div>;
  const value = (c: DashColumn) => Math.max(...c.bars.map((b) => b.value ?? from));
  const keep = columns.length > MAX_COLUMNS ? new Set([...columns].sort((a, b) => value(b) - value(a)).slice(0, MAX_COLUMNS)) : null;
  const shown = keep ? columns.filter((c) => keep.has(c)) : columns;
  const top = Math.max(...shown.map(value), from);
  const share = (v: number | null) => (v === null || top <= from ? 0 : Math.max(0, (v - from) / (top - from)));
  return (
    <>
      <div className="dash-cols" role="list" aria-label={label} style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}>
        {shown.map((c) => (
          <div key={c.key} role="listitem" title={c.title}>
            <Link to={c.to}>
              <span className="dash-col-bars">
                {c.bars.map((b, i) => (
                  <span key={i}>
                    {b.text}
                    <i className={b.tone && `dash-${b.tone}`} style={{ height: `calc((100% - ${b.text === undefined ? 4 : 24}px) * ${share(b.value)})`, minHeight: b.value !== null && b.value > from ? 1 : 0 }} />
                  </span>
                ))}
              </span>
              <span className="dash-col-name">{c.label}</span>
            </Link>
          </div>
        ))}
      </div>
      {legend || keep ? (
        <div className="dash-legend">
          {legend?.map((l) => (
            <span key={l.label}>
              <i className={l.tone && `dash-${l.tone}`} />
              {l.label}
            </span>
          ))}
          {keep ? <span>{`Highest ${MAX_COLUMNS} of ${columns.length}`}</span> : null}
        </div>
      ) : null}
    </>
  );
}

export interface DashSeries {
  name: string;
  values: Array<{ ts: string; value: number }>;
}

/** Lines over time, as tall as the box. The names are below the chart when there is more than one. */
export function TrendChart({ series, unit, label, zero, empty }: { series: DashSeries[]; unit: string; label: string; zero?: boolean; empty: string }) {
  const option = useMemo(() => {
    const many = series.length > 1;
    return {
      grid: { left: 46, right: 18, top: 12, bottom: many ? 48 : 26 },
      legend: { show: many, type: "scroll", bottom: 0, left: "center", itemWidth: 14, itemHeight: 8, textStyle: { color: "#333333", fontSize: 13 } },
      tooltip: { trigger: "axis", valueFormatter: (v: number | null) => (v === null ? "—" : `${formatNumber(v)} ${unit}`) },
      xAxis: { type: "time", splitNumber: 5, ...AXIS, splitLine: { show: false }, axisLabel: { ...AXIS.axisLabel, hideOverlap: true } },
      yAxis: { type: "value", scale: !zero, splitNumber: 4, ...AXIS, axisLine: { show: false }, axisTick: { show: false } },
      series: series.map((s) => ({ name: s.name, type: "line", showSymbol: false, lineStyle: { width: 1.8 }, data: s.values.map((v) => [v.ts, v.value]) })),
    };
  }, [series, unit, zero]);
  if (series.every((s) => s.values.length === 0)) return <div className="dash-none">{empty}</div>;
  return (
    <div className="dash-chart">
      <EChart option={option} height="100%" label={label} />
    </div>
  );
}
