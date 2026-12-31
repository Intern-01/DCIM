import type { Scene, Tile } from "./api";
import { overlaps, rectOf, takesTiles } from "./geometry";
import type { TileRect } from "./geometry";

const tileKey = (t: Tile) => `${t.col},${t.row}`;
const tileRect = (t: Tile): TileRect => ({ ...t, cols: 1, rows: 1 });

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
