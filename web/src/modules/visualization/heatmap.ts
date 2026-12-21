import { tempColor } from "@/shared/thresholds";

export interface HeatPoint {
  /** Tile coordinates (column, row). */
  x: number;
  y: number;
  value: number;
}

export type HeatmapKind = "off" | "temperature" | "humidity";

/**
 * Inverse-distance-weighted interpolation (power 2) of sensor values over the grid, one value per tile centre.
 * Returns rows × cols values, or null when there are no sensors.
 */
export function idwGrid(points: ReadonlyArray<HeatPoint>, cols: number, rows: number): number[][] | null {
  if (points.length === 0) return null;
  const out: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const line: number[] = [];
    for (let c = 0; c < cols; c++) {
      const cx = c + 0.5;
      const cy = r + 0.5;
      let sum = 0;
      let weights = 0;
      let exact: number | null = null;
      for (const p of points) {
        const d2 = (p.x - cx) ** 2 + (p.y - cy) ** 2;
        if (d2 < 1e-6) {
          exact = p.value;
          break;
        }
        const w = 1 / d2;
        sum += w * p.value;
        weights += w;
      }
      line.push(exact ?? sum / weights);
    }
    out.push(line);
  }
  return out;
}

const HUMIDITY_STOPS: ReadonlyArray<{ at: number; rgb: [number, number, number] }> = [
  { at: 20, rgb: [201, 143, 62] },
  { at: 40, rgb: [226, 222, 160] },
  { at: 55, rgb: [86, 170, 190] },
  { at: 75, rgb: [35, 84, 160] },
];

/** Colour for relative humidity: dry (ochre) → comfortable (pale) → humid (blue). */
export function humidityColor(pct: number): string {
  const first = HUMIDITY_STOPS[0]!;
  const last = HUMIDITY_STOPS[HUMIDITY_STOPS.length - 1]!;
  const hex = (rgb: readonly number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
  if (pct <= first.at) return hex(first.rgb);
  if (pct >= last.at) return hex(last.rgb);
  for (let i = 1; i < HUMIDITY_STOPS.length; i++) {
    const lo = HUMIDITY_STOPS[i - 1]!;
    const hi = HUMIDITY_STOPS[i]!;
    if (pct <= hi.at) {
      const t = (pct - lo.at) / (hi.at - lo.at);
      return hex(lo.rgb.map((v, k) => v + ((hi.rgb[k] ?? v) - v) * t));
    }
  }
  return hex(last.rgb);
}

export function heatColor(kind: Exclude<HeatmapKind, "off">, value: number): string {
  return kind === "temperature" ? tempColor(value) : humidityColor(value);
}

/**
 * Paints the interpolated grid to a canvas, one pixel per tile; the browser smooths it when it is stretched over the floor
 * (2D: SVG image, 3D: texture). Returns null without a 2D canvas (tests) or without sensors.
 */
export function heatmapCanvas(points: ReadonlyArray<HeatPoint>, cols: number, rows: number, kind: Exclude<HeatmapKind, "off">): HTMLCanvasElement | null {
  const grid = idwGrid(points, cols, rows);
  if (!grid) return null;
  const canvas = document.createElement("canvas");
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  grid.forEach((line, r) =>
    line.forEach((value, c) => {
      ctx.fillStyle = heatColor(kind, value);
      ctx.fillRect(c, r, 1, 1);
    }),
  );
  return canvas;
}
