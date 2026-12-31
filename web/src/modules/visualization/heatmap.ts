import { stopColor, TEMP_STOPS } from "@/shared/thresholds";

import type { Scene, SceneObject } from "./api";

export interface HeatPoint {
  /** Tile coordinates (column, row). */
  x: number;
  y: number;
  value: number;
  /** A sensor on a rack door: the way the door faces (length 1). It reads the air in front of it, not the air behind the rack. */
  faces?: { x: number; y: number };
}

export type HeatmapKind = "off" | "temperature" | "humidity";

/** Where the heat map is drawn in the 3D view: on the floor, or as a slice through the air, lying flat or standing upright. */
export type HeatOn = "floor" | "flat" | "upright";

/** Colour scale of a heat map, low to high. */
export type HeatStops = ReadonlyArray<{ at: number; color: string }>;

/** A walled part of the floor, in tile coordinates. Heat stays inside it. */
export interface HeatZone {
  col: number;
  row: number;
  cols: number;
  rows: number;
}

/** Areas of a scene as heat zones, small ones first: an area inside another one is a zone of its own. */
export function heatZones(scene: Pick<Scene, "areas" | "grid">): HeatZone[] {
  const t = scene.grid.tileSizeM;
  return [...(scene.areas ?? [])]
    .sort((a, b) => a.lengthM * a.widthM - b.lengthM * b.widthM)
    .map((a) => ({ col: a.leftM / t, row: a.topM / t, cols: a.lengthM / t, rows: a.widthM / t }));
}

/** Index of the zone a spot lies in; −1 outside every zone. */
function zoneAt(zones: ReadonlyArray<HeatZone>, x: number, y: number): number {
  return zones.findIndex((z) => x >= z.col && x < z.col + z.cols && y >= z.row && y < z.row + z.rows);
}

/** Looks up the sensors that count at a spot: those in the same zone. */
function sensorsNear(points: ReadonlyArray<HeatPoint>, zones: ReadonlyArray<HeatZone>): (x: number, y: number) => ReadonlyArray<HeatPoint> {
  if (zones.length === 0) return () => points;
  const byZone = new Map<number, HeatPoint[]>();
  for (const p of points) {
    const zone = zoneAt(zones, p.x, p.y);
    byZone.set(zone, [...(byZone.get(zone) ?? []), p]);
  }
  return (x, y) => byZone.get(zoneAt(zones, x, y)) ?? [];
}

/** The heat map's value at one spot; null where no sensor of its zone reads anything. */
export function heatAt(points: ReadonlyArray<HeatPoint>, zones: ReadonlyArray<HeatZone>, x: number, y: number): number | null {
  const near = sensorsNear(points, zones)(x, y);
  return near.length > 0 ? idwAt(near, x, y, 0.7) : null;
}

type HeatObject = Pick<SceneObject, "sensor"> & Partial<Pick<SceneObject, "id" | "rack" | "gridCol" | "gridRow" | "footprintCols" | "footprintRows">>;

/** A reading with the height of its sensor above the floor, in metres. */
export interface AirReading extends HeatPoint {
  heightM: number;
}

/** The readings of one kind in a room, each at its sensor. Pass the racks too: they tell which way the sensors on them face. */
export function heatPoints(objects: ReadonlyArray<HeatObject>, kind: HeatmapKind): HeatPoint[] {
  return airReadings(objects, kind).map((p): HeatPoint => (p.faces ? { x: p.x, y: p.y, value: p.value, faces: p.faces } : { x: p.x, y: p.y, value: p.value }));
}

