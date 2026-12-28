import { expect, test } from "vitest";

import type { SceneObject } from "./api";
import { oneFeedKw, withLosses } from "./feeds";

const rack = (id: number, measuredKw: number | null) => ({ id, rack: { measuredKw } }) as unknown as SceneObject;

test("a PDU takes over all its racks draw, known only when every rack is measured", () => {
  expect(oneFeedKw([1, 2], [rack(1, 1.5), rack(2, 2), rack(3, 9)])).toBe(3.5);
  expect(oneFeedKw([1, 2], [rack(1, 1.5), rack(2, null)])).toBeNull();
  expect(oneFeedKw([1, 4], [rack(1, 1.5)])).toBeNull(); // a rack in another room
  expect(oneFeedKw([], [rack(1, 1.5)])).toBeNull();
});

test("a UPS also carries the losses below it", () => {
  expect(withLosses(150, 84, 80)).toBeCloseTo(157.5);
  expect(withLosses(150, 78, 80)).toBe(150); // readings a moment apart
  expect(withLosses(150, 84, null)).toBe(150);
  expect(withLosses(null, 84, 80)).toBeNull();
});
