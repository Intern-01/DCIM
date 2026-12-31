import { formatNumber } from "@/shared/format";
import type { Level } from "@/shared/thresholds";

import type { LiveValue, SceneGrid, SceneObject } from "./api";
import { statusLevel } from "./colours";

/** World units are metres. The floor lies in the X/Z plane with its centre at the origin: +X = higher columns, +Z = higher rows, +Y = up. */
export interface Box3 {
  /** Centre of the footprint on the floor. */
  x: number;
  z: number;
  /** Size before rotation: width (across the front), depth, height. */
  width: number;
  depth: number;
  height: number;
  /** Rotation about the vertical axis in radians. 0 = front faces +Z (higher rows), like the floor map. */
  rotationY: number;
}

/** Side of the rack a vertical PDU hangs on, seen from the front: -1 left, 1 right. PDUs without a side take turns. */
export function stripSide(item: { zeroUSide: string | null }, index: number): -1 | 1 {
  return item.zeroUSide === "right" || (item.zeroUSide === null && index % 2 === 1) ? 1 : -1;
}

/** Classes that stand on the floor and have a drawing and a pop-up of their own. */
export const FLOOR_UNITS: ReadonlyArray<string> = ["ups", "crac", "floor_pdu", "generator"];

/** Whether a click on the object opens a pop-up with everything about it. */
export const hasPopup = (o: SceneObject): boolean => Boolean(o.rack) || FLOOR_UNITS.includes(o.itemClass);

/** Value of a state reading when all is well. */
const GOOD_STATE: Record<string, number> = { ups_mode: 1, gen_mode: 2, crac_status: 1, ups_alarm: 0, gen_alarm: 0, crac_alarm: 0 };

/** Lamp of a state reading (mode, alarm); null for measurements and for a value that is not known. */
export function stateLevel(v: LiveValue): "ok" | "crit" | null {
  const good = GOOD_STATE[v.role];
  return good === undefined || v.value === null ? null : v.value === good ? "ok" : "crit";
}

/** Height of equipment whose model gives none. */
export const DEFAULT_HEIGHT_M: Record<string, number> = { cabinet: 2, ups: 1.95, floor_pdu: 1.97, crac: 1.95, generator: 2.2 };

export function floorSize(grid: Pick<SceneGrid, "cols" | "rows" | "tileSizeM">): { width: number; depth: number } {
  return { width: grid.cols * grid.tileSizeM, depth: grid.rows * grid.tileSizeM };
}

/** Where a placed object stands and how big its box is. Null for objects without a tile (rack-mounted sensors, unplaced assets). */
export function objectBox(o: SceneObject, grid: Pick<SceneGrid, "cols" | "rows" | "tileSizeM">): Box3 | null {
  if (o.gridCol === null || o.gridRow === null || o.footprintCols <= 0 || o.footprintRows <= 0) return null;
  const tile = grid.tileSizeM;
  const floor = floorSize(grid);
  const turned = o.rotationDeg === 90 || o.rotationDeg === 270;
  // Footprint in tiles is already rotated; the model size is not. Without a model size the box fills its tiles.
  const acrossTiles = (turned ? o.footprintRows : o.footprintCols) * tile;
  const deepTiles = (turned ? o.footprintCols : o.footprintRows) * tile;
  return {
    x: (o.gridCol + o.footprintCols / 2) * tile - floor.width / 2,
    z: (o.gridRow + o.footprintRows / 2) * tile - floor.depth / 2,
    width: o.widthMm > 0 ? o.widthMm / 1000 : acrossTiles - 0.04,
    depth: o.depthMm > 0 ? o.depthMm / 1000 : deepTiles - 0.04,
    height: o.heightMm > 0 ? o.heightMm / 1000 : (DEFAULT_HEIGHT_M[o.itemClass] ?? 1.8),
    // The floor map turns clockwise seen from above (front: bottom → left → top → right).
    rotationY: (-o.rotationDeg * Math.PI) / 180,
  };
}

/** Position of a sensor pin: tile coordinates → metres, at its mounting height. */
export function sensorPoint(o: SceneObject, grid: Pick<SceneGrid, "cols" | "rows" | "tileSizeM">): { x: number; y: number; z: number } | null {
  if (!o.sensor) return null;
  const floor = floorSize(grid);
  return { x: o.sensor.x * grid.tileSizeM - floor.width / 2, y: o.sensor.heightM > 0 ? o.sensor.heightM : 1.5, z: o.sensor.y * grid.tileSizeM - floor.depth / 2 };
}

export type ViewPreset = "top" | "iso" | "front" | "back" | "left" | "right";

