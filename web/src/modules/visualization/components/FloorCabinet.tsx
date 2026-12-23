import { RoundedBox } from "../three/RoundedBox";
import { useMemo } from "react";

import {
  COOLING_FINISH,
  PDU_FINISH,
  UPS_FINISH,
  breakerBoardTexture,
  coolingScreenTexture,
  filterTexture,
  hazardTexture,
  louvreTexture,
  panelTexture,
  pduMeterTexture,
  upsDoorTexture,
  upsScreenTexture,
} from "../three/cabinets";

import { DOOR, Decal, FRAME_BACK, Fasteners, GAP, Grille, HALF_PI, HEAD, Handle, Hinges, PLINTH, Shell, StopButton, useDisposable, useWindowFrame } from "./cabinetParts";
import type { CabinetProps } from "./cabinetParts";
import { GeneratorSet } from "./GeneratorSet";

/** A free-standing UPS: black punched doors in pairs, the touch screen and the stop button on the first one. */
function Ups(props: CabinetProps) {
  const { width, depth, height, near } = props;
  const count = Math.max(1, Math.round(width / 0.6));
  const dw = width / count - GAP;
  const dh = height - PLINTH - HEAD - GAP * 2;
  const y = PLINTH + GAP + dh / 2;
  const front = depth / 2 - 0.004;
  const scale = near ? 1000 : 420;
  // The screen sits at eye height, in a solid band of the door.
  const bandTop = Math.max(0.12, dh - 1.42);
  const banded = useDisposable(useMemo(() => upsDoorTexture(dw, dh, scale, { top: bandTop, height: 0.3 }), [dw, dh, scale, bandTop]));
  const plain = useDisposable(useMemo(() => upsDoorTexture(dw, dh, scale), [dw, dh, scale]));
  const screen = useDisposable(useMemo(() => upsScreenTexture(), []));
  const screenY = y + dh / 2 - bandTop - 0.15;
  const screenW = Math.min(0.27, dw * 0.52);
  const screenH = screenW * 0.625;
  const doorX = (i: number) => -width / 2 + (i + 0.5) * (width / count);
  // Doors open in pairs, so their handles meet; a door left over has its handle on the right.
  const handleSide = (i: number) => (i % 2 === 1 ? -1 : 1);
  return (
    <>
      <Shell {...props} paint={UPS_FINISH} roof="fans" head="#0e0f11" />
      {Array.from({ length: count }, (_, i) => (
        <group key={i}>
          <RoundedBox args={[dw, dh, DOOR]} radius={0.005} smoothness={3} position={[doorX(i), y, front - DOOR / 2]} receiveShadow>
            <meshStandardMaterial color={UPS_FINISH.body} roughness={0.48} metalness={0.35} />
          </RoundedBox>
          <Decal map={i === 0 ? banded : plain} size={[dw - 0.01, dh - 0.01]} at={[doorX(i), y, front + 0.0006]} metal={0.35} rough={0.46} />
          <Handle x={doorX(i) + handleSide(i) * (dw / 2 - 0.024)} y={y - 0.08} z={front + 0.003} light={false} />
          <Hinges x={doorX(i) - handleSide(i) * (dw / 2 + 0.001)} z={front + 0.001} from={y - dh / 2} to={y + dh / 2} color="#2a2d31" />
          {/* the back has the same doors without fittings */}
          <RoundedBox args={[dw, dh, DOOR]} radius={0.005} smoothness={2} position={[doorX(i), y, -front + DOOR / 2]}>
            <meshStandardMaterial color={UPS_FINISH.body} roughness={0.48} metalness={0.35} />
          </RoundedBox>
          <Decal map={plain} size={[dw - 0.01, dh - 0.01]} at={[doorX(i), y, -front - 0.0006]} side={Math.PI} metal={0.35} rough={0.46} />
        </group>
      ))}
      <group position={[doorX(0) - dw * 0.06, screenY, front]}>
        <RoundedBox args={[screenW + 0.036, screenH + 0.036, 0.02]} radius={0.007} smoothness={4} position={[0, 0, 0.009]}>
          <meshStandardMaterial color="#060708" roughness={0.12} metalness={0.2} />
        </RoundedBox>
        <Decal map={screen} size={[screenW, screenH]} at={[0, 0, 0.0196]} metal={0} rough={0.2} glow={0.75} />
        <StopButton x={screenW / 2 + 0.054} y={0} z={0.004} />
      </group>
    </>
  );
}

const STILE = 0.062;
const TOP_RAIL = 0.2;
const BOTTOM_RAIL = 0.062;

