import type { SceneObject } from "./api";

/** The same for a UPS, with what it loses on the way: its output is a little more than what the PDUs below it deliver. */
export function withLosses(kw: number | null, outputKw: number | null, belowKw: number | null): number | null {
  return kw === null || !outputKw || !belowKw ? kw : kw * Math.max(1, outputKw / belowKw);
}

/**
 * What a PDU carries when the other feed of its racks is off: everything those racks draw now.
 * Null when it feeds no rack, or as soon as one of them has no measured load, so the figure is never too low.
 */
export function oneFeedKw(rackIds: ReadonlyArray<number>, objects: ReadonlyArray<Pick<SceneObject, "id" | "rack">>): number | null {
  if (rackIds.length === 0) return null;
  const load = new Map(objects.map((o) => [o.id, o.rack?.measuredKw ?? null]));
  let sum = 0;
  for (const id of rackIds) {
    const kw = load.get(id) ?? null;
    if (kw === null) return null;
    sum += kw;
  }
  return sum;
}
