import { useFrame } from "@react-three/fiber";
import type { PerspectiveCamera } from "three";

import { depthRange } from "../scene3d";

/**
 * Fits the camera's depth range to the room at every move. The graphics card spreads a fixed number of depth steps over that
 * range: with a range that starts at the lens, surfaces a few millimetres apart flicker through each other from afar.
 */
export function DepthRange({ width, depth }: { width: number; depth: number }) {
  useFrame(({ camera }) => {
    const c = camera as PerspectiveCamera;
    const { near, far } = depthRange(c.position, width, depth);
    if (Math.abs(near - c.near) < c.near * 0.02 && Math.abs(far - c.far) < c.far * 0.02) return;
    c.near = near;
    c.far = far;
    c.updateProjectionMatrix();
  });
  return null;
}
