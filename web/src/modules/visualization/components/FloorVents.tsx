import { useEffect, useMemo } from "react";
import { BufferGeometry, Float32BufferAttribute } from "three";

import type { Scene, Tile } from "../api";
import { floorSize } from "../scene3d";
import { ventTexture } from "../three/labels";

import { FLOOR_ORDER, PAINT } from "./floorOrder";

function useDisposed<T extends { dispose: () => void }>(made: T): T {
  useEffect(() => () => made.dispose(), [made]);
  return made;
}

/** Tiles as one flat mesh on the floor. `inset` leaves the joint around each tile free. */
function tileMesh(tiles: ReadonlyArray<Tile>, tileM: number, width: number, depth: number, inset: number): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  tiles.forEach(({ col, row }, i) => {
    const [x0, x1] = [(col + inset) * tileM - width / 2, (col + 1 - inset) * tileM - width / 2];
    const [z0, z1] = [(row + inset) * tileM - depth / 2, (row + 1 - inset) * tileM - depth / 2];
    position.push(x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1);
    normal.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    uv.push(0, 1, 1, 1, 1, 0, 0, 0);
    index.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4, i * 4 + 3, i * 4 + 2);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/** The floor vents as metal grilles in the raised floor. The aisle colours belong to the 2D map only. */
export function FloorVents({ grid, vents }: Pick<Scene, "grid" | "vents">) {
  const { width, depth } = floorSize(grid);
  const grille = useDisposed(useMemo(() => ventTexture(), []));
  // the scene is read again every few seconds: the mesh is made anew only when the vents change
  const ventKey = JSON.stringify(vents ?? []);
  const ventMesh = useDisposed(useMemo(() => tileMesh(JSON.parse(ventKey) as Tile[], grid.tileSizeM, width, depth, 0.02), [ventKey, grid.tileSizeM, width, depth]));

  if (!vents?.length) return null;
  return (
    <mesh geometry={ventMesh} position={[0, 0.004, 0]} renderOrder={FLOOR_ORDER.vents} receiveShadow>
      <meshStandardMaterial map={grille} roughness={0.5} metalness={0.35} {...PAINT} />
    </mesh>
  );
}
