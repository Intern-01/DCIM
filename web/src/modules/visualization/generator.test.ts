import { expect, test } from "vitest";

import { fuelHours, fuelText, loadToCarryKw } from "./generator";

const ups = (measuredKw: number | null) => ({ measuredKw, budgetW: null });

test("the load to carry is known only when every part of it is", () => {
  expect(loadToCarryKw([ups(90), ups(86)])).toBe(176);
  expect(loadToCarryKw([ups(90), { measuredKw: null, budgetW: 9000 }])).toBe(99);
  expect(loadToCarryKw([ups(90), ups(null)])).toBeNull();
  expect(loadToCarryKw([])).toBeNull();
});

test("the fuel lasts by tank, level, load and use", () => {
  expect(fuelText(fuelHours(82, 1000, 176, null))).toBe("About 17 h");
  expect(fuelText(fuelHours(82, 1000, 176, 0.54))).toBe("About 9 h");
  expect(fuelText(fuelHours(2, 1000, 176, null))).toBe("About 25 min");
  expect(fuelText(fuelHours(82, null, 176, null))).toBe("—");
  expect(fuelText(fuelHours(82, 1000, null, null))).toBe("—");
  expect(fuelText(fuelHours(82, 1000, 0, null))).toBe("—");
});
