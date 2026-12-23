import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type { Ref } from "react";

import { Button } from "@/shared/ui/Button";

import { DEFAULT_HEIGHT_M, fitDistance } from "../scene3d";
import { contactShadowTexture } from "../three/faceplates";
import { OrbitRig } from "../three/OrbitRig";
import type { RigApi } from "../three/OrbitRig";
import { StudioLight } from "../three/StudioLight";
import { WarmCanvas } from "../three/WarmCanvas";
import { webglAvailable } from "../three/webgl";

import { FloorCabinet } from "./FloorCabinet";

const FOV = 32;
const HALF_PI = Math.PI / 2;

function useDisposable<T extends { dispose: () => void }>(value: T): T {
  useEffect(() => () => value.dispose(), [value]);
  return value;
}

interface UnitProps {
  ref?: Ref<RigApi>;
  itemClass: string;
  make: string | null;
  width: number;
  depth: number;
  height: number;
}

function Unit({ ref, itemClass, make, width, depth, height }: UnitProps) {
  const get = useThree((s) => s.get);
  const distance = useMemo(() => {
    const { size } = get();
    return fitDistance(Math.hypot(height, depth, width) / 2, FOV, size.width / Math.max(size.height, 1)) * 1.05;
  }, [get, height, depth, width]);
  const shadow = useDisposable(useMemo(() => contactShadowTexture(), []));

  return (
    <>
      <StudioLight />
      <ambientLight intensity={0.3} />
      <directionalLight position={[1.8, 3.4, 4.2]} intensity={1.6} />
      <directionalLight position={[-3, 2.6, -3.4]} intensity={0.8} />
      <OrbitRig ref={ref} target={[0, height / 2, 0]} distance={distance} azimuthDeg={28} polarDeg={76} enablePan={false} />
      <mesh rotation={[-HALF_PI, 0, 0]} position={[0, 0.001, 0]}>
        <planeGeometry args={[width + 1.2, depth + 1.2]} />
        <meshBasicMaterial map={shadow} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <FloorCabinet itemClass={itemClass} make={make} width={width} depth={depth} height={height} near />
    </>
  );
}

const VIEWS = [
  { label: "Front", azimuth: 0, polar: 84 },
  { label: "Back", azimuth: 180, polar: 84 },
  { label: "Side", azimuth: 90, polar: 84 },
  { label: "Angle", azimuth: 28, polar: 76 },
];

interface Unit3DProps {
  itemClass: string;
  make?: string | null;
  widthMm: number | null;
  heightMm: number | null;
  depthMm: number | null;
  /** View buttons over the picture. */
  views?: boolean;
}

/** One piece of floor equipment in 3D, in its model's size. Drag turns it, the wheel zooms. */
export function Unit3D({ itemClass, make = null, widthMm, heightMm, depthMm, views = false }: Unit3DProps) {
  const rig = useRef<RigApi>(null);
  return (
    <div className="view3d view3d-slate border border-[var(--color-line-soft)]" style={{ cursor: "grab" }}>
      {webglAvailable() ? (
        <WarmCanvas flat dpr={[1, 2]} camera={{ fov: FOV, near: 0.05, far: 100 }} gl={{ antialias: true, preserveDrawingBuffer: true }}>
          <Unit
            ref={rig}
            itemClass={itemClass}
            make={make}
            width={widthMm ? widthMm / 1000 : 0.8}
            depth={depthMm ? depthMm / 1000 : 0.9}
            height={heightMm ? heightMm / 1000 : (DEFAULT_HEIGHT_M[itemClass] ?? 1.8)}
          />
        </WarmCanvas>
      ) : (
        <div className="view3d-off">No 3D in this browser</div>
      )}
      {views && webglAvailable() ? (
        <div className="view3d-bar">
          <div className="btn-group" role="group" aria-label="View">
            {VIEWS.map((v) => (
              <Button key={v.label} size="sm" onClick={() => rig.current?.goTo(v.azimuth, v.polar)}>
                {v.label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
