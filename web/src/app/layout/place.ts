import type { LocationNode } from "./locations";

/** The boxes that lead to a room, from the top down. */
export const PLACE_LEVELS = ["site", "building", "floor", "room"] as const;

/** Only what may be chosen, and what leads to it. */
export function leadingTo(nodes: ReadonlyArray<LocationNode>, wanted: (node: LocationNode) => boolean): LocationNode[] {
  return nodes.flatMap((n) => {
    const children = leadingTo(n.children, wanted);
    return wanted(n) || children.length > 0 ? [{ ...n, children }] : [];
  });
}

/** Only what leads to a place for assets. */
export const withRoom = (nodes: ReadonlyArray<LocationNode>) => leadingTo(nodes, (n) => n.canContainAssets);

/** From the facility down to this location; empty when it is not in the tree. */
export function chainTo(nodes: ReadonlyArray<LocationNode>, id: number | null): LocationNode[] {
  for (const n of nodes) {
    if (n.id === id) return [n];
    const below = chainTo(n.children, id);
    if (below.length > 0) return [n, ...below];
  }
  return [];
}

/** Goes down for as long as there is only one way to go. */
export function settle(nodes: ReadonlyArray<LocationNode>): LocationNode | null {
  const only = nodes.length === 1 ? nodes[0]! : null;
  return only && (settle(only.children) ?? only);
}

export interface PlaceBox {
  level: (typeof PLACE_LEVELS)[number];
  /** What is chosen here. */
  node: LocationNode | null;
  /** What can be chosen: what is directly in the location chosen above. A level may be skipped, e.g. a room in a building without floors. */
  options: LocationNode[];
  /** The location chosen above, which stays when this box is emptied. */
  above: LocationNode | null;
}

export function placeBoxes(roots: ReadonlyArray<LocationNode>, chain: ReadonlyArray<LocationNode>): PlaceBox[] {
  let above: LocationNode | null = null;
  return PLACE_LEVELS.map((level) => {
    const node = chain.find((n) => n.level === level) ?? null;
    const box: PlaceBox = { level, node, options: (above?.children ?? roots).filter((n) => n.level === level), above };
    above = node ?? above;
    return box;
  });
}
