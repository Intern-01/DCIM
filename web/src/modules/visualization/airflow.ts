import type { Scene, SceneObject } from "./api";
import { floorSize, objectBox } from "./scene3d";
import type { Box3 } from "./scene3d";

/** Colours of the expected airflow: cold air to the racks, hot air back to the cooling units. Bright, so they show on the light floor. */
export const AIR_COLOR = { cold: "#2a84ff", hot: "#ff4633" } as const;

/** A point in the room in metres: across, up, deep (the floor's centre is 0, 0). */
export type AirPoint = [number, number, number];

export interface AirPaths {
  /** For each aisle: one line from a cooling unit along the floor under it, then short branches off it up into rack fronts. */
  cold: AirPoint[][];
  /** For each line of racks: out of a back, over the racks and back to a cooling unit. */
  hot: AirPoint[][];
}

interface Stood {
  o: SceneObject;
  box: Box3;
  /** The way its front faces, on the floor (length 1). */
  fx: number;
  fz: number;
}

const stand = (o: SceneObject, box: Box3): Stood => ({ o, box, fx: Math.round(Math.sin(box.rotationY) * 1e6) / 1e6, fz: Math.round(Math.cos(box.rotationY) * 1e6) / 1e6 });

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

/** `count` spots spread evenly over a row of `n`. */
const spread = (n: number, count: number) => Array.from({ length: count }, (_, k) => Math.min(n - 1, Math.floor(((k + 0.5) * n) / count)));

/** Racks that stand in one line and face the same way, each line ordered along itself. */
function rackLines(racks: ReadonlyArray<Stood>): Stood[][] {
  const lines = new Map<string, Stood[]>();
  for (const r of racks) {
    // where the line lies: how far its fronts are from the room's centre, along the way they face
    const front = (r.box.x + r.fx * (r.box.depth / 2)) * r.fx + (r.box.z + r.fz * (r.box.depth / 2)) * r.fz;
    const key = `${r.fx},${r.fz},${Math.round(front / 0.3)}`;
    lines.set(key, [...(lines.get(key) ?? []), r]);
  }
  return [...lines.values()].map((line) => line.sort((a, b) => a.box.x * a.fz - a.box.z * a.fx - (b.box.x * b.fz - b.box.z * b.fx)));
}

/** World place of a spot given along a row of racks and across it. Rows run along the room (x) or across it (z). */
const place = (alongX: boolean, along: number, across: number): [number, number] => (alongX ? [along, across] : [across, along]);
const alongOf = (alongX: boolean, x: number, z: number) => (alongX ? x : z);
const acrossOf = (alongX: boolean, x: number, z: number) => (alongX ? z : x);

/** The aisle the fronts of one or two lines of racks take their air from. */
interface Aisle {
  alongX: boolean;
  /** Where the air runs under it, across the rows. */
  across: number;
  /** Its two ends, along the rows. */
  low: number;
  high: number;
  lines: Stood[][];
}

/** Lines whose fronts look onto the same strip of floor share its aisle: two lines that face each other, mostly. */
function aisles(lines: ReadonlyArray<Stood[]>, vents: ReadonlyArray<{ x: number; z: number }>): Aisle[] {
  const out: Aisle[] = [];
  for (const line of lines) {
    const { fx, fz } = line[0]!;
    const alongX = Math.abs(fz) > Math.abs(fx);
    // the vents straight ahead of the fronts, if the aisle has any
    let ahead = 0.3;
    let found = Infinity;
    for (const r of line) {
      const [px, pz] = [r.box.x + fx * (r.box.depth / 2), r.box.z + fz * (r.box.depth / 2)];
      for (const v of vents) {
        const along = (v.x - px) * fx + (v.z - pz) * fz;
        const aside = Math.abs((v.x - px) * fz - (v.z - pz) * fx);
        if (along > 0 && along < 2 && aside < 0.5 && along < found) found = ahead = along;
      }
    }
    const mid = line[Math.floor(line.length / 2)]!;
    const across = acrossOf(alongX, mid.box.x + fx * (mid.box.depth / 2 + ahead), mid.box.z + fz * (mid.box.depth / 2 + ahead));
    const ends = line.flatMap((r) => [alongOf(alongX, r.box.x, r.box.z) - r.box.width / 2, alongOf(alongX, r.box.x, r.box.z) + r.box.width / 2]);
    const [low, high] = [Math.min(...ends), Math.max(...ends)];
    const same = out.find((a) => a.alongX === alongX && Math.abs(a.across - across) < 0.9 && high >= a.low - 2 && low <= a.high + 2);
    if (same) {
      same.low = Math.min(same.low, low);
      same.high = Math.max(same.high, high);
      same.lines.push(line);
    } else out.push({ alongX, across, low, high, lines: [line] });
  }
  return out;
}

/**
 * Where the air is expected to go, worked out from where the cooling units, the floor vents and the racks stand and which way
 * the racks face. It is not measured and not a flow calculation. Empty without a cooling unit or without racks.
 *
 * Few lines, so a full room stays readable: one cold line under each aisle, with a few short branches up into the rack
 * fronts, and one hot line over each line of racks.
 */
