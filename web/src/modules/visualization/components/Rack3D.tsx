import { Edges } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import { memo, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { Ref } from "react";

import { Button } from "@/shared/ui/Button";

import type { Elevation, ElevationItem } from "../api";
import { fitDistance, stripSide, U_HEIGHT_M } from "../scene3d";
import { contactShadowTexture, faceplateTexture, PANEL_WIDTH_M, powerStripTexture, rackDoorTexture, railTexture, rearTexture, uNumbersTexture } from "../three/faceplates";
import { OrbitRig } from "../three/OrbitRig";
import type { RigApi } from "../three/OrbitRig";
import { StudioLight } from "../three/StudioLight";
import { WarmCanvas } from "../three/WarmCanvas";
import { webglAvailable } from "../three/webgl";

const FOV = 32;
const PAINT = "#17191c";
/** Height of the plinth below U1 and of the roof above the top U. */
const BASE = 0.09;
const FOOT = 0.035;
const POST = 0.045;
/** Width of a mounting rail, and the clear opening between the two rails. */
const RAIL = 0.03;
const OPENING = 0.451;
/** The rails stand this far inside the front and the back of the rack. */
const RAIL_INSET = 0.075;
const BEZEL = 0.012;
const CHASSIS_WIDTH = 0.44;
const SLAB_DEPTH: Record<string, number> = { server: 0.72, storage: 0.78, network: 0.38, passive: 0.05, rack_pdu: 0.14, ups: 0.7 };

function useDisposable<T extends { dispose: () => void }>(value: T): T {
  useEffect(() => () => value.dispose(), [value]);
  return value;
}

interface DeviceProps {
  item: ElevationItem;
  depth: number;
  active: boolean;
  onActive: (id: number | null) => void;
  onPick?: (id: number) => void;
}

/** A click, not the end of a drag that turned the view. */
const pickOn = (id: number, onPick?: (id: number) => void) =>
  onPick
    ? (e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        if (e.delta < 5) onPick(id);
      }
    : undefined;


/** One rack-mounted item: a steel chassis as deep as the item is (without a size: as its class usually is), with its front panel on the rails and its rear panel behind. */
const Device = memo(function Device({ item, depth, active, onActive, onPick }: DeviceProps) {
  const height = item.ruHeight * U_HEIGHT_M - 0.003;
  const usable = depth - RAIL_INSET * 2;
  const deep = item.depthMm ? Math.min(item.depthMm / 1000, usable) : item.face === "both" ? usable : Math.min(SLAB_DEPTH[item.itemClass] ?? 0.5, usable);
  const y = BASE + (item.uPosition! - 1) * U_HEIGHT_M + (item.ruHeight * U_HEIGHT_M) / 2;
  const planned = item.status !== "installed";
  const opacity = planned ? 0.4 : 1;
  const front = useDisposable(useMemo(() => faceplateTexture(item), [item]));
  const rear = useDisposable(useMemo(() => rearTexture(item), [item]));
  // The panel sits on the front of the rail; a back-mounted item is the same thing turned round.
  const railFace = depth / 2 - RAIL_INSET + 0.002;

  return (
    <group
      position={[0, y, 0]}
      rotation={[0, item.face === "back" ? Math.PI : 0, 0]}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        onActive(item.id);
      }}
      onPointerOut={() => onActive(null)}
      onClick={pickOn(item.id, onPick)}
    >
      <mesh position={[0, 0, railFace - deep / 2]}>
        <boxGeometry args={[CHASSIS_WIDTH, height - 0.002, deep]} />
        <meshStandardMaterial key={planned ? "clear" : "solid"} color="#3c4147" roughness={0.95} metalness={0.2} transparent={planned} opacity={opacity} />
      </mesh>
      <mesh position={[0, 0, railFace + BEZEL / 2]}>
        <boxGeometry args={[PANEL_WIDTH_M, height, BEZEL]} />
        <meshStandardMaterial key={planned ? "clear" : "solid"} color="#191b1e" roughness={0.6} metalness={0.3} transparent={planned} opacity={opacity} />
        {active ? <Edges threshold={15} color="#ffffff" lineWidth={2.2} /> : null}
      </mesh>
      <mesh position={[0, 0, railFace + BEZEL + 0.0006]}>
        <planeGeometry args={[PANEL_WIDTH_M, height]} />
        <meshStandardMaterial key={planned ? "clear" : "solid"} color="#9a9a9a" map={front} emissiveMap={front} emissive="#ffffff" emissiveIntensity={active ? 0.7 : 0.22} roughness={0.92} metalness={0} transparent={planned} opacity={opacity} />
      </mesh>
      <mesh position={[0, 0, railFace - deep - 0.0006]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[CHASSIS_WIDTH, height - 0.002]} />
        <meshStandardMaterial key={planned ? "clear" : "solid"} map={rear} emissiveMap={rear} emissive="#ffffff" emissiveIntensity={active ? 0.5 : 0.12} roughness={0.5} metalness={0.5} transparent={planned} opacity={opacity} />
      </mesh>
    </group>
  );
});

