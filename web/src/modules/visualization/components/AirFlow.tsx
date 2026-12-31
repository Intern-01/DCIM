import { useMemo } from "react";
import { CatmullRomCurve3, Vector3 } from "three";

import { AIR_COLOR } from "../airflow";
import type { AirPaths, AirPoint } from "../airflow";

import { Flow } from "./Flow";

const curveOf = (path: ReadonlyArray<AirPoint>) => new CatmullRomCurve3(path.map(([x, y, z]) => new Vector3(x, y, z)), false, "catmullrom", 0.25);

/** The lines and arrows of the power path, as it draws them when there are many runs. */
const LOOK = { gap: 2.4, speed: 1.6, size: 1.5, line: 1, lineRadius: 0.035 } as const;

/**
 * Where the air is expected to go, in the room as it is lit, drawn like the power path: blue from the cooling units along
 * the floor, up the vents and into the rack fronts; red out of the backs, over the racks and back to the cooling units.
 */
export function AirFlow({ paths }: { paths: AirPaths }) {
  const cold = useMemo(() => paths.cold.map(curveOf), [paths.cold]);
  const hot = useMemo(() => paths.hot.map(curveOf), [paths.hot]);
  return (
    <>
      <Flow curves={cold} color={AIR_COLOR.cold} {...LOOK} />
      <Flow curves={hot} color={AIR_COLOR.hot} {...LOOK} />
    </>
  );
}