/** The same readings with the height of each sensor; one with no mounting height counts as 1.5 m up, where the 3D view draws it. */
export function airReadings(objects: ReadonlyArray<HeatObject>, kind: HeatmapKind): AirReading[] {
  const points: AirReading[] = [];
  if (kind === "off") return points;
  const middles = new Map<number, { x: number; y: number }>();
  for (const o of objects) {
    if (!o.rack || o.id === undefined || o.gridCol == null || o.gridRow == null) continue;
    middles.set(o.id, { x: o.gridCol + (o.footprintCols ?? 0) / 2, y: o.gridRow + (o.footprintRows ?? 0) / 2 });
  }
  for (const o of objects) {
    if (!o.sensor) continue;
    const value = kind === "temperature" ? o.sensor.temperatureC : o.sensor.humidityPct;
    if (value === null || value === undefined) continue;
    const { x, y } = o.sensor;
    const middle = o.sensor.cabinetId == null ? undefined : middles.get(o.sensor.cabinetId);
    const out = middle ? Math.hypot(x - middle.x, y - middle.y) : 0;
    const heightM = o.sensor.heightM > 0 ? o.sensor.heightM : 1.5;
    points.push(middle && out > 0.01 ? { x, y, value, faces: { x: (x - middle.x) / out, y: (y - middle.y) / out }, heightM } : { x, y, value, heightM });
  }
  return points;
}

/** A step up counts this many times the same step along the floor: air lies in layers, and changes far less along an aisle. */
const UP_WEIGHT = 3;

/**
 * The value in the air at a spot (tile coordinates) and a height (metres): the sensors weighted by distance like `idwAt`, with
 * the difference in height counted too. An estimate between sensors, not a flow calculation. `points` is not empty.
 */
export function airAt(points: ReadonlyArray<AirReading>, x: number, y: number, heightM: number, tileM: number, soften = 0.7): number {
  let sum = 0;
  let weights = 0;
  for (const p of points) {
    const up = ((p.heightM - heightM) * UP_WEIGHT) / tileM;
    const d2 = (p.x - x) ** 2 + (p.y - y) ** 2 + up * up + soften * soften;
    let w = 1 / (d2 * d2);
    if (p.faces) {
      const away = Math.hypot(x - p.x, y - p.y);
      const ahead = away < 1e-3 ? 1 : (1 + ((x - p.x) * p.faces.x + (y - p.y) * p.faces.y) / away) / 2;
      w *= 0.02 + 0.98 * ahead * ahead;
    }
    sum += w * p.value;
    weights += w;
  }
  return sum / weights;
}

/** A cut through the air of a room: lying flat at a height, or standing upright across the room at a distance from its left edge. */
export type SliceCut = { on: "flat"; heightM: number } | { on: "upright"; acrossM: number };

/** How high an upright slice stands. */
export const SLICE_TOP_M = 2.6;

/**
 * The values on a slice, as numbers row by row (null where the zone has no sensor). A flat slice has a row per line of tiles,
 * top of the plan first; an upright one runs along the room's rows and has its highest line first. `scale` cells per tile.
 */
export function sliceValues(points: ReadonlyArray<AirReading>, grid: { cols: number; rows: number; tileSizeM: number }, cut: SliceCut, zones: ReadonlyArray<HeatZone> = [], scale = 2): { width: number; height: number; values: Array<number | null> } | null {
  if (points.length === 0) return null;
  const near = sensorsNear(points, zones) as (x: number, y: number) => ReadonlyArray<AirReading>;
  const tile = grid.tileSizeM;
  const values: Array<number | null> = [];
  const at = (x: number, y: number, heightM: number) => {
    const sensors = near(x, y);
    values.push(sensors.length === 0 ? null : airAt(sensors, x, y, heightM, tile));
  };
  if (cut.on === "flat") {
    const [width, height] = [grid.cols * scale, grid.rows * scale];
    for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) at((c + 0.5) / scale, (r + 0.5) / scale, cut.heightM);
    return { width, height, values };
  }
  const [width, height] = [grid.rows * scale, Math.max(2, Math.round((SLICE_TOP_M / tile) * scale))];
  for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) at(cut.acrossM / tile, (c + 0.5) / scale, (1 - (r + 0.5) / height) * SLICE_TOP_M);
  return { width, height, values };
}