interface StripProps {
  item: ElevationItem;
  side: number;
  x: number;
  y: number;
  z: number;
  length: number;
  active: boolean;
  onActive: (id: number | null) => void;
  onPick?: (id: number) => void;
}

/** Vertical power strip (0U) at a rear corner, outlets facing the back of the rack. */
const PowerStrip = memo(function PowerStrip({ item, side, x, y, z, length, active, onActive, onPick }: StripProps) {
  const face = useDisposable(useMemo(() => powerStripTexture(length, 0.052), [length]));
  return (
    <group
      position={[side * x, y, z]}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        onActive(item.id);
      }}
      onPointerOut={() => onActive(null)}
      onClick={pickOn(item.id, onPick)}
    >
      <mesh>
        <boxGeometry args={[0.052, length, 0.045]} />
        <meshStandardMaterial color="#141618" roughness={0.55} metalness={0.3} />
        {active ? <Edges threshold={15} color="#ffffff" lineWidth={2.2} /> : null}
      </mesh>
      <mesh position={[0, 0, -0.0231]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[0.052, length]} />
        <meshStandardMaterial map={face} emissiveMap={face} emissive="#ffffff" emissiveIntensity={active ? 0.6 : 0.2} roughness={0.5} metalness={0.2} />
      </mesh>
    </group>
  );
});

interface RackModelProps {
  ref: Ref<RigApi>;
  data: Elevation;
  width: number;
  depth: number;
  /** Direction the camera starts from, in degrees; 0 is the front. */
  azimuthDeg: number;
  activeId: number | null;
  onActive: (id: number | null) => void;
  onlyId: number | null;
  onPick?: (id: number) => void;
}

