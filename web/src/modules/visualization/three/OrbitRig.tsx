import { OrbitControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useImperativeHandle, useRef } from "react";
import type { ComponentRef, Ref } from "react";
import { MathUtils, Spherical, Vector3 } from "three";

import { shortestTurn } from "../scene3d";

export interface RigApi {
  /** Turn the camera to these angles (degrees); the distance and the look-at point return to the defaults unless `keep` is set. */
  goTo: (azimuthDeg: number, polarDeg: number, keep?: boolean) => void;
  /** Turn by a step (degrees). */
  orbit: (azimuthDeg: number, polarDeg: number) => void;
  /** Multiply the distance: < 1 moves closer. */
  zoom: (factor: number) => void;
}

interface OrbitRigProps {
  ref?: Ref<RigApi>;
  /** Point the camera looks at by default. */
  target: [number, number, number];
  /** Default distance from the target. */
  distance: number;
  /** Start direction in degrees. */
  azimuthDeg: number;
  polarDeg: number;
  /** Lowest camera angle in degrees from straight down (88 = just above the floor, 180 = free). */
  maxPolarDeg?: number;
  enablePan?: boolean;
  /** Slow 360° turn until the user grabs the view. */
  spin?: boolean;
}

interface Goal {
  azimuth: number;
  polar: number;
  distance: number;
  target: Vector3;
}

const MIN_POLAR = 0.0005;

/**
 * Orbit camera: left-drag turns 360°, right-drag or Shift-drag pans, wheel zooms, one finger turns and two fingers pan / pinch.
 * Buttons and keys drive it through `RigApi`; those moves are eased.
 */
export function OrbitRig({ ref, target, distance, azimuthDeg, polarDeg, maxPolarDeg = 88, enablePan = true, spin = false }: OrbitRigProps) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const goal = useRef<Goal | null>(null);
  const maxPolar = MathUtils.degToRad(maxPolarDeg);
  const home = useRef({ target, distance });
  useEffect(() => {
    home.current = { target, distance };
  });

  // Start position; set again when the room (and with it the default distance) changes.
  const [tx, ty, tz] = target;
  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    goal.current = null;
    c.target.set(tx, ty, tz);
    camera.position.setFromSpherical(new Spherical(distance, Math.max(MIN_POLAR, MathUtils.degToRad(polarDeg)), MathUtils.degToRad(azimuthDeg))).add(c.target);
    c.update();
    invalidate();
  }, [camera, invalidate, tx, ty, tz, distance, azimuthDeg, polarDeg]);

  useImperativeHandle(ref, () => {
    const current = (): Goal => {
      const c = controls.current!;
      return goal.current ?? { azimuth: c.getAzimuthalAngle(), polar: c.getPolarAngle(), distance: c.getDistance(), target: c.target.clone() };
    };
    const set = (next: Goal) => {
      goal.current = { ...next, polar: MathUtils.clamp(next.polar, MIN_POLAR, maxPolar), distance: MathUtils.clamp(next.distance, home.current.distance * 0.08, home.current.distance * 3) };
      invalidate();
    };
    return {
      goTo: (az, polar, keep) => {
        if (!controls.current) return;
        const now = current();
        set({ azimuth: MathUtils.degToRad(az), polar: MathUtils.degToRad(polar), distance: keep ? now.distance : home.current.distance, target: keep ? now.target : new Vector3(...home.current.target) });
      },
      orbit: (az, polar) => {
        if (!controls.current) return;
        const now = current();
        set({ ...now, azimuth: now.azimuth + MathUtils.degToRad(az), polar: now.polar + MathUtils.degToRad(polar) });
      },
      zoom: (factor) => {
        if (!controls.current) return;
        const now = current();
        set({ ...now, distance: now.distance * factor });
      },
    };
  }, [invalidate, maxPolar]);

  useFrame((_, dt) => {
    const g = goal.current;
    const c = controls.current;
    if (!g || !c) return;
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 10);
    const azimuth = c.getAzimuthalAngle();
    const polar = c.getPolarAngle();
    const dist = c.getDistance();
    const turn = shortestTurn(azimuth, g.azimuth);
    const done = Math.abs(turn) < 0.002 && Math.abs(g.polar - polar) < 0.002 && Math.abs(g.distance - dist) < g.distance * 0.002 && c.target.distanceTo(g.target) < 0.005;
    const t = done ? 1 : k;
    c.target.lerp(g.target, t);
    camera.position.setFromSpherical(new Spherical(dist + (g.distance - dist) * t, Math.max(MIN_POLAR, polar + (g.polar - polar) * t), azimuth + turn * t)).add(c.target);
    c.update();
    if (done) goal.current = null;
    else invalidate();
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.12}
      enablePan={enablePan}
      screenSpacePanning={false}
      minPolarAngle={0}
      maxPolarAngle={maxPolar}
      minDistance={distance * 0.08}
      maxDistance={distance * 3}
      autoRotate={spin}
      autoRotateSpeed={1.4}
      onStart={() => {
        goal.current = null;
      }}
    />
  );
}
