import { RoundedBox } from "../three/RoundedBox";
import { useMemo } from "react";

import { GENERATOR_FINISH, generatorPanelTexture, hazardTexture, makerTexture, panelTexture } from "../three/cabinets";

import { DOOR, Decal, GAP, Grille, HALF_PI, StopButton, useDisposable, widthFor } from "./cabinetParts";
import type { CabinetProps } from "./cabinetParts";

const ROOF = 0.06;
/** How far the walls stand in from the edge of the roof. */
const WALL_IN = 0.05;
const BLACK = "#101214";

/** Flush paddle latch of an outdoor door. */
function Latch({ x, y, z }: { x: number; y: number; z: number }) {
  return (
    <group position={[x, y, z]}>
      <RoundedBox args={[0.075, 0.13, 0.012]} radius={0.005} smoothness={2}>
        <meshStandardMaterial color={BLACK} roughness={0.45} metalness={0.4} />
      </RoundedBox>
      <RoundedBox args={[0.05, 0.06, 0.014]} radius={0.005} smoothness={2} position={[0, 0.02, 0.006]}>
        <meshStandardMaterial color="#2b2f33" roughness={0.35} metalness={0.6} />
      </RoundedBox>
      <mesh position={[0, -0.042, 0.007]} rotation={[HALF_PI, 0, 0]}>
        <cylinderGeometry args={[0.009, 0.009, 0.006, 16]} />
        <meshStandardMaterial color="#b9bec3" roughness={0.25} metalness={0.9} />
      </mesh>
    </group>
  );
}

/** Black strap hinges on the outside of a door. */
function StrapHinges({ x, y, z, h }: { x: number; y: number; z: number; h: number }) {
  return [-0.36, 0, 0.36].map((f) => (
    <group key={f} position={[x, y + h * f, z]}>
      <RoundedBox args={[0.07, 0.05, 0.008]} radius={0.003} smoothness={2}>
        <meshStandardMaterial color={BLACK} roughness={0.5} metalness={0.4} />
      </RoundedBox>
      <mesh position={[0, 0, 0.005]}>
        <cylinderGeometry args={[0.008, 0.008, 0.06, 12]} />
        <meshStandardMaterial color={BLACK} roughness={0.45} metalness={0.5} />
      </mesh>
    </group>
  ));
}

interface LongSideProps {
  length: number;
  wallH: number;
  y: number;
  z: number;
  near: boolean;
  /** The side with the control panel and the maker's name. */
  main: boolean;
  make: string | null;
}

