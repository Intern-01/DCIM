import { RoundedBox } from "../three/RoundedBox";
import { useEffect, useMemo } from "react";
import { BoxGeometry, ExtrudeGeometry, Float32BufferAttribute, Path, Shape } from "three";
import type { CanvasTexture, Texture } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { louvreTexture, makerTexture, plinthTexture, roofTexture } from "../three/cabinets";
import type { Finish, Roof } from "../three/cabinets";

export const HALF_PI = Math.PI / 2;
/** Height of the plinth and of the strip over the doors. */
export const PLINTH = 0.09;
export const HEAD = 0.1;
/** Thickness of a door, how far the frame stands behind the front, and the gap round every door. */
export const DOOR = 0.032;
export const FRAME_BACK = 0.04;
export const GAP = 0.005;
/** Depth of the head strips at the front and back; the roof lies between them. */
const HEAD_DEPTH = 0.06;

export function useDisposable<T extends { dispose: () => void } | null>(value: T): T {
  useEffect(() => () => value?.dispose(), [value]);
  return value;
}

export interface CabinetProps {
  width: number;
  depth: number;
  height: number;
  make: string | null;
  /** Seen from near: finer drawings, and the roof is shown. The room view writes the name on the roof instead. */
  near: boolean;
}

/** A flat drawing on a surface. */
export function Decal({ map, size, at, side = 0, metal = 0.25, rough = 0.5, glow = 0, clear = false }: { map: Texture; size: [number, number]; at: [number, number, number]; side?: number; metal?: number; rough?: number; glow?: number; clear?: boolean }) {
  return (
    <mesh position={at} rotation={[0, side, 0]}>
      <planeGeometry args={size} />
      <meshStandardMaterial map={map} roughness={rough} metalness={metal} emissiveMap={glow > 0 ? map : null} emissive={glow > 0 ? "#ffffff" : "#000000"} emissiveIntensity={glow} transparent={clear} depthWrite={!clear} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
    </mesh>
  );
}

/** Swing handle in its dish, with the lock under it. */
export function Handle({ x, y, z, light }: { x: number; y: number; z: number; light: boolean }) {
  return (
    <group position={[x, y, z]}>
      <RoundedBox args={[0.034, 0.21, 0.008]} radius={0.003} smoothness={2}>
        <meshStandardMaterial color="#0c0d0f" roughness={0.45} metalness={0.4} />
      </RoundedBox>
      <RoundedBox args={[0.019, 0.135, 0.016]} radius={0.006} smoothness={3} position={[0, 0.026, 0.01]}>
        <meshStandardMaterial color={light ? "#3c4146" : "#8d9399"} roughness={0.3} metalness={0.85} />
      </RoundedBox>
      <mesh position={[0, -0.072, 0.006]} rotation={[HALF_PI, 0, 0]}>
        <cylinderGeometry args={[0.0095, 0.0095, 0.008, 20]} />
        <meshStandardMaterial color="#b9bec3" roughness={0.25} metalness={0.9} />
      </mesh>
    </group>
  );
}

export function Hinges({ x, z, from, to, color }: { x: number; z: number; from: number; to: number; color: string }) {
  return [0.1, 0.5, 0.9].map((f) => (
    <mesh key={f} position={[x, from + (to - from) * f, z]}>
      <cylinderGeometry args={[0.0055, 0.0055, 0.07, 10]} />
      <meshStandardMaterial color={color} roughness={0.4} metalness={0.7} />
    </mesh>
  ));
}

/** Red emergency-off button in its yellow collar. */
export function StopButton({ x, y, z }: { x: number; y: number; z: number }) {
  return (
    <group position={[x, y, z]} rotation={[HALF_PI, 0, 0]}>
      <mesh>
        <cylinderGeometry args={[0.021, 0.021, 0.006, 28]} />
        <meshStandardMaterial color="#d9a90f" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.01, 0]}>
        <cylinderGeometry args={[0.0135, 0.0145, 0.016, 28]} />
        <meshStandardMaterial color="#a81a14" roughness={0.35} />
      </mesh>
    </group>
  );
}

