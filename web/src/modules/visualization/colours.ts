import { levelFor } from "@/shared/thresholds";
import type { Level, Thresholds } from "@/shared/thresholds";

import type { SceneObject } from "./api";

export type ColourMode = "status" | "temperature" | "power" | "space";

export const COLOUR_MODES: ReadonlyArray<{ value: ColourMode; label: string; unit: string }> = [
  { value: "status", label: "Status", unit: "" },
  { value: "temperature", label: "Inlet temperature", unit: "°C" },
  { value: "power", label: "Power used", unit: "%" },
  { value: "space", label: "U used", unit: "%" },
];

export type ModeThresholds = Record<Exclude<ColourMode, "status">, Thresholds>;

/** The number a rack shows in a colour mode (null = no data). Power uses the measured load, or the budget when nothing is metered. */
export function rackValue(o: SceneObject, mode: ColourMode): number | null {
  if (!o.rack) return null;
  if (mode === "temperature") return o.rack.maxInletTempC;
  if (mode === "power") return o.rack.measuredPct ?? o.rack.budgetPct;
  if (mode === "space") return o.rack.usedPct;
  return null;
}

/** Alarm and communication state of any object: critical, warning, offline (off) or normal. */
export function statusLevel(o: SceneObject): Level {
  if (o.alarm.state === "critical") return "crit";
  if (o.alarm.state === "warning") return "warn";
  if (o.commStatus === "offline") return "off";
  return "ok";
}

/** Active alarm of an object (its own, or for a rack anything inside it): crit / warn, or null. Drawn in every colour mode. */
export function alarmLevel(o: SceneObject): "crit" | "warn" | null {
  return o.alarm.state === "critical" ? "crit" : o.alarm.state === "warning" ? "warn" : null;
}

/** Level a rack is drawn in for the chosen colour mode. Other equipment only has a level in Status mode. */
export function objectLevel(o: SceneObject, mode: ColourMode, thresholds: ModeThresholds): Level | null {
  if (mode === "status") return statusLevel(o);
  if (!o.rack) return null;
  return levelFor(rackValue(o, mode), thresholds[mode]);
}

/** "23.9 °C", "52 %". */
export function rackValueText(o: SceneObject, mode: ColourMode): string {
  const v = rackValue(o, mode);
  if (v === null) return "";
  return mode === "temperature" ? `${v.toFixed(1)}°` : `${Math.round(v)}%`;
}
