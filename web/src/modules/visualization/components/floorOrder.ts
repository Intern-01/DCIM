/**
 * The floor is a stack of flat layers a few millimetres apart: too close for the depth test to tell them apart from afar, which
 * shows as flicker. So they are drawn in this order, each over the one before, and only the slab counts for the depth test.
 */
export const FLOOR_ORDER = { slab: -20, tiles: -19, yard: -18, vents: -17, drawing: -16, heat: -15, grid: -14, names: -13, shadows: -12, selected: -11 } as const;

/** Settings of a material that is painted on a surface: it is hidden by what stands in front of it, and hides nothing itself. */
export const PAINT = { depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 } as const;
