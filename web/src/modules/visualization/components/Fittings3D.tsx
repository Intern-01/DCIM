import { useMemo } from "react";
import type { ReactNode } from "react";

import type { Scene } from "../api";
import { standingFittings } from "../fittings";
import type { FittingKind } from "../fittings";
import { floorSize } from "../scene3d";
import { doorPlateTexture, screenTexture } from "../three/fittingTextures";
import { standing } from "../three/Instances";
import { Repeated } from "../three/Repeated";

import { useDisposable } from "./cabinetParts";

type Vec = [number, number, number];

const HALF_PI = Math.PI / 2;
/** Finishes: how rough and how metallic a surface is. Few of them, so that a room is drawn in few commands. */
const FINISH = { paint: [0.55, 0.25], steel: [0.4, 0.7], matt: [0.9, 0] } as const;
const DARK = "#2b3035";
const CARDBOARD = "#b98d5a";
const PINE = "#c69c63";

function Block({ size, at, color, turn, as = "matt" }: { size: Vec; at: Vec; color: string; turn?: Vec; as?: keyof typeof FINISH }) {
  return (
    <mesh position={at} rotation={turn} castShadow receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={FINISH[as][0]} metalness={FINISH[as][1]} />
    </mesh>
  );
}

function Tube({ r, length, at, color, turn, as = "steel" }: { r: number; length: number; at: Vec; color: string; turn?: Vec; as?: keyof typeof FINISH }) {
  return (
    <mesh position={at} rotation={turn} castShadow receiveShadow>
      <cylinderGeometry args={[r, r, length, r > 0.2 ? 36 : 12]} />
      <meshStandardMaterial color={color} roughness={FINISH[as][0]} metalness={FINISH[as][1]} />
    </mesh>
  );
}

/** Slits for air: thin dark bars one above the other. */
const Slits = ({ w, from, count, z }: { w: number; from: number; count: number; z: number }) =>
  Array.from({ length: count }, (_, i) => <Block key={i} size={[w, 0.014, 0.004]} at={[0, from + i * 0.035, z]} color="#23272b" />);

function Plate({ text, at }: { text: string; at: Vec }) {
  const map = useDisposable(useMemo(() => doorPlateTexture(text), [text]));
  return (
    <mesh position={at}>
      <planeGeometry args={[0.26, 0.13]} />
      <meshStandardMaterial map={map} roughness={0.6} metalness={0} />
    </mesh>
  );
}

/** Screens side by side or above each other that show the same picture. */
function Screens({ size, at, tilt = 0 }: { size: [number, number]; at: ReadonlyArray<Vec>; tilt?: number }) {
  const map = useDisposable(useMemo(() => screenTexture(), []));
  return at.map((p) => (
    <group key={p.join()} position={p} rotation={[tilt, 0, 0]}>
      <Block size={[size[0], size[1], 0.035]} at={[0, 0, -0.019]} color="#15181b" as="paint" />
      <mesh>
        <planeGeometry args={[size[0] - 0.024, size[1] - 0.024]} />
        <meshStandardMaterial color="#000000" emissive="#ffffff" emissiveMap={map} emissiveIntensity={0.9} roughness={0.35} metalness={0} />
      </mesh>
    </group>
  ));
}

function BatteryCabinet() {
  return (
    <>
      <Block size={[0.7, 0.1, 0.78]} at={[0, 0.05, 0]} color={DARK} />
      <Block size={[0.74, 1.86, 0.82]} at={[0, 1.03, 0]} color="#d5d9dc" as="paint" />
      <Block size={[0.68, 1.78, 0.02]} at={[0, 1.03, 0.415]} color="#e6e9eb" as="paint" />
      <Slits w={0.5} from={0.24} count={8} z={0.427} />
      <Slits w={0.5} from={1.6} count={7} z={0.427} />
      <Block size={[0.03, 0.2, 0.03]} at={[0.28, 1.05, 0.435]} color={DARK} as="steel" />
      <Plate text="BATTERY" at={[-0.08, 1.3, 0.4265]} />
      <Block size={[0.5, 0.02, 0.5]} at={[0, 1.97, 0]} color="#8f979e" as="steel" />
    </>
  );
}

