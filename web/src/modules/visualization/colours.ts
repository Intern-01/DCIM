import { DEFAULT_THRESHOLDS, levelFor, WARM_PLACE_C } from "@/shared/thresholds";
import type { Level, Thresholds } from "@/shared/thresholds";

import { formatNumber } from "@/shared/format";
import type { Scene, SceneObject } from "./api";
import { isOutdoors } from "./areas";

export type ColourMode = "status" | "temperature" | "power" | "space" | "weight";

export const COLOUR_MODES: ReadonlyArray<{ value: ColourMode; label: string; unit: string }> = [
  { value: "status", label: "Status", unit: "" },
  { value: "temperature", label: "Inlet temperature", unit: "°C" },
  { value: "power", label: "Power used", unit: "%" },
  { value: "space", label: "U used", unit: "%" },
  { value: "weight", label: "Weight used", unit: "%" },
];

/** Colour modes that say how full a rack is: these can be drawn as bars. */
export const isUsedMode = (mode: ColourMode): mode is "power" | "space" | "weight" => mode === "power" || mode === "space" || mode === "weight";

export type RackLook = "solid" | "bars";

export type ModeThresholds = Record<Exclude<ColourMode, "status">, Thresholds>;

export const INITIAL_THRESHOLDS: ModeThresholds = {
  temperature: DEFAULT_THRESHOLDS.inletTempC,
  power: DEFAULT_THRESHOLDS.powerPct,
  space: DEFAULT_THRESHOLDS.uUsedPct,
  weight: DEFAULT_THRESHOLDS.weightPct,
};

/** What the floor map shows, one at a time: the racks by a colour, the humidity of the room, or the expected airflow. */
export type MapView = ColourMode | "humidity" | "airflow";

/** The modes over the map. The first is the map as it stands, coloured by status; its legend keeps the title "Status". */
export const MAP_VIEWS: ReadonlyArray<{ value: MapView; label: string }> = [
  { value: "status", label: "Default" },
  { value: "temperature", label: "Temperature" },
  { value: "humidity", label: "Humidity" },
  { value: "power", label: "Power" },
  { value: "space", label: "Space" },
  { value: "weight", label: "Weight" },
  { value: "airflow", label: "Airflow" },
];

/** The number a rack shows in a colour mode (null = no data). Power uses the measured load, or the budget when nothing is metered. */
export function rackValue(o: SceneObject, mode: ColourMode): number | null {
  if (!o.rack) return null;
  if (mode === "temperature") return o.rack.maxInletTempC;
  if (mode === "power") return o.rack.measuredPct ?? o.rack.budgetPct;
  if (mode === "space") return o.rack.usedPct;
  if (mode === "weight") return o.rack.weightPct ?? null;
  return null;
}

/** Alarm and communication state of any object: critical, warning, offline (off) or normal. */
export function statusLevel(o: SceneObject): Level {
  if (o.alarm.state === "critical") return "crit";
  if (o.alarm.state === "warning") return "warn";
  if (o.commStatus === "offline") return "off";
  return "ok";
}

/** Readings that say a unit is not running: a stopped generator, a CRAC that is off. */
const STOPPED: Record<string, number> = { gen_status: 0, crac_status: 0 };

/**
 * Colour of a unit's lamp. It agrees with the unit's Status line: an alarm first, then grey for a unit that is offline
 * or not running (a generator on standby is "Stopped" with no alarm), green only for one that runs.
 */
export function lampLevel(o: SceneObject): Level {
  const level = statusLevel(o);
  if (level !== "ok") return level;
  return (o.values ?? []).some((v) => STOPPED[v.role] === v.value) ? "off" : "ok";
}

/** Active alarm of an object (its own, or for a rack anything inside it): crit / warn, or null. Drawn in every colour mode. */
export function alarmLevel(o: SceneObject): "crit" | "warn" | null {
  return o.alarm.state === "critical" ? "crit" : o.alarm.state === "warning" ? "warn" : null;
}

/** Level of a sensor's own reading. The back of a rack and a fenced yard are warm places with their own limits. */
export function sensorLevel(o: SceneObject, inlet: Thresholds, scene: Pick<Scene, "areas" | "grid">): Level {
  const warm = Boolean(o.sensor?.sensorPosition?.startsWith("rear")) || isOutdoors(o, scene);
  return levelFor(o.sensor?.temperatureC, warm ? WARM_PLACE_C : inlet);
}

/** Level a rack is drawn in for the chosen colour mode. Other equipment only has a level in Status mode. */
export function objectLevel(o: SceneObject, mode: ColourMode, thresholds: ModeThresholds): Level | null {
  if (mode === "status") return statusLevel(o);
  if (!o.rack) return null;
  return levelFor(rackValue(o, mode), thresholds[mode]);
}

