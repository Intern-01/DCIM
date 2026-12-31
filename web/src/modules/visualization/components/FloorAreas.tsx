import { useEffect, useMemo } from "react";
import type { Texture } from "three";

import type { Scene, SceneArea } from "../api";
import { areaNameSpot, areaWalls, hasTwoLeaves } from "../areas";
import type { DoorGap, WallPiece } from "../areas";
import { floorSize } from "../scene3d";
import { standing } from "../three/Instances";
import { areaNameTexture, fenceTexture } from "../three/labels";
import { Repeated } from "../three/Repeated";

import { FLOOR_ORDER, PAINT } from "./floorOrder";

const HALF_PI = Math.PI / 2;
/** Walls are cut off at this height, as in an architect's model, so the equipment behind them stays in sight. */
const WALL_HEIGHT = 1.15;
const WALL_THICKNESS = 0.12;
const FENCE_HEIGHT = 1.6;
const POST_EVERY = 2.4;
/** The walls and fences are built where they stand. */
const HERE = [standing(0, 0, 0)];

function useDisposed<T extends Texture>(texture: T): T {
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

/** Centre and turn of a straight piece, with its length along local X. */
function placeOf(p: WallPiece, width: number, depth: number) {
  const middle = (p.from + p.to) / 2;
  return {
    position: [(p.across ? middle : p.at) - width / 2, 0, (p.across ? p.at : middle) - depth / 2] as const,
    rotation: [0, p.across ? 0 : -HALF_PI, 0] as const,
    length: p.to - p.from,
  };
}

function Wall({ piece, width, depth }: { piece: WallPiece; width: number; depth: number }) {
  const { position, rotation, length } = placeOf(piece, width, depth);
  // half a wall longer at each end, so corners close
  const long = length + WALL_THICKNESS;
  return (
    <group position={position} rotation={rotation}>
      <mesh position={[0, WALL_HEIGHT / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[long, WALL_HEIGHT, WALL_THICKNESS]} />
        <meshStandardMaterial color="#d9d7d1" roughness={0.92} metalness={0} />
      </mesh>
      <mesh position={[0, 0.05, 0]}>
        <boxGeometry args={[long + 0.012, 0.1, WALL_THICKNESS + 0.024]} />
        <meshStandardMaterial color="#5b6167" roughness={0.8} metalness={0} />
      </mesh>
      <mesh position={[0, WALL_HEIGHT + 0.012, 0]}>
        <boxGeometry args={[long + 0.02, 0.024, WALL_THICKNESS + 0.02]} />
        <meshStandardMaterial color="#79818a" roughness={0.7} metalness={0.1} />
      </mesh>
    </group>
  );
}

/** A steel door standing open, between its two posts; a wide one has two leaves. */
function Door({ gap, width, depth }: { gap: DoorGap; width: number; depth: number }) {
  const { position, rotation, length } = placeOf(gap, width, depth);
  // local +Z is towards higher rows for a wall running across, and towards lower columns for one running down
  const swing = gap.across ? gap.swing : -gap.swing;
  const double = hasTwoLeaves(gap);
  const leaf = double ? length / 2 : length;
  return (
    <group position={position} rotation={rotation}>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(s * length) / 2, WALL_HEIGHT / 2 + 0.03, 0]} castShadow>
          <boxGeometry args={[0.07, WALL_HEIGHT + 0.06, WALL_THICKNESS + 0.05]} />
          <meshStandardMaterial color="#4c555e" roughness={0.45} metalness={0.5} />
        </mesh>
      ))}
      {(double ? [-1, 1] : [-1]).map((s) => (
        <group key={s} position={[s * (length / 2 - 0.05), 0, swing * 0.06]} rotation={[0, s * swing * HALF_PI * 0.92, 0]}>
          <mesh position={[(-s * (leaf - 0.08)) / 2, WALL_HEIGHT / 2, 0]} castShadow>
            <boxGeometry args={[leaf - 0.08, WALL_HEIGHT - 0.02, 0.045]} />
            <meshStandardMaterial color="#8593a0" roughness={0.5} metalness={0.35} />
          </mesh>
          <mesh position={[-s * (leaf - 0.18), 1.02, 0]}>
            <boxGeometry args={[0.12, 0.024, 0.13]} />
            <meshStandardMaterial color="#d8dde2" roughness={0.3} metalness={0.8} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Fence({ piece, width, depth }: { piece: WallPiece; width: number; depth: number }) {
  const { position, rotation, length } = placeOf(piece, width, depth);
  const wire = useDisposed(useMemo(() => fenceTexture(length, FENCE_HEIGHT), [length]));
  const bays = Math.max(1, Math.round(length / POST_EVERY));
  return (
    <group position={position} rotation={rotation}>
      {Array.from({ length: bays + 1 }, (_, k) => (
        <mesh key={k} position={[-length / 2 + (k * length) / bays, FENCE_HEIGHT / 2 + 0.03, 0]} castShadow>
          <cylinderGeometry args={[0.032, 0.032, FENCE_HEIGHT + 0.06, 10]} />
          <meshStandardMaterial color="#8d959c" roughness={0.4} metalness={0.7} />
        </mesh>
      ))}
      {[0.06, FENCE_HEIGHT].map((y) => (
        <mesh key={y} position={[0, y, 0]} rotation={[0, 0, HALF_PI]}>
          <cylinderGeometry args={[0.018, 0.018, length, 8]} />
          <meshStandardMaterial color="#8d959c" roughness={0.4} metalness={0.7} />
        </mesh>
      ))}
      <mesh position={[0, FENCE_HEIGHT / 2, 0]}>
        <planeGeometry args={[length, FENCE_HEIGHT]} />
        <meshBasicMaterial map={wire} transparent side={2} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** A gate in a fence: two wire leaves standing open. */
function Gate({ gap, width, depth }: { gap: DoorGap; width: number; depth: number }) {
  const { position, rotation, length } = placeOf(gap, width, depth);
  const swing = gap.across ? gap.swing : -gap.swing;
  const leaf = Math.max(0.2, length / 2 - 0.05);
  const wire = useDisposed(useMemo(() => fenceTexture(leaf, FENCE_HEIGHT - 0.1), [leaf]));
  return (
    <group position={position} rotation={rotation}>
      {[-1, 1].map((s) => (
        <group key={s} position={[(s * length) / 2, 0, swing * 0.04]} rotation={[0, s * swing * HALF_PI * 0.92, 0]}>
          <group position={[(-s * leaf) / 2, 0, 0]}>
            {[-1, 1].map((e) => (
              <mesh key={e} position={[(e * leaf) / 2, FENCE_HEIGHT / 2 + 0.03, 0]} castShadow>
                <cylinderGeometry args={[0.022, 0.022, FENCE_HEIGHT - 0.06, 8]} />
                <meshStandardMaterial color="#8d959c" roughness={0.4} metalness={0.7} />
              </mesh>
            ))}
            {[0.08, FENCE_HEIGHT - 0.02].map((y) => (
              <mesh key={y} position={[0, y, 0]} rotation={[0, 0, HALF_PI]}>
                <cylinderGeometry args={[0.018, 0.018, leaf, 8]} />
                <meshStandardMaterial color="#8d959c" roughness={0.4} metalness={0.7} />
              </mesh>
            ))}
            <mesh position={[0, FENCE_HEIGHT / 2 + 0.03, 0]}>
              <planeGeometry args={[leaf, FENCE_HEIGHT - 0.1]} />
              <meshBasicMaterial map={wire} transparent side={2} depthWrite={false} />
            </mesh>
          </group>
        </group>
      ))}
    </group>
  );
}

function AreaFloor({ area, width, depth }: { area: SceneArea; width: number; depth: number }) {
  const outdoors = area.boundary === "fence";
  const { texture, aspect } = useMemo(() => areaNameTexture(area.name, outdoors ? "#f1f3f5" : "#3f464d"), [area.name, outdoors]);
  useDisposed(texture);
  const spot = areaNameSpot(area);
  const height = Math.min(0.62, spot.roomM / aspect);
  return (
    <>
      {outdoors ? (
        <mesh rotation={[-HALF_PI, 0, 0]} position={[area.leftM + area.lengthM / 2 - width / 2, 0.003, area.topM + area.widthM / 2 - depth / 2]} renderOrder={FLOOR_ORDER.yard} receiveShadow>
          <planeGeometry args={[area.lengthM, area.widthM]} />
          <meshStandardMaterial color="#6f7376" roughness={0.97} metalness={0} {...PAINT} />
        </mesh>
      ) : null}
      <mesh rotation={[-HALF_PI, 0, spot.upright ? HALF_PI : 0]} position={[spot.x - width / 2, 0.008, spot.y - depth / 2]} renderOrder={FLOOR_ORDER.names}>
        <planeGeometry args={[height * aspect, height]} />
        <meshBasicMaterial map={texture} transparent opacity={0.85} toneMapped={false} {...PAINT} />
      </mesh>
    </>
  );
}

/** The parts of a room: their walls and fences with doors, and their names on the floor. */
export function FloorAreas({ areas, grid }: Pick<Scene, "areas" | "grid">) {
  const { width, depth } = floorSize(grid);
  const { pieces, doors } = useMemo(() => areaWalls(areas ?? []), [areas]);
  return (
    <group>
      {(areas ?? []).map((a) => (
        <AreaFloor key={a.id} area={a} width={width} depth={depth} />
      ))}
      <Repeated of={JSON.stringify([pieces, doors, width, depth])} places={HERE}>
        {pieces.map((p) =>
          p.kind === "wall" ? (
            <Wall key={`${p.across}${p.at}${p.from}`} piece={p} width={width} depth={depth} />
          ) : (
            <Fence key={`${p.across}${p.at}${p.from}`} piece={p} width={width} depth={depth} />
          ),
        )}
        {doors.map((d) => {
          const Leaf = d.kind === "wall" ? Door : Gate;
          return <Leaf key={`${d.areaId}-${d.index}`} gap={d} width={width} depth={depth} />;
        })}
      </Repeated>
    </group>
  );
}
