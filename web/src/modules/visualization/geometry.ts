import type { SceneGrid, SceneObject } from "./api";

/** A rectangle of tiles: top-left column/row and size in tiles. Same rules as the API's FloorPlanGeometry. */
export interface TileRect {
  col: number;
  row: number;
  cols: number;
  rows: number;
}

export const ROTATIONS = [0, 90, 180, 270] as const;

export function nextRotation(deg: number): number {
  return (deg + 90) % 360;
}

/** Tiles a length covers: ceil(metres / tile), at least 1. */
export function gridCount(metres: number, tile: number): number {
  return Math.max(1, Math.ceil(metres / tile - 1e-9));
}

/** Footprint in tiles for a width × depth in mm; swapped at 90° and 270°. */
export function footprint(widthMm: number, depthMm: number, tileSizeM: number, rotationDeg: number): { cols: number; rows: number } {
  const cols = gridCount(widthMm / 1000, tileSizeM);
  const rows = gridCount(depthMm / 1000, tileSizeM);
  return rotationDeg === 90 || rotationDeg === 270 ? { cols: rows, rows: cols } : { cols, rows };
}

/** Footprint given at rotation 0, turned to another rotation. */
export function rotated(base: { cols: number; rows: number }, rotationDeg: number): { cols: number; rows: number } {
  return rotationDeg === 90 || rotationDeg === 270 ? { cols: base.rows, rows: base.cols } : { cols: base.cols, rows: base.rows };
}

export function overlaps(a: TileRect, b: TileRect): boolean {
  return a.col < b.col + b.cols && b.col < a.col + a.cols && a.row < b.row + b.rows && b.row < a.row + a.rows;
}

export function inside(r: TileRect, grid: Pick<SceneGrid, "cols" | "rows">): boolean {
  return r.col >= 0 && r.row >= 0 && r.col + r.cols <= grid.cols && r.row + r.rows <= grid.rows;
}

/** Objects that take tiles (everything on the plan except sensors). */
export function takesTiles(itemClass: string): boolean {
  return itemClass !== "sensor";
}

export function rectOf(o: SceneObject): TileRect | null {
  if (o.gridCol === null || o.gridRow === null) return null;
  return { col: o.gridCol, row: o.gridRow, cols: Math.max(1, o.footprintCols), rows: Math.max(1, o.footprintRows) };
}

/** "C5" for one tile, "C5–C6" for a range, using the grid's own labels. */
export function rangeLabel(r: TileRect, grid: SceneGrid): string {
  const label = (c: number, row: number) => `${grid.columnLabels[c] ?? "?"}${grid.rowLabels[row] ?? "?"}`;
  const a = label(r.col, r.row);
  const b = label(r.col + r.cols - 1, r.row + r.rows - 1);
  return a === b ? a : `${a}–${b}`;
}

export interface PlacementCheck {
  ok: boolean;
  /** Short reason shown on the ghost: "Taken" or "Outside". */
  reason: "" | "Taken" | "Outside";
  /** Name of the object in the way. */
  blocker?: string;
}

/** Client-side copy of the server rules, for the ghost outline. The server checks again on save. */
export function checkPlacement(rect: TileRect, itemClass: string, grid: SceneGrid, objects: ReadonlyArray<SceneObject>, exceptId?: number): PlacementCheck {
  if (!inside(rect, grid)) return { ok: false, reason: "Outside" };
  if (!takesTiles(itemClass)) return { ok: true, reason: "" };
  for (const o of objects) {
    if (o.id === exceptId || !takesTiles(o.itemClass)) continue;
    const other = rectOf(o);
    if (other && overlaps(rect, other)) return { ok: false, reason: "Taken", blocker: o.name };
  }
  return { ok: true, reason: "" };
}

/** Which edge of the footprint is the front. Rotation 0 = front faces higher rows (down the screen). */
export function frontEdge(rotationDeg: number): "bottom" | "left" | "top" | "right" {
  return rotationDeg === 90 ? "left" : rotationDeg === 180 ? "top" : rotationDeg === 270 ? "right" : "bottom";
}

/** Width × depth in mm used when the model does not give them (same defaults as the API). */
const DEFAULT_SIZE_MM: Record<string, [number, number]> = {
  cabinet: [600, 1200],
  ups: [1200, 850],
  floor_pdu: [800, 900],
  crac: [1800, 900],
  generator: [5000, 1800],
};

/** Footprint at rotation 0 for a class and model on this grid. Sensors are pins: one tile, never blocking. */
export function baseFootprint(itemClass: string, model: { widthMm: number | null; depthMm: number | null } | null, tileSizeM: number): { cols: number; rows: number } {
  if (!takesTiles(itemClass)) return { cols: 1, rows: 1 };
  const [w, d] = DEFAULT_SIZE_MM[itemClass] ?? [100, 100];
  return footprint(model?.widthMm && model.widthMm > 0 ? model.widthMm : w, model?.depthMm && model.depthMm > 0 ? model.depthMm : d, tileSizeM, 0);
}

/** A, B … Z, AA, AB … */
export function columnLetters(index: number): string {
  let s = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Column labels left → right and row labels top → bottom, counted from the origin corner (same as the API). */
export function gridLabels(cols: number, rows: number, originCorner: string): { columnLabels: string[]; rowLabels: string[] } {
  const fromRight = originCorner === "top_right" || originCorner === "bottom_right";
  const fromBottom = originCorner === "bottom_left" || originCorner === "bottom_right";
  return {
    columnLabels: Array.from({ length: cols }, (_, i) => columnLetters(fromRight ? cols - 1 - i : i)),
    rowLabels: Array.from({ length: rows }, (_, i) => String(fromBottom ? rows - i : i + 1)),
  };
}
