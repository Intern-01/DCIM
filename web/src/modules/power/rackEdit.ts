import type { ChainNode, PortUse, RackDevice, RackPower, RackSupply, SaveRackBody } from "./api";

/** Where a rack PDU goes. `breakerId` null = the first free one. */
export interface FeedDraft {
  sourceId: number | null;
  breakerId: number | null;
}

/** What the form of a rack holds until it is saved. */
export interface RackDraft {
  feeds: Record<number, FeedDraft>;
  /** By supply: the id of an outlet, "" = not connected, "keep" = plugged into something outside the rack PDUs. */
  plugs: Record<string, string>;
}

export const supplyKey = (d: Pick<RackDevice, "id">, s: Pick<RackSupply, "inletId" | "linkId">) => `${d.id}:${s.inletId ?? `l${s.linkId}`}`;

const inRack = (rack: RackPower, s: RackSupply) => s.outletId !== null && rack.feeds.some((f) => f.pduId === s.sourceId);

export function draftOf(rack: RackPower): RackDraft {
  return {
    feeds: Object.fromEntries(rack.feeds.map((f) => [f.pduId, { sourceId: f.sourceId, breakerId: f.breakerId }])),
    plugs: Object.fromEntries(rack.devices.flatMap((d) => d.supplies.map((s) => [supplyKey(d, s), s.linkId === null ? "" : inRack(rack, s) ? String(s.outletId) : "keep"]))),
  };
}

const noFeed = (feed: "A" | "B", pduId: number) => ({ feed, pduId, pduName: "", status: "", measuredKw: null, sourceId: null, sourceName: null, breakerId: null, breaker: null, paths: [], freeOutlets: [] });
/** Stands in the form until a rack is chosen, so that both feeds can be filled in first. */
export const NO_RACK: RackPower = { id: 0, name: "", status: "", locationPath: "", feeds: [noFeed("A", -1), noFeed("B", -2)], devices: [], sharedUps: [] };

/** Where a supply is plugged in: only the outlet when it is on the rack PDU of its side. */
export function outletText(rack: RackPower, s: RackSupply): string {
  const own = rack.feeds.some((f) => f.feed === s.feed && f.pduId === s.sourceId);
  return own ? (s.outlet ?? s.sourceName ?? "") : `${s.sourceName ?? ""} ${s.outlet ?? ""}`.trim();
}

export interface OutletGroup {
  pduId: number;
  pduName: string;
  outlets: Array<{ id: number; name: string }>;
}

/** The outlets a supply can go to: free in the form as it stands now, and its own. The rack PDU of its side comes first. */
export function outletChoices(rack: RackPower, draft: RackDraft, key: string, feed: string): OutletGroup[] {
  const taken = new Set(Object.entries(draft.plugs).filter(([k]) => k !== key).map(([, v]) => v));
  return [...rack.feeds]
    .sort((a, b) => Number(b.feed === feed) - Number(a.feed === feed))
    .map((f) => {
      const used = rack.devices.flatMap((d) => d.supplies).filter((s) => s.sourceId === f.pduId && s.outletId !== null).map((s) => ({ id: s.outletId!, name: s.outlet ?? "" }));
      return {
        pduId: f.pduId,
        pduName: f.pduName,
        outlets: [...f.freeOutlets, ...used].filter((o) => !taken.has(String(o.id))).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true })),
      };
    })
    .filter((g) => g.outlets.length > 0);
}

/** Every plug that is not connected gets the next free outlet on the rack PDU of its side, from the top of the rack down. */
export function plugAll(rack: RackPower, draft: RackDraft): RackDraft["plugs"] {
  const plugs = { ...draft.plugs };
  for (const d of rack.devices) {
    for (const s of d.supplies) {
      const key = supplyKey(d, s);
      if (plugs[key] !== "") continue;
      const side = outletChoices(rack, { ...draft, plugs }, key, s.feed).filter((g) => rack.feeds.some((f) => f.pduId === g.pduId && f.feed === s.feed));
      plugs[key] = String(side[0]?.outlets[0]?.id ?? "");
    }
  }
  return plugs;
}

/** The breakers a rack PDU can go to: free ones and those this rack gives up, without the ones its other PDUs are set to. */
export function breakerChoices(rack: RackPower, draft: RackDraft, pduId: number, ports: ReadonlyArray<PortUse> | undefined): PortUse[] {
  const mine = new Set(rack.feeds.map((f) => f.breakerId));
  const others = new Set(Object.entries(draft.feeds).filter(([id]) => Number(id) !== pduId).map(([, f]) => f.breakerId));
  return (ports ?? []).filter((p) => p.kind === "outlet" && (p.linkId === null || mine.has(p.id)) && !others.has(p.id));
}

/** Only what is different from the rack as it was. */
export function changesOf(rack: RackPower, draft: RackDraft): SaveRackBody {
  const start = draftOf(rack);
  return {
    feeds: rack.feeds.flatMap((f) => {
      const now = draft.feeds[f.pduId]!;
      return now.sourceId === f.sourceId && now.breakerId === f.breakerId ? [] : [{ pduId: f.pduId, sourceId: now.sourceId, breakerId: now.sourceId === null ? null : now.breakerId }];
    }),
    supplies: rack.devices.flatMap((d) =>
      d.supplies.flatMap((s) => {
        const key = supplyKey(d, s);
        const to = draft.plugs[key]!;
        return to === start.plugs[key] ? [] : [{ deviceId: d.id, inletId: s.inletId, linkId: s.inletId === null ? s.linkId : null, outletId: Number(to) || null }];
      }),
    ),
  };
}

/** The UPSs whose power reaches this unit: itself, or the nearest ones above it. */
export function upsAbove(chain: ReadonlyArray<Pick<ChainNode, "itemId" | "name" | "itemClass" | "parentId">>, id: number | null, seen: ReadonlyArray<number> = []): string[] {
  if (id === null || seen.includes(id)) return [];
  const rows = chain.filter((n) => n.itemId === id);
  if (rows[0]?.itemClass === "ups") return [rows[0].name];
  return [...new Set(rows.flatMap((n) => upsAbove(chain, n.parentId, [...seen, id])))];
}
