import type { AreaDoor, AreaSide, AreaWrite, Scene, SceneArea, SceneGrid, SceneObject, Tile } from "./api";
import { nextRotation } from "./geometry";

/** Clear width of a new opening: a door in a wall, a vehicle gate in a fence. */
export const DOOR_WIDTH_M = { wall: 1, fence: 3.6 } as const;

/** A straight piece of wall or fence, in metres from the top-left corner of the plan. */
export interface WallPiece {
  kind: "wall" | "fence";
  /** True when it runs from left to right, at `at` metres from the top; otherwise top to bottom, `at` metres from the left. */
  across: boolean;
  at: number;
  from: number;
  to: number;
}

/** A door or gate opening. `swing` is the side its leaf opens to: 1 = towards higher columns or rows. */
export interface DoorGap extends WallPiece {
  swing: 1 | -1;
  areaId: number;
  /** Place in the area's list of doors. */
  index: number;
}

/** True for a sensor in a fenced area: it reads the open air. */
export function isOutdoors({ sensor }: Pick<SceneObject, "sensor">, { areas, grid }: Pick<Scene, "areas" | "grid">): boolean {
  if (!sensor || sensor.cabinetId != null) return false;
  const x = sensor.x * grid.tileSizeM;
  const y = sensor.y * grid.tileSizeM;
  return (areas ?? []).some((a) => a.boundary === "fence" && x >= a.leftM && x < a.leftM + a.lengthM && y >= a.topM && y < a.topM + a.widthM);
}

type Span = readonly [number, number];
const EPS = 0.001;

