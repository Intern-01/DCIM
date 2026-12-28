import type { ItemRow } from "@/modules/assets/api";
import { classLabel } from "@/shared/itemClasses";

import type { DeviceRow } from "./api";

const names = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export interface ChoiceGroup {
  label: string;
  items: Array<{ id: number; label: string }>;
}

/** Assets for a drop-down, by rack: the open rack first, then the other racks, what stands in none, and the racks themselves. */
export function byRack(open: ReadonlyArray<ItemRow>, rackId: number | null = null): ChoiceGroup[] {
  const racks = new Map<number, ItemRow[]>();
  for (const i of open) if (i.cabinetId !== null) racks.set(i.cabinetId, [...(racks.get(i.cabinetId) ?? []), i]);
  const group = (label: string, list: ReadonlyArray<ItemRow>): ChoiceGroup => ({
    label,
    items: list.map((i) => ({ id: i.id, label: `${i.name}  (${classLabel(i.itemClass)})` })).sort((a, b) => names.compare(a.label, b.label)),
  });
  const inRacks = [...racks]
    .map(([id, list]) => ({ id, ...group(list[0]!.cabinetName ?? "Rack", list) }))
    .sort((a, b) => Number(b.id === rackId) - Number(a.id === rackId) || names.compare(a.label, b.label))
    .map(({ label, items: list }) => ({ label, items: list }));
  return [
    ...inRacks,
    group("Not in a rack", open.filter((i) => i.cabinetId === null && i.itemClass !== "cabinet")),
    group("Racks", open.filter((i) => i.itemClass === "cabinet")),
  ].filter((g) => g.items.length > 0);
}

/** What can still be connected; a rack itself can have a door contact. */
export function connectChoices(items: ReadonlyArray<ItemRow>, devices: ReadonlyArray<DeviceRow>, rackId: number | null): ChoiceGroup[] {
  const connected = new Set(devices.map((d) => d.itemId));
  return byRack(items.filter((i) => !connected.has(i.id) && i.itemClass !== "passive" && i.status !== "archived"), rackId);
}