/** A floor PDU: a glazed door over the breaker boards with the meter above them, and a louvred cover over the transformer. */
function FloorPdu(props: CabinetProps) {
  const { width, depth, height, near } = props;
  const count = Math.max(1, Math.round(width / 0.9));
  const dw = width / count - GAP;
  const front = depth / 2 - 0.004;
  const area = height - PLINTH - HEAD - GAP * 3;
  const upper = area * 0.7;
  const lower = area - upper;
  const upperY = PLINTH + GAP * 2 + lower + upper / 2;
  const lowerY = PLINTH + GAP + lower / 2;
  const glassW = dw - STILE * 2;
  const glassH = upper - TOP_RAIL - BOTTOM_RAIL;
  const glass: [number, number] = [glassW, glassH];
  const glassY = upperY + (BOTTOM_RAIL - TOP_RAIL) / 2;
  const scale = near ? 1100 : 480;
  const frame = useWindowFrame(dw, upper, STILE, TOP_RAIL, BOTTOM_RAIL);
  const board = useDisposable(useMemo(() => breakerBoardTexture(glassW, glassH, scale), [glassW, glassH, scale]));
  const cover = useDisposable(useMemo(() => louvreTexture(dw - 0.01, lower - 0.01, near ? 900 : 400, PDU_FINISH, 0.86), [dw, lower, near]));
  const back = useDisposable(useMemo(() => louvreTexture(dw - 0.01, area - 0.01, near ? 600 : 260, PDU_FINISH, 0.34), [dw, area, near]));
  const meter = useDisposable(useMemo(() => pduMeterTexture(), []));
  const hazard = useDisposable(useMemo(() => hazardTexture(), []));
  const doorX = (i: number) => -width / 2 + (i + 0.5) * (width / count);
  const railY = upperY + upper / 2 - TOP_RAIL / 2;
  return (
    <>
      <Shell {...props} paint={PDU_FINISH} roof="vent" />
      {Array.from({ length: count }, (_, i) => (
        <group key={i} position={[doorX(i), 0, 0]}>
          <Decal map={board} size={glass} at={[0, glassY, depth / 2 - FRAME_BACK + 0.002]} metal={0.2} rough={0.55} glow={0.12} />
          <mesh geometry={frame} position={[0, upperY, front - DOOR + 0.004]} receiveShadow castShadow={near}>
            <meshStandardMaterial color={PDU_FINISH.body} roughness={0.48} metalness={0.08} />
          </mesh>
          {/* tinted safety glass: the breakers show through, the room reflects in it */}
          <mesh position={[0, glassY, front - 0.01]}>
            <planeGeometry args={glass} />
            <meshStandardMaterial color="#0d1418" roughness={0.05} metalness={0} transparent opacity={0.24} depthWrite={false} />
          </mesh>
          <Handle x={dw / 2 - STILE / 2} y={glassY - 0.05} z={front + 0.003} light />
          <Hinges x={-dw / 2 - 0.001} z={front + 0.001} from={upperY - upper / 2} to={upperY + upper / 2} color="#8b9195" />
          <Decal map={hazard} size={[0.062, 0.056]} at={[dw / 2 - 0.085, railY, front + 0.001]} clear metal={0} />
          <RoundedBox args={[dw, lower, DOOR]} radius={0.005} smoothness={3} position={[0, lowerY, front - DOOR / 2]} receiveShadow>
            <meshStandardMaterial color={PDU_FINISH.body} roughness={0.48} metalness={0.08} />
          </RoundedBox>
          <Decal map={cover} size={[dw - 0.01, lower - 0.01]} at={[0, lowerY, front + 0.0006]} metal={0.08} />
          {near ? <Fasteners w={dw} h={lower} y={lowerY} z={front + 0.001} /> : null}
          <RoundedBox args={[dw, area, DOOR]} radius={0.005} smoothness={2} position={[0, PLINTH + GAP + area / 2, -front + DOOR / 2]}>
            <meshStandardMaterial color={PDU_FINISH.body} roughness={0.48} metalness={0.08} />
          </RoundedBox>
          <Decal map={back} size={[dw - 0.01, area - 0.01]} at={[0, PLINTH + GAP + area / 2, -front - 0.0006]} side={Math.PI} metal={0.08} />
        </group>
      ))}
      <group position={[doorX(0), railY, front]}>
        <RoundedBox args={[0.204, 0.122, 0.018]} radius={0.006} smoothness={3} position={[0, 0, 0.008]}>
          <meshStandardMaterial color="#15171a" roughness={0.3} metalness={0.2} />
        </RoundedBox>
        <Decal map={meter} size={[0.152, 0.084]} at={[-0.012, 0, 0.0176]} metal={0} rough={0.3} glow={0.35} />
        {[-0.024, 0, 0.024].map((ky) => (
          <mesh key={ky} position={[0.083, ky, 0.018]} rotation={[HALF_PI, 0, 0]}>
            <cylinderGeometry args={[0.0062, 0.0062, 0.006, 16]} />
            <meshStandardMaterial color="#5d646a" roughness={0.5} />
          </mesh>
        ))}
      </group>
    </>
  );
}

