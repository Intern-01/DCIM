import { expect, test, vi } from "vitest";

import type { Scene, SceneGrid, SceneObject } from "./api";
import { backgroundSizeM } from "./background";
import { objectLevel, rackValue, rackValueText, statusLevel } from "./colours";
import { EMPTY_HISTORY, pushStep, redoStep, undoAll, undoStep } from "./editHistory";
import type { EditStep } from "./editHistory";
import { baseFootprint, checkPlacement, columnLetters, footprint, frontEdge, gridCount, gridLabels, inside, nextRotation, overlaps, rangeLabel, rectOf, rotated } from "./geometry";
import { humidityColor, idwGrid } from "./heatmap";

const GRID: SceneGrid = { cols: 20, rows: 15, tileSizeM: 0.6, lengthM: 12, widthM: 9, originCorner: "top_left", ...gridLabels(20, 15, "top_left") };

function object(over: Partial<SceneObject>): SceneObject {
  return {
    id: 1, name: "A04", itemClass: "cabinet", status: "installed", makeName: null, modelName: null, customer: null,
    gridCol: 8, gridRow: 3, rotationDeg: 0, footprintCols: 1, footprintRows: 2, widthMm: 600, depthMm: 1200, heightMm: 1991, tiles: "I4–I5",
    commStatus: "none", alarm: { state: "none", count: 0 }, ...over,
  };
}

const RACK = { totalU: 42, usedU: 17, usedPct: 40.5, budgetedKw: 3, measuredKw: 6.6, powerLimitKw: 8, budgetPct: 37.5, measuredPct: 82.5, maxInletTempC: 28.4, rowName: "A", aisleType: null, itemCount: 15, sensorCount: 1 };
const LIMITS = { temperature: { warn: 25, crit: 27 }, power: { warn: 80, crit: 95 }, space: { warn: 70, crit: 90 } };

test("footprints follow the API rules: ceil(size / tile), swapped at 90 and 270", () => {
  expect(gridCount(12, 0.6)).toBe(20);
  expect(gridCount(8, 0.6)).toBe(14);
  expect(footprint(600, 1200, 0.6, 0)).toEqual({ cols: 1, rows: 2 });
  expect(footprint(600, 1200, 0.6, 90)).toEqual({ cols: 2, rows: 1 });
  expect(footprint(5000, 1800, 0.6, 0)).toEqual({ cols: 9, rows: 3 });
  expect(rotated({ cols: 1, rows: 2 }, 270)).toEqual({ cols: 2, rows: 1 });
  expect(rotated({ cols: 1, rows: 2 }, 180)).toEqual({ cols: 1, rows: 2 });
  expect(baseFootprint("cabinet", null, 0.6)).toEqual({ cols: 1, rows: 2 });
  expect(baseFootprint("ups", { widthMm: 1200, depthMm: 850 }, 0.6)).toEqual({ cols: 2, rows: 2 });
  expect(baseFootprint("sensor", null, 0.6)).toEqual({ cols: 1, rows: 1 });
  expect(nextRotation(270)).toBe(0);
  expect(frontEdge(0)).toBe("bottom");
  expect(frontEdge(90)).toBe("left");
});

test("grid labels count from the origin corner", () => {
  expect(columnLetters(0)).toBe("A");
  expect(columnLetters(26)).toBe("AA");
  expect(gridLabels(3, 2, "top_left")).toEqual({ columnLabels: ["A", "B", "C"], rowLabels: ["1", "2"] });
  expect(gridLabels(3, 2, "bottom_right")).toEqual({ columnLabels: ["C", "B", "A"], rowLabels: ["2", "1"] });
  expect(rangeLabel({ col: 8, row: 3, cols: 1, rows: 2 }, GRID)).toBe("I4–I5");
  expect(rangeLabel({ col: 0, row: 0, cols: 1, rows: 1 }, GRID)).toBe("A1");
});

test("a placement is refused on an occupied tile or outside the room; sensors never block", () => {
  const a04 = object({});
  const pin = object({ id: 2, name: "TH-1", itemClass: "sensor", gridCol: 5, gridRow: 5, footprintCols: 0, footprintRows: 0 });
  expect(rectOf(a04)).toEqual({ col: 8, row: 3, cols: 1, rows: 2 });
  expect(overlaps({ col: 8, row: 4, cols: 1, rows: 2 }, rectOf(a04)!)).toBe(true);
  expect(overlaps({ col: 9, row: 3, cols: 1, rows: 2 }, rectOf(a04)!)).toBe(false);
  expect(inside({ col: 19, row: 14, cols: 1, rows: 2 }, GRID)).toBe(false);

  expect(checkPlacement({ col: 8, row: 4, cols: 1, rows: 2 }, "cabinet", GRID, [a04, pin])).toEqual({ ok: false, reason: "Taken", blocker: "A04" });
  expect(checkPlacement({ col: 19, row: 14, cols: 1, rows: 2 }, "cabinet", GRID, [a04])).toEqual({ ok: false, reason: "Outside" });
  expect(checkPlacement({ col: 5, row: 5, cols: 1, rows: 2 }, "cabinet", GRID, [a04, pin]).ok).toBe(true);
  expect(checkPlacement({ col: 8, row: 3, cols: 1, rows: 1 }, "sensor", GRID, [a04]).ok).toBe(true);
  // moving an object does not collide with itself
  expect(checkPlacement({ col: 8, row: 4, cols: 1, rows: 2 }, "cabinet", GRID, [a04], a04.id).ok).toBe(true);
});

