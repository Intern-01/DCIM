import type { ThreeElements, ThreeEvent } from "@react-three/fiber";
import { useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Color, Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { BufferGeometry, InstancedMesh } from "three";

const quarter = new Quaternion();
const turn = new Euler();
const from = new Vector3();
const by = new Vector3();

/** A place on the floor: `x`, `z` in metres, turned `rotationY` about the upright axis. */
export function standing(x: number, z: number, rotationY: number): Matrix4 {
  return new Matrix4().compose(from.set(x, 0, z), quarter.setFromEuler(turn.set(0, rotationY, 0)), by.set(1, 1, 1));
}

/** A part of something that stands at `base`: moved, turned and scaled within it. */
export function partOf(base: Matrix4, position: [number, number, number], rotation: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]): Matrix4 {
  return new Matrix4().compose(from.set(...position), quarter.setFromEuler(turn.set(...rotation)), by.set(...scale)).premultiply(base);
}

type InstancesProps = Omit<ThreeElements["instancedMesh"], "args" | "ref" | "geometry" | "children" | "onPointerOver" | "onPointerOut" | "onClick"> & {
  /** One copy is drawn at each place. */
  places: ReadonlyArray<Matrix4>;
  geometry: BufferGeometry;
  /** Own colour of every copy; it multiplies the material's. */
  colors?: ReadonlyArray<string>;
  /** The mouse on copy `k`, or on none. Without these the mouse passes through. */
  onHover?: (k: number | null) => void;
  onPick?: (k: number) => void;
  /** The material. */
  children: ReactNode;
};

/** Many copies of one shape, drawn in one go. Drawn one by one, a floor of racks takes thousands of commands a frame. */
export function Instances({ places, geometry, colors, onHover, onPick, children, ...mesh }: InstancesProps) {
  const ref = useRef<InstancedMesh>(null);
  const count = places.length;
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    places.forEach((p, k) => m.setMatrixAt(k, p));
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [places, count]);
  const tones = colors?.join();
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m || tones === undefined || tones === "") return;
    const c = new Color();
    tones.split(",").forEach((t, k) => m.setColorAt(k, c.set(t)));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [tones, count]);
  if (count === 0) return null;
  const mouse = onHover
    ? {
        onPointerOver: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          onHover(e.instanceId ?? null);
        },
        onPointerOut: () => onHover(null),
        onClick: (e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          if (e.delta < 5 && e.instanceId !== undefined) onPick?.(e.instanceId);
        },
      }
    : {};
  return (
    <instancedMesh key={count} ref={ref} args={[undefined, undefined, count]} geometry={geometry} {...mesh} {...mouse}>
      {children}
    </instancedMesh>
  );
}
