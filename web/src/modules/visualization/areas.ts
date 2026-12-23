import type { Scene, SceneArea, SceneObject } from "./api";

/** Clear width of the opening an area's door leaves: a door in a wall, a vehicle gate in a fence. */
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

/** A door or gate opening. `inward` is the direction of the room it belongs to: 1 = towards higher columns or rows. */
export interface DoorGap extends WallPiece {
  inward: 1 | -1;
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

/** The walls, fences and door openings of the areas. A side two areas share is one wall; a wall takes the place of a fence. */
export function areaWalls(areas: ReadonlyArray<SceneArea>): { pieces: WallPiece[]; doors: DoorGap[] } {
  const lines = new Map<string, { across: boolean; at: number; wall: Span[]; fence: Span[]; doors: DoorGap[] }>();
  for (const a of areas) {
    if (a.boundary === "none") continue;
    const right = a.leftM + a.lengthM;
    const bottom = a.topM + a.widthM;
    const sides = [
      { side: "top", across: true, at: a.topM, span: [a.leftM, right] as Span, inward: 1 },
      { side: "bottom", across: true, at: bottom, span: [a.leftM, right] as Span, inward: -1 },
      { side: "left", across: false, at: a.leftM, span: [a.topM, bottom] as Span, inward: 1 },
      { side: "right", across: false, at: right, span: [a.topM, bottom] as Span, inward: -1 },
    ] as const;
    for (const s of sides) {
      const key = `${s.across}|${s.at.toFixed(2)}`;
      const line = lines.get(key) ?? { across: s.across, at: s.at, wall: [], fence: [], doors: [] };
      line[a.boundary].push(s.span);
      if (a.doorSide === s.side && a.doorAtM !== null) {
        const half = DOOR_WIDTH_M[a.boundary] / 2;
        const middle = s.span[0] + a.doorAtM;
        line.doors.push({ kind: a.boundary, across: s.across, at: s.at, from: Math.max(s.span[0], middle - half), to: Math.min(s.span[1], middle + half), inward: s.inward });
      }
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