export const VIEW_PRESETS: ReadonlyArray<{ value: ViewPreset; label: string }> = [
  { value: "top", label: "Top" },
  { value: "iso", label: "Iso" },
  { value: "front", label: "Front" },
  { value: "back", label: "Back" },
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
];

/** Lowest camera: just above eye level, never below the floor. */
export const MAX_POLAR_DEG = 88;

/** Camera direction of a preset. Azimuth 0 looks from the front (higher rows) towards row 1; polar 0 is straight down. */
export function presetAngles(preset: ViewPreset): { azimuthDeg: number; polarDeg: number } {
  switch (preset) {
    case "top":
      return { azimuthDeg: 0, polarDeg: 0 };
    case "iso":
      return { azimuthDeg: 35, polarDeg: 52 };
    case "front":
      return { azimuthDeg: 0, polarDeg: MAX_POLAR_DEG };
    case "back":
      return { azimuthDeg: 180, polarDeg: MAX_POLAR_DEG };
    case "left":
      return { azimuthDeg: -90, polarDeg: MAX_POLAR_DEG };
    case "right":
      return { azimuthDeg: 90, polarDeg: MAX_POLAR_DEG };
  }
}

/** Distance at which a sphere of this radius fills the view (vertical field of view in degrees). */
export function fitDistance(radius: number, fovDeg: number, aspect: number): number {
  const half = (fovDeg * Math.PI) / 360;
  const halfHorizontal = Math.atan(Math.tan(half) * Math.max(aspect, 0.1));
  return radius / Math.sin(Math.min(half, halfHorizontal));
}

/** Smallest signed turn from one angle to another, in radians (−π…π). */
export function shortestTurn(from: number, to: number): number {
  const turn = (to - from) % (2 * Math.PI);
  if (turn > Math.PI) return turn - 2 * Math.PI;
  if (turn < -Math.PI) return turn + 2 * Math.PI;
  return turn;
}

function byRole(o: SceneObject): Map<string, LiveValue> {
  return new Map((o.values ?? []).map((v) => [v.role, v]));
}

export interface LiveLine {
  label: string;
  value: string;
  /** Compact form for small icons, e.g. "Batt 94 %". */
  short: string;
  /** True when the value is an alarm or fault state. */
  bad?: boolean;
}

interface Shown {
  role: string;
  digits: number;
  /** Word before the value on a small icon, where the value alone would not say what it is. */
  short?: string;
  /** The value that is not the normal one. */
  bad?: (value: number | null) => boolean;
}

/**
 * What a unit shows of its own readings, in this order: what it is doing first, then the figures.
 * A line is called what the reading itself is called, so it reads the same here, in the pop-up and on Monitoring.
 */
const SHOWN: Record<string, ReadonlyArray<Shown>> = {
  ups: [
    { role: "ups_mode", digits: 0, bad: (v) => v !== 1 },
    { role: "ups_load_pct", digits: 0, short: "Load" },
    { role: "ups_output_kw", digits: 1 },
    { role: "ups_battery_pct", digits: 0, short: "Batt" },
    { role: "ups_runtime_min", digits: 0 },
  ],
  generator: [
    { role: "gen_status", digits: 0 },
    { role: "gen_mode", digits: 0, bad: (v) => v !== 2 },
    { role: "gen_fuel_pct", digits: 0, short: "Fuel" },
    { role: "gen_engine_temp", digits: 0, short: "Eng" },
    { role: "gen_output_kw", digits: 0 },
  ],
  crac: [
    { role: "crac_status", digits: 0, bad: (v) => v !== 1 },
    { role: "crac_supply_temp", digits: 1, short: "Sup" },
    { role: "crac_return_temp", digits: 1, short: "Ret" },
    { role: "crac_cooling_pct", digits: 0, short: "Cool" },
    { role: "crac_fan_pct", digits: 0, short: "Fan" },
  ],
  floor_pdu: [
    { role: "pdu_kw", digits: 1 },
    { role: "pdu_inlet_a", digits: 1 },
    { role: "pdu_voltage", digits: 0 },
  ],
};

/** Classes whose first reading says what the unit is doing: Online, Running, Stopped. */
const HAS_STATE = ["ups", "generator", "crac"];

function lineOf(v: LiveValue | undefined, s: Shown): LiveLine | null {
  if (!v) return null;
  const value = v.text ?? (v.value === null ? null : `${formatNumber(v.value, s.digits)}${v.unit ? ` ${v.unit}` : ""}`);
  if (!value) return null;
  return { label: v.name, value, bad: s.bad?.(v.value), short: s.short ? `${s.short} ${value}` : value };
}

