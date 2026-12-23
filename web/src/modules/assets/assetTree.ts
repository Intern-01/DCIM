import type { LocationNode } from "@/app/layout/locations";

import type { ItemRow } from "./api";

/** One line of the assets tree: a location, a group in it (row of racks, power, cooling…), a rack or a single item. */
export interface AssetNode {
  key: string;
  kind: "location" | "group" | "rack" | "item";
  label: string;
  /** Location: items in it and below. Group: racks or items under it. Rack: items in it. */
  count: number;
  /** Level of a location: site, building, floor or room. */
  level?: string;
  /** The asset on this line; null for headings and for a rack the filter left out. */
  item: ItemRow | null;
  /** The rack to draw for this line. */
  cabinetId: number | null;
  children: AssetNode[];
}

export interface VisibleNode {
  node: AssetNode;
  depth: number;
  open: boolean;
}

const LOOSE_GROUPS: ReadonlyArray<{ key: string; label: string; classes: ReadonlyArray<string> }> = [
  { key: "power", label: "Power", classes: ["ups", "generator", "floor_pdu", "rack_pdu"] },
  { key: "cooling", label: "Cooling", classes: ["crac"] },
  { key: "sensors", label: "Sensors", classes: ["sensor"] },
];

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const byLabel = (a: AssetNode, b: AssetNode) => collator.compare(a.label, b.label);
/** Highest U first, as in the rack's picture; items without a U (vertical PDUs, sensors) after them. */
const byPosition = (a: AssetNode, b: AssetNode) => (b.item?.uPosition ?? 0) - (a.item?.uPosition ?? 0) || byLabel(a, b);

const itemNode = (item: ItemRow): AssetNode => ({ key: `item-${item.id}`, kind: "item", label: item.name, count: 0, item, cabinetId: item.cabinetId, children: [] });

/** What stands in one location: rows of racks, then floor equipment by kind, then devices that are in no rack. */
export function roomGroups(roomId: number, items: ReadonlyArray<ItemRow>): AssetNode[] {
  const racks = new Map<number, { rowName: string | null; node: AssetNode }>();
  const rackFor = (id: number, name: string, rowName: string | null) => {
    let rack = racks.get(id);
    if (!rack) {
      rack = { rowName, node: { key: `rack-${id}`, kind: "rack", label: name, count: 0, item: null, cabinetId: id, children: [] } };
      racks.set(id, rack);
    }
    return rack.node;
  };
  const loose: ItemRow[] = [];
  for (const i of items) {
    if (i.itemClass === "cabinet") rackFor(i.id, i.name, i.rowName).item = i;
    else if (i.cabinetId !== null) rackFor(i.cabinetId, i.cabinetName ?? "Rack", i.rowName).children.push(itemNode(i));
    else loose.push(i);
  }

  const rows = new Map<string | null, AssetNode[]>();
  for (const { rowName, node } of racks.values()) {
    node.children.sort(byPosition);
    node.count = node.children.length;
    rows.set(rowName, [...(rows.get(rowName) ?? []), node]);
  }
  const group = (key: string, label: string, children: AssetNode[]): AssetNode => ({
    key: `room-${roomId}-${key}`, kind: "group", label, count: children.length, item: null, cabinetId: null, children: children.sort(byLabel),
  });
  const named = [...rows].filter((r): r is [string, AssetNode[]] => r[0] !== null).map(([name, list]) => group(`row-${name}`, `Row ${name}`, list)).sort(byLabel);
  const noRow = rows.get(null);

  const taken = new Set(LOOSE_GROUPS.flatMap((g) => g.classes));
  const rest = loose.filter((i) => !taken.has(i.itemClass));
  return [
    ...named,
    ...(noRow ? [group("racks", named.length > 0 ? "Racks without a row" : "Racks", noRow)] : []),
    ...LOOSE_GROUPS.flatMap((g) => {
      const list = loose.filter((i) => g.classes.includes(i.itemClass));
      return list.length > 0 ? [group(g.key, g.label, list.map(itemNode))] : [];
    }),
    ...(rest.length > 0 ? [group("loose", "Not in a rack", rest.map(itemNode))] : []),
  ];
}

/** Items in a location and everything below it. */
export const itemsBelow = (l: LocationNode): number => l.itemCount + l.children.reduce((sum, c) => sum + itemsBelow(c), 0);

/** Facility › building › floor › room › row › rack › device. With `onlyFound` (a search) the locations without any of the items are left out. */
export function assetTree(items: ReadonlyArray<ItemRow>, locations: ReadonlyArray<LocationNode>, onlyFound = false): AssetNode[] {
  const rooms = new Map<number, ItemRow[]>();
  for (const i of items) {
    const list = rooms.get(i.locationId);
    if (list) list.push(i);
    else rooms.set(i.locationId, [i]);
  }
  const branch = (l: LocationNode): { node: AssetNode; found: number } => {
    const here = rooms.get(l.id) ?? [];
    const below = l.children.map(branch).filter((b) => !onlyFound || b.found > 0);
    const found = here.length + below.reduce((sum, b) => sum + b.found, 0);
    return {
      found,
      node: {
        key: `loc-${l.id}`, kind: "location", label: l.name, count: onlyFound ? found : itemsBelow(l), level: l.level, item: null, cabinetId: null,
        children: [...below.map((b) => b.node), ...roomGroups(l.id, here)],
      },
    };
  };
  return locations.map(branch).filter((b) => !onlyFound || b.found > 0).map((b) => b.node);
}

/** What is open before the user opens or closes anything: "rooms" stops at the rooms and opens one level at a time, "rows" shows the racks too, "all" also what is in them. */
export type OpenTo = "rooms" | "rows" | "all";

function startsOpen(node: AssetNode, openTo: OpenTo): boolean {
  if (node.kind === "rack") return openTo === "all";
  if (node.kind === "location") return openTo !== "rooms" || node.children.some((c) => c.kind === "location");
  return openTo !== "rooms";
}

/** Opens or closes a line. Closing it also forgets what was open under it, so it opens again to one level. */
export function toggled(chosen: Readonly<Record<string, boolean>>, node: AssetNode, open: boolean): Record<string, boolean> {
  const next = { ...chosen, [node.key]: open };
  const forget = (n: AssetNode) => {
    for (const c of n.children) {
      delete next[c.key];
      forget(c);
    }
  };
  if (!open) forget(node);
  return next;
}

/** The lines on screen, top to bottom. */
export function visibleNodes(nodes: ReadonlyArray<AssetNode>, chosen: Readonly<Record<string, boolean>>, openTo: OpenTo, depth = 0): VisibleNode[] {
  return nodes.flatMap((node) => {
    const open = node.children.length > 0 && (chosen[node.key] ?? startsOpen(node, openTo));
    return [{ node, depth, open }, ...(open ? visibleNodes(node.children, chosen, openTo, depth + 1) : [])];
  });
}

/** Keys of the lines above the line with this key, so they can be opened to show it. */
export function keysAbove(nodes: ReadonlyArray<AssetNode>, key: string): string[] | null {
  for (const n of nodes) {
    if (n.key === key) return [];
    const below = keysAbove(n.children, key);
    if (below) return [n.key, ...below];
  }
  return null;
}