function Switchboard() {
  return (
    <>
      <Block size={[0.76, 0.1, 0.54]} at={[0, 0.05, 0]} color={DARK} />
      <Block size={[0.79, 1.94, 0.56]} at={[0, 1.07, 0]} color="#b9c0c6" as="paint" />
      {[[0.46, 0.66], [1.17, 0.66], [1.77, 0.44]].map(([y, h]) => (
        <Block key={y} size={[0.72, h!, 0.018]} at={[0, y! + 0.02, 0.288]} color="#cdd3d8" as="paint" />
      ))}
      <Block size={[0.2, 0.26, 0.03]} at={[-0.1, 1.17, 0.304]} color="#1f2327" as="paint" />
      <Block size={[0.05, 0.16, 0.05]} at={[-0.1, 1.19, 0.33]} color="#c43a2c" as="paint" />
      {[["#3ba55d", -0.2], ["#d9a521", 0], ["#c43a2c", 0.2]].map(([c, x]) => (
        <Tube key={c} r={0.022} length={0.02} at={[x as number, 1.86, 0.304]} color={String(c)} turn={[HALF_PI, 0, 0]} as="paint" />
      ))}
      <Block size={[0.3, 0.12, 0.012]} at={[0, 1.7, 0.3]} color="#14181b" as="paint" />
      <Plate text="400 V" at={[0, 0.62, 0.2985]} />
      <Slits w={0.5} from={0.2} count={5} z={0.299} />
    </>
  );
}

function FuelTank() {
  return (
    <>
      {[-0.75, 0.75].map((x) => (
        <Block key={x} size={[0.16, 0.42, 0.86]} at={[x, 0.21, 0]} color="#5c646b" as="paint" />
      ))}
      <Tube r={0.5} length={2.1} at={[0, 0.76, 0]} color="#dfe3e4" turn={[0, 0, HALF_PI]} as="paint" />
      {[-1.08, 1.08].map((x) => (
        <mesh key={x} position={[x > 0 ? 1.05 : -1.05, 0.76, 0]} scale={[0.28, 1, 1]} castShadow receiveShadow>
          <sphereGeometry args={[0.5, 30, 18]} />
          <meshStandardMaterial color="#dfe3e4" roughness={0.55} metalness={0.25} />
        </mesh>
      ))}
      {[-0.75, 0.75].map((x) => (
        <Tube key={x} r={0.507} length={0.05} at={[x, 0.76, 0]} color="#6b747b" turn={[0, 0, HALF_PI]} />
      ))}
      <Tube r={0.14} length={0.12} at={[0, 1.3, 0]} color="#7b848b" />
      <Tube r={0.17} length={0.03} at={[0, 1.36, 0]} color="#8f979e" />
      <Tube r={0.025} length={0.5} at={[0.5, 1.46, 0]} color="#8f979e" />
      <Block size={[1, 0.09, 0.012]} at={[0, 0.82, 0.497]} color="#c43a2c" as="paint" />
      <Tube r={0.02} length={0.5} at={[-0.9, 0.3, 0.42]} color="#8f979e" />
    </>
  );
}

function FibreFrame() {
  return (
    <>
      <Block size={[0.66, 0.03, 0.42]} at={[0, 0.015, 0]} color="#3a4046" as="paint" />
      {[-0.27, 0.27].map((x) => (
        <Block key={x} size={[0.05, 2.1, 0.12]} at={[x, 1.08, 0]} color="#3a4046" as="paint" />
      ))}
      <Block size={[0.6, 0.06, 0.12]} at={[0, 2.1, 0]} color="#3a4046" as="paint" />
      {Array.from({ length: 9 }, (_, i) => (
        <group key={i} position={[0, 0.34 + i * 0.19, 0]}>
          <Block size={[0.48, 0.13, 0.2]} at={[0, 0, 0]} color={i % 3 === 2 ? "#4a5158" : "#d7dbde"} as="paint" />
          {i % 3 === 2 ? null : <Block size={[0.42, 0.035, 0.012]} at={[0, 0.015, 0.105]} color="#2f9bd0" />}
          {i % 3 === 2 ? null : <Block size={[0.44, 0.03, 0.04]} at={[0, -0.045, 0.115]} color="#e2b21e" />}
        </group>
      ))}
      {[-0.32, 0.32].map((x) => (
        <Block key={x} size={[0.035, 1.8, 0.05]} at={[x, 1.1, 0.07]} color="#e2b21e" />
      ))}
    </>
  );
}