const STATUS_WORD: Record<Level, string> = { ok: "Normal", info: "Normal", warn: "Warning", crit: "Critical", off: "Offline" };

/** The Status line every asset has: the word its colour stands for in the legend. */
export function statusLine(o: SceneObject): LiveLine {
  const level = statusLevel(o);
  return { label: "Status", value: STATUS_WORD[level], short: STATUS_WORD[level], bad: level === "crit" };
}

/** What a unit is doing, for a list: Online, Running, Stopped; its Status where it reports nothing of the kind. */
export function stateLine(o: SceneObject): LiveLine {
  const first = HAS_STATE.includes(o.itemClass) ? SHOWN[o.itemClass]?.[0] : undefined;
  return (first && lineOf(byRole(o).get(first.role), first)) || statusLine(o);
}

/**
 * The few live values of an asset, for its icon on the floor map and the box under the mouse: a rack's inlet
 * temperature, power, space and weight, a sensor's reading, and the readings of a unit listed in SHOWN.
 * Empty when nothing is known.
 */
export function liveLines(o: SceneObject): LiveLine[] {
  const v = byRole(o);
  const out: LiveLine[] = [];
  const add = (label: string, value: string | null | undefined) => {
    if (value) out.push({ label, value, short: value });
  };
  for (const s of SHOWN[o.itemClass] ?? []) {
    const line = lineOf(v.get(s.role), s);
    if (line) out.push(line);
  }
  if (o.itemClass === "sensor") {
    add("Temperature", o.sensor?.temperatureC != null ? `${formatNumber(o.sensor.temperatureC, 1)} °C` : null);
    add("Humidity", o.sensor?.humidityPct != null ? `${formatNumber(o.sensor.humidityPct, 0)} %` : null);
  }
  if (o.rack) {
    const of = (limit: number | null | undefined, digits: number) => (limit ? ` of ${formatNumber(limit, digits)}` : "");
    add("Inlet temperature", o.rack.maxInletTempC !== null ? `${formatNumber(o.rack.maxInletTempC, 1)} °C` : null);
    add("Power", `${o.rack.measuredKw !== null ? `Actual ${formatNumber(o.rack.measuredKw, 2)}` : `Budget ${formatNumber(o.rack.budgetedKw, 2)}`}${of(o.rack.powerLimitKw, 1)} kW`);
    add("Space", `${o.rack.usedU} of ${o.rack.totalU} U`);
    add("Weight", o.rack.weightKg != null ? `${formatNumber(o.rack.weightKg, 0)}${of(o.rack.maxWeightKg, 0)} kg` : null);
  }
  const alarm = [...v.values()].find((p) => p.role.endsWith("_alarm"));
  if (alarm && alarm.value !== null && alarm.value !== 0) out.push({ label: alarm.name, value: alarm.text ?? "Active", bad: true, short: alarm.text ?? "Active" });
  return out;
}

/** The box under the mouse: Status first on every asset, then its live values. */
export function hoverLines(o: SceneObject): LiveLine[] {
  return [statusLine(o), ...liveLines(o)];
}

/** Rack rows that exist in the room, for the Row filter. */
export function rackRows(objects: ReadonlyArray<SceneObject>): string[] {
  return [...new Set(objects.map((o) => o.rack?.rowName).filter((r): r is string => Boolean(r)))].sort();
}

/** One rack unit in metres. */
export const U_HEIGHT_M = 0.04445;

/** Nearest the camera's depth range starts, for a view from inside the room. */
const NEAR_MIN_M = 0.2;
/** Room for what stands round the floor and above it: edge labels, signs, the exhaust of a generator. */
const AROUND_M = 3;
const ABOVE_M = 5;

/** Where the camera's depth range starts and ends so that it just holds the room, with some to spare. */
export function depthRange(from: { x: number; y: number; z: number }, width: number, depth: number): { near: number; far: number } {
  const [halfX, halfZ] = [width / 2 + AROUND_M, depth / 2 + AROUND_M];
  const nearest = Math.hypot(Math.max(0, Math.abs(from.x) - halfX), Math.max(0, from.y - ABOVE_M, -1 - from.y), Math.max(0, Math.abs(from.z) - halfZ));
  const farthest = Math.hypot(Math.abs(from.x) + halfX, Math.max(Math.abs(from.y - ABOVE_M), Math.abs(from.y + 1)), Math.abs(from.z) + halfZ);
  // the range is measured straight ahead and the distance along the line of sight: at the edge of the picture that is less
  return { near: Math.max(NEAR_MIN_M, nearest * 0.6), far: farthest * 1.05 };
}