/** One long side: the air intake at one end, service doors along the engine, and a closed cover at the radiator. */
function LongSide({ length, wallH, y, z, near, main, make }: LongSideProps) {
  const usable = length - WALL_IN * 2 - 0.04;
  const intakeW = Math.min(0.85, usable * 0.18);
  const coverW = Math.min(0.85, usable * 0.18);
  const span = usable - intakeW - coverW - GAP * 4;
  const count = Math.max(1, Math.round(span / 0.85));
  const dw = span / count - GAP * 2;
  const h = wallH - 0.05;
  const scale = near ? 420 : 200;
  const door = useDisposable(useMemo(() => panelTexture(dw - 0.012, h - 0.012, scale, GENERATOR_FINISH), [dw, h, scale]));
  const cover = useDisposable(useMemo(() => panelTexture(coverW - 0.012, h - 0.012, scale, GENERATOR_FINISH), [coverW, h, scale]));
  const panel = useDisposable(useMemo(() => (main ? generatorPanelTexture() : null), [main]));
  const hazard = useDisposable(useMemo(() => hazardTexture(), []));
  const maker = useDisposable(useMemo(() => (main && make ? makerTexture(make, "#1d2022") : null), [main, make]));
  // Seen from outside, the far side runs the other way, so its intake is at the same end of the machine.
  const flip = main ? 1 : -1;
  const left = -usable / 2;
  const intakeX = flip * (left + intakeW / 2);
  const doorX = (i: number) => flip * (left + intakeW + GAP * 2 + (i + 0.5) * (span / count));
  const coverX = flip * (usable / 2 - coverW / 2);
  const face = z + DOOR;
  const windowW = Math.min(0.42, dw * 0.6);
  const windowH = windowW * 0.72;
  // The name fits on the second door, clear of the hinges and the latch.
  const letters = maker ? Math.min(widthFor(maker, 0.16), dw - 0.24) : 0;
  const letterH = maker ? letters / widthFor(maker, 1) : 0;
  return (
    <>
      <group position={[intakeX, y, z]}>
        <Grille w={intakeW} h={h} border={0.05} pitch={0.075} paint={GENERATOR_FINISH} />
      </group>
      {Array.from({ length: count }, (_, i) => {
        // Doors open in pairs, so their latches meet.
        const side = i % 2 === 0 ? 1 : -1;
        return (
          <group key={i} position={[doorX(i), y, 0]}>
            <RoundedBox args={[dw, h, DOOR]} radius={0.008} smoothness={3} position={[0, 0, z + DOOR / 2]} receiveShadow>
              <meshStandardMaterial color={GENERATOR_FINISH.body} roughness={0.5} metalness={GENERATOR_FINISH.metal} />
            </RoundedBox>
            <Decal map={door} size={[dw - 0.012, h - 0.012]} at={[0, 0, face + 0.0008]} metal={GENERATOR_FINISH.metal} />
            <Latch x={side * (dw / 2 - 0.075)} y={-0.04} z={face + 0.004} />
            <StrapHinges x={-side * (dw / 2 - 0.012)} y={0} z={face + 0.004} h={h} />
          </group>
        );
      })}
      <RoundedBox args={[coverW, h, DOOR]} radius={0.008} smoothness={3} position={[coverX, y, z + DOOR / 2]} receiveShadow>
        <meshStandardMaterial color={GENERATOR_FINISH.body} roughness={0.5} metalness={GENERATOR_FINISH.metal} />
      </RoundedBox>
      <Decal map={cover} size={[coverW - 0.012, h - 0.012]} at={[coverX, y, face + 0.0008]} metal={GENERATOR_FINISH.metal} />
      <Decal map={hazard} size={[0.11, 0.099]} at={[coverX, y + h * 0.3, face + 0.0016]} clear metal={0} />
      {panel ? (
        <group position={[doorX(0), y + h * 0.17, face]}>
          <RoundedBox args={[windowW + 0.05, windowH + 0.05, 0.022]} radius={0.01} smoothness={3} position={[0, 0, 0.006]}>
            <meshStandardMaterial color={BLACK} roughness={0.6} metalness={0.1} />
          </RoundedBox>
          <Decal map={panel} size={[windowW, windowH]} at={[0, 0, 0.0178]} metal={0.2} rough={0.45} glow={0.12} />
          <mesh position={[0, 0, 0.0195]}>
            <planeGeometry args={[windowW, windowH]} />
            <meshStandardMaterial color="#0d1418" roughness={0.06} metalness={0} transparent opacity={0.2} depthWrite={false} />
          </mesh>
          <StopButton x={0} y={-windowH / 2 - 0.1} z={0.004} />
        </group>
      ) : null}
      {maker && count > 1 ? <Decal map={maker} size={[letters, letterH]} at={[doorX(1), y + h * 0.36, face + 0.0016]} clear metal={0} /> : null}
    </>
  );
}

/** Exhaust outlet on the roof, with its flashing and the flap that keeps rain out. */
function Exhaust({ x, y, z }: { x: number; y: number; z: number }) {
  return (
    <group position={[x, y, z]}>
      <mesh position={[0, 0.008, 0]} castShadow>
        <cylinderGeometry args={[0.13, 0.14, 0.016, 32]} />
        <meshStandardMaterial color="#3a3e41" roughness={0.5} metalness={0.6} />
      </mesh>
      <mesh position={[0, 0.09, 0]} castShadow>
        <cylinderGeometry args={[0.068, 0.068, 0.17, 32]} />
        <meshStandardMaterial color="#6b6660" roughness={0.45} metalness={0.8} />
      </mesh>
      <group position={[-0.07, 0.178, 0]} rotation={[0, 0, 0.35]}>
        <mesh position={[0.074, 0, 0]} castShadow>
          <cylinderGeometry args={[0.078, 0.078, 0.006, 32]} />
          <meshStandardMaterial color="#5d5a55" roughness={0.45} metalness={0.8} />
        </mesh>
      </group>
    </group>
  );
}