/** The four levels in the order of the legend. */
export const LEVELS = ["ok", "warn", "crit", "off"] as const;
export type RackLevel = (typeof LEVELS)[number];

/** Level of every rack in a colour mode, by id: what the legend counts and a click on it picks. */
export function rackLevels(racks: ReadonlyArray<SceneObject>, mode: ColourMode, thresholds: ModeThresholds): Map<number, RackLevel> {
  return new Map(racks.map((o) => [o.id, (objectLevel(o, mode, thresholds) ?? "off") as RackLevel]));
}

const amount = (value: number | null | undefined, unit: string, decimals: number) => (value === null || value === undefined ? "—" : `${value.toFixed(decimals)} ${unit}`);

/** Limit and use of one rack in a colour mode. */
function rackParts(r: NonNullable<SceneObject["rack"]>, mode: "power" | "space" | "weight"): { capacity: number | null; used: number | null; unit: string; decimals: number } {
  if (mode === "space") return { capacity: r.totalU, used: r.usedU, unit: "U", decimals: 0 };
  if (mode === "power") return { capacity: r.powerLimitKw, used: r.measuredKw ?? r.budgetedKw, unit: "kW", decimals: 1 };
  return { capacity: r.maxWeightKg ?? null, used: r.weightKg ?? null, unit: "kg", decimals: 0 };
}

/**
 * How full the room is in a colour mode: its racks added up. Null for the other modes and for a room without racks.
 * Used counts every rack; Free and Used % count only the racks that have a limit, so a rack without one cannot make
 * the room look fuller than it is.
 */
export function roomFacts(objects: ReadonlyArray<SceneObject>, mode: ColourMode): Array<{ label: string; value: string }> | null {
  if (!isUsedMode(mode)) return null;
  const racks = objects.flatMap((o) => (o.rack ? [rackParts(o.rack, mode)] : []));
  const first = racks[0];
  if (!first) return null;
  const { unit, decimals } = first;
  const sum = (values: Array<number | null>) => values.reduce<number>((a, b) => a + (b ?? 0), 0);
  const limited = racks.filter((r) => r.capacity !== null);
  const capacity = sum(limited.map((r) => r.capacity));
  const usedOfLimited = sum(limited.map((r) => r.used));
  const say = (n: number) => `${formatNumber(n, decimals)} ${unit}`;
  return [
    { label: "Capacity", value: limited.length === 0 ? "No limit set" : say(capacity) },
    { label: "Used", value: say(sum(racks.map((r) => r.used))) },
    { label: "Free", value: limited.length === 0 ? "—" : say(capacity - usedOfLimited) },
    { label: "Used %", value: capacity > 0 ? `${formatNumber((usedOfLimited / capacity) * 100, 1)} %` : "—" },
  ];
}

/** How full a rack is in a colour mode, for the box under the mouse: capacity, used, free and used %. Null for the other modes. */
export function rackFacts(o: SceneObject, mode: ColourMode): Array<{ label: string; value: string }> | null {
  const r = o.rack;
  if (!r || !isUsedMode(mode)) return null;
  const pct = rackValue(o, mode);
  const { capacity, used, unit, decimals } = rackParts(r, mode);
  return [
    { label: "Capacity", value: capacity === null ? "No limit set" : amount(capacity, unit, decimals) },
    { label: "Used", value: amount(used, unit, decimals) },
    { label: "Free", value: capacity === null || used === null ? "—" : amount(capacity - used, unit, decimals) },
    { label: "Used %", value: pct === null ? "—" : `${Math.round(pct)} %` },
  ];
}

/** The amount a rack's tag shows in a colour mode: "24.6 °C", "2.4 kW", "17 U", "133 kg". Empty in Status mode and where nothing is known. */
export function rackAmountText(o: SceneObject, mode: ColourMode): string {
  const r = o.rack;
  if (!r) return "";
  if (mode === "temperature") return r.maxInletTempC === null ? "" : `${r.maxInletTempC.toFixed(1)} °C`;
  if (mode === "power") return `${(r.measuredKw ?? r.budgetedKw).toFixed(1)} kW`;
  if (mode === "space") return `${r.usedU} U`;
  if (mode === "weight") return r.weightKg == null ? "" : `${Math.round(r.weightKg)} kg`;
  return "";
}

/** "23.9 °C", "52 %". */
export function rackValueText(o: SceneObject, mode: ColourMode): string {
  const v = rackValue(o, mode);
  if (v === null) return "";
  return mode === "temperature" ? `${v.toFixed(1)}°` : `${Math.round(v)}%`;
}