function Desk() {
  const back = -0.35;
  return (
    <>
      <Block size={[1.5, 0.035, 0.76]} at={[0, 0.73, back]} color="#e4e0d8" />
      {[-0.7, 0.7].map((x) => (
        <Block key={x} size={[0.05, 0.71, 0.66]} at={[x, 0.355, back]} color="#5c646b" as="paint" />
      ))}
      <Block size={[1.36, 0.36, 0.02]} at={[0, 0.5, back - 0.3]} color="#8f979e" as="paint" />
      <Screens size={[0.58, 0.34]} at={[[-0.31, 1.04, back - 0.12], [0.31, 1.04, back - 0.12]]} />
      {[-0.31, 0.31].map((x) => (
        <group key={x}>
          <Block size={[0.04, 0.22, 0.03]} at={[x, 0.85, back - 0.16]} color={DARK} as="paint" />
          <Block size={[0.22, 0.012, 0.16]} at={[x, 0.754, back - 0.14]} color={DARK} as="paint" />
        </group>
      ))}
      <Block size={[0.44, 0.02, 0.14]} at={[-0.05, 0.758, back + 0.17]} color={DARK} />
      <Block size={[0.06, 0.025, 0.1]} at={[0.3, 0.76, back + 0.17]} color={DARK} />
      <group position={[0, 0, 0.39]}>
        <Block size={[0.46, 0.08, 0.46]} at={[0, 0.48, 0]} color="#33414d" />
        <Block size={[0.44, 0.52, 0.06]} at={[0, 0.82, 0.23]} color="#33414d" turn={[0.12, 0, 0]} />
        <Tube r={0.028} length={0.36} at={[0, 0.27, 0]} color="#8f979e" />
        {[0, 1, 2, 3, 4].map((k) => (
          <Block key={k} size={[0.3, 0.03, 0.04]} at={[Math.cos(k * 1.2566) * 0.15, 0.08, Math.sin(k * 1.2566) * 0.15]} turn={[0, -k * 1.2566, 0]} color={DARK} as="paint" />
        ))}
        {[-0.26, 0.26].map((x) => (
          <Block key={x} size={[0.05, 0.03, 0.26]} at={[x, 0.68, 0.02]} color={DARK} as="paint" />
        ))}
      </group>
    </>
  );
}

function VideoWall() {
  const spots = [-1.5, -0.5, 0.5, 1.5].flatMap((k) => [1.15, 1.83].map((y): Vec => [k * 1.19, y, 0.06]));
  return (
    <>
      <Screens size={[1.18, 0.67]} at={spots} />
      {[-1.8, -0.6, 0.6, 1.8].map((x) => (
        <group key={x}>
          <Block size={[0.07, 2.1, 0.07]} at={[x, 1.05, -0.04]} color="#4c555e" as="paint" />
          <Block size={[0.09, 0.04, 0.38]} at={[x, 0.02, 0]} color="#4c555e" as="paint" />
        </group>
      ))}
    </>
  );
}

function Workbench() {
  return (
    <>
      <Block size={[1.76, 0.05, 0.72]} at={[0, 0.87, 0]} color={PINE} />
      {[-0.82, 0.82].flatMap((x) => [-0.3, 0.3].map((z) => <Block key={`${x}${z}`} size={[0.05, 0.85, 0.05]} at={[x, 0.425, z]} color="#3f6f99" as="paint" />))}
      <Block size={[1.64, 0.03, 0.6]} at={[0, 0.24, 0]} color="#8f979e" as="steel" />
      <Block size={[0.44, 0.09, 0.62]} at={[-0.45, 0.945, 0]} color="#b9c0c6" as="steel" />
      <Block size={[0.4, 0.07, 0.01]} at={[-0.45, 0.945, 0.315]} color="#23272b" as="paint" />
      <Block size={[0.34, 0.14, 0.2]} at={[0.5, 0.965, -0.12]} color="#c43a2c" as="paint" />
      <Block size={[0.3, 0.015, 0.22]} at={[0.35, 0.903, 0.2]} color="#e8ebed" />
      <Block size={[0.42, 0.3, 0.42]} at={[-0.4, 0.405, 0]} color={CARDBOARD} />
      <Block size={[0.36, 0.22, 0.4]} at={[0.35, 0.365, 0]} color="#a87c4b" />
    </>
  );
}

function Shelf() {
  const boxes: ReadonlyArray<readonly [number, number, number, number, string]> = [
    [-0.36, 0.14, 0.36, 0.34, CARDBOARD], [0.04, 0.14, 0.32, 0.26, "#a87c4b"], [0.4, 0.14, 0.28, 0.38, CARDBOARD],
    [-0.3, 0.68, 0.44, 0.24, "#4f7ea6"], [0.26, 0.68, 0.5, 0.3, CARDBOARD],
    [-0.38, 1.22, 0.3, 0.3, "#a87c4b"], [0, 1.22, 0.34, 0.2, "#4f7ea6"], [0.38, 1.22, 0.3, 0.34, CARDBOARD],
    [-0.2, 1.76, 0.5, 0.2, CARDBOARD],
  ];
  return (
    <>
      {[-0.575, 0.575].flatMap((x) => [-0.22, 0.22].map((z) => <Block key={`${x}${z}`} size={[0.04, 2, 0.04]} at={[x, 1, z]} color="#3f6f99" as="paint" />))}
      {[0.12, 0.66, 1.2, 1.74].map((y) => (
        <Block key={y} size={[1.14, 0.035, 0.46]} at={[0, y, 0]} color="#b9c0c6" as="steel" />
      ))}
      {boxes.map(([x, y, w, h, c]) => (
        <Block key={`${x}${y}`} size={[w, h, 0.36]} at={[x, y + h / 2, 0]} color={c} />
      ))}
    </>
  );
}

