import type { HeatmapKind, HeatStops } from "../heatmap";

interface HeatKeyProps {
  kind: Exclude<HeatmapKind, "off">;
  stops: HeatStops;
  /** Drawn over the 3D view (bottom left) instead of in the panel. */
  overlay?: boolean;
}

/** Key of the heat map: its scale as a colour bar with the stop values under it. */
export function HeatKey({ kind, stops, overlay = false }: HeatKeyProps) {
  const low = stops[0]!.at;
  const span = stops[stops.length - 1]!.at - low || 1;
  const at = (value: number) => `${(((value - low) / span) * 100).toFixed(1)}%`;
  const title = kind === "temperature" ? "Temperature (°C)" : "Humidity (%)";
  return (
    <div className={overlay ? "heat-key heat-key-overlay" : "heat-key"} role="img" aria-label={`${title}: ${low} to ${low + span}`}>
      <b>{title}</b>
      <i style={{ background: `linear-gradient(to right, ${stops.map((s) => `${s.color} ${at(s.at)}`).join(", ")})` }} />
      <span>
        {stops.map((s) => (
          <em key={s.at} style={{ left: at(s.at) }}>
            {Number(s.at.toFixed(1))}
          </em>
        ))}
      </span>
    </div>
  );
}