/** A slice painted in the colours of the heat map's scale; clear where nothing is known. Null without a 2D canvas (tests) or without sensors. */
export function sliceCanvas(points: ReadonlyArray<AirReading>, grid: { cols: number; rows: number; tileSizeM: number }, cut: SliceCut, stops: HeatStops, zones: ReadonlyArray<HeatZone> = []): HTMLCanvasElement | null {
  const slice = sliceValues(points, grid, cut, zones, cut.on === "flat" ? Math.min(2, heatScale(grid.cols, grid.rows)) : heatScale(grid.cols, grid.rows));
  if (!slice) return null;
  const canvas = document.createElement("canvas");
  canvas.width = slice.width;
  canvas.height = slice.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const image = ctx.createImageData(slice.width, slice.height);
  slice.values.forEach((v, i) => {
    if (v === null) return;
    const hex = stopColor(stops, v);
    image.data.set([parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255], i * 4);
  });
  ctx.putImageData(image, 0, 0);
  // The sheet is drawn finer than the values, so the lines of equal value on it are thin and smooth.
  const fine = document.createElement("canvas");
  fine.width = slice.width * SLICE_FINE;
  fine.height = slice.height * SLICE_FINE;
  const pen = fine.getContext("2d");
  if (!pen) return canvas;
  pen.imageSmoothingEnabled = true;
  pen.drawImage(canvas, 0, 0, fine.width, fine.height);
  const low = stops[0]!.at;
  const lines = contourMask(slice.values, slice.width, slice.height, SLICE_FINE, low, (stops[stops.length - 1]!.at - low) / CONTOURS || 1);
  const picture = pen.getImageData(0, 0, fine.width, fine.height);
  lines.forEach((on, i) => {
    if (!on || picture.data[i * 4 + 3] === 0) return;
    for (let k = 0; k < 3; k++) picture.data[i * 4 + k] = Math.round(picture.data[i * 4 + k]! * 0.45 + 255 * 0.55);
  });
  pen.putImageData(picture, 0, 0);
  return fine;
}

/** A slice's picture has this many pixels along each value, and this many lines of equal value across the scale. */
const SLICE_FINE = 4;
const CONTOURS = 10;

/**
 * Lines of equal value over a slice, for a picture `fine` times as fine as its values: 1 where a line runs. A line runs
 * wherever the value, read smoothly between its neighbours, passes `low` plus a whole number of `step`. No line where
 * nothing is known.
 */
export function contourMask(values: ReadonlyArray<number | null>, width: number, height: number, fine: number, low: number, step: number): Uint8Array {
  const [w, h] = [width * fine, height * fine];
  const UNKNOWN = -32768;
  const band = new Int16Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(height - 1, Math.max(0, (y + 0.5) / fine - 0.5));
    const [y0, y1] = [Math.floor(fy), Math.min(height - 1, Math.floor(fy) + 1)];
    for (let x = 0; x < w; x++) {
      const fx = Math.min(width - 1, Math.max(0, (x + 0.5) / fine - 0.5));
      const [x0, x1] = [Math.floor(fx), Math.min(width - 1, Math.floor(fx) + 1)];
      const [a, b, c, d] = [values[y0 * width + x0], values[y0 * width + x1], values[y1 * width + x0], values[y1 * width + x1]];
      if (a == null || b == null || c == null || d == null) {
        band[y * w + x] = UNKNOWN;
        continue;
      }
      const [tx, ty] = [fx - x0, fy - y0];
      band[y * w + x] = Math.floor(((a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty - low) / step);
    }
  }
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const here = band[y * w + x]!;
      if (here === UNKNOWN) continue;
      const right = x + 1 < w ? band[y * w + x + 1]! : here;
      const down = y + 1 < h ? band[(y + 1) * w + x]! : here;
      if ((right !== UNKNOWN && right !== here) || (down !== UNKNOWN && down !== here)) mask[y * w + x] = 1;
    }
  }
  return mask;
}

/**
 * Inverse-distance-weighted value (power 4) of the sensors at one spot, in tile coordinates. The power keeps the nearest sensors
 * in charge: a hot aisle has a sensor every few racks, and hundreds of cooler ones stand further off.
 * `soften` (tiles) rounds the peak at each sensor; 0 gives a sensor its own value exactly.
 * A sensor on a rack door counts in full straight ahead and hardly at all behind the rack, so a cold aisle and the hot aisle
 * on the other side of the racks do not blend.
 */