/** Quarter-turn fasteners in the corners of a cover. */
export function Fasteners({ w, h, y, z }: { w: number; h: number; y: number; z: number }) {
  return [-1, 1].flatMap((sx) =>
    [-1, 1].map((sy) => (
      <mesh key={`${sx}${sy}`} position={[sx * (w / 2 - 0.026), y + sy * (h / 2 - 0.026), z]} rotation={[HALF_PI, 0, 0]}>
        <cylinderGeometry args={[0.0075, 0.0075, 0.004, 16]} />
        <meshStandardMaterial color="#7f868c" roughness={0.35} metalness={0.85} />
      </mesh>
    )),
  );
}

/** Door frame with a window cut in it, its edges rounded over. */
export function useWindowFrame(w: number, h: number, stile: number, top: number, bottom: number) {
  return useDisposable(
    useMemo(() => {
      const b = 0.004;
      const shape = new Shape();
      shape.moveTo(-w / 2 + b, -h / 2 + b).lineTo(w / 2 - b, -h / 2 + b).lineTo(w / 2 - b, h / 2 - b).lineTo(-w / 2 + b, h / 2 - b).closePath();
      const hole = new Path();
      const [x0, x1, y0, y1] = [-w / 2 + stile, w / 2 - stile, -h / 2 + bottom, h / 2 - top];
      hole.moveTo(x0, y0).lineTo(x0, y1).lineTo(x1, y1).lineTo(x1, y0).closePath();
      shape.holes.push(hole);
      return new ExtrudeGeometry(shape, { depth: DOOR - b * 2, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 3 });
    }, [w, h, stile, top, bottom]),
  );
}

/** Width of a drawing that is `h` high. */
export function widthFor(map: CanvasTexture, h: number): number {
  return (h * map.image.width) / map.image.height;
}

/** Tilted steel blades across an opening, all in one piece; each fades into the shade at its inner edge. */
export function useBlades(w: number, h: number, pitch: number) {
  return useDisposable(
    useMemo(() => {
      const count = Math.max(1, Math.floor(h / pitch));
      const step = h / count;
      const chord = step * 0.8;
      const blades = Array.from({ length: count }, (_, k) => {
        const blade = new BoxGeometry(w, 0.0035, chord);
        const at = blade.getAttribute("position");
        const tone = Array.from({ length: at.count }, (_, i) => (at.getZ(i) > 0 ? 1 : 0.12)).flatMap((t) => [t, t, t]);
        blade.setAttribute("color", new Float32BufferAttribute(tone, 3));
        return blade.rotateX(0.85).translate(0, -h / 2 + (k + 0.5) * step, 0);
      });
      const merged = mergeGeometries(blades);
      blades.forEach((b) => b.dispose());
      return merged;
    }, [w, h, pitch]),
  );
}

/** A louvred opening in its frame, facing +z with its back on z = 0. What is behind the blades is dark, or a drawing. */
export function Grille({ w, h, border = 0.04, pitch = 0.045, paint, blade = paint.body, behind = null }: { w: number; h: number; border?: number; pitch?: number; paint: Finish; blade?: string; behind?: Texture | null }) {
  const frame = useWindowFrame(w, h, border, border, border);
  const blades = useBlades(w - border * 2, h - border * 2, pitch);
  return (
    <>
      <mesh position={[0, 0, 0.001]}>
        <planeGeometry args={[w - border, h - border]} />
        {behind ? <meshStandardMaterial map={behind} roughness={0.9} /> : <meshStandardMaterial color="#050607" roughness={0.95} />}
      </mesh>
      <mesh geometry={blades} position={[0, 0, DOOR / 2]}>
        <meshStandardMaterial vertexColors color={blade} roughness={0.5} metalness={paint.metal} />
      </mesh>
      <mesh geometry={frame} position={[0, 0, 0.004]} receiveShadow>
        <meshStandardMaterial color={paint.body} roughness={0.48} metalness={paint.metal} />
      </mesh>
    </>
  );
}