/** The rack as a real cabinet: plinth, posts, roof, tinted side panels, punched rails with U numbers, and its items inside. Drag turns it. */
function RackModel({ ref, data, width, depth, azimuthDeg, activeId, onActive, onlyId, onPick }: RackModelProps) {
  const inner = data.totalU * U_HEIGHT_M;
  const height = BASE * 2 + inner;
  const get = useThree((s) => s.get);
  const distance = useMemo(() => {
    const { size } = get();
    return fitDistance(Math.hypot(height, depth, width) / 2, FOV, size.width / Math.max(size.height, 1)) * 1.02;
  }, [get, height, depth, width]);
  const rail = useDisposable(useMemo(() => railTexture(data.totalU), [data.totalU]));
  const numbers = useDisposable(useMemo(() => uNumbersTexture(data.totalU, POST), [data.totalU]));
  const shadow = useDisposable(useMemo(() => contactShadowTexture(), []));
  const door = useDisposable(useMemo(() => rackDoorTexture(width - POST * 2, inner, false), [width, inner]));

  const postX = width / 2 - POST / 2;
  const postZ = depth / 2 - POST / 2;
  const railX = OPENING / 2 + RAIL / 2;
  const railZ = depth / 2 - RAIL_INSET;
  // On a wide rack a blank strip closes the space between a rail and its post.
  const filler = width / 2 - POST - OPENING / 2 - RAIL;
  const strips = data.zeroU.map((item, i) => ({ item, side: stripSide(item, i) }));
  const signs = [-1, 1] as const;

  return (
    <>
      <StudioLight />
      <ambientLight intensity={0.3} />
      <directionalLight position={[1.8, 3.4, 4.2]} intensity={1.6} />
      <directionalLight position={[-3, 2.6, -3.4]} intensity={0.8} />
      <OrbitRig ref={ref} target={[0, height / 2, 0]} distance={distance} azimuthDeg={azimuthDeg} polarDeg={76} maxPolarDeg={170} enablePan={false} />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]}>
        <planeGeometry args={[width * 3.4, depth * 2.3]} />
        <meshBasicMaterial map={shadow} transparent depthWrite={false} toneMapped={false} />
      </mesh>

      {/* feet, plinth and roof */}
      {signs.flatMap((sx) =>
        signs.map((sz) => (
          <mesh key={`foot${sx}${sz}`} position={[sx * (width / 2 - 0.06), FOOT / 2, sz * (depth / 2 - 0.06)]}>
            <cylinderGeometry args={[0.024, 0.03, FOOT, 16]} />
            <meshStandardMaterial color="#70777e" roughness={0.4} metalness={0.8} />
          </mesh>
        )),
      )}
      <mesh position={[0, FOOT + (BASE - FOOT) / 2, 0]}>
        <boxGeometry args={[width, BASE - FOOT, depth]} />
        <meshStandardMaterial color={PAINT} roughness={1} metalness={0} envMapIntensity={0.4} />
      </mesh>
      <mesh position={[0, height - BASE / 2, 0]}>
        <boxGeometry args={[width, BASE, depth]} />
        <meshStandardMaterial color={PAINT} roughness={0.62} metalness={0.15} />
      </mesh>

      {/* corner posts, with the U numbers on the two front ones */}
      {signs.flatMap((sx) =>
        signs.map((sz) => (
          <mesh key={`post${sx}${sz}`} position={[sx * postX, height / 2, sz * postZ]}>
            <boxGeometry args={[POST, inner, POST]} />
            <meshStandardMaterial color={PAINT} roughness={0.62} metalness={0.15} />
          </mesh>
        )),
      )}
      {signs.map((sx) => (
        <mesh key={`numbers${sx}`} position={[sx * postX, height / 2, depth / 2 + 0.0008]}>
          <planeGeometry args={[POST, inner]} />
          <meshBasicMaterial map={numbers} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      ))}

      {/* mounting rails, front and back */}
      {signs.flatMap((sx) =>
        signs.map((sz) => (
          <group key={`rail${sx}${sz}`} position={[0, height / 2, sz * railZ]}>
            <mesh position={[sx * railX, 0, 0]}>
              <boxGeometry args={[RAIL, inner, 0.004]} />
              <meshStandardMaterial map={rail} roughness={0.45} metalness={0.7} />
            </mesh>
            {filler > 0.004 ? (
              <mesh position={[sx * (OPENING / 2 + RAIL + filler / 2), 0, 0]}>
                <boxGeometry args={[filler, inner, 0.003]} />
                <meshStandardMaterial color={PAINT} roughness={0.62} metalness={0.15} />
              </mesh>
            ) : null}
          </group>
        )),
      )}

      {data.items
        .filter((i) => i.uPosition !== null && (onlyId === null || i.id === onlyId))
        .map((item) => (
          <Device key={item.id} item={item} depth={depth} active={item.id === activeId} onActive={onActive} onPick={onPick} />
        ))}

      {strips.filter(({ item }) => onlyId === null || item.id === onlyId).map(({ item, side }) => (
        <PowerStrip key={item.id} item={item} side={side} x={width / 2 - POST / 2 - 0.03} y={height / 2} z={-depth / 2 + 0.11} length={inner * 0.86} active={item.id === activeId} onActive={onActive} onPick={onPick} />
      ))}

      {/* Side panels and rear door, each drawn on its inner face only: from the front the cabinet is closed and dark,
          and a panel between the camera and the equipment is left out, so the equipment shows in its full depth. */}
      {signs.map((sx) => (
        <mesh key={`side${sx}`} position={[sx * (width / 2 - 0.004), height / 2, 0]} rotation={[0, (-sx * Math.PI) / 2, 0]}>
          <planeGeometry args={[depth - POST * 2, inner]} />
          <meshStandardMaterial color="#121417" roughness={0.7} metalness={0.15} />
        </mesh>
      ))}
      <mesh position={[0, height / 2, -depth / 2 + 0.004]}>
        <planeGeometry args={[width - POST * 2, inner]} />
        <meshStandardMaterial map={door} roughness={0.7} metalness={0.15} />
      </mesh>
    </>
  );
}

