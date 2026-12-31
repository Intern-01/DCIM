import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { BufferGeometry, DoubleSide, Float32BufferAttribute, FrontSide } from "three";

import type { Scene } from "../api";
import { airReadings, heatZones, SLICE_TOP_M, sliceCanvas } from "../heatmap";
import type { HeatmapKind, HeatStops, SliceCut } from "../heatmap";
import { floorSize } from "../scene3d";
import { heatTexture, topLabelTexture } from "../three/labels";

/** Size of the unit's name on the sheet, in metres, and how far it stands in from the corner. */
const UNIT_LABEL = { w: 1.1, h: 0.36, inset: 0.12 } as const;

function useDisposable<T extends { dispose: () => void } | null>(value: T): T {
  useEffect(() => () => value?.dispose(), [value]);
  return value;
}

interface HeatSliceProps {
  scene: Pick<Scene, "objects" | "areas" | "grid">;
  kind: Exclude<HeatmapKind, "off">;
  cut: SliceCut;
  stops: HeatStops;
}

/**
 * The heat map on a sheet in the air instead of on the floor: lying flat at a height, or standing upright across the room.
 * Its colours are estimated between the sensors, each counted by its distance and its height.
 */
export function HeatSlice({ scene, kind, cut, stops }: HeatSliceProps) {
  const { grid } = scene;
  const { width, depth } = floorSize(grid);
  const invalidate = useThree((s) => s.invalidate);
  const readings = useMemo(() => airReadings(scene.objects, kind), [scene.objects, kind]);
  const zones = useMemo(() => heatZones({ areas: scene.areas, grid }), [scene.areas, grid]);
  const [on, at] = cut.on === "flat" ? (["flat", cut.heightM] as const) : (["upright", cut.acrossM] as const);
  const map = useDisposable(
    useMemo(() => {
      const canvas = sliceCanvas(readings, grid, on === "flat" ? { on, heightM: at } : { on, acrossM: at }, stops, zones);
      return canvas ? heatTexture(canvas) : null;
    }, [readings, grid, on, at, stops, zones]),
  );
  // the sheet's white rim, so its edge reads against the floor and the racks
  const rim = useDisposable(
    useMemo(() => {
      const [w, h] = on === "flat" ? [width / 2, depth / 2] : [depth / 2, SLICE_TOP_M / 2];
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new Float32BufferAttribute([-w, -h, 0, w, -h, 0, w, -h, 0, w, h, 0, w, h, 0, -w, h, 0, -w, h, 0, -w, -h, 0], 3));
      return geometry;
    }, [on, width, depth]),
  );
  // what the colours measure, written in a corner of the sheet; once for each side, so it reads from both
  const unit = useDisposable(useMemo(() => topLabelTexture(kind === "temperature" ? "°C" : "RH (%)", UNIT_LABEL.w, UNIT_LABEL.h, "#ffffff"), [kind]));
  useEffect(() => invalidate(), [map, rim, unit, invalidate]);
  if (!map) return null;
  const flat = on === "flat";
  const [halfW, halfH] = flat ? [width / 2, depth / 2] : [depth / 2, SLICE_TOP_M / 2];
  const corner = [halfW - UNIT_LABEL.w / 2 - UNIT_LABEL.inset, halfH - UNIT_LABEL.h / 2 - UNIT_LABEL.inset] as const;
  return (
    <group position={flat ? [0, at, 0] : [at - width / 2, SLICE_TOP_M / 2 + 0.01, 0]} rotation={flat ? [-Math.PI / 2, 0, 0] : [0, -Math.PI / 2, 0]}>
      <mesh renderOrder={4}>
        <planeGeometry args={flat ? [width, depth] : [depth, SLICE_TOP_M]} />
        <meshBasicMaterial map={map} transparent opacity={0.92} alphaTest={0.02} side={DoubleSide} toneMapped={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
      </mesh>
      <lineSegments geometry={rim} renderOrder={6}>
        <lineBasicMaterial color="#ffffff" transparent opacity={0.95} toneMapped={false} />
      </lineSegments>
      {[1, -1].map((face) => (
        <mesh key={face} position={[corner[0], corner[1], face * 0.012]} rotation={[0, face === 1 ? 0 : Math.PI, 0]} renderOrder={7}>
          <planeGeometry args={[UNIT_LABEL.w, UNIT_LABEL.h]} />
          <meshBasicMaterial map={unit} transparent depthWrite={false} side={FrontSide} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}