export function idwAt(points: ReadonlyArray<HeatPoint>, x: number, y: number, soften = 0): number {
  let sum = 0;
  let weights = 0;
  for (const p of points) {
    const d2 = (p.x - x) ** 2 + (p.y - y) ** 2 + soften * soften;
    if (d2 < 1e-6) return p.value;
    let w = 1 / (d2 * d2);
    if (p.faces) {
      const away = Math.hypot(x - p.x, y - p.y);
      const ahead = away < 1e-3 ? 1 : (1 + ((x - p.x) * p.faces.x + (y - p.y) * p.faces.y) / away) / 2;
      w *= 0.02 + 0.98 * ahead * ahead;
    }
    sum += w * p.value;
    weights += w;
  }
  return sum / weights;
}

/** The sensor values spread over the grid, one value per tile centre. Returns rows × cols values, or null when there are no sensors. */
export function idwGrid(points: ReadonlyArray<HeatPoint>, cols: number, rows: number): number[][] | null {
  if (points.length === 0) return null;
  const out: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const line: number[] = [];
    for (let c = 0; c < cols; c++) line.push(idwAt(points, c + 0.5, r + 0.5));
    out.push(line);
  }
  return out;
}

/**
 * How far each cell is from its nearest sensor: 0 at a sensor, 1 at the farthest cell of the room. `scale` cells per tile,
 * row by row; 1 where a zone has no sensor. The 3D heat map spreads outwards from the sensors along this. Null when there are no sensors.
 */
export function reachGrid(points: ReadonlyArray<HeatPoint>, cols: number, rows: number, scale = 1, zones: ReadonlyArray<HeatZone> = []): { width: number; height: number; values: number[] } | null {
  if (points.length === 0) return null;
  const width = cols * scale;
  const height = rows * scale;
  const values: number[] = [];
  const near = sensorsNear(points, zones);
  let far = 0;
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const x = (c + 0.5) / scale;
      const y = (r + 0.5) / scale;
      let nearest = Infinity;
      for (const p of near(x, y)) nearest = Math.min(nearest, (p.x - x) ** 2 + (p.y - y) ** 2);
      const d = Math.sqrt(nearest);
      values.push(d);
      if (Number.isFinite(d)) far = Math.max(far, d);
    }
  }
  return { width, height, values: far > 0 ? values.map((v) => (Number.isFinite(v) ? v / far : 1)) : values };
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

/**
 * Colour scale of a heat map. Temperature runs blue → cyan → green → yellow → red from the room's lowest reading to its highest
 * (each taken to the half degree), so the coolest spot is blue and the warmest red in any room. A room whose readings lie within
 * 4 °C gets a 4 °C scale around them, so small differences are not blown up. Humidity keeps its fixed scale.
 */
export function heatStops(kind: Exclude<HeatmapKind, "off">, points: ReadonlyArray<HeatPoint>): HeatStops {
  if (kind === "humidity") return HUMIDITY_STOPS.map((s) => ({ at: s.at, color: humidityColor(s.at) }));
  if (points.length === 0) return TEMP_STOPS;
  let low = Math.floor(Math.min(...points.map((p) => p.value)) * 2) / 2;
  let high = Math.ceil(Math.max(...points.map((p) => p.value)) * 2) / 2;
  if (high - low < 4) {
    low = Math.floor(low + high - 4) / 2;
    high = low + 4;
  }
  return TEMP_STOPS.map((s, i) => ({ at: low + (i * (high - low)) / 4, color: s.color }));
}

/** Cells per tile the heat map is painted at: fine enough to look smooth, capped for big rooms. */
export function heatScale(cols: number, rows: number): number {
  return Math.max(1, Math.min(4, Math.floor(480 / Math.max(cols, rows, 1))));
}

/**
 * Paints the sensor values spread over the floor to a canvas, a few pixels per tile; the browser smooths it when it is stretched
 * over the floor (2D: SVG image, 3D: texture). A zone without a sensor stays clear. Returns null without a 2D canvas (tests) or without sensors.
 */
