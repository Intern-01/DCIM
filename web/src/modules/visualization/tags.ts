/** A tag over the 3D view, in pixels of the view: its top left corner and its size. */
export interface TagBox {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** 0 critical, 1 warning, 2 the rest: the lower is placed first. */
  rank: number;
  /** How far from the camera: of two of one rank the nearer is placed first. */
  depth: number;
}

export interface TagSize {
  w: number;
  h: number;
}

/** How much of a rack's tag shows. */
export type TagDetail = "none" | "name" | "amount";

/** Room kept between two tags. */
const GAP_PX = 2;

/**
 * Size of a rack's tag with its name only, and with the amount under it. Worked out from the lettering in `.tag3d-rack`
 * (12 px bold over 11 px, 6 px at each side), so that no tag has to be measured on the page while the camera moves.
 */
export function rackTagSizes(name: string, amount: string): { brief: TagSize; full: TagSize } {
  const brief = { w: Math.ceil(name.length * 7.5) + 14, h: 21 };
  return { brief, full: amount ? { w: Math.max(brief.w, Math.ceil(amount.length * 5.5) + 14), h: 35 } : brief };
}

/** Where the tags of a row have no room side by side, every second rack is named, or every fourth. */
const STEPS = [1, 2, 4];

/**
 * How much of a rack's tag shows. `dx` and `dy` are how far the next rack of the row stands from this one on the screen,
 * `order` is the rack's place in its row (0, 1, 2…).
 *
 * Every rack is named once the names have room side by side. Until then every second rack is, or every fourth, always the
 * same ones, so the names stay put as the camera moves. The amount joins the name where that fits too. A rack at Warning
 * or Critical always shows all of it.
 */
export function tagDetail(dx: number, dy: number, sizes: { brief: TagSize; full: TagSize }, order: number, alarm: boolean): TagDetail {
  if (alarm) return "amount";
  const fits = (s: TagSize, step: number) => Math.abs(dx) * step >= s.w + GAP_PX || Math.abs(dy) * step >= s.h + GAP_PX;
  const step = STEPS.find((k) => fits(sizes.brief, k));
  if (step === undefined || order % step !== 0) return "none";
  return fits(sizes.full, step) ? "amount" : "name";
}

/** The place of every rack in its row, by id: 0 for the first, counted along the row. A rack without a row is 0. */
export function rowOrders(racks: ReadonlyArray<{ id: number; row: string | null; x: number; z: number }>): Map<number, number> {
  const rows = new Map<string, Array<{ id: number; x: number; z: number }>>();
  const out = new Map<number, number>();
  for (const r of racks) {
    if (r.row === null) out.set(r.id, 0);
    else rows.set(r.row, [...(rows.get(r.row) ?? []), r]);
  }
  for (const list of rows.values()) {
    const spread = (pick: (r: { x: number; z: number }) => number) => Math.max(...list.map(pick)) - Math.min(...list.map(pick));
    const along = spread((r) => r.x) >= spread((r) => r.z) ? (r: { x: number; z: number }) => r.x : (r: { x: number; z: number }) => r.z;
    [...list].sort((a, b) => along(a) - along(b)).forEach((r, i) => out.set(r.id, i));
  }
  return out;
}

const overlap = (a: TagBox, b: TagBox) => a.x < b.x + b.w + GAP_PX && b.x < a.x + a.w + GAP_PX && a.y < b.y + b.h + GAP_PX && b.y < a.y + a.h + GAP_PX;

/**
 * The tags that show: none lies on another. The more serious one is placed first, then the nearer one, so where two would
 * lie on each other the one that matters more stays. `taken` is what stands there already (the tags of floor units and
 * room sensors): a tag gives way to these too, unless it is more serious than they are.
 */
export function placeTags(tags: ReadonlyArray<TagBox>, taken: ReadonlyArray<TagBox> = []): Set<number> {
  const placed = [...taken];
  const shown = new Set<number>();
  for (const tag of [...tags].sort((a, b) => a.rank - b.rank || a.depth - b.depth)) {
    if (placed.some((p) => p.rank <= tag.rank && overlap(tag, p))) continue;
    placed.push(tag);
    shown.add(tag.id);
  }
  return shown;
}
