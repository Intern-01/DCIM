import type { SceneObject } from "./api";

type Unit = Pick<SceneObject, "id" | "itemClass" | "values" | "rating">;

/** What a cooling unit delivers now, from its share of its rating. */
export function coolingKw(unit: Unit): number | null {
  const pct = unit.values?.find((v) => v.role === "crac_cooling_pct")?.value ?? null;
  return pct === null || !unit.rating?.kw ? null : (pct / 100) * unit.rating.kw;
}

/**
 * What the other cooling units of the room would deliver without this one, and what they can deliver together.
 * Only units that are on and send their output count. Null when that of this unit is not known, limitKw 0 when there is no other.
 */
export function withoutUnit(unit: Unit, objects: ReadonlyArray<Unit>): { kw: number; limitKw: number } | null {
  const own = coolingKw(unit);
  if (own === null) return null;
  let kw = own;
  let limitKw = 0;
  for (const o of objects) {
    if (o.itemClass !== "crac" || o.id === unit.id || o.values?.find((v) => v.role === "crac_status")?.value === 0) continue;
    const now = coolingKw(o);
    if (now === null) continue;
    kw += now;
    limitKw += o.rating!.kw!;
  }
  return { kw, limitKw };
}
