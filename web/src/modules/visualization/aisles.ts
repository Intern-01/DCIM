import type { Scene, SceneObject, Tile } from "./api";
import { frontEdge, overlaps, rectOf, takesTiles } from "./geometry";
import type { TileRect } from "./geometry";
import { heatZones } from "./heatmap";

/** An aisle between racks: its tiles and the rectangle around them. */
export interface Aisle {
  kind: "cold" | "hot";
  tiles: Tile[];
  box: TileRect;
}

/** An aisle is at most this deep, in tiles; where nothing stands across it, it ends after OPEN_DEPTH. */
const MAX_DEPTH = 4;
const OPEN_DEPTH = 2;
const TOLERANCE = 0.002;

export const tileKey = (t: Tile) => `${t.col},${t.row}`;
const tileRect = (t: Tile): TileRect => ({ ...t, cols: 1, rows: 1 });

/** Tiles in front of a rack or behind it, up to the next object, the wall of its area or the depth of an aisle. */
function strip(o: SceneObject, side: "front" | "back", solid: ReadonlyArray<TileRect>, inArea: (at: Tile, from: Tile) => boolean): Tile[] {
  const r = rectOf(o)!;
  const edge = frontEdge(side === "front" ? o.rotationDeg : (o.rotationDeg + 180) % 360);
  const dir = edge === "top" || edge === "left" ? -1 : 1;
  const upright = edge === "top" || edge === "bottom";
  // `across` runs along the rack's width, `out` away from it
  const [across, wide, near, deep] = upright ? [r.col, r.cols, r.row, r.rows] : [r.row, r.rows, r.col, r.cols];
  const start = dir > 0 ? Math.ceil(near + deep - TOLERANCE) : Math.floor(near + TOLERANCE) - 1;
  const centre = { col: r.col + r.cols / 2, row: r.row + r.rows / 2 };
  const lines: Tile[][] = [];
  let closed = false;
  while (lines.length < MAX_DEPTH + 1 && !closed) {
    const out = start + dir * lines.length;
    const line: Tile[] = [];
    for (let a = Math.floor(across + TOLERANCE); a < across + wide - TOLERANCE; a++) line.push(upright ? { col: a, row: out } : { col: out, row: a });
    closed = line.some((t) => !inArea({ col: t.col + 0.5, row: t.row + 0.5 }, centre) || solid.some((s) => overlaps(s, tileRect(t))));
    if (!closed) lines.push(line);
  }
  return lines.slice(0, closed ? MAX_DEPTH : OPEN_DEPTH).flat();
}

/** Groups of tiles that touch side by side. */
function groups(tiles: Iterable<Tile>): Tile[][] {
  const left = new Map([...tiles].map((t) => [tileKey(t), t]));
  const out: Tile[][] = [];
  for (const [key, first] of left) {
    left.delete(key);
    const group = [first];
    for (const t of group) {
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const next = left.get(tileKey({ col: t.col + dc, row: t.row + dr }));
        if (next) {
          left.delete(tileKey(next));
          group.push(next);
        }
      }
    }
    out.push(group);
  }
  return out;
}

function boxOf(tiles: ReadonlyArray<Tile>): TileRect {
  const cols = tiles.map((t) => t.col);
  const rows = tiles.map((t) => t.row);
  const col = Math.min(...cols);
  const row = Math.min(...rows);
  return { col, row, cols: Math.max(...cols) - col + 1, rows: Math.max(...rows) - row + 1 };
}

/**
 * Cold and hot aisles of a room. Floor vents make the aisle at the rack fronts a cold one; the aisle behind the racks is a hot one.
 * A room without vents has neither.
 */
export function aislesOf(scene: Pick<Scene, "objects" | "areas" | "grid" | "vents">): Aisle[] {
  const vents = new Set((scene.vents ?? []).map(tileKey));
  if (vents.size === 0) return [];
  const { grid } = scene;
  const zones = heatZones(scene);
  const zoneOf = (t: Tile) => zones.findIndex((z) => t.col >= z.col && t.col < z.col + z.cols && t.row >= z.row && t.row < z.row + z.rows);
  const inArea = (at: Tile, from: Tile) => at.col > 0 && at.row > 0 && at.col < grid.cols && at.row < grid.rows && zoneOf(at) === zoneOf(from);
  const solid = scene.objects.flatMap((o) => (takesTiles(o.itemClass) ? (rectOf(o) ?? []) : []));
  const racks = scene.objects.filter((o) => o.itemClass === "cabinet" && rectOf(o));
  const side = (which: "front" | "back") => new Map(racks.flatMap((o) => strip(o, which, solid, inArea)).map((t) => [tileKey(t), t]));

  const cold = groups(side("front").values()).filter((g) => g.some((t) => vents.has(tileKey(t))));
  const taken = new Set(cold.flat().map(tileKey));
  const hot = groups([...side("back").values()].filter((t) => !taken.has(tileKey(t)) && !vents.has(tileKey(t))));
  return [...cold.map((tiles) => ({ kind: "cold" as const, tiles })), ...hot.map((tiles) => ({ kind: "hot" as const, tiles }))].map((a) => ({ ...a, box: boxOf(a.tiles) }));
}

/** Tiles a drag from one tile to another covers. */
export function dragRect(from: Tile, to: Tile): TileRect {
  const [a, b] = [from, to].map((t) => ({ col: Math.floor(t.col), row: Math.floor(t.row) })) as [Tile, Tile];
  const col = Math.min(a.col, b.col);
  const row = Math.min(a.row, b.row);
  return { col, row, cols: Math.abs(a.col - b.col) + 1, rows: Math.abs(a.row - b.row) + 1 };
}

/**
 * What a drag with the Floor vent tool changes. It starts on a vent: the vents under it go. It starts elsewhere: the free tiles under it
 * become vents; tiles with equipment on them are left out.
 */
export function ventChange(scene: Pick<Scene, "objects" | "vents">, from: Tile, to: Tile): { rect: TileRect; add: Tile[]; remove: Tile[] } {
  const rect = dragRect(from, to);
  const vents = new Set((scene.vents ?? []).map(tileKey));
  const tiles: Tile[] = [];
  for (let row = rect.row; row < rect.row + rect.rows; row++) for (let col = rect.col; col < rect.col + rect.cols; col++) tiles.push({ col, row });
  const removing = vents.has(tileKey({ col: Math.floor(from.col), row: Math.floor(from.row) }));
  if (removing) return { rect, add: [], remove: tiles.filter((t) => vents.has(tileKey(t))) };
  const solid = scene.objects.flatMap((o) => (takesTiles(o.itemClass) ? (rectOf(o) ?? []) : []));
  return { rect, add: tiles.filter((t) => !vents.has(tileKey(t)) && !solid.some((s) => overlaps(s, tileRect(t)))), remove: [] };
}