/** Height of the return-air grille over the doors of a cooling unit. */
const RETURN_GRILLE = 0.36;

/** A room cooling unit: return air through filters behind the louvres at the top, plain doors below, the controller on the middle one. */
function CoolingUnit(props: CabinetProps) {
  const { width, depth, height, near } = props;
  const count = Math.max(1, Math.round(width / 0.65));
  const dw = width / count - GAP;
  const front = depth / 2 - 0.004;
  const area = height - PLINTH - HEAD - GAP * 3;
  const grilleH = Math.min(RETURN_GRILLE, area * 0.3);
  const dh = area - grilleH;
  const doorY = PLINTH + GAP + dh / 2;
  const grilleY = PLINTH + GAP * 2 + dh + grilleH / 2;
  const scale = near ? 700 : 300;
  const filters = useDisposable(useMemo(() => filterTexture(dw, grilleH, scale), [dw, grilleH, scale]));
  const door = useDisposable(useMemo(() => panelTexture(dw - 0.01, dh - 0.01, scale, COOLING_FINISH), [dw, dh, scale]));
  const back = useDisposable(useMemo(() => panelTexture(dw - 0.01, area - 0.01, near ? 500 : 200, COOLING_FINISH), [dw, area, near]));
  const screen = useDisposable(useMemo(() => coolingScreenTexture(), []));
  const hazard = useDisposable(useMemo(() => hazardTexture(), []));
  const doorX = (i: number) => -width / 2 + (i + 0.5) * (width / count);
  const middle = Math.floor((count - 1) / 2);
  const screenY = Math.min(1.42, doorY + dh / 2 - 0.16);
  return (
    <>
      <Shell {...props} paint={COOLING_FINISH} roof="plain" head={COOLING_FINISH.body} louvres={0} />
      {Array.from({ length: count }, (_, i) => (
        <group key={i} position={[doorX(i), 0, 0]}>
          <group position={[0, grilleY, front - DOOR]}>
            <Grille w={dw} h={grilleH} border={0.03} pitch={0.03} paint={COOLING_FINISH} blade="#3d4346" behind={filters} />
          </group>
          <RoundedBox args={[dw, dh, DOOR]} radius={0.006} smoothness={3} position={[0, doorY, front - DOOR / 2]} receiveShadow>
            <meshStandardMaterial color={COOLING_FINISH.body} roughness={0.46} metalness={COOLING_FINISH.metal} />
          </RoundedBox>
          <Decal map={door} size={[dw - 0.01, dh - 0.01]} at={[0, doorY, front + 0.0006]} metal={COOLING_FINISH.metal} rough={0.46} />
          <Handle x={dw / 2 - 0.026} y={doorY + 0.02} z={front + 0.003} light />
          <Hinges x={-dw / 2 - 0.001} z={front + 0.001} from={doorY - dh / 2} to={doorY + dh / 2} color="#7f868a" />
          <RoundedBox args={[dw, area, DOOR]} radius={0.005} smoothness={2} position={[0, PLINTH + GAP + area / 2, -front + DOOR / 2]}>
            <meshStandardMaterial color={COOLING_FINISH.body} roughness={0.48} metalness={COOLING_FINISH.metal} />
          </RoundedBox>
          <Decal map={back} size={[dw - 0.01, area - 0.01]} at={[0, PLINTH + GAP + area / 2, -front - 0.0006]} side={Math.PI} metal={COOLING_FINISH.metal} />
        </group>
      ))}
      <group position={[doorX(middle), screenY, front]}>
        <RoundedBox args={[0.262, 0.176, 0.022]} radius={0.007} smoothness={4} position={[0, 0, 0.009]}>
          <meshStandardMaterial color="#1a1d20" roughness={0.2} metalness={0.2} />
        </RoundedBox>
        <Decal map={screen} size={[0.224, 0.14]} at={[0, 0, 0.0206]} metal={0} rough={0.3} glow={0.15} />
      </group>
      <Decal map={hazard} size={[0.062, 0.056]} at={[doorX(count - 1) + dw / 2 - 0.1, doorY + dh / 2 - 0.1, front + 0.001]} clear metal={0} />
    </>
  );
}

/** A piece of floor equipment in its real size, standing on y = 0 with its front towards +z. */
export function FloorCabinet({ itemClass, ...props }: CabinetProps & { itemClass: string }) {
  if (itemClass === "ups") return <Ups {...props} />;
  if (itemClass === "floor_pdu") return <FloorPdu {...props} />;
  if (itemClass === "crac") return <CoolingUnit {...props} />;
  return <GeneratorSet {...props} />;
}