export function airPaths(scene: Pick<Scene, "objects" | "grid" | "vents">): AirPaths {
  const { grid } = scene;
  const floor = floorSize(grid);
  const stood = scene.objects.flatMap((o) => {
    const box = o.itemClass === "sensor" ? null : objectBox(o, grid);
    return box ? [stand(o, box)] : [];
  });
  const cracs = stood.filter((s) => s.o.itemClass === "crac");
  const racks = stood.filter((s) => s.o.rack && s.o.status === "installed");
  const out: AirPaths = { cold: [], hot: [] };
  if (cracs.length === 0 || racks.length === 0) return out;

  const vents = (scene.vents ?? []).map((v) => ({ x: (v.col + 0.5) * grid.tileSizeM - floor.width / 2, z: (v.row + 0.5) * grid.tileSizeM - floor.depth / 2 }));
  /** The cooling unit nearest to a stretch that runs along the rows. */
  const nearest = (alongX: boolean, across: number, low: number, high: number) => {
    const far = (c: Stood) => Math.hypot(alongOf(alongX, c.box.x, c.box.z) - clamp(alongOf(alongX, c.box.x, c.box.z), low, high), acrossOf(alongX, c.box.x, c.box.z) - across);
    return cracs.reduce((a, b) => (far(a) <= far(b) ? a : b));
  };
  const over = Math.max(...racks.map((r) => r.box.height)) + 0.4;
  const lines = rackLines(racks);

  for (const aisle of aisles(lines, vents)) {
    const { alongX, across, low, high } = aisle;
    const c = nearest(alongX, across, low, high);
    const [sx, sz] = [c.box.x + c.fx * (c.box.depth / 2 + 0.05), c.box.z + c.fz * (c.box.depth / 2 + 0.05)];
    // out of the cooling unit, to the aisle, and under it to its far end
    const turn = alongOf(alongX, sx + c.fx * 0.6, sz + c.fz * 0.6);
    const end = Math.abs(high - turn) >= Math.abs(low - turn) ? high : low;
    const way = Math.sign(end - turn) || 1;
    const on = (along: number): AirPoint => {
      const [x, z] = place(alongX, along, across);
      return [x, 0.08, z];
    };
    const trunk: AirPoint[] = [[sx, 0.12, sz], on(turn)];
    if (Math.abs(end - turn) > 0.9) trunk.push(on(turn + way * 0.5));
    trunk.push(on(end));
    out.cold.push(trunk);

    for (const line of aisle.lines) {
      const n = line.length;
      for (const at of spread(n, clamp(Math.round(n / 5), 1, 4))) {
        const r = line[at]!;
        const [fx, fz] = [r.fx, r.fz];
        const [px, pz] = [r.box.x + fx * (r.box.depth / 2), r.box.z + fz * (r.box.depth / 2)];
        const along = alongOf(alongX, px, pz);
        const y = r.box.height * 0.625;
        // off the line under the aisle, the way the air comes, and up into the front
        out.cold.push([on(along - way * 0.6), on(along), [px + fx * 0.36, y * 0.32, pz + fz * 0.36], [px + fx * 0.28, y * 0.88, pz + fz * 0.28], [px - fx * 0.02, y, pz - fz * 0.02]]);
      }
    }
  }

  lines.forEach((line, k) => {
    const first = line[0]!;
    // out of the backs
    const [bx, bz] = [-first.fx, -first.fz];
    const alongX = Math.abs(first.fz) > Math.abs(first.fx);
    const spots = line.map((r) => alongOf(alongX, r.box.x, r.box.z));
    const [low, high] = [Math.min(...spots) - first.box.width / 2, Math.max(...spots) + first.box.width / 2];
    const back = acrossOf(alongX, first.box.x + bx * (first.box.depth / 2 + 0.3), first.box.z + bz * (first.box.depth / 2 + 0.3));
    const c = nearest(alongX, back, low, high);
    const home = alongOf(alongX, c.box.x, c.box.z);
    // from the rack farthest from the cooling unit, over the whole line, to it
    const r = line.reduce((a, b) => (Math.abs(alongOf(alongX, a.box.x, a.box.z) - home) >= Math.abs(alongOf(alongX, b.box.x, b.box.z) - home) ? a : b));
    const [px, pz] = [r.box.x + bx * (r.box.depth / 2 + 0.02), r.box.z + bz * (r.box.depth / 2 + 0.02)];
    const from = alongOf(alongX, px, pz);
    const near = Math.abs(low - home) <= Math.abs(high - home) ? low : high;
    const top = over + (k % 2) * 0.35;
    const y = r.box.height * 0.625;
    const up = (along: number): AirPoint => {
      const [x, z] = place(alongX, along, back);
      return [x, top, z];
    };
    const [tx, tz] = [c.box.x + c.fx * 0.1, c.box.z + c.fz * 0.1];
    // two thirds of the way along the cooling unit's own line, a step out from it
    const [ux, uz] = [c.fz, -c.fx];
    const [nx, , nz] = up(near);
    const slide = (((nx - tx) * ux + (nz - tz) * uz) * 2) / 3;
    const path: AirPoint[] = [
      [px, y, pz],
      [px + bx * 0.28, (y + top) / 2, pz + bz * 0.28],
    ];
    if (Math.abs(near - from) > 1.2) path.push(up(from + Math.sign(near - from) * 0.6));
    path.push(up(near), [tx + c.fx * 0.7 + ux * slide, top + 0.05, tz + c.fz * 0.7 + uz * slide], [tx, c.box.height + 0.15, tz]);
    out.hot.push(path);
  });
  return out;
}

/** Whether a room has what the expected airflow needs: a cooling unit and a rack. */
export function hasAirflow(objects: ReadonlyArray<SceneObject>): boolean {
  return objects.some((o) => o.itemClass === "crac" && o.gridCol !== null) && objects.some((o) => o.rack && o.gridCol !== null && o.status === "installed");
}