interface Rack3DProps {
  ref?: Ref<RigApi>;
  data: Elevation;
  /** Outside size of the cabinet; a 600 × 1200 mm cabinet is drawn when it is not known. */
  widthMm: number | null | undefined;
  depthMm: number | null | undefined;
  /** Item with a white outline, e.g. the one pointed at. */
  activeId: number | null;
  onActive: (id: number | null) => void;
  /** Leaves the cabinet with this one item in it. */
  onlyId?: number | null;
  onPick?: (id: number) => void;
  /** Direction the camera starts from, in degrees; 0 is the front, 180 the back. */
  startDeg?: number;
  /** For the view buttons over the picture; without it there are none. */
  onTurn?: (to: "front" | "back") => void;
}

/** A rack in 3D with its view buttons. Drag turns it, the wheel zooms. */
export function Rack3D({ ref, data, widthMm, depthMm, activeId, onActive, onlyId = null, onPick, startDeg = 28, onTurn }: Rack3DProps) {
  const rig = useRef<RigApi>(null);
  useImperativeHandle(ref, () => ({
    goTo: (...a) => rig.current?.goTo(...a),
    orbit: (...a) => rig.current?.orbit(...a),
    zoom: (...a) => rig.current?.zoom(...a),
  }));
  const [azimuthDeg] = useState(startDeg);
  return (
    <div className="view3d view3d-slate border border-[var(--color-line-soft)]" style={{ cursor: "grab" }}>
      {webglAvailable() ? (
        <WarmCanvas flat dpr={[1, 2]} camera={{ fov: FOV, near: 0.05, far: 100 }} gl={{ antialias: true, preserveDrawingBuffer: true }}>
          <RackModel
            ref={rig}
            data={data}
            width={widthMm ? widthMm / 1000 : 0.6}
            depth={depthMm ? depthMm / 1000 : 1.2}
            azimuthDeg={azimuthDeg}
            activeId={activeId}
            onActive={onActive}
            onlyId={onlyId}
            onPick={onPick}
          />
        </WarmCanvas>
      ) : (
        <div className="view3d-off">No 3D in this browser</div>
      )}
      {onTurn ? (
        <div className="view3d-bar">
          <div className="btn-group" role="group" aria-label="Rack view">
            <Button size="sm" onClick={() => onTurn("front")}>
              Front
            </Button>
            <Button size="sm" onClick={() => onTurn("back")}>
              Back
            </Button>
            <Button size="sm" onClick={() => rig.current?.goTo(90, 84)}>
              Side
            </Button>
            <Button size="sm" onClick={() => rig.current?.goTo(28, 76)}>
              Angle
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
