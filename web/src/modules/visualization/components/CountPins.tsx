import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { CanvasTexture, PlaneGeometry, SRGBColorSpace } from "three";
import type { Texture } from "three";

import { Instances, standing } from "../three/Instances";

const FACE = new PlaneGeometry(1, 1);
/** Width and height of a pin in metres. */
const SIZE: [number, number] = [0.78, 1.04];
const PIN = "#0b6fc6";

// The pin always faces the camera and stands on its tip.
const VERTEX = `
uniform vec2 uSize;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 at = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  at.xy += (position.xy + vec2(0.0, 0.46)) * uSize;
  gl_Position = projectionMatrix * at;
}`;

const FRAGMENT = `
uniform sampler2D uMap;
varying vec2 vUv;
void main() {
  vec4 color = texture2D(uMap, vUv);
  if (color.a < 0.05) discard;
  gl_FragColor = color;
  #include <colorspace_fragment>
}`;

/** A map pin with a number in it. */
function pinTexture(count: number): CanvasTexture | null {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 128;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.fillStyle = PIN;
  g.strokeStyle = "#ffffff";
  g.lineWidth = 6;
  g.beginPath();
  g.arc(48, 46, 38, Math.PI * 0.82, Math.PI * 0.18);
  g.lineTo(48, 122);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = "#ffffff";
  const text = count > 999 ? "999+" : String(count);
  g.font = `700 ${text.length > 2 ? 32 : 46}px Arial`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 48, 48);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export interface CountPin {
  id: number;
  x: number;
  y: number;
  z: number;
  count: number;
}

/** Pins of one number: one picture, drawn for all of them in one command. */
function PinsOf({ map, pins }: { map: Texture; pins: ReadonlyArray<CountPin> }) {
  const spots = JSON.stringify(pins.map((p) => [p.x, p.y, p.z]));
  const places = useMemo(() => (JSON.parse(spots) as Array<[number, number, number]>).map(([x, y, z]) => standing(x, z, 0).setPosition(x, y, z)), [spots]);
  const args = useMemo(() => [{ uniforms: { uMap: { value: map }, uSize: { value: SIZE } }, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthTest: false, depthWrite: false }] as const, [map]);
  return (
    <Instances places={places} geometry={FACE} frustumCulled={false} renderOrder={9}>
      <shaderMaterial key={map.uuid} args={args} />
    </Instances>
  );
}

/** A pin over each rack that holds what was searched for, with how many it holds. */
export function CountPins({ pins }: { pins: ReadonlyArray<CountPin> }) {
  const invalidate = useThree((s) => s.invalidate);
  const counts = [...new Set(pins.map((p) => p.count))].sort((a, b) => a - b).join();
  const maps = useMemo(() => new Map(counts === "" ? [] : counts.split(",").map((c) => [Number(c), pinTexture(Number(c))] as const)), [counts]);
  useEffect(() => () => maps.forEach((m) => m?.dispose()), [maps]);
  useEffect(() => invalidate(), [pins, invalidate]);
  return [...maps].map(([count, map]) => (map ? <PinsOf key={count} map={map} pins={pins.filter((p) => p.count === count)} /> : null));
}
