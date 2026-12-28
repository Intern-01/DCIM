import type { ChainNode, RackFeeds } from "./api";

/** Load as a share of the limit. */
export function loadPct(kw: number | null, node: Pick<ChainNode, "limit">): number | null {
  return kw !== null && node.limit ? (kw / node.limit) * 100 : null;
}

/** The lines of the list: what hangs under a closed one is left out. */
export function visibleChain<T extends Pick<ChainNode, "depth">>(chain: ReadonlyArray<T>, isOpen: (node: T) => boolean): T[] {
  let closedAt = Infinity;
  return chain.filter((n) => {
    if (n.depth > closedAt) return false;
    closedAt = isOpen(n) ? Infinity : n.depth;
    return true;
  });
}

/** A rack that still needs something: a feed, or a device to plug in. */
export const isOpen = (r: Pick<RackFeeds, "feedA" | "feedB" | "notPlugged">) => r.feedA === null || r.feedB === null || r.notPlugged > 0;

/** What is filled in when a rack is connected. */
export interface ConnectStart {
  a?: number | null;
  b?: number | null;
  /** The breaker, when one was clicked. */
  aPort?: number | null;
  bPort?: number | null;
}

/** What can feed a rack: the floor PDUs; a small site may have only a UPS. */
export function feedSources(chain: ReadonlyArray<ChainNode>): ChainNode[] {
  const units = [...new Map(chain.map((n) => [n.itemId, n])).values()];
  const pdus = units.filter((n) => n.itemClass === "floor_pdu");
  return pdus.length > 0 ? pdus : units.filter((n) => n.itemClass === "ups");
}

/** The feed a floor PDU gives to most of its racks; A when it has none yet. */
export function sideOf(outlets: ReadonlyArray<{ feed: string | null }>): "A" | "B" {
  const b = outlets.filter((o) => o.feed === "B").length;
  return b > outlets.filter((o) => o.feed === "A").length ? "B" : "A";
}

/** Connecting a rack from a floor PDU (and one breaker of it), on the feed it gives. */
export const connectFrom = (id: number, outlets: ReadonlyArray<{ feed: string | null }>, portId?: number): ConnectStart =>
  sideOf(outlets) === "A" ? { a: id, aPort: portId } : { b: id, bPort: portId };

/** The floor PDU that most racks on this one have as their other feed. */
export function partnerOf(id: number, side: "A" | "B", units: ReadonlyArray<Pick<ChainNode, "itemId" | "name">>, racks: ReadonlyArray<Pick<RackFeeds, "feedA" | "feedB">>): number | null {
  const name = units.find((u) => u.itemId === id)?.name;
  const count = new Map<string, number>();
  for (const r of racks) {
    const [own, other] = side === "A" ? [r.feedA, r.feedB] : [r.feedB, r.feedA];
    if (own === name && other && other !== name) count.set(other, (count.get(other) ?? 0) + 1);
  }
  const best = [...count].sort((x, y) => y[1] - x[1])[0]?.[0];
  return units.find((u) => u.name === best)?.itemId ?? null;
}