export function heatmapCanvas(points: ReadonlyArray<HeatPoint>, cols: number, rows: number, kind: Exclude<HeatmapKind, "off">, zones: ReadonlyArray<HeatZone> = []): HTMLCanvasElement | null {
  if (points.length === 0) return null;
  const scale = heatScale(cols, rows);
  const stops = heatStops(kind, points);
  const near = sensorsNear(points, zones);
  const canvas = document.createElement("canvas");
  canvas.width = cols * scale;
  canvas.height = rows * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  for (let r = 0; r < canvas.height; r++) {
    for (let c = 0; c < canvas.width; c++) {
      const x = (c + 0.5) / scale;
      const y = (r + 0.5) / scale;
      const sensors = near(x, y);
      if (sensors.length === 0) continue;
      ctx.fillStyle = stopColor(stops, idwAt(sensors, x, y, 0.7));
      ctx.fillRect(c, r, 1, 1);
    }
  }
  return canvas;
}

/** The reach grid as a grey canvas (black at a sensor, white at the farthest spot), the same size as the heat map. */
export function reachCanvas(points: ReadonlyArray<HeatPoint>, cols: number, rows: number, zones: ReadonlyArray<HeatZone> = []): HTMLCanvasElement | null {
  const grid = reachGrid(points, cols, rows, heatScale(cols, rows), zones);
  if (!grid) return null;
  const canvas = document.createElement("canvas");
  canvas.width = grid.width;
  canvas.height = grid.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const image = ctx.createImageData(grid.width, grid.height);
  grid.values.forEach((v, i) => {
    const g = Math.round(v * 255);
    image.data.set([g, g, g, 255], i * 4);
  });
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** One reading inside a rack, with how high its sensor is mounted (metres above the floor). */
export interface HeightReading {
  heightM: number;
  value: number;
}

/**
 * The readings of one kind inside each rack, lowest sensor first, by rack id. A rack shows the air it takes in: sensors at its
 * back count only when it has none in front. Sensors without a reading are left out,
 * and a sensor with no mounting height counts as 1.5 m up, where the 3D view draws it.
 */
export function rackProfiles(objects: ReadonlyArray<Pick<SceneObject, "sensor">>, kind: HeatmapKind): Map<number, HeightReading[]> {
  const byRack = new Map<number, HeightReading[]>();
  const isRear = (s: { sensorPosition: string | null }) => Boolean(s.sensorPosition?.startsWith("rear"));
  if (kind === "off") return byRack;
  const withFront = new Set(objects.flatMap(({ sensor: s }) => (s && s.cabinetId !== null && !isRear(s) ? [s.cabinetId] : [])));
  for (const o of objects) {
    const s = o.sensor;
    if (!s || s.cabinetId === null) continue;
    if (isRear(s) && withFront.has(s.cabinetId)) continue;
    const value = kind === "temperature" ? s.temperatureC : s.humidityPct;
    if (value === null || value === undefined) continue;
    const list = byRack.get(s.cabinetId) ?? [];
    list.push({ heightM: s.heightM > 0 ? s.heightM : 1.5, value });
    byRack.set(s.cabinetId, list);
  }
  for (const list of byRack.values()) list.sort((a, b) => a.heightM - b.heightM);
  return byRack;
}

/**
 * The value at a height in a rack: between two sensors, their readings blended by height; below the lowest or above the
 * highest sensor, that sensor's reading. `profile` is lowest first and not empty.
 */
export function profileAt(profile: ReadonlyArray<HeightReading>, heightM: number): number {
  const first = profile[0]!;
  const last = profile[profile.length - 1]!;
  if (heightM <= first.heightM) return first.value;
  if (heightM >= last.heightM) return last.value;
  for (let i = 0; i < profile.length - 1; i++) {
    const a = profile[i]!;
    const b = profile[i + 1]!;
    if (heightM > b.heightM) continue;
    const span = b.heightM - a.heightM;
    return span === 0 ? (a.value + b.value) / 2 : a.value + ((heightM - a.heightM) / span) * (b.value - a.value);
  }
  return last.value;
}
