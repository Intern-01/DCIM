import { memo, useMemo } from "react";
import { CylinderGeometry, SphereGeometry } from "three";

import { LEVEL_COLOR } from "@/shared/thresholds";

import type { SceneObject } from "../api";
import { alarmLevel } from "../colours";
import { Instances, partOf, standing } from "../three/Instances";

import { PinPulse } from "./alarmMarks";

const BALL = new SphereGeometry(0.075, 18, 12);
const RIM = new SphereGeometry(0.092, 18, 12);
const STEM = new CylinderGeometry(0.012, 0.012, 1, 8);

export interface Pin {
  o: SceneObject;
  point: { x: number; y: number; z: number };
  /** Colour of the reading; an alarm goes before it. */
  color: string;
}

interface SensorPinsProps {
  pins: ReadonlyArray<Pin>;
  selectedId: number | null;
  hoverId: number | null;
  onHover: (id: number | null) => void;
  onPick: (o: SceneObject) => void;
}

/** The room sensors: a ball at its mounting height on a stem. An alarming sensor pulses. */
export const SensorPins = memo(function SensorPins({ pins, selectedId, hoverId, onHover, onPick }: SensorPinsProps) {
  const shown = useMemo(
    () =>
      pins.map((p) => {
        const alarm = alarmLevel(p.o);
        const base = standing(p.point.x, p.point.z, 0);
        const size = p.o.id === selectedId || p.o.id === hoverId ? 1.35 : 1;
        return {
          ...p,
          alarm,
          color: alarm ? LEVEL_COLOR[alarm] : p.color,
          stem: partOf(base, [0, p.point.y / 2, 0], [0, 0, 0], [1, p.point.y, 1]),
          ball: partOf(base, [0, p.point.y, 0], [0, 0, 0], [size, size, size]),
        };
      }),
    [pins, selectedId, hoverId],
  );
  const byColor = useMemo(() => {
    const groups = new Map<string, typeof shown>();
    for (const p of shown) groups.set(p.color, [...(groups.get(p.color) ?? []), p]);
    return [...groups].map(([color, list]) => ({ color, list, places: list.map((p) => p.ball) }));
  }, [shown]);
  const stems = useMemo(() => shown.map((p) => p.stem), [shown]);
  const rims = useMemo(() => shown.map((p) => p.ball), [shown]);
  const rimColors = useMemo(() => shown.map((p) => (p.o.id === selectedId ? "#14191e" : "#ffffff")), [shown, selectedId]);
  return (
    <>
      <Instances places={stems} geometry={STEM}>
        <meshStandardMaterial color="#59636d" roughness={0.6} />
      </Instances>
      {byColor.map(({ color, list, places }) => (
        <Instances key={color} places={places} geometry={BALL} onHover={(k) => onHover(k === null ? null : list[k]!.o.id)} onPick={(k) => onPick(list[k]!.o)}>
          <meshStandardMaterial color={color} roughness={0.45} emissive={color} emissiveIntensity={0.25} />
        </Instances>
      ))}
      <Instances places={rims} geometry={RIM} colors={rimColors}>
        <meshBasicMaterial side={1} toneMapped={false} />
      </Instances>
      {shown.map((p) =>
        p.alarm ? (
          <group key={p.o.id} position={[p.point.x, 0, p.point.z]}>
            <PinPulse y={p.point.y} color={LEVEL_COLOR[p.alarm]} />
          </group>
        ) : null,
      )}
    </>
  );
});