function Trolley() {
  return (
    <>
      <Block size={[0.8, 0.05, 0.56]} at={[-0.03, 0.22, 0]} color="#3f6f99" as="paint" />
      {[-0.34, 0.28].flatMap((x) => [-0.2, 0.2].map((z) => <Tube key={`${x}${z}`} r={0.075} length={0.04} at={[x, 0.09, z]} color={DARK} turn={[HALF_PI, 0, 0]} as="matt" />))}
      {[-0.24, 0.24].map((z) => (
        <Tube key={z} r={0.017} length={0.76} at={[0.39, 0.6, z]} color="#b9c0c6" />
      ))}
      <Tube r={0.017} length={0.5} at={[0.39, 0.97, 0]} color="#b9c0c6" turn={[HALF_PI, 0, 0]} />
      <Block size={[0.48, 0.09, 0.5]} at={[-0.1, 0.29, 0]} color="#b9c0c6" as="steel" />
      <Block size={[0.48, 0.045, 0.5]} at={[-0.1, 0.362, 0]} color="#4a5158" as="steel" />
    </>
  );
}

function Pallet() {
  return (
    <>
      {[-0.42, -0.21, 0, 0.21, 0.42].map((z) => (
        <Block key={z} size={[1.2, 0.022, 0.12]} at={[0, 0.133, z]} color={PINE} />
      ))}
      {[-0.52, 0, 0.52].map((x) => (
        <Block key={x} size={[0.12, 0.12, 1]} at={[x, 0.06, 0]} color="#a87f4c" />
      ))}
      {[[-0.28, 0.42], [0.28, 0.42]].map(([x, h]) => (
        <Block key={x} size={[0.53, h!, 0.92]} at={[x!, 0.146 + h! / 2, 0]} color={CARDBOARD} />
      ))}
      <Block size={[0.53, 0.38, 0.92]} at={[-0.28, 0.76, 0]} color="#c19763" />
      {[-0.28, 0.28].map((x) => (
        <Block key={x} size={[0.06, 0.425, 0.925]} at={[x, 0.146 + 0.21, 0]} color="#dcc7a2" />
      ))}
      <Block size={[0.06, 0.385, 0.925]} at={[-0.28, 0.76, 0]} color="#dcc7a2" />
    </>
  );
}

function PalletJack() {
  return (
    <>
      {[-0.19, 0.19].map((x) => (
        <Block key={x} size={[0.16, 0.06, 1.12]} at={[x, 0.12, -0.24]} color="#c8541f" as="paint" />
      ))}
      <Block size={[0.54, 0.34, 0.18]} at={[0, 0.26, 0.4]} color="#c8541f" as="paint" />
      <Tube r={0.09} length={0.14} at={[0, 0.09, 0.52]} color={DARK} turn={[0, 0, HALF_PI]} as="matt" />
      {[-0.19, 0.19].map((x) => (
        <Tube key={x} r={0.045} length={0.1} at={[x, 0.045, -0.66]} color={DARK} turn={[0, 0, HALF_PI]} as="matt" />
      ))}
      <Tube r={0.02} length={0.82} at={[0, 0.78, 0.58]} color={DARK} turn={[0.22, 0, 0]} />
      <Tube r={0.018} length={0.34} at={[0, 1.18, 0.67]} color={DARK} turn={[0, 0, HALF_PI]} />
    </>
  );
}

const MODELS: Record<FittingKind, () => ReactNode> = {
  battery_cabinet: BatteryCabinet, switchboard: Switchboard, fuel_tank: FuelTank, fibre_frame: FibreFrame, desk: Desk, video_wall: VideoWall,
  workbench: Workbench, shelf: Shelf, trolley: Trolley, pallet: Pallet, pallet_jack: PalletJack,
};

/** What stands in the areas and is no asset. The mouse passes through it. */
export function Fittings3D({ areas, grid }: Pick<Scene, "areas" | "grid">) {
  const { width, depth } = floorSize(grid);
  // the scene is read again every few seconds: the places are made anew only when something moves
  const key = JSON.stringify(standingFittings(areas ?? []).map((f) => [f.kind, f.x, f.y, f.rotationDeg]));
  const kinds = useMemo(() => {
    const places = new Map<FittingKind, ReturnType<typeof standing>[]>();
    for (const [kind, x, y, deg] of JSON.parse(key) as Array<[FittingKind, number, number, number]>)
      places.set(kind, [...(places.get(kind) ?? []), standing(x - width / 2, y - depth / 2, (-deg * Math.PI) / 180)]);
    return [...places];
  }, [key, width, depth]);
  return kinds.map(([kind, places]) => {
    const Model = MODELS[kind];
    return (
      <Repeated key={kind} of={kind} places={places}>
        <Model />
      </Repeated>
    );
  });
}
