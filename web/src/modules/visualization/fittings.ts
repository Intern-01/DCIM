import type { SceneArea } from "./api";

/** What can stand in an area without being an asset. It is part of the drawing: it has no page, no readings and no place in the Add list. */
export const FITTINGS = {
  battery_cabinet: { label: "Battery cabinet", widthM: 0.75, depthM: 0.85 },
  switchboard: { label: "Switchboard", widthM: 0.8, depthM: 0.6 },
  fuel_tank: { label: "Fuel tank", widthM: 2.4, depthM: 1.1 },
  fibre_frame: { label: "Fibre frame", widthM: 0.7, depthM: 0.45 },
  /** The desk with its chair. */
  desk: { label: "Desk", widthM: 1.6, depthM: 1.5 },
  video_wall: { label: "Video wall", widthM: 4.8, depthM: 0.4 },
  workbench: { label: "Workbench", widthM: 1.8, depthM: 0.75 },
  shelf: { label: "Shelf", widthM: 1.2, depthM: 0.5 },
  trolley: { label: "Trolley", widthM: 0.9, depthM: 0.6 },
  pallet: { label: "Pallet", widthM: 1.2, depthM: 1 },
  pallet_jack: { label: "Pallet jack", widthM: 0.7, depthM: 1.6 },
} as const;

export type FittingKind = keyof typeof FITTINGS;

/** A fitting where it stands on the plan: its middle in metres from the top-left corner. At 0 degrees its front is towards higher rows. */
export interface StandingFitting {
  key: string;
  kind: FittingKind;
  x: number;
  y: number;
  rotationDeg: number;
}

const EPS = 0.01;

/** What stands in the areas. An area made smaller leaves out what no longer fits; it is there again when the area grows back. */
export function standingFittings(areas: ReadonlyArray<SceneArea>): StandingFitting[] {
  return areas.flatMap((a) =>
    (a.fittings ?? []).flatMap((f, i) => {
      const size = FITTINGS[f.kind as FittingKind];
      if (!size) return [];
      const [w, d] = f.rotationDeg % 180 === 0 ? [size.widthM, size.depthM] : [size.depthM, size.widthM];
      const fits = f.acrossM - w / 2 > -EPS && f.downM - d / 2 > -EPS && f.acrossM + w / 2 < a.lengthM + EPS && f.downM + d / 2 < a.widthM + EPS;
      return fits ? [{ key: `${a.id}-${i}`, kind: f.kind as FittingKind, x: a.leftM + f.acrossM, y: a.topM + f.downM, rotationDeg: f.rotationDeg }] : [];
    }),
  );
}
