import type { AssetNode } from "@/modules/assets/assetTree";
import { classLabel } from "@/shared/itemClasses";
import type { Level } from "@/shared/thresholds";

import type { DeviceRow } from "./api";

type State = Pick<DeviceRow, "enabled" | "commStatus" | "lastError">;

/** How a device is doing, in the words and the colour used everywhere. */
export function deviceState(d: State): { text: string; level: Level } {
  if (!d.enabled) return { text: "Disabled", level: "off" };
  if (d.commStatus === "offline") return { text: "Offline", level: "crit" };
  if (d.lastError) return { text: "Reading failed", level: "warn" };
  return d.commStatus === "online" ? { text: "Online", level: "ok" } : { text: "Not read yet", level: "off" };
}

const RANK: Record<string, number> = { crit: 3, warn: 2, ok: 1, off: 0 };
const rank = (l: Level) => RANK[l] ?? 0;
const worst = (levels: ReadonlyArray<Level>): Level | null => levels.reduce<Level | null>((w, l) => (w === null || rank(l) > rank(w) ? l : w), null);

/** Offline devices first, then the ones that answer with an error. */
export function problemsOf(devices: ReadonlyArray<DeviceRow>): DeviceRow[] {
  const bad = (d: DeviceRow) => rank(deviceState(d).level);
  return devices.filter((d) => bad(d) > 1).sort((a, b) => bad(b) - bad(a) || a.itemName.localeCompare(b.itemName, "en", { numeric: true }));
}

/** Per class the devices that are polled, and how many of them answer. Most devices first. */
export function countsByClass(devices: ReadonlyArray<DeviceRow>) {
  const counts = new Map<string, { itemClass: string; online: number; total: number }>();
  for (const d of devices) {
    if (!d.enabled) continue;
    const c = counts.get(d.itemClass) ?? { itemClass: d.itemClass, online: 0, total: 0 };
    c.total++;
    if (d.commStatus === "online") c.online++;
    counts.set(d.itemClass, c);
  }
  return [...counts.values()].sort((a, b) => b.total - a.total || classLabel(a.itemClass).localeCompare(classLabel(b.itemClass)));
}

/** The light of every line of the tree: the worst of the devices on it and under it. */
export function levelsOf(tree: ReadonlyArray<AssetNode>, devices: ReadonlyArray<DeviceRow>): Map<string, Level> {
  const own = new Map<number, Level[]>();
  for (const d of devices) own.set(d.itemId, [...(own.get(d.itemId) ?? []), deviceState(d).level]);
  const levels = new Map<string, Level>();
  const walk = (n: AssetNode): Level | null => {
    const id = n.kind === "rack" ? n.cabinetId : (n.item?.id ?? null);
    const level = worst([...(id === null ? [] : (own.get(id) ?? [])), ...n.children.map(walk).filter((l) => l !== null)]);
    if (level) levels.set(n.key, level);
    return level;
  };
  tree.forEach(walk);
  return levels;
}

/** Search in the tree: name of the device or its rack, class, or IP address. */
export function matches(d: DeviceRow, rackName: string | null, search: string): boolean {
  const q = search.toLowerCase();
  return [d.itemName, rackName ?? "", classLabel(d.itemClass), d.host].some((text) => text.toLowerCase().includes(q));
}

/** 10.0.0.2:502, with the number of the device behind that address where the protocol has one. */
export function addressText(d: DeviceRow): string {
  const behind = d.protocol === "modbus" ? ["unit", d.modbusUnitId] : d.protocol === "bacnet" ? ["device", d.bacnetDeviceInstance] : ["", null];
  return `${d.host}:${d.port}${behind[1] === null ? "" : `  ${behind[0]} ${behind[1]}`}`;
}
