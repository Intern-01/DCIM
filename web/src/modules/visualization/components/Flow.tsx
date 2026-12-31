import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { ConeGeometry, Object3D, TubeGeometry, Vector3 } from "three";
import type { BufferGeometry, Curve, InstancedMesh } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

function useDisposable<T extends { dispose: () => void } | null>(value: T): T {
  useEffect(() => () => value?.dispose(), [value]);
  return value;
}

/** Steps a path is cut into for the arrows to move along, at least; a long path gets one for every 0.15 m, so its bends stay round. */
const STEPS = 60;
const stepsOf = (length: number) => Math.max(STEPS, Math.ceil(length / 0.15));

interface FlowProps {
  curves: ReadonlyArray<Curve<Vector3>>;
  color: string;
  /** Metres between two arrows on a path. */
  gap: number;
  /** Metres an arrow moves in a second. */
  speed: number;
  /** Size of the arrows, 1 = 0.3 m long. */
  size: number;
  /** Opacity of the line along each path; 0 = no line, 1 = a solid one. */
  line?: number;
  /** Half the thickness of that line in metres; a thin one that goes with the arrows' size when left out. */
  lineRadius?: number;
}

/**
 * Arrows that move along paths, all drawn in one command, with a faint line along each path. With reduced motion asked for
 * in the system settings the arrows stand still.
 */
export function Flow({ curves, color, gap, speed, size, line = 0, lineRadius }: FlowProps) {
  const mesh = useRef<InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const cone = useDisposable(
    useMemo(() => {
      const geometry = new ConeGeometry(0.075 * size, 0.3 * size, 10);
      geometry.rotateX(Math.PI / 2);
      return geometry;
    }, [size]),
  );
  const tubes = useDisposable(
    useMemo((): BufferGeometry | null => {
      if (line <= 0 || curves.length === 0) return null;
      const parts = curves.map((c) => new TubeGeometry(c, Math.max(48, Math.ceil(c.getLength() / 0.12)), lineRadius ?? 0.018 * size, 6));
      const merged = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      return merged;
    }, [curves, size, line, lineRadius]),
  );
  const track = useMemo(() => {
    const lengths = curves.map((c) => c.getLength());
    const points = curves.map((c, i) => c.getSpacedPoints(stepsOf(lengths[i]!)));
    const spots: Array<[number, number]> = [];
    curves.forEach((_, i) => {
      const n = Math.max(1, Math.round(lengths[i]! / gap));
      for (let k = 0; k < n; k++) spots.push([i, k / n]);
    });
    return { lengths, points, spots };
  }, [curves, gap]);
  const tools = useMemo(() => ({ at: new Object3D(), ahead: new Vector3() }), []);
  useEffect(() => invalidate(), [track, tubes, color, invalidate]);
  useFrame(({ clock }) => {
    const m = mesh.current;
    if (!m) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = still ? 0 : clock.elapsedTime;
    const { at, ahead } = tools;
    track.spots.forEach(([i, offset], k) => {
      const points = track.points[i]!;
      const u = ((((t * speed) / track.lengths[i]! + offset) % 1) * (points.length - 1.001));
      const a = Math.floor(u);
      at.position.lerpVectors(points[a]!, points[a + 1]!, u - a);
      ahead.copy(at.position).add(points[a + 1]!).sub(points[a]!);
      at.lookAt(ahead);
      at.updateMatrix();
      m.setMatrixAt(k, at.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    if (!still) invalidate();
  });
  if (track.spots.length === 0) return null;
  return (
    <>
      <instancedMesh key={track.spots.length} ref={mesh} args={[undefined, undefined, track.spots.length]} geometry={cone} frustumCulled={false} renderOrder={8}>
        {/* transparent: drawn after the see-through racks, so these do not grey the arrows */}
        <meshBasicMaterial color={color} transparent toneMapped={false} />
      </instancedMesh>
      {tubes ? (
        <mesh geometry={tubes} renderOrder={7}>
          <meshBasicMaterial color={color} transparent opacity={line} depthWrite={line >= 1} toneMapped={false} />
        </mesh>
      ) : null}
    </>
  );
}
