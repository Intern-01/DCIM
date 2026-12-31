import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { CurvePath, CylinderGeometry, LineCurve3, Matrix4, Quaternion, Vector3 } from "three";

import type { Box3 } from "../scene3d";
import { Instances } from "../three/Instances";

import { Flow } from "./Flow";
import { FEED_COLOR } from "./PowerPathBox";

const ROD = new CylinderGeometry(1, 1, 1, 8);
const UP = new Vector3(0, 1, 0);
/** Above this many runs they are drawn thinner. */
const MANY_RUNS = 12;

/** One run of the power path between two things that stand on the floor. */
export interface PowerRun {
  from: Box3;
  to: Box3;
  feed: string;
  /** Along the room first, then across it; the other way round otherwise. */
  alongFirst: boolean;
}

/** Height of the runs of feed A above the floor; B runs a little higher, so the two never lie in each other. */
export function runHeight(boxes: ReadonlyArray<Box3>): number {
  return Math.max(2.7, ...boxes.map((b) => b.height + 0.5));
}

/** The corners of one run: up from the source, straight over the equipment, down to what it feeds. Not the real cable route. */
export function runCorners(run: PowerRun, heightA: number): Vector3[] {
  const b = run.feed === "B";
  const o = b ? 0.13 : -0.13;
  const y = heightA + (b ? 0.15 : 0);
  const { from: s, to: d } = run;
  const turn = run.alongFirst ? new Vector3(s.x + o, y, d.z + o) : new Vector3(d.x + o, y, s.z + o);
  return [new Vector3(s.x + o, s.height, s.z + o), new Vector3(s.x + o, y, s.z + o), turn, new Vector3(d.x + o, y, d.z + o), new Vector3(d.x + o, d.height, d.z + o)];
}

/**
 * The runs that carry the moving arrows. Runs from one source to things that stand in one line lie in each other as far as
 * the nearer one: only the one that goes farthest, each way, has arrows, so the twenty racks of a row share one line of them.
 */
export function arrowRuns(runs: ReadonlyArray<PowerRun>): PowerRun[] {
  const reach = (r: PowerRun) => Math.abs(r.alongFirst ? r.to.x - r.from.x : r.to.z - r.from.z);
  const farthest = new Map<string, PowerRun>();
  for (const run of runs) {
    const { from: s, to: d } = run;
    // the line the run ends on, and the way it goes along it
    const [line, along] = run.alongFirst ? [d.z, d.x - s.x] : [d.x, d.z - s.z];
    const key = [run.feed, run.alongFirst, s.x, s.z, Math.round(line * 10), Math.sign(along)].join("|");
    const kept = farthest.get(key);
    if (!kept || reach(run) > reach(kept)) farthest.set(key, run);
  }
  return [...farthest.values()];
}

/** The power path over the equipment: feed A in blue, feed B in violet, with arrows that move the way the power goes. */
export function PowerLines({ runs }: { runs: ReadonlyArray<PowerRun> }) {
  const invalidate = useThree((s) => s.invalidate);
  const key = JSON.stringify(runs);
  const drawn = useMemo(() => {
    const list = JSON.parse(key) as PowerRun[];
    const heightA = runHeight(list.flatMap((r) => [r.from, r.to]));
    const many = list.length > MANY_RUNS;
    const radius = many ? 0.035 : 0.055;
    const turn = new Quaternion();
    return ["A", "B"].flatMap((feed) => {
      const own = list.filter((r) => r.feed === feed);
      if (own.length === 0) return [];
      const rods: Matrix4[] = [];
      const withArrows = new Set(arrowRuns(own));
      const curves = own.map((run) => {
        const corners = runCorners(run, heightA);
        const path = new CurvePath<Vector3>();
        for (let i = 1; i < corners.length; i++) {
          const [a, b] = [corners[i - 1]!, corners[i]!];
          const length = a.distanceTo(b);
          if (length < 0.01) continue;
          path.add(new LineCurve3(a, b));
          rods.push(new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), turn.setFromUnitVectors(UP, b.clone().sub(a).normalize()).clone(), new Vector3(radius, length, radius)));
        }
        return path;
      });
      return [{ feed, rods, curves: curves.filter((c, k) => c.curves.length > 0 && withArrows.has(own[k]!)) }];
    });
  }, [key]);
  useEffect(() => invalidate(), [drawn, invalidate]);
  return drawn.map(({ feed, rods, curves }) => (
    <group key={feed}>
      <Instances places={rods} geometry={ROD} frustumCulled={false} renderOrder={7}>
        <meshBasicMaterial color={FEED_COLOR[feed]} toneMapped={false} />
      </Instances>
      {curves.length > 0 ? <Flow curves={curves} color={FEED_COLOR[feed]!} gap={2.4} speed={1.6} size={1.5} /> : null}
    </group>
  ));
}
