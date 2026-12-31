/** Status levels used by badges, LEDs, legends and (from phase 7) the floor map. */
export type Level = "ok" | "warn" | "crit" | "info" | "off";

/** Solid fills for the floor map, legends and chart marks (same values as the .label-* classes in index.css). */
export const LEVEL_COLOR: Record<Level, string> = {
  ok: "#00804a",
  warn: "#f39c12",
  crit: "#d33724",
  info: "#0e7fa8",
  off: "#6b757e",
};

/** Text colour that reads on each fill (≥ 4.5:1). */
export const LEVEL_TEXT: Record<Level, string> = {
  ok: "#ffffff",
  warn: "#2b1f05",
  crit: "#ffffff",
  info: "#ffffff",
  off: "#ffffff",
};

export const LEVEL_LABEL: Record<Level, string> = { ok: "Normal", warn: "Warning", crit: "Critical", info: "Info", off: "No data" };

export interface Thresholds {
  warn: number;
  crit: number;
}

/** Defaults; the API's settings (threshold_* keys) override them once the settings screen exists. */
export const DEFAULT_THRESHOLDS = {
  inletTempC: { warn: 25, crit: 27 },
  powerPct: { warn: 80, crit: 95 },
  uUsedPct: { warn: 70, crit: 90 },
  weightPct: { warn: 80, crit: 95 },
} satisfies Record<string, Thresholds>;

/** Air leaving the back of a rack and open air are meant to be warm: their own limits, the same as the default alarm rules (DefaultRules.cs). */
export const WARM_PLACE_C: Thresholds = { warn: 40, crit: 45 };

/** ok below warn, warn from warn, crit from crit; null value = off. */
export function levelFor(value: number | null | undefined, t: Thresholds): Level {
  if (value === null || value === undefined || Number.isNaN(value)) return "off";
  if (value >= t.crit) return "crit";
  if (value >= t.warn) return "warn";
  return "ok";
}

/** Temperature scale stops, cold → hot (°C). */
export const TEMP_STOPS: ReadonlyArray<{ at: number; color: string }> = [
  { at: 18, color: "#1f5fe0" },
  { at: 21, color: "#18b4d8" },
  { at: 24, color: "#2ec04f" },
  { at: 27, color: "#f4d51c" },
  { at: 30, color: "#e3281e" },
];

function mix(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const c = pa.map((v, i) => Math.round(v + ((pb[i] ?? v) - v) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Colour for a value on a scale of colour stops (low to high): the end colours beyond the ends, a blend in between. */
export function stopColor(stops: ReadonlyArray<{ at: number; color: string }>, value: number): string {
  const first = stops[0]!;
  const last = stops[stops.length - 1]!;
  if (value <= first.at) return first.color;
  if (value >= last.at) return last.color;
  for (let i = 1; i < stops.length; i++) {
    const lo = stops[i - 1]!;
    const hi = stops[i]!;
    if (value <= hi.at) return mix(lo.color, hi.color, (value - lo.at) / (hi.at - lo.at));
  }
  return last.color;
}

/** Colour for a temperature on the fixed blue → cyan → green → yellow → red scale. */
export function tempColor(celsius: number): string {
  return stopColor(TEMP_STOPS, celsius);
}