/** What the indoor cabinets share: plinth, frame, head strip with the maker's name, and the covers on the sides. */
export function Shell({ width, depth, height, make, near, paint, roof: roofKind, head = "#22262a", louvres = 0.3 }: CabinetProps & { paint: Finish; roof: Roof; head?: string; louvres?: number }) {
  const { body, light, metal } = paint;
  const headIsLight = head === body;
  const sideH = height - PLINTH - 0.03;
  const sideD = depth - 0.09;
  const scale = near ? 600 : 260;
  const cover = useDisposable(useMemo(() => louvreTexture(sideD, sideH, scale, paint, louvres), [sideD, sideH, scale, paint, louvres]));
  const plinth = useDisposable(useMemo(() => plinthTexture(width - 0.03, PLINTH), [width]));
  const roof = useDisposable(useMemo(() => (near ? roofTexture(roofKind, paint, width - 0.03, depth - HEAD_DEPTH * 2 - 0.02, 600) : null), [near, roofKind, paint, width, depth]));
  const maker = useDisposable(useMemo(() => (make ? makerTexture(make, headIsLight ? "#24282b" : "#e4e7ea") : null), [make, headIsLight]));
  const letters = maker ? Math.min(widthFor(maker, 0.036), width * 0.6) : 0;
  return (
    <>
      <mesh position={[0, PLINTH / 2, -0.01]} castShadow>
        <boxGeometry args={[width - 0.03, PLINTH, depth - 0.05]} />
        <meshStandardMaterial color="#0d0e10" roughness={0.7} metalness={0.2} />
      </mesh>
      <Decal map={plinth} size={[width - 0.03, PLINTH]} at={[0, PLINTH / 2, depth / 2 - 0.034]} />
      {/* the frame the doors hang on; it shows in the gaps between them */}
      <RoundedBox args={[width - 0.012, height - PLINTH, depth - FRAME_BACK * 2]} radius={0.008} smoothness={3} position={[0, PLINTH + (height - PLINTH) / 2, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={light ? "#8b9092" : "#0b0c0e"} roughness={0.55} metalness={metal} />
      </RoundedBox>
      {[1, -1].map((s) => (
        <RoundedBox key={s} args={[width, HEAD, HEAD_DEPTH]} radius={0.007} smoothness={3} position={[0, height - HEAD / 2, s * (depth / 2 - HEAD_DEPTH / 2)]} castShadow>
          <meshStandardMaterial color={head} roughness={headIsLight ? 0.48 : 0.28} metalness={headIsLight ? metal : 0.35} />
        </RoundedBox>
      ))}
      {/* roof sheet between the head strips */}
      <RoundedBox args={[width - 0.002, 0.03, depth - HEAD_DEPTH * 2 + 0.004]} radius={0.004} smoothness={3} position={[0, height - 0.0155, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={body} roughness={0.5} metalness={metal} />
      </RoundedBox>
      {roof ? (
        <mesh position={[0, height + 0.0005, 0]} rotation={[-HALF_PI, 0, 0]}>
          <planeGeometry args={[width - 0.03, depth - HEAD_DEPTH * 2 - 0.02]} />
          <meshStandardMaterial map={roof} roughness={0.55} metalness={metal} />
        </mesh>
      ) : null}
      {maker ? <Decal map={maker} size={[letters, 0.036]} at={[-width / 2 + 0.04 + letters / 2, height - HEAD * 0.62, depth / 2 + 0.0008]} clear glow={0.25} /> : null}
      {[-1, 1].map((s) => (
        <group key={s} rotation={[0, s * HALF_PI, 0]}>
          <RoundedBox args={[sideD, sideH, 0.012]} radius={0.004} smoothness={2} position={[0, PLINTH + sideH / 2, width / 2 - 0.006]} receiveShadow>
            <meshStandardMaterial color={body} roughness={0.5} metalness={metal} />
          </RoundedBox>
          <Decal map={cover} size={[sideD - 0.01, sideH - 0.01]} at={[0, PLINTH + sideH / 2, width / 2 + 0.0008]} metal={metal} />
          {near ? <Fasteners w={sideD} h={sideH} y={PLINTH + sideH / 2} z={width / 2 + 0.001} /> : null}
        </group>
      ))}
    </>
  );
}
