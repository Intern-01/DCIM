import { expect, test } from "vitest";

import type { SceneObject } from "./api";
import { withoutUnit } from "./cooling";

const crac = (id: number, pct: number | null, status = 1, kw: number | null = 50) =>
  ({
    id, itemClass: "crac", rating: { kw },
    values: [{ role: "crac_status", value: status }, { role: "crac_cooling_pct", value: pct }],
  }) as unknown as SceneObject;

test("without a cooling unit the others take over what it delivers", () => {
  expect(withoutUnit(crac(1, 60), [crac(1, 60), crac(2, 40), crac(3, 50)])).toEqual({ kw: 75, limitKw: 100 });
});

test("a unit that is off, not read or without a capacity does not count as able to take over", () => {
  expect(withoutUnit(crac(1, 60), [crac(1, 60), crac(2, 40), crac(3, 0, 0), crac(4, null), crac(5, 50, 1, null)])).toEqual({ kw: 50, limitKw: 50 });
  expect(withoutUnit(crac(1, 60), [crac(1, 60)])).toEqual({ kw: 30, limitKw: 0 });
  expect(withoutUnit(crac(1, null), [crac(2, 40)])).toBeNull();
});
