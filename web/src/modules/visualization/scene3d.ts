import { formatNumber } from "@/shared/format";

import type { LiveValue, SceneGrid, SceneObject } from "./api";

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

function num(v: LiveValue | undefined, digits: number, unit: string): string | null {
  return v && v.value !== null ? `${formatNumber(v.value, digits)}${unit}` : null;
}

export interface LiveLine {
  label: string;
  value: string;
  /** Compact form for small icons, e.g. "Batt 94 %". */
  short: string;
  /** True when the value is an alarm or fault state. */
  bad?: boolean;
}

/**
 * The few live values shown on an equipment icon (floor map) or tag (3D): UPS mode / load / battery / runtime,
 * generator status / mode / fuel, CRAC supply / return, floor PDU load. Empty when the device reports nothing.
 */
export function liveLines(o: SceneObject): LiveLine[] {
  const v = byRole(o);
  const out: LiveLine[] = [];
  const add = (label: string, value: string | null | undefined, bad?: boolean, prefix?: string) => {
    if (value) out.push({ label, value, bad, short: prefix ? `${prefix} ${value}` : value });
  };
  switch (o.itemClass) {
    case "ups":
      add("Mode", v.get("ups_mode")?.text, v.get("ups_mode")?.value !== 1);
      add("Load", num(v.get("ups_load_pct"), 0, " %"), false, "Load");
      add("Battery", num(v.get("ups_battery_pct"), 0, " %"), false, "Batt");
      add("Battery temp", num(v.get("ups_battery_temp"), 1, " °C"), false, "Batt");
      add("Runtime", num(v.get("ups_runtime_min"), 0, " min"));
      break;
    case "generator":
      add("Status", v.get("gen_status")?.text);
      add("Mode", v.get("gen_mode")?.text, v.get("gen_mode")?.value !== 2);
      add("Fuel", num(v.get("gen_fuel_pct"), 0, " %"), false, "Fuel");
      add("Engine", num(v.get("gen_engine_temp"), 0, " °C"), false, "Eng");
      add("Output", num(v.get("gen_output_kw"), 0, " kW"));
      break;
    case "crac":
      add("Status", v.get("crac_status")?.text, v.get("crac_status")?.value !== 1);
      add("Supply", num(v.get("crac_supply_temp"), 1, " °C"), false, "Sup");
      add("Return", num(v.get("crac_return_temp"), 1, " °C"), false, "Ret");
      break;
    case "floor_pdu":
      add("Load", num(v.get("pdu_kw"), 1, " kW"));
      add("Current", num(v.get("pdu_inlet_a"), 1, " A"));
      add("Voltage", num(v.get("pdu_voltage"), 0, " V"));
      break;
    case "sensor":
      add("Temperature", o.sensor?.temperatureC != null ? `${formatNumber(o.sensor.temperatureC, 1)} °C` : null);
      add("Humidity", o.sensor?.humidityPct != null ? `${formatNumber(o.sensor.humidityPct, 0)} %` : null);
      break;
    case "cabinet":
      if (o.rack) {
        add("Inlet", o.rack.maxInletTempC !== null ? `${formatNumber(o.rack.maxInletTempC, 1)} °C` : null);
        add(
          "Power",
          o.rack.measuredKw !== null
            ? `Actual ${formatNumber(o.rack.measuredKw, 2)}${o.rack.powerLimitKw ? ` of ${formatNumber(o.rack.powerLimitKw, 1)}` : ""} kW`
            : `Budget ${formatNumber(o.rack.budgetedKw, 2)}${o.rack.powerLimitKw ? ` of ${formatNumber(o.rack.powerLimitKw, 1)}` : ""} kW`,
        );
        add("U used", `${o.rack.usedU} of ${o.rack.totalU}`);
      }
      break;
  }
  const alarm = [...v.values()].find((p) => p.role.endsWith("_alarm"));
  if (alarm && alarm.value !== null && alarm.value !== 0) add("Alarm", alarm.text ?? "Active", true);
  return out;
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
