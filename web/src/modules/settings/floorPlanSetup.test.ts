import { expect, test } from "vitest";

import { planDefaults } from "./pages/FloorPlanSetupPage";

test("a new floor plan starts from the room's size; a saved plan keeps its own", () => {
  expect(planDefaults(null, { lengthM: 9.6, widthM: 7.2 })).toEqual({ lengthM: 9.6, widthM: 7.2 });
  expect(planDefaults(null, { lengthM: null, widthM: null })).toEqual({ lengthM: 12, widthM: 9 });
  expect(planDefaults(null, null)).toEqual({ lengthM: 12, widthM: 9 });
  expect(planDefaults({ lengthM: 20, widthM: 15 }, { lengthM: 9.6, widthM: 7.2 })).toEqual({ lengthM: 20, widthM: 15 });
});
