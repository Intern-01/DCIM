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

// ---------------------------------------------------------------- 3D scene

test("3D boxes stand on their tiles with the model's size and the floor map's rotation", async () => {
  const { floorSize, objectBox, sensorPoint } = await import("./scene3d");
  expect(floorSize(GRID)).toEqual({ width: 12, depth: 9 });

  // A04: column I (8), rows 4–5 (3–4), 600 × 1200 × 1991 mm, rotation 0
  const a04 = objectBox(object({}), GRID)!;
  expect(a04.x).toBeCloseTo(8.5 * 0.6 - 6);
  expect(a04.z).toBeCloseTo(4 * 0.6 - 4.5);
  expect([a04.width, a04.depth, a04.height]).toEqual([0.6, 1.2, 1.991]);
  expect(a04.rotationY).toBeCloseTo(0);

  // turned 90°: the footprint is 2 × 1 tiles, the box keeps its own width and depth and is turned clockwise
  const turned = objectBox(object({ rotationDeg: 90, footprintCols: 2, footprintRows: 1 }), GRID)!;
  expect(turned.x).toBeCloseTo(9 * 0.6 - 6);
  expect(turned.z).toBeCloseTo(3.5 * 0.6 - 4.5);
  expect([turned.width, turned.depth]).toEqual([0.6, 1.2]);
  expect(turned.rotationY).toBeCloseTo(-Math.PI / 2);

  // no model size: the box fills its tiles; no tile: no box
  const bare = objectBox(object({ itemClass: "ups", widthMm: 0, depthMm: 0, heightMm: 0, footprintCols: 2, footprintRows: 2 }), GRID)!;
  expect([bare.width, bare.depth, bare.height]).toEqual([1.16, 1.16, 1.95]);
  expect(objectBox(object({ gridCol: null, gridRow: null }), GRID)).toBeNull();

  const pin = object({ itemClass: "sensor", sensor: { cabinetId: null, cabinetName: null, sensorPosition: null, x: 10, y: 7.5, heightM: 1.8, temperatureC: 22.4, humidityPct: 46, ts: null } });
  expect(sensorPoint(pin, GRID)).toEqual({ x: 0, y: 1.8, z: 0 });
  expect(sensorPoint(object({}), GRID)).toBeNull();
});

test("camera presets, fit distance and the shortest turn", async () => {
  const { fitDistance, MAX_POLAR_DEG, presetAngles, shortestTurn, VIEW_PRESETS } = await import("./scene3d");
  expect(VIEW_PRESETS.map((p) => p.value)).toEqual(["top", "iso", "front", "back", "left", "right"]);
  expect(presetAngles("top")).toEqual({ azimuthDeg: 0, polarDeg: 0 });
  expect(presetAngles("back")).toEqual({ azimuthDeg: 180, polarDeg: MAX_POLAR_DEG });
  expect(presetAngles("left").azimuthDeg).toBe(-90);
  // a 90° field of view sees a sphere of radius r from r·√2; a narrow window needs more distance
  expect(fitDistance(5, 90, 2)).toBeCloseTo(5 * Math.SQRT2);
  expect(fitDistance(5, 90, 0.5)).toBeGreaterThan(fitDistance(5, 90, 2));
  expect(shortestTurn(0, Math.PI / 2)).toBeCloseTo(Math.PI / 2);
  expect(shortestTurn((170 * Math.PI) / 180, (-170 * Math.PI) / 180)).toBeCloseTo((20 * Math.PI) / 180);
  expect(shortestTurn((-170 * Math.PI) / 180, (170 * Math.PI) / 180)).toBeCloseTo((-20 * Math.PI) / 180);
});

test("live values shown on equipment: UPS, generator, CRAC, floor PDU and rack", async () => {
  const { liveLines, rackRows } = await import("./scene3d");
  const value = (role: string, v: number, text: string | null = null) => ({ pointId: 1, role, name: role, value: v, text, unit: null, ts: null, quality: "good" });

  const ups = object({ itemClass: "ups", values: [value("ups_mode", 1, "Online"), value("ups_load_pct", 23), value("ups_battery_pct", 94), value("ups_runtime_min", 52), value("ups_alarm", 0, "Normal")] });
  expect(liveLines(ups).map((l) => `${l.label} ${l.value}`)).toEqual(["Mode Online", "Load 23 %", "Battery 94 %", "Runtime 52 min"]);
  expect(liveLines(ups).map((l) => l.short)).toEqual(["Online", "Load 23 %", "Batt 94 %", "52 min"]);
  expect(liveLines(ups).some((l) => l.bad)).toBe(false);

  // on battery with an active alarm: both are flagged
  const onBattery = object({ itemClass: "ups", values: [value("ups_mode", 2, "On battery"), value("ups_alarm", 1, "Active")] });
  expect(liveLines(onBattery)).toEqual([
    { label: "Mode", value: "On battery", bad: true, short: "On battery" },
    { label: "Alarm", value: "Active", bad: true, short: "Active" },
  ]);

  const gen = object({ itemClass: "generator", values: [value("gen_status", 0, "Stopped"), value("gen_mode", 2, "Auto"), value("gen_fuel_pct", 82), value("gen_output_kw", 0)] });
  expect(liveLines(gen).map((l) => l.short)).toEqual(["Stopped", "Auto", "Fuel 82 %", "0 kW"]);

  const crac = object({ itemClass: "crac", values: [value("crac_status", 1, "On"), value("crac_supply_temp", 18.2), value("crac_return_temp", 27.2)] });
  expect(liveLines(crac).map((l) => l.short)).toEqual(["On", "Sup 18.2 °C", "Ret 27.2 °C"]);

  const pdu = object({ itemClass: "floor_pdu", values: [value("pdu_kw", 39.35), value("pdu_inlet_a", 57.02), value("pdu_voltage", 398.2)] });
  expect(liveLines(pdu).map((l) => l.value)).toEqual(["39.4 kW", "57.0 A", "398 V"]);

  expect(liveLines(object({ rack: RACK })).map((l) => `${l.label} ${l.value}`)).toEqual(["Inlet 28.4 °C", "Power Actual 6.60 of 8.0 kW", "U used 17 of 42"]);
  expect(liveLines(object({ itemClass: "ups" }))).toEqual([]);

  expect(rackRows([object({ rack: { ...RACK, rowName: "B" } }), object({ rack: RACK }), object({ rack: { ...RACK, rowName: null } }), object({ itemClass: "crac" })])).toEqual(["A", "B"]);
});
