import { useThree } from "@react-three/fiber";
import { useMemo } from "react";
import { PMREMGenerator } from "three";
import type { Texture, WebGLRenderer } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/** Pixels per side of the reflected room. Metal and paint blur it anyway, and every doubling costs seconds on built-in graphics. */
const DETAIL = 64;

const made = new WeakMap<WebGLRenderer, Texture>();

function studio(gl: WebGLRenderer): Texture {
  let texture = made.get(gl);
  if (!texture) {
    const pmrem = new PMREMGenerator(gl);
    const room = new RoomEnvironment();
    texture = pmrem.fromScene(room, 0.04, 0.1, 100, { size: DETAIL }).texture;
    room.dispose();
    pmrem.dispose();
    made.set(gl, texture);
  }
  return texture;
}

/**
 * Soft studio reflections for metal and paint: a small lit room rendered once per canvas in the browser, so nothing is downloaded.
 * The graphics context frees the texture when the canvas goes.
 * How much of the scene's light it gives is the canvas's `scene.environmentIntensity`.
 */
export function StudioLight() {
  const gl = useThree((s) => s.gl);
  const texture = useMemo(() => studio(gl), [gl]);
  return <primitive object={texture} attach="environment" />;
}
