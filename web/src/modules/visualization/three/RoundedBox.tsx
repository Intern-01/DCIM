import { useEffect, useMemo } from "react";
import type { ReactNode } from "react";
import type { ThreeElements } from "@react-three/fiber";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

interface Shared {
  geometry: RoundedBoxGeometry;
  users: number;
}

const shapes = new Map<string, Shared>();

/** Counts one more user of a shape; the result lets it go, and the last to do so frees it. */
function hold(key: string, shape: Shared): () => void {
  shapes.set(key, shape);
  shape.users += 1;
  return () => {
    shape.users -= 1;
    if (shape.users > 0) return;
    if (shapes.get(key) === shape) shapes.delete(key);
    shape.geometry.dispose();
  };
}

type RoundedBoxProps = Omit<ThreeElements["mesh"], "args" | "geometry" | "children"> & {
  /** Outside width, height and depth. */
  args: [number, number, number];
  radius: number;
  smoothness: number;
  children: ReactNode;
};

/** A box with its edges rounded over. Boxes of one size share one shape: a floor of equipment has hundreds of a few sizes. */
export function RoundedBox({ args: [width, height, depth], radius, smoothness, children, ...mesh }: RoundedBoxProps) {
  const key = `${width}|${height}|${depth}|${radius}|${smoothness}`;
  const shape = useMemo(() => {
    let found = shapes.get(key);
    if (!found) {
      found = { geometry: new RoundedBoxGeometry(width, height, depth, smoothness, radius), users: 0 };
      shapes.set(key, found);
    }
    return found;
  }, [key, width, height, depth, radius, smoothness]);
  useEffect(() => hold(key, shape), [key, shape]);
  return (
    <mesh geometry={shape.geometry} {...mesh}>
      {children}
    </mesh>
  );
}