function Machine({ width: length, depth, height, make, near }: CabinetProps) {
  const baseH = Math.min(0.32, height * 0.15);
  const wallH = height - baseH - ROOF;
  const wallY = baseH + wallH / 2;
  const wallZ = depth / 2 - WALL_IN;
  const endX = length / 2 - WALL_IN;
  const endW = depth - WALL_IN * 2 - 0.12;
  const end = useDisposable(useMemo(() => panelTexture(endW - 0.012, wallH * 0.4, near ? 420 : 200, GENERATOR_FINISH), [endW, wallH, near]));
  return (
    <>
      {/* steel base with the fuel tank in it, on two runners */}
      <RoundedBox args={[length - 0.02, baseH - 0.05, depth - 0.06]} radius={0.008} smoothness={2} position={[0, 0.05 + (baseH - 0.05) / 2, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={BLACK} roughness={0.55} metalness={0.35} />
      </RoundedBox>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, 0.026, s * (depth / 2 - 0.14)]}>
          <boxGeometry args={[length - 0.1, 0.052, 0.14]} />
          <meshStandardMaterial color="#090a0b" roughness={0.7} metalness={0.2} />
        </mesh>
      ))}
      {[-1, 1].flatMap((s) =>
        [-0.17, 0.17].map((f) => (
          <group key={`${s}${f}`} position={[length * f, baseH * 0.5, s * (depth / 2 - 0.029)]}>
            {/* pockets for the forks of a lift truck */}
            <mesh>
              <boxGeometry args={[0.27, baseH * 0.42, 0.012]} />
              <meshStandardMaterial color="#25292c" roughness={0.5} metalness={0.4} />
            </mesh>
            <mesh position={[0, 0, 0.002]}>
              <boxGeometry args={[0.22, baseH * 0.28, 0.011]} />
              <meshStandardMaterial color="#010101" roughness={1} />
            </mesh>
          </group>
        )),
      )}
      {/* fuel filler */}
      <mesh position={[length / 2 - 0.35, baseH * 0.55, depth / 2 - 0.015]} rotation={[HALF_PI, 0, 0]}>
        <cylinderGeometry args={[0.045, 0.05, 0.035, 28]} />
        <meshStandardMaterial color="#83898e" roughness={0.35} metalness={0.8} />
      </mesh>
      <RoundedBox args={[length - WALL_IN * 2, wallH, depth - WALL_IN * 2]} radius={0.01} smoothness={2} position={[0, wallY, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#6f6d64" roughness={0.6} metalness={0.1} />
      </RoundedBox>
      <LongSide length={length} wallH={wallH} y={wallY} z={wallZ} near={near} main make={make} />
      <group rotation={[0, Math.PI, 0]}>
        <LongSide length={length} wallH={wallH} y={wallY} z={wallZ} near={near} main={false} make={null} />
      </group>
      {/* radiator end: hot air leaves through one large grille */}
      <group position={[endX, wallY, 0]} rotation={[0, HALF_PI, 0]}>
        <Grille w={endW} h={wallH - 0.05} border={0.07} pitch={0.085} paint={GENERATOR_FINISH} />
      </group>
      {/* the other end: intake below a closed cover */}
      <group position={[-endX, 0, 0]} rotation={[0, -HALF_PI, 0]}>
        <group position={[0, baseH + 0.025 + (wallH - 0.05) * 0.29, 0]}>
          <Grille w={endW} h={(wallH - 0.05) * 0.57} border={0.06} pitch={0.075} paint={GENERATOR_FINISH} />
        </group>
        <RoundedBox args={[endW, wallH * 0.4 + 0.012, DOOR]} radius={0.008} smoothness={3} position={[0, baseH + wallH - 0.025 - (wallH * 0.4 + 0.012) / 2, DOOR / 2]}>
          <meshStandardMaterial color={GENERATOR_FINISH.body} roughness={0.5} metalness={GENERATOR_FINISH.metal} />
        </RoundedBox>
        <Decal map={end} size={[endW - 0.012, wallH * 0.4]} at={[0, baseH + wallH - 0.025 - (wallH * 0.4 + 0.012) / 2, DOOR + 0.0008]} metal={GENERATOR_FINISH.metal} />
      </group>
      <RoundedBox args={[length, ROOF, depth]} radius={0.018} smoothness={4} position={[0, height - ROOF / 2, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={GENERATOR_FINISH.body} roughness={0.5} metalness={GENERATOR_FINISH.metal} />
      </RoundedBox>
      {/* lifting eyes and the exhaust stand clear of the middle, where the room view writes the name */}
      {[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => (
          <mesh key={`${sx}${sz}`} position={[sx * length * 0.3, height + 0.022, sz * (depth / 2 - 0.13)]} castShadow>
            <torusGeometry args={[0.032, 0.011, 10, 24]} />
            <meshStandardMaterial color={BLACK} roughness={0.45} metalness={0.6} />
          </mesh>
        )),
      )}
      <Exhaust x={length / 2 - Math.min(0.55, length * 0.14)} y={height} z={-depth * 0.24} />
    </>
  );
}

/** A diesel generator in its weatherproof enclosure. Its doors are on the long sides, whichever way its size is entered. */
export function GeneratorSet(props: CabinetProps) {
  if (props.width >= props.depth) return <Machine {...props} />;
  return (
    <group rotation={[0, HALF_PI, 0]}>
      <Machine {...props} width={props.depth} depth={props.width} />
    </group>
  );
}
