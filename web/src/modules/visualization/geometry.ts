import type { SceneGrid, SceneObject } from "./api";

/** A rectangle on the floor in tiles: top-left corner and size at true scale, so parts of tiles are normal. Same rules as the API's FloorPlanGeometry. */
export interface TileRect {
  col: number;
  row: number;
  cols: number;
  rows: number;
}

/** About 1 mm: objects standing side by side touch, they do not overlap. */
const TOLERANCE = 0.002;
/** Tiles as stored: 4 decimals. */
const round = (tiles: number) => Math.round(tiles * 1e4) / 1e4;

export const ROTATIONS = [0, 90, 180, 270] as const;

export function nextRotation(deg: number): number {
  return (deg + 90) % 360;
}

/** Tiles a length covers: ceil(metres / tile), at least 1. */
export function gridCount(metres: number, tile: number): number {
  return Math.max(1, Math.ceil(metres / tile - 1e-9));
}

/** Footprint in tiles for a width × depth in mm, not rounded to whole tiles; swapped at 90° and 270°. */
export function footprint(widthMm: number, depthMm: number, tileSizeM: number, rotationDeg: number): { cols: number; rows: number } {
  const cols = round(widthMm / 1000 / tileSizeM);
  const rows = round(depthMm / 1000 / tileSizeM);
  return rotationDeg === 90 || rotationDeg === 270 ? { cols: rows, rows: cols } : { cols, rows };
}

/** Footprint given at rotation 0, turned to another rotation. */
export function rotated(base: { cols: number; rows: number }, rotationDeg: number): { cols: number; rows: number } {
  return rotationDeg === 90 || rotationDeg === 270 ? { cols: base.rows, rows: base.cols } : { cols: base.cols, rows: base.rows };
}

export function overlaps(a: TileRect, b: TileRect): boolean {
  return (
    a.col < b.col + b.cols - TOLERANCE && b.col < a.col + a.cols - TOLERANCE && a.row < b.row + b.rows - TOLERANCE && b.row < a.row + a.rows - TOLERANCE
  );
}

export function inside(r: TileRect, grid: Pick<SceneGrid, "cols" | "rows">): boolean {
  return r.col >= -TOLERANCE && r.row >= -TOLERANCE && r.col + r.cols <= grid.cols + TOLERANCE && r.row + r.rows <= grid.rows + TOLERANCE;
}

/** Objects that take tiles (everything on the plan except sensors). */
export function takesTiles(itemClass: string): boolean {
  return itemClass !== "sensor";
}

export function rectOf(o: SceneObject): TileRect | null {
  if (o.gridCol === null || o.gridRow === null) return null;
  return { col: o.gridCol, row: o.gridRow, cols: o.footprintCols || 1, rows: o.footprintRows || 1 };
}

/** "C5" for one tile, "C5–C6" for a range, using the grid's own labels: first and last tile the object stands on, even if only partly. */
export function rangeLabel(r: TileRect, grid: SceneGrid): string {
  const label = (c: number, row: number) => `${grid.columnLabels[c] ?? "?"}${grid.rowLabels[row] ?? "?"}`;
  const first = (at: number) => Math.floor(at + TOLERANCE);
  const last = (end: number) => Math.ceil(end - TOLERANCE) - 1;
  const a = label(first(r.col), first(r.row));
  const b = label(last(r.col + r.cols), last(r.row + r.rows));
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

/** How near a tile line or a neighbour pulls, in tiles. */
const PULL = 0.25;
/** Steps of a position that nothing pulls. */
const STEP_M = 0.1;

/** One side of the snap: the nearest line that pulls, else 10 cm steps. A size of whole tiles always lands on a line. */
function snapAxis(at: number, size: number, end: number, tileSizeM: number, others: ReadonlyArray<number>): number {
  const whole = Math.abs(size - Math.round(size)) < TOLERANCE;
  // Tile lines for the near side, the far wall for the other one.
  const lines = [Math.round(at), end - size, ...others];
  // Just past a wall: against it.
  if (at < 0 && at > -0.5) return 0;
  if (at > end - size && at < end - size + 0.5) return round(end - size);
  const nearest = lines.reduce((best, line) => (Math.abs(line - at) < Math.abs(best - at) - 1e-9 ? line : best));
  if (whole || Math.abs(nearest - at) <= PULL) return round(nearest);
  const step = STEP_M / tileSizeM;
  return round(Math.round(at / step) * step);
}

/**
 * Where a dragged object comes to rest: on a tile line, against the side of a neighbour or level with its front or back
 * when one of these is near, else in 10 cm steps from the corner of the room.
 */
export function snap(rect: TileRect, itemClass: string, grid: SceneGrid, objects: ReadonlyArray<SceneObject>, exceptId?: number): TileRect {
  const near = takesTiles(itemClass) ? objects.filter((o) => o.id !== exceptId && takesTiles(o.itemClass)).flatMap((o) => rectOf(o) ?? []) : [];
  const sides = (o: TileRect) => ({
    col: [o.col - rect.cols, o.col + o.cols],
    row: [o.row - rect.rows, o.row + o.rows],
    levelCol: [o.col, o.col + o.cols - rect.cols],
    levelRow: [o.row, o.row + o.rows - rect.rows],
  });
  const cols: number[] = [];
  const rows: number[] = [];
  for (const o of near) {
    const gapCol = Math.max(o.col - (rect.col + rect.cols), rect.col - (o.col + o.cols));
    const gapRow = Math.max(o.row - (rect.row + rect.rows), rect.row - (o.row + o.rows));
    const s = sides(o);
    // Beside each other: side to side, and level with each other. Above or below each other: the same the other way.
    if (gapRow < 0 && gapCol < PULL * 2) {
      cols.push(...s.col);
      rows.push(...s.levelRow);
    }
    if (gapCol < 0 && gapRow < PULL * 2) {
      rows.push(...s.row);
      cols.push(...s.levelCol);
    }
  }
  return { ...rect, col: snapAxis(rect.col, rect.cols, grid.cols, grid.tileSizeM, cols), row: snapAxis(rect.row, rect.rows, grid.rows, grid.tileSizeM, rows) };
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

interface FloorSize {
  widthMm: number | null;
  depthMm: number | null;
}

/** Footprint at rotation 0 for a class and model on this grid, the asset's own size first. Sensors are pins: one tile, never blocking. */
export function baseFootprint(itemClass: string, model: FloorSize | null, tileSizeM: number, own?: FloorSize): { cols: number; rows: number } {
  if (!takesTiles(itemClass)) return { cols: 1, rows: 1 };
  const [w, d] = DEFAULT_SIZE_MM[itemClass] ?? [100, 100];
  const pick = (a: number | null | undefined, b: number | null | undefined, c: number) => (a && a > 0 ? a : b && b > 0 ? b : c);
  return footprint(pick(own?.widthMm, model?.widthMm, w), pick(own?.depthMm, model?.depthMm, d), tileSizeM, 0);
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
