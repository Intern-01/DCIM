import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import type { Mesh, MeshBasicMaterial, SpriteMaterial, Texture } from "three";

import { alarmSignTexture } from "../three/labels";

/** Height of the alarm sign in metres. */
export const SIGN_SIZE = 0.62;
/** Seconds from one movement to the next, and how long the sign rattles and the ring grows in each. Between them nothing is drawn. */
const CYCLE = 2.6;
const RATTLE = 0.45;
const RING = 1.1;

const inCycle = () => (performance.now() / 1000) % CYCLE;
const stands = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The scene is drawn on demand: this asks for pictures during the first `seconds` of every cycle, and one more for the state of rest. */
function useBursts(seconds: number, everyMs: number) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidate();
    if (stands()) return;
    let timer = 0;
    const tick = () => {
      invalidate();
      const at = inCycle();
      timer = window.setTimeout(tick, at < seconds ? everyMs : (CYCLE - at) * 1000 + 5);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [invalidate, seconds, everyMs]);
}

let sign: Texture | null = null;
/** One warning sign shared by every alarm; it is small and lives as long as the page. */
function signMap(): Texture {
  return (sign ??= alarmSignTexture());
}

/**
 * The sign over equipment with an active alarm: a red warning triangle that always faces the viewer and gives a small rattle
 * every few seconds. With reduced motion it stands still.
 */
export function AlarmSign({ y }: { y: number }) {
  useBursts(RATTLE, 16);
  const material = useRef<SpriteMaterial>(null);
  const map = signMap();
  useFrame(() => {
    if (!material.current) return;
    const t = inCycle();
    material.current.rotation = !stands() && t < RATTLE ? Math.sin(t * Math.PI * 2 * 7) * (1 - t / RATTLE) * 0.1 : 0;
  });
  return (
    <sprite position={[0, y, 0]} scale={SIGN_SIZE} renderOrder={5}>
      <spriteMaterial ref={material} map={map} transparent depthWrite={false} toneMapped={false} />
    </sprite>
  );
}

/** Ring that grows and fades around an alarming sensor ball. */
export function PinPulse({ y, color }: { y: number; color: string }) {
  useBursts(RING, 50);
  const mesh = useRef<Mesh>(null);
  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const t = inCycle() / RING;
    m.visible = !stands() && t < 1;
    m.scale.setScalar(1 + 1.6 * t);
    (m.material as MeshBasicMaterial).opacity = Math.max(0, 0.65 * (1 - t));
  });
  return (
    <mesh ref={mesh} position={[0, y, 0]}>
      <sphereGeometry args={[0.08, 20, 14]} />
      <meshBasicMaterial color={color} transparent opacity={0.6} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}