test("rack colour follows the mode and its thresholds", () => {
  const rack = object({ rack: RACK });
  expect(rackValue(rack, "temperature")).toBe(28.4);
  expect(rackValue(rack, "power")).toBe(82.5);
  expect(rackValue(object({ rack: { ...RACK, measuredPct: null } }), "power")).toBe(37.5);
  expect(objectLevel(rack, "temperature", LIMITS)).toBe("crit");
  expect(objectLevel(rack, "power", LIMITS)).toBe("warn");
  expect(objectLevel(rack, "space", LIMITS)).toBe("ok");
  expect(objectLevel(object({ itemClass: "crac" }), "temperature", LIMITS)).toBeNull();
  expect(rackValueText(rack, "temperature")).toBe("28.4°");
  expect(rackValueText(rack, "power")).toBe("83%");
  expect(statusLevel(object({ alarm: { state: "critical", count: 1 } }))).toBe("crit");
  expect(statusLevel(object({ commStatus: "offline" }))).toBe("off");
  expect(statusLevel(object({}))).toBe("ok");
});

test("the heatmap grid equals the sensor value at a sensor and stays between the values elsewhere", () => {
  expect(idwGrid([], 4, 3)).toBeNull();
  const grid = idwGrid([{ x: 0.5, y: 0.5, value: 20 }, { x: 3.5, y: 0.5, value: 30 }], 4, 1)!;
  expect(grid).toHaveLength(1);
  expect(grid[0]![0]).toBe(20);
  expect(grid[0]![3]).toBe(30);
  expect(grid[0]![1]!).toBeGreaterThan(20);
  expect(grid[0]![1]!).toBeLessThan(25);
  expect(grid[0]![2]!).toBeGreaterThan(25);
  expect(humidityColor(10)).toBe(humidityColor(20));
  expect(humidityColor(48)).toMatch(/^#[0-9a-f]{6}$/);
});

test("a calibrated drawing is scaled by its two points; an uncalibrated one fills the room", () => {
  const room = { lengthM: 12, widthM: 9 };
  expect(backgroundSizeM(room, null, { width: 1200, height: 900 })).toEqual({ widthM: 12, heightM: 9 });
  // 400 px apart = 2 m → 200 px per metre
  const size = backgroundSizeM(room, { calibration: { x1: 100, y1: 100, x2: 500, y2: 100, distanceM: 2 } }, { width: 1200, height: 900 });
  expect(size.widthM).toBeCloseTo(6);
  expect(size.heightM).toBeCloseTo(4.5);
  expect(backgroundSizeM(room, { calibration: { x1: 0, y1: 0, x2: 10, y2: 0, distanceM: 1 } }, null)).toEqual({ widthM: 12, heightM: 9 });
});

test("undo, redo and cancel run the steps in the right order", async () => {
  const log: string[] = [];
  const step = (name: string): EditStep => ({ label: name, undo: vi.fn(async () => void log.push(`undo ${name}`)), redo: vi.fn(async () => void log.push(`redo ${name}`)) });

  let h = pushStep(pushStep(EMPTY_HISTORY, step("place C01")), step("move A04"));
  h = await undoStep(h);
  expect(log).toEqual(["undo move A04"]);
  expect(h.done.map((s) => s.label)).toEqual(["place C01"]);
  expect(h.undone.map((s) => s.label)).toEqual(["move A04"]);

  h = await redoStep(h);
  expect(log).toEqual(["undo move A04", "redo move A04"]);
  expect(h.undone).toHaveLength(0);

  // a new change after an undo clears the redo list
  h = pushStep(await undoStep(h), step("rotate UPS-1"));
  expect(h.undone).toHaveLength(0);
  expect(h.done.map((s) => s.label)).toEqual(["place C01", "rotate UPS-1"]);

  log.length = 0;
  h = await undoAll(h);
  expect(log).toEqual(["undo rotate UPS-1", "undo place C01"]);
  expect(h).toEqual({ done: [], undone: [] });
  expect(await undoStep(h)).toBe(h);
});

test("scene type has the fields the map draws", () => {
  const scene: Scene = { roomId: 4, roomName: "Data Hall 1", spaceType: "white", grid: GRID, background: null, objects: [object({ rack: RACK })], unplacedCount: 0, generatedAt: "" };
  expect(scene.objects[0]!.rack!.maxInletTempC).toBe(28.4);
});
