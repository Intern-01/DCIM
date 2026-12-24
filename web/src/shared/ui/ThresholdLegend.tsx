import type { Level, Thresholds } from "@/shared/thresholds";
import { LEVEL_COLOR, TEMP_STOPS } from "@/shared/thresholds";

export interface LegendItem {
  color: string;
  label: string;
  /** Value range shown at the right, e.g. "≥ 27 °C". */
  range?: string;
}

/** Swatch legend: colour, name, range; `columns` = two side by side, for names without a range. */
export function Legend({ items, label, columns }: { items: ReadonlyArray<LegendItem>; label: string; columns?: boolean }) {
  return (
    <div className={columns ? "legend legend-columns" : "legend"} role="list" aria-label={label}>
      {items.map((item) => (
        <div key={item.label} role="listitem" className="contents">
          <i style={{ background: item.color }} />
          <span>{item.label}</span>
          {columns ? null : <span className="range">{item.range ?? ""}</span>}
        </div>
      ))}
    </div>
  );
}

/** Legend for a warn / critical threshold pair (inlet temperature, power %, U used %). */
export function ThresholdLegend({ thresholds, unit, label, noDataLabel = "No data" }: {
  thresholds: Thresholds;
  unit: string;
  label: string;
  noDataLabel?: string;
}) {
  const u = unit === "%" ? " %" : ` ${unit}`;
  const rows: Array<{ level: Level; label: string; range: string }> = [
    { level: "ok", label: "Normal", range: `< ${thresholds.warn}${u}` },
    { level: "warn", label: "Warning", range: `≥ ${thresholds.warn}${u}` },
    { level: "crit", label: "Critical", range: `≥ ${thresholds.crit}${u}` },
    { level: "off", label: noDataLabel, range: "" },
  ];
  return <Legend label={label} items={rows.map((r) => ({ color: LEVEL_COLOR[r.level], label: r.label, range: r.range }))} />;
}

/** Continuous blue → green → yellow → red bar with the stop values under it. */
export function TemperatureScale({ label = "Temperature scale" }: { label?: string }) {
  const gradient = `linear-gradient(to right, ${TEMP_STOPS.map((s) => s.color).join(", ")})`;
  return (
    <div role="img" aria-label={`${label}: ${TEMP_STOPS[0]!.at} to ${TEMP_STOPS[TEMP_STOPS.length - 1]!.at} °C`}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>Temperature (°C)</div>
      <div style={{ height: 12, background: gradient, border: "1px solid rgb(0 0 0 / 0.18)" }} />
      <div className="flex justify-between text-muted" style={{ fontSize: 13, fontVariantNumeric: "tabular-nums" }}>
        {TEMP_STOPS.map((s) => (
          <span key={s.at}>{s.at}</span>
        ))}
      </div>
    </div>
  );
}