function union(spans: ReadonlyArray<Span>): Span[] {
  const out: Array<[number, number]> = [];
  for (const [a, b] of [...spans].sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + EPS) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

function subtract(spans: ReadonlyArray<Span>, cuts: ReadonlyArray<Span>): Span[] {
  let out = [...spans];
  for (const [c, d] of cuts) out = out.flatMap(([a, b]): Span[] => (d <= a || c >= b ? [[a, b]] : ([[a, c], [d, b]] as Span[]).filter(([p, q]) => q - p > EPS)));
  return out;
}

/** The four sides of an area: the line each one runs along, and the way into the area. */
function sidesOf(a: AreaWrite): Array<{ side: AreaSide; across: boolean; at: number; span: Span; inward: 1 | -1 }> {
  const right = a.leftM + a.lengthM;
  const bottom = a.topM + a.widthM;
  return [
    { side: "top", across: true, at: a.topM, span: [a.leftM, right], inward: 1 },
    { side: "bottom", across: true, at: bottom, span: [a.leftM, right], inward: -1 },
    { side: "left", across: false, at: a.leftM, span: [a.topM, bottom], inward: 1 },
    { side: "right", across: false, at: right, span: [a.topM, bottom], inward: -1 },
  ];
}

/** The opening of one door of an area; null for an area without a border. */
export function doorGap(a: SceneArea, door: AreaDoor, index: number): DoorGap | null {
  if (a.boundary === "none") return null;
  const s = sidesOf(a).find((x) => x.side === door.side)!;
  const middle = s.span[0] + door.atM;
  return {
    kind: a.boundary, across: s.across, at: s.at, from: Math.max(s.span[0], middle - door.widthM / 2), to: Math.min(s.span[1], middle + door.widthM / 2),
    swing: door.opens === "in" ? s.inward : s.inward === 1 ? -1 : 1, areaId: a.id, index,
  };
}

/** The walls, fences and door openings of the areas. A side two areas share is one wall; a wall takes the place of a fence. */
export function areaWalls(areas: ReadonlyArray<SceneArea>): { pieces: WallPiece[]; doors: DoorGap[] } {
  const lines = new Map<string, { across: boolean; at: number; wall: Span[]; fence: Span[]; doors: DoorGap[] }>();
  for (const a of areas) {
    if (a.boundary === "none") continue;
    for (const s of sidesOf(a)) {
      const key = `${s.across}|${s.at.toFixed(2)}`;
      const line = lines.get(key) ?? { across: s.across, at: s.at, wall: [], fence: [], doors: [] };
      line[a.boundary].push(s.span);
      a.doors.forEach((d, i) => {
        if (d.side === s.side) line.doors.push(doorGap(a, d, i)!);
      });
      lines.set(key, line);
    }
  }
  const pieces: WallPiece[] = [];
  const doors: DoorGap[] = [];
  for (const { across, at, wall, fence, doors: gaps } of lines.values()) {
    const cuts = gaps.map((d): Span => [d.from, d.to]);
    const walls = union(wall);
    for (const [from, to] of subtract(walls, cuts)) pieces.push({ kind: "wall", across, at, from, to });
    for (const [from, to] of subtract(union(fence), [...walls, ...cuts])) pieces.push({ kind: "fence", across, at, from, to });
    doors.push(...gaps);
  }
  return { pieces, doors };
}

/** Where an area's name is written, in metres: along its top side, or down the middle of a narrow one. */
export function areaNameSpot(a: SceneArea): { x: number; y: number; upright: boolean; roomM: number } {
  const upright = a.lengthM < 4;
  return { x: a.leftM + a.lengthM / 2, y: upright ? a.topM + a.widthM / 2 : a.topM + 0.9, upright, roomM: (upright ? a.widthM : a.lengthM) * 0.8 };
}

// ------------------------------------------------------------------ editing
const mm = (m: number) => Math.round(m * 1000) / 1000;
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
/** A door moves in steps of this length. */
const DOOR_STEP_M = 0.1;
/** How far from a wall a click still means that wall. */
const WALL_REACH_M = 0.9;

export const areaBody = ({ name, leftM, topM, lengthM, widthM, boundary, rotationDeg, doors, fittings }: AreaWrite): AreaWrite => ({ name, leftM, topM, lengthM, widthM, boundary, rotationDeg, doors, fittings });

/** "Area 1", or the next number no area has. */
export function nextAreaName(areas: ReadonlyArray<Pick<SceneArea, "name">>): string {
  let n = 1;
  while (areas.some((a) => a.name.toLowerCase() === `area ${n}`)) n++;
  return `Area ${n}`;
}

/** The whole tiles a drag from one point to another covers, ending at the walls of the room. In metres. */
export function draggedBox(from: Tile, to: Tile, grid: SceneGrid): Pick<AreaWrite, "leftM" | "topM" | "lengthM" | "widthM"> {
  const span = (a: number, b: number, end: number) => {
    const start = Math.floor(Math.min(a, b)) * grid.tileSizeM;
    return [mm(start), mm(Math.min((Math.floor(Math.max(a, b)) + 1) * grid.tileSizeM, end) - start)] as const;
  };
  const [leftM, lengthM] = span(from.col, to.col, grid.lengthM);
  const [topM, widthM] = span(from.row, to.row, grid.widthM);
  return { leftM, topM, lengthM, widthM };
}

/** An area moved by whole tiles, kept inside the room. */
export function movedArea(a: SceneArea, from: Tile, to: Tile, grid: SceneGrid): SceneArea {
  const t = grid.tileSizeM;
  return {
    ...a,
    leftM: mm(clamp(a.leftM + Math.round(to.col - from.col) * t, 0, Math.max(0, grid.lengthM - a.lengthM))),
    topM: mm(clamp(a.topM + Math.round(to.row - from.row) * t, 0, Math.max(0, grid.widthM - a.widthM))),
  };
}

const TURNED: Record<AreaSide, AreaSide> = { top: "right", right: "bottom", bottom: "left", left: "top" };

/** The area turned clockwise with its doors and what stands in it, to 0, 90, 180 or 270 degrees. Its top left corner stays, or it moves in from the wall of the room; null when it does not fit in the room. */
export function turnedArea(area: SceneArea, toDeg: number, grid: SceneGrid): SceneArea | null {
  let a = area;
  while (a.rotationDeg !== toDeg) {
    const { widthM } = a;
    a = {
      ...a,
      rotationDeg: nextRotation(a.rotationDeg),
      lengthM: widthM,
      widthM: a.lengthM,
      doors: a.doors.map((d) => ({ ...d, side: TURNED[d.side], atM: d.side === "left" || d.side === "right" ? mm(widthM - d.atM) : d.atM })),
      ...(a.fittings ? { fittings: a.fittings.map((f) => ({ ...f, acrossM: mm(widthM - f.downM), downM: f.acrossM, rotationDeg: nextRotation(f.rotationDeg) })) } : {}),
    };
  }
  if (a.lengthM > grid.lengthM + EPS || a.widthM > grid.widthM + EPS) return null;
  return { ...a, leftM: mm(clamp(a.leftM, 0, Math.max(0, grid.lengthM - a.lengthM))), topM: mm(clamp(a.topM, 0, Math.max(0, grid.widthM - a.widthM))) };
}

const sideLength = (a: AreaWrite, side: AreaSide) => (side === "top" || side === "bottom" ? a.lengthM : a.widthM);

/** A door at a distance along its side, in steps and never past the ends of the wall. */
function doorAt(a: AreaWrite, door: AreaDoor, alongM: number): AreaDoor {
  const length = sideLength(a, door.side);
  const widthM = Math.min(door.widthM, length);
  return { ...door, widthM, atM: mm(clamp(Math.round(alongM / DOOR_STEP_M) * DOOR_STEP_M, widthM / 2, length - widthM / 2)) };
}

/** An area whose size changed, with its doors kept inside the shorter walls. */
export function withDoorsInside<T extends AreaWrite>(a: T): T {
  return {
    ...a,
    doors: a.doors.map((d) => {
      const length = sideLength(a, d.side);
      const widthM = Math.min(d.widthM, length);
      return { ...d, widthM, atM: mm(clamp(d.atM, widthM / 2, length - widthM / 2)) };
    }),
  };
}

/** The middle of a door, in metres on the plan. */
export function doorMiddle(a: SceneArea, d: AreaDoor): { x: number; y: number } {
  if (d.side === "top" || d.side === "bottom") return { x: a.leftM + d.atM, y: d.side === "top" ? a.topM : a.topM + a.widthM };
  return { x: d.side === "left" ? a.leftM : a.leftM + a.lengthM, y: a.topM + d.atM };
}

/** The pieces of wall and fence along the sides of one area: its outline with the doors left open. */
export function wallsOf(a: AreaWrite, pieces: ReadonlyArray<WallPiece>): WallPiece[] {
  return sidesOf(a).flatMap((s) =>
    pieces
      .filter((p) => p.across === s.across && Math.abs(p.at - s.at) < 0.01)
      .map((p) => ({ ...p, from: Math.max(p.from, s.span[0]), to: Math.min(p.to, s.span[1]) }))
      .filter((p) => p.to > p.from + EPS),
  );
}

/** The door slid along its wall to the point `at` (metres). */
export function slidDoor(a: SceneArea, index: number, at: { x: number; y: number }): SceneArea {
  return { ...a, doors: a.doors.map((d, i) => (i === index ? doorAt(a, d, d.side === "top" || d.side === "bottom" ? at.x - a.leftM : at.y - a.topM) : d)) };
}

/** True when a door of this area stands in the way of another one, also of the area on the other side of a shared wall. */
export function doorsMeet(area: SceneArea, areas: ReadonlyArray<SceneArea>): boolean {
  const gaps = (a: SceneArea) => a.doors.flatMap((d, i) => doorGap(a, d, i) ?? []);
  const taken = areas.filter((a) => a.id !== area.id).flatMap(gaps);
  return gaps(area).some((g) => {
    const meets = taken.some((o) => o.across === g.across && Math.abs(o.at - g.at) < 0.01 && g.from < o.to - EPS && o.from < g.to - EPS);
    taken.push(g);
    return meets;
  });
}

/**
 * The wall or fence nearest to a point (metres) with a new door in it, opening into its area; null when none is near.
 * Where two areas share a wall the point's own side decides, and a wall goes before a fence.
 */
export function doorNear(areas: ReadonlyArray<SceneArea>, at: { x: number; y: number }): { area: SceneArea; door: AreaDoor } | null {
  let best: { area: SceneArea; door: AreaDoor; score: number } | null = null;
  for (const area of areas) {
    if (area.boundary === "none") continue;
    for (const s of sidesOf(area)) {
      const [along, off] = s.across ? [at.x, at.y - s.at] : [at.y, at.x - s.at];
      const past = Math.max(0, s.span[0] - along, along - s.span[1]);
      const away = Math.hypot(off, past);
      if (away > WALL_REACH_M) continue;
      const score = away + (area.boundary === "fence" ? 0.02 : 0) + (off * s.inward < 0 ? 0.01 : 0);
      if (best && best.score <= score) continue;
      const door: AreaDoor = { side: s.side, atM: 0, widthM: DOOR_WIDTH_M[area.boundary], opens: "in" };
      best = { area, door: doorAt(area, door, along - s.span[0]), score };
    }
  }
  return best && { area: best.area, door: best.door };
}

/** One leaf of a door on the plan: its hinge, the end it swings out to, and where it closes. Metres. */
export interface DoorLeaf {
  hinge: [number, number];
  open: [number, number];
  shut: [number, number];
  radius: number;
  /** SVG arc direction from open to shut. */
  sweep: 0 | 1;
}

/** From this width a door in a wall has two leaves. */
const DOUBLE_DOOR_M = 1.5;

/** True for a gate, and for a door too wide for one leaf. */
export const hasTwoLeaves = (g: DoorGap) => g.kind === "fence" || g.to - g.from >= DOUBLE_DOOR_M - EPS;

/** A door has one leaf, hinged at its start; a gate and a wide door have two that meet in the middle. */
export function doorLeaves(g: DoorGap): DoorLeaf[] {
  const point = (along: number, off: number): [number, number] => (g.across ? [along, g.at + off] : [g.at + off, along]);
  const leaf = (hinge: number, way: 1 | -1, radius: number): DoorLeaf => ({
    hinge: point(hinge, 0), open: point(hinge, g.swing * radius), shut: point(hinge + way * radius, 0), radius, sweep: (g.swing * way > 0) === g.across ? 0 : 1,
  });
  const width = g.to - g.from;
  return !hasTwoLeaves(g) ? [leaf(g.from, 1, width)] : [leaf(g.from, 1, width / 2), leaf(g.to, -1, width / 2)];
}
