import type { Level } from "@/shared/thresholds";
import { Led } from "@/shared/ui/Status";

interface KpiProps {
  label: string;
  value: string;
  /** Small text at the right of the value, e.g. what is left. */
  note?: string;
  /** Dot after the value, as in the summary of an asset. */
  led?: Level;
  /** Fill of the bar under the value, 0–100; no bar when undefined or null. */
  pct?: number | null;
  /** Level of the bar: warning and critical colour it. */
  level?: Level;
  /** Spans both columns. */
  wide?: boolean;
}

/** One value in a pop-up: label, figure, and a bar when the figure is a share of a limit. */
export function Kpi({ label, value, note, led, pct, level, wide }: KpiProps) {
  return (
    <div className={wide ? "kpi kpi-wide" : "kpi"}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-row">
        <span className="kpi-value">
          {value}
          {led ? <Led level={led} /> : null}
        </span>
        {note ? <span className="kpi-note">{note}</span> : null}
      </div>
      {pct !== undefined && pct !== null ? (
        <div className={level === "warn" || level === "crit" ? `meter meter-${level}` : "meter"} role="img" aria-label={`${label} ${Math.round(pct)} %`}>
          <i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
        </div>
      ) : null}
    </div>
  );
}
