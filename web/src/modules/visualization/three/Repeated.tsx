import { createPortal } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Color, Float32BufferAttribute, Scene } from "three";
import type { BufferGeometry, Matrix4, Mesh, MeshStandardMaterial, Object3D } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { Instances } from "./Instances";

interface Part {
  key: string;
  geometry: BufferGeometry;
  material: MeshStandardMaterial;
  cast: boolean;
  receive: boolean;
  order: number;
}

/** What two surfaces must have in common to be drawn together. The colour is not among them: it goes into the shape. */
function finishKey(mesh: Mesh, m: MeshStandardMaterial): string {
  return [
    m.type, m.roughness, m.metalness, m.map?.uuid, m.emissiveMap?.uuid, m.emissive?.getHex(), m.emissiveIntensity, m.side, m.transparent, m.opacity, m.depthWrite,
    m.polygonOffset, m.polygonOffsetFactor, mesh.castShadow, mesh.receiveShadow, mesh.renderOrder,
  ].join("|");
}

/** The shape with its place in the whole and its colour written into it. */
function placed(mesh: Mesh, color: Color): BufferGeometry {
  const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv", "color"].includes(name)) g.deleteAttribute(name);
  g.clearGroups();
  const own = (mesh.material as MeshStandardMaterial).vertexColors ? g.getAttribute("color") : undefined;
  const tone: number[] = [];
  for (let i = 0; i < g.getAttribute("position").count; i++) tone.push(color.r * (own ? own.getX(i) : 1), color.g * (own ? own.getY(i) : 1), color.b * (own ? own.getZ(i) : 1));
  g.setAttribute("color", new Float32BufferAttribute(tone, 3));
  return g.applyMatrix4(mesh.matrixWorld);
}

/** Joins the meshes under `root` into one per finish. */
function join(root: Object3D): Part[] {
  root.updateMatrixWorld(true);
  const groups = new Map<string, Mesh[]>();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const key = finishKey(mesh, mesh.material as MeshStandardMaterial);
    groups.set(key, [...(groups.get(key) ?? []), mesh]);
  });
  return [...groups].map(([key, meshes]) => {
    const shapes = meshes.map((m) => placed(m, (m.material as MeshStandardMaterial).color));
    const geometry = mergeGeometries(shapes);
    shapes.forEach((s) => s.dispose());
    const first = meshes[0]!;
    const material = (first.material as MeshStandardMaterial).clone();
    material.color.set("#ffffff");
    material.vertexColors = true;
    return { key, geometry, material, cast: first.castShadow, receive: first.receiveShadow, order: first.renderOrder };
  });
}

/**
 * Something built from many small parts, drawn at every one of `places` in a few commands: the parts are made once, off the
 * scene, and joined by finish. They must not move by themselves. `of` names what is built; when it changes the parts are joined anew.
 */
export function Repeated({ of, places, children }: { of: string; places: ReadonlyArray<Matrix4>; children: ReactNode }) {
  const workshop = useMemo(() => new Scene(), []);
  const [parts, setParts] = useState<ReadonlyArray<Part>>([]);
  useLayoutEffect(() => {
    // the parts can only be joined once they have been made
    // oxlint-disable-next-line react/set-state-in-effect
    setParts(join(workshop));
  }, [workshop, of]);
  useEffect(
    () => () => {
      for (const p of parts) {
        p.geometry.dispose();
        p.material.dispose();
      }
    },
    [parts],
  );
  return (
    <>
      {createPortal(children, workshop)}
      {parts.map((p) => (
        <Instances key={p.key} places={places} geometry={p.geometry} castShadow={p.cast} receiveShadow={p.receive} renderOrder={p.order}>
          <primitive object={p.material} attach="material" />
        </Instances>
      ))}
    </>
  );
}
