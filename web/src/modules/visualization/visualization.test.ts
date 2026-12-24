import { expect, test, vi } from "vitest";

import type { Scene, SceneArea, SceneGrid, SceneObject } from "./api";
import { backgroundSizeM } from "./background";
import { objectLevel, rackValue, rackValueText, sensorLevel, statusLevel } from "./colours";
import { EMPTY_HISTORY, pushStep, redoStep, undoAll, undoStep } from "./editHistory";
import type { EditStep } from "./editHistory";
import { baseFootprint, checkPlacement, columnLetters, footprint, frontEdge, gridCount, gridLabels, inside, nextRotation, overlaps, rangeLabel, rectOf, rotated, snap } from "./geometry";
import { aislesOf, ventChange } from "./aisles";
import { areaWalls, doorLeaves, doorNear, doorsMeet, draggedBox, movedArea, nextAreaName, slidDoor, turnedArea, withDoorsInside } from "./areas";
import { heatAt, heatPoints, heatStops, heatZones, humidityColor, idwGrid, profileAt, rackProfiles, reachGrid } from "./heatmap";
import { depthRange } from "./scene3d";
import { layOut } from "./three/sheets";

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

test("footprints follow the API rules: size / tile at true scale, swapped at 90 and 270", () => {
  expect(gridCount(12, 0.6)).toBe(20);
  expect(gridCount(8, 0.6)).toBe(14);
  expect(footprint(600, 1200, 0.6, 0)).toEqual({ cols: 1, rows: 2 });
  expect(footprint(600, 1200, 0.6, 90)).toEqual({ cols: 2, rows: 1 });
  expect(footprint(5000, 1800, 0.6, 0)).toEqual({ cols: 8.3333, rows: 3 });
  expect(rotated({ cols: 1, rows: 2 }, 270)).toEqual({ cols: 2, rows: 1 });
  expect(rotated({ cols: 1, rows: 2 }, 180)).toEqual({ cols: 1, rows: 2 });
  expect(baseFootprint("cabinet", null, 0.6)).toEqual({ cols: 1, rows: 2 });
  expect(baseFootprint("ups", { widthMm: 1200, depthMm: 850 }, 0.6)).toEqual({ cols: 2, rows: 1.4167 });
  // the own size wins, part by part
  expect(baseFootprint("cabinet", { widthMm: 600, depthMm: 1200 }, 0.6, { widthMm: 800, depthMm: null })).toEqual({ cols: 1.3333, rows: 2 });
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

test("the heat map spreads from the sensors: reach is 0 at a sensor and 1 at the farthest tile", () => {
  expect(reachGrid([], 4, 3)).toBeNull();
  const reach = reachGrid([{ x: 0.5, y: 0.5, value: 20 }], 4, 1)!;
  expect(reach.width).toBe(4);
  expect(reach.values[0]).toBe(0);
  expect(reach.values[3]).toBe(1);
  expect(reach.values[1]!).toBeGreaterThan(0);
  expect(reach.values[1]!).toBeLessThan(reach.values[2]!);
  // two cells per tile each way: 8 × 2
  expect(reachGrid([{ x: 0.5, y: 0.5, value: 20 }], 4, 1, 2)!.values).toHaveLength(16);
});

test("the temperature scale of a heat map runs from the room's lowest to its highest reading, at least 4 °C wide", () => {
  const at = (values: number[]) => heatStops("temperature", values.map((value) => ({ x: 0, y: 0, value }))).map((s) => s.at);
  expect(at([22.3, 28.4])).toEqual([22, 23.625, 25.25, 26.875, 28.5]);
  expect(at([22.7, 23.1])).toEqual([21, 22, 23, 24, 25]);
  expect(at([18.2, 35])).toEqual([18, 22.25, 26.5, 30.75, 35]);
  expect(heatStops("temperature", [{ x: 0, y: 0, value: 21 }])[4]!.color).toBe("#e3281e");
  expect(heatStops("humidity", []).map((s) => s.at)).toEqual([20, 40, 55, 75]);
});

test("heat readings come from the sensors that have a value of that kind", () => {
  const sensor = (temperatureC: number | null, humidityPct: number | null) => ({ sensor: { x: 2, y: 3, temperatureC, humidityPct } as NonNullable<SceneObject["sensor"]> });
  const objects = [sensor(23, null), sensor(null, 45), {}];
  expect(heatPoints(objects, "temperature")).toEqual([{ x: 2, y: 3, value: 23 }]);
  expect(heatPoints(objects, "humidity")).toEqual([{ x: 2, y: 3, value: 45 }]);
  expect(heatPoints(objects, "off")).toEqual([]);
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

  const ups = object({ itemClass: "ups", values: [value("ups_mode", 1, "Online"), value("ups_load_pct", 23), value("ups_battery_pct", 94), value("ups_battery_temp", 25.1), value("ups_runtime_min", 52), value("ups_alarm", 0, "Normal")] });
  expect(liveLines(ups).map((l) => `${l.label} ${l.value}`)).toEqual(["Mode Online", "Load 23 %", "Battery 94 %", "Battery temp 25.1 °C", "Runtime 52 min"]);
  expect(liveLines(ups).map((l) => l.short)).toEqual(["Online", "Load 23 %", "Batt 94 %", "Batt 25.1 °C", "52 min"]);
  expect(liveLines(ups).some((l) => l.bad)).toBe(false);

  // on battery with an active alarm: both are flagged
  const onBattery = object({ itemClass: "ups", values: [value("ups_mode", 2, "On battery"), value("ups_alarm", 1, "Active")] });
  expect(liveLines(onBattery)).toEqual([
    { label: "Mode", value: "On battery", bad: true, short: "On battery" },
    { label: "Alarm", value: "Active", bad: true, short: "Active" },
  ]);

  const gen = object({ itemClass: "generator", values: [value("gen_status", 0, "Stopped"), value("gen_mode", 2, "Auto"), value("gen_fuel_pct", 82), value("gen_engine_temp", 38.4), value("gen_output_kw", 0)] });
  expect(liveLines(gen).map((l) => l.short)).toEqual(["Stopped", "Auto", "Fuel 82 %", "Eng 38 °C", "0 kW"]);

  const crac = object({ itemClass: "crac", values: [value("crac_status", 1, "On"), value("crac_supply_temp", 18.2), value("crac_return_temp", 27.2)] });
  expect(liveLines(crac).map((l) => l.short)).toEqual(["On", "Sup 18.2 °C", "Ret 27.2 °C"]);

  const pdu = object({ itemClass: "floor_pdu", values: [value("pdu_kw", 39.35), value("pdu_inlet_a", 57.02), value("pdu_voltage", 398.2)] });
  expect(liveLines(pdu).map((l) => l.value)).toEqual(["39.4 kW", "57.0 A", "398 V"]);

  expect(liveLines(object({ rack: RACK })).map((l) => `${l.label} ${l.value}`)).toEqual(["Inlet 28.4 °C", "Power Actual 6.60 of 8.0 kW", "U used 17 of 42"]);
  expect(liveLines(object({ itemClass: "ups" }))).toEqual([]);

  expect(rackRows([object({ rack: { ...RACK, rowName: "B" } }), object({ rack: RACK }), object({ rack: { ...RACK, rowName: null } }), object({ itemClass: "crac" })])).toEqual(["A", "B"]);
});

test("undoing Add in the layout editor sets an installed asset back to planned before deleting it", async () => {
  const { discardCreatedItem } = await import("./api");
  const item = {
    id: 9, name: "C05", alias: null, itemClass: "cabinet", modelId: 1, locationId: 8, cabinetId: null, uPosition: null, face: null, rails: null,
    zeroUSide: null, sensorPosition: null, serialNo: null, assetTag: null, function: null, owner: null, department: null, customer: null,
    hostname: null, mgmtIp: null, budgetedW: null, status: "installed", poNo: null, purchaseDate: null, installDate: null, warrantyExpiry: null,
    vendor: null, customFields: {}, cabinet: { totalU: 42, rowId: 3, rowName: "C", maxWeightKg: null, powerLimitKw: 8 }, power: null,
  };
  const calls: { method: string; body: unknown }[] = [];
  const respond = (status: string) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        calls.push({ method, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
        if (method === "DELETE") return new Response(null, { status: 204 });
        return new Response(JSON.stringify({ ...item, status }), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );

  respond("installed");
  await discardCreatedItem(9);
  expect(calls.map((c) => c.method)).toEqual(["GET", "PUT", "DELETE"]);
  expect(calls[1]?.body).toMatchObject({ name: "C05", status: "planned", cabinet: { rowId: 3, powerLimitKw: 8 } });

  calls.length = 0;
  respond("planned");
  await discardCreatedItem(9);
  expect(calls.map((c) => c.method)).toEqual(["GET", "DELETE"]);
  vi.unstubAllGlobals();
});

test("with no room in the address the floor map opens the white space with the most equipment", async () => {
  const { defaultRoom } = await import("./rooms");
  const room = (name: string, spaceType: string, itemCount: number) => ({ name, spaceType, itemCount });
  const rooms = [room("Battery Room", "grey", 0), room("Data Hall 1", "white", 273), room("Data Hall 2", "white", 20), room("UPS Room", "grey", 5)];
  expect(defaultRoom(rooms)?.name).toBe("Data Hall 1");
  expect(defaultRoom([room("Battery Room", "grey", 0), room("UPS Room", "grey", 5)])?.name).toBe("UPS Room");
  expect(defaultRoom([room("Battery Room", "grey", 0)])?.name).toBe("Battery Room");
  expect(defaultRoom([])).toBeUndefined();
});

test("a sensor at the back of a rack or in a fenced yard has the limits of a warm place", () => {
  const sensor = (sensorPosition: string, temperatureC: number | null) => ({ sensor: { sensorPosition, temperatureC } }) as SceneObject;
  const inlet = { warn: 25, crit: 27 };
  const yard: SceneArea = { id: 1, name: "Yard", leftM: 6, topM: 0, lengthM: 6, widthM: 9, boundary: "fence", rotationDeg: 0, doors: [] };
  const scene = { grid: GRID, areas: [yard] };
  expect(["front_mid", "room", "rear_top"].map((p) => sensorLevel(sensor(p, 33), inlet, scene))).toEqual(["crit", "crit", "ok"]);
  expect([41, 46, null].map((t) => sensorLevel(sensor("rear_mid", t), inlet, scene))).toEqual(["warn", "crit", "off"]);
  const pin = (x: number) => ({ sensor: { cabinetId: null, sensorPosition: "room", x, y: 5, temperatureC: 33 } }) as SceneObject;
  expect([4, 14].map((x) => sensorLevel(pin(x), inlet, scene))).toEqual(["crit", "ok"]);
});

test("a sensor on a rack door colours the aisle in front of it, not the one behind the rack", () => {
  // racks of one tile by two in a line, fronts to the top; every rack has a front sensor, one a rear sensor too
  const rack = (id: number) => ({ id, rack: {}, gridCol: id, gridRow: 4, footprintCols: 1, footprintRows: 2 }) as SceneObject;
  const sensor = (cabinetId: number, sensorPosition: string, temperatureC: number) =>
    ({ sensor: { cabinetId, sensorPosition, temperatureC, humidityPct: null, heightM: 1, x: cabinetId + 0.5, y: sensorPosition.startsWith("rear") ? 6 : 4 } }) as SceneObject;
  const racks = [0, 1, 2, 3, 4].map(rack);
  const objects = [...racks, ...racks.map((r) => sensor(r.id, "front_mid", 22)), sensor(2, "rear_top", 34)];
  const points = heatPoints(objects, "temperature");
  expect(points[0]).toEqual({ x: 0.5, y: 4, value: 22, faces: { x: 0, y: -1 } });
  expect(points[5]!.faces).toEqual({ x: 0, y: 1 });
  expect(heatAt(points, [], 2.5, 3)!).toBeLessThan(22.5);
  expect(heatAt(points, [], 0.5, 7)!).toBeGreaterThan(32);
  // the rack itself shows the air it takes in
  expect(rackProfiles(objects, "temperature").get(2)).toEqual([{ heightM: 1, value: 22 }]);
  expect(rackProfiles([sensor(2, "rear_top", 34)], "temperature").get(2)).toEqual([{ heightM: 1, value: 34 }]);
});

test("a few hot-aisle sensors hold their aisle against the many cold ones of a big floor", () => {
  // ten rows of 20 racks as on the demo floor, a front sensor on every rack, a rear one on every fourth
  const objects: SceneObject[] = [];
  for (let i = 0; i < 10; i++) {
    for (let k = 0; k < 20; k++) {
      const id = i * 20 + k + 1;
      const row = 3 + i * 4;
      const down = i % 2 === 0;                                   // rows A, C, … have their fronts at the bottom
      objects.push({ id, rack: {}, gridCol: 4 + k, gridRow: row, footprintCols: 1, footprintRows: 2 } as SceneObject);
      const sensor = (sensorPosition: string, y: number, temperatureC: number) =>
        ({ sensor: { cabinetId: id, sensorPosition, temperatureC, humidityPct: null, heightM: 1, x: 4.5 + k, y } }) as SceneObject;
      objects.push(sensor("front_mid", down ? row + 2 : row, 23));
      if (k % 4 === 1) objects.push(sensor("rear_top", down ? row : row + 2, 33));
    }
  }
  const points = heatPoints(objects, "temperature");
  for (let x = 5; x < 23; x++) {
    expect(heatAt(points, [], x, 10)!).toBeGreaterThan(30);     // between the backs of B and C
    expect(heatAt(points, [], x, 14)!).toBeLessThan(24);        // between the fronts of C and D
  }
});

test("a rack's readings are listed by sensor height, and blend between sensors", () => {
  const sensor = (cabinetId: number | null, heightM: number, temperatureC: number | null) => ({ sensor: { cabinetId, sensorPosition: null, heightM, temperatureC, humidityPct: 40, x: 0, y: 0 } }) as SceneObject;
  const objects = [sensor(7, 1.8, 29), sensor(7, 0.3, 21), sensor(7, 0, 25), sensor(8, 1, 22), sensor(8, 1.2, null), sensor(null, 2, 24), {} as SceneObject];
  const profiles = rackProfiles(objects, "temperature");
  // no mounting height counts as 1.5 m; a sensor without a reading and a room sensor are left out
  expect(profiles.get(7)).toEqual([
    { heightM: 0.3, value: 21 },
    { heightM: 1.5, value: 25 },
    { heightM: 1.8, value: 29 },
  ]);
  expect(profiles.get(8)).toEqual([{ heightM: 1, value: 22 }]);
  expect(rackProfiles(objects, "off").size).toBe(0);

  const profile = profiles.get(7)!;
  expect(profileAt(profile, 0)).toBe(21);
  expect(profileAt(profile, 0.9)).toBe(23);
  expect(profileAt(profile, 1.5)).toBe(25);
  expect(profileAt(profile, 1.65)).toBe(27);
  expect(profileAt(profile, 2.2)).toBe(29);
  expect(profileAt([{ heightM: 1, value: 20 }, { heightM: 1, value: 24 }, { heightM: 2, value: 30 }], 1.5)).toBe(27);
});

test("dragging sticks to tile lines and neighbours, else moves in 10 cm steps", () => {
  // I4 to I5, then an 800 mm rack from J4 on
  const rack = object({ gridCol: 8, gridRow: 3, footprintCols: 1, footprintRows: 2 });
  const wide = object({ id: 9, name: "A05", gridCol: 9, gridRow: 3, footprintCols: 1.3333, footprintRows: 2 });
  const at = (col: number, row: number, cols: number, rows: number, objects = [rack, wide]) => {
    const r = snap({ col, row, cols, rows }, "cabinet", GRID, objects);
    return [r.col, r.row];
  };
  // whole tiles: always on a line
  expect(at(2.45, 0.8, 1, 2, [])).toEqual([2, 1]);
  // 800 mm: a line pulls from a quarter tile, else 10 cm steps (1/6 tile)
  expect(at(2.2, 1, 1.3333, 2, [])).toEqual([2, 1]);
  expect(at(2.52, 1, 1.3333, 2, [])).toEqual([2.5, 1]);
  // against the side of the wide rack, although it ends between two lines
  expect(at(10.4, 3.1, 1, 2)).toEqual([10.3333, 3]);
  expect(checkPlacement({ col: 10.3333, row: 3, cols: 1, rows: 2 }, "cabinet", GRID, [rack, wide])).toEqual({ ok: true, reason: "" });
  expect(checkPlacement({ col: 10.2, row: 3, cols: 1, rows: 2 }, "cabinet", GRID, [rack, wide])).toMatchObject({ ok: false, reason: "Taken", blocker: "A05" });
  // a 1000 mm deep rack beside a 1200 mm one: level with its front
  expect(at(6.9, 3.3, 1, 1.6667)).toEqual([7, 3.3333]);
  // a little past a wall: against it
  expect(at(-0.4, 5, 1.3333, 2, [])).toEqual([0, 5]);
  expect(at(GRID.cols - 1, 5, 1.3333, 2, [])).toEqual([Math.round((GRID.cols - 1.3333) * 1e4) / 1e4, 5]);
  expect(rangeLabel({ col: 9, row: 3, cols: 1.3333, rows: 2 }, GRID)).toBe("J4–K5");
});

const HALL: SceneArea = { id: 1, name: "Data hall", leftM: 0, topM: 0, lengthM: 6, widthM: 6, boundary: "wall", rotationDeg: 0, doors: [{ side: "right", atM: 2, widthM: 1, opens: "in" }] };
const UPS_ROOM: SceneArea = { id: 2, name: "UPS room", leftM: 6, topM: 0, lengthM: 3, widthM: 6, boundary: "wall", rotationDeg: 0, doors: [] };
const YARD: SceneArea = { id: 3, name: "Yard", leftM: 9, topM: 0, lengthM: 3, widthM: 6, boundary: "fence", rotationDeg: 0, doors: [] };

test("two areas share one wall, a door opens it, and a wall takes the place of a fence", () => {
  const { pieces, doors } = areaWalls([HALL, UPS_ROOM, YARD]);
  const upright = (at: number) => pieces.filter((p) => !p.across && p.at === at).map((p) => [p.kind, p.from, p.to]);
  expect(upright(6)).toEqual([["wall", 0, 1.5], ["wall", 2.5, 6]]);
  expect(upright(9)).toEqual([["wall", 0, 6]]);
  expect(upright(12)).toEqual([["fence", 0, 6]]);
  expect(pieces.filter((p) => p.across && p.at === 0).map((p) => [p.kind, p.from, p.to])).toEqual([["wall", 0, 9], ["fence", 9, 12]]);
  expect(doors).toEqual([{ kind: "wall", across: false, at: 6, from: 1.5, to: 2.5, swing: -1, areaId: 1, index: 0 }]);
  expect(areaWalls([{ ...HALL, boundary: "none" }])).toEqual({ pieces: [], doors: [] });
});

test("a door is put in the nearest wall, opens to the side it was put from, and stays between the ends of the wall", () => {
  const near = (x: number, y: number) => {
    const n = doorNear([HALL, UPS_ROOM, YARD], { x, y });
    return n && [n.area.name, n.door.side, n.door.atM, n.door.widthM];
  };
  // the wall the hall and the UPS room share: the side of the pointer decides
  expect(near(5.8, 4.02)).toEqual(["Data hall", "right", 4, 1]);
  expect(near(6.2, 4.02)).toEqual(["UPS room", "left", 4, 1]);
  // the wall goes before the fence of the yard behind it; the fence gets a gate
  expect(near(9.1, 3)).toEqual(["UPS room", "right", 3, 1]);
  expect(near(11.9, 3)).toEqual(["Yard", "right", 3, 3.6]);
  expect(near(5.95, 5.9)).toEqual(["Data hall", "right", 5.5, 1]);
  expect(near(3, 3)).toBeNull();
  expect(doorNear([{ ...HALL, boundary: "none" }], { x: 0, y: 3 })).toBeNull();

  expect(slidDoor(HALL, 0, { x: 0, y: 3.33 }).doors[0]!.atM).toBe(3.3);
  expect(slidDoor(HALL, 0, { x: 0, y: 99 }).doors[0]!.atM).toBe(5.5);
  expect(withDoorsInside({ ...HALL, widthM: 2 }).doors[0]!.atM).toBe(1.5);
  expect(withDoorsInside({ ...HALL, widthM: 0.8 }).doors[0]).toMatchObject({ atM: 0.4, widthM: 0.8 });
});

test("doors that share a piece of wall meet, also from its two sides", () => {
  const door = (atM: number) => ({ side: "left" as const, atM, widthM: 1, opens: "in" as const });
  expect(doorsMeet({ ...UPS_ROOM, doors: [door(2.5)] }, [HALL, UPS_ROOM])).toBe(true);
  expect(doorsMeet({ ...UPS_ROOM, doors: [door(3)] }, [HALL, UPS_ROOM])).toBe(false);
  expect(doorsMeet({ ...UPS_ROOM, doors: [door(4), door(4.6)] }, [UPS_ROOM])).toBe(true);
});

test("a door has one leaf that opens in or out, a gate has two", () => {
  const leaves = (area: SceneArea) => doorLeaves(areaWalls([area]).doors[0]!).map(({ hinge, open, shut }) => [hinge, open, shut]);
  expect(leaves(HALL)).toEqual([[[6, 1.5], [5, 1.5], [6, 2.5]]]);
  expect(leaves({ ...HALL, doors: [{ ...HALL.doors[0]!, opens: "out" }] })).toEqual([[[6, 1.5], [7, 1.5], [6, 2.5]]]);
  expect(leaves({ ...YARD, doors: [{ side: "top", atM: 1.5, widthM: 2, opens: "in" }] })).toEqual([[[9.5, 0], [9.5, 1], [10.5, 0]], [[11.5, 0], [11.5, 1], [10.5, 0]]]);
});

test("a new area covers whole tiles and ends at the walls of the room, and a moved one stays inside", () => {
  const room: SceneGrid = { ...GRID, cols: 14, rows: 10, tileSizeM: 0.6, lengthM: 8, widthM: 6 };
  expect(draggedBox({ col: 4.2, row: 3.9 }, { col: 2.1, row: 1.5 }, room)).toEqual({ leftM: 1.2, topM: 0.6, lengthM: 1.8, widthM: 1.8 });
  expect(draggedBox({ col: 10, row: 0 }, { col: 13.3, row: 9.9 }, room)).toEqual({ leftM: 6, topM: 0, lengthM: 2, widthM: 6 });
  const cage = { ...HALL, lengthM: 2, widthM: 2 };
  expect(movedArea(cage, { col: 1, row: 1 }, { col: 3.2, row: 2.4 }, room)).toMatchObject({ leftM: 1.2, topM: 0.6 });
  expect(movedArea(cage, { col: 1, row: 1 }, { col: 13, row: 0 }, room)).toMatchObject({ leftM: 6, topM: 0 });
  expect(nextAreaName([{ name: "area 1" }, { name: "Area 3" }])).toBe("Area 2");
});

test("an area turns clockwise with its doors, and four turns bring it back", () => {
  const room: SceneGrid = { ...GRID, lengthM: 8, widthM: 6 };
  const door = (side: "top" | "right" | "bottom" | "left", atM: number) => ({ side, atM, widthM: 1, opens: "in" as const });
  const cage: SceneArea = { ...HALL, leftM: 1, topM: 1, lengthM: 4, widthM: 2, doors: [door("left", 0.5), door("top", 3)] };
  const once = turnedArea(cage, 90, room)!;
  expect(once).toEqual({ ...cage, rotationDeg: 90, lengthM: 2, widthM: 4, doors: [door("top", 1.5), door("right", 3)] });
  let back = cage;
  for (const deg of [90, 180, 270, 0]) back = turnedArea(back, deg, room)!;
  expect(back).toEqual(cage);
  // at the bottom wall it moves in, and one longer than the room is wide does not turn
  expect(turnedArea({ ...cage, topM: 4 }, 90, room)).toMatchObject({ leftM: 1, topM: 2 });
  expect(turnedArea({ ...cage, lengthM: 7 }, 90, room)).toBeNull();
  // half a turn takes no more room
  expect(turnedArea({ ...cage, lengthM: 7 }, 180, room)).toMatchObject({ rotationDeg: 180, lengthM: 7, widthM: 2, doors: [door("right", 1.5), door("bottom", 4)] });
});

test("an area inside another one keeps its own heat", () => {
  const cage: SceneArea = { ...HALL, id: 9, name: "Cage", leftM: 3, topM: 3, lengthM: 1.2, widthM: 1.2, doors: [] };
  const zones = heatZones({ areas: [HALL, cage], grid: { ...GRID, tileSizeM: 0.6 } });
  expect(heatAt([{ x: 2, y: 2, value: 22 }, { x: 6, y: 6, value: 30 }], zones, 5.5, 5.5)).toBe(30);
  expect(heatAt([{ x: 2, y: 2, value: 22 }, { x: 6, y: 6, value: 30 }], zones, 8.5, 5.5)).toBe(22);
});

test("heat stays inside its area", () => {
  const zones = heatZones({ areas: [HALL, UPS_ROOM, YARD], grid: { ...GRID, tileSizeM: 0.6 } });
  const readings = [{ x: 2, y: 5, value: 22 }, { x: 12, y: 5, value: 30 }];
  expect(heatAt(readings, zones, 9.5, 5)).toBe(22);
  expect(heatAt(readings, zones, 10.5, 5)).toBe(30);
  expect(heatAt(readings, zones, 17, 5)).toBeNull();
  expect(heatAt(readings, [], 7, 5)).toBeCloseTo(26, 5);
  const reach = reachGrid(readings, 20, 10, 1, zones)!;
  expect(reach.values[17]).toBe(1);
  expect(Math.max(...reach.values)).toBe(1);
});

/** Rows of three racks: A faces down and B faces up across tiles 5–6; C stands back to back with B across tiles 9–10. */
const rackRow = (name: string, row: number, rotationDeg: number) =>
  [0, 1, 2].map((i) => object({ id: row * 10 + i, name: `${name}${i}`, gridCol: 4 + i, gridRow: row, rotationDeg, rack: RACK }));
const FLOOR = { objects: [...rackRow("A", 3, 0), ...rackRow("B", 7, 180), ...rackRow("C", 11, 0)], areas: [], grid: GRID };

test("vents make the aisle at the rack fronts cold and the one behind the racks hot", () => {
  expect(aislesOf({ ...FLOOR, vents: [] })).toEqual([]);
  const aisles = aislesOf({ ...FLOOR, vents: [{ col: 5, row: 5 }] });
  const boxes = (kind: string) => aisles.filter((a) => a.kind === kind).map((a) => a.box);
  expect(boxes("cold")).toEqual([{ col: 4, row: 5, cols: 3, rows: 2 }]);
  // behind A up to the wall of the room, and between the backs of B and C
  expect(boxes("hot")).toEqual([{ col: 4, row: 0, cols: 3, rows: 3 }, { col: 4, row: 9, cols: 3, rows: 2 }]);
});

test("an aisle ends at the wall of its area, and after two tiles where nothing stands across it", () => {
  const one = [object({ gridCol: 4, gridRow: 6, rotationDeg: 0, rack: RACK })];
  const vents = [{ col: 4, row: 8 }];
  const depth = (areas: SceneArea[]) => aislesOf({ objects: one, areas, grid: { ...GRID, rows: 30 }, vents }).map((a) => a.box.rows);
  expect(depth([])).toEqual([2, 2]);
  expect(depth([{ ...HALL, widthM: 5.4 }])).toEqual([1, 2]);
});

test("a drag adds vents on the free tiles, and one that starts on a vent removes them", () => {
  const scene = { objects: FLOOR.objects, vents: [{ col: 4, row: 5 }] };
  const added = ventChange(scene, { col: 6.4, row: 6.9 }, { col: 4.1, row: 4.2 });
  expect(added.rect).toEqual({ col: 4, row: 4, cols: 3, rows: 3 });
  expect(added.add).toEqual([{ col: 5, row: 5 }, { col: 6, row: 5 }, { col: 4, row: 6 }, { col: 5, row: 6 }, { col: 6, row: 6 }]);
  expect(added.remove).toEqual([]);
  expect(ventChange(scene, { col: 4.5, row: 5.5 }, { col: 6, row: 5 })).toMatchObject({ add: [], remove: [{ col: 4, row: 5 }] });
});

test("the depth range starts well away from the lens when the room is seen from afar, and holds the whole room", () => {
  const steps = (r: { near: number }, at: number) => (at * at) / (r.near * 2 ** 24);
  const afar = depthRange({ x: 40, y: 60, z: 40 }, 33, 26);
  // flat layers are 1 mm apart: the graphics card must tell them apart at the far side of the room
  expect(steps(afar, 100)).toBeLessThan(0.0005);
  expect(afar.near).toBeLessThan(Math.hypot(40 - 16.5, 60 - 2.5, 40 - 13));
  expect(afar.far).toBeGreaterThan(Math.hypot(40 + 16.5, 60, 40 + 13));
  expect(depthRange({ x: 0, y: 1.7, z: 0 }, 33, 26).near).toBe(0.2);
});

test("pictures lie side by side on a sheet without touching, and go on to the next when it is full", () => {
  const sizes = [{ w: 30, h: 50 }, { w: 40, h: 20 }, { w: 30, h: 50 }, { w: 50, h: 40 }, { w: 30, h: 50 }];
  const { spots, sheets } = layOut(sizes, 100, 4);
  expect(sheets.length).toBe(2);
  spots.forEach((a, i) => {
    expect([a.w, a.h]).toEqual([sizes[i]!.w, sizes[i]!.h]);
    expect(a.x + a.w + 4).toBeLessThanOrEqual(sheets[a.sheet]!.w);
    expect(a.y + a.h + 4).toBeLessThanOrEqual(sheets[a.sheet]!.h);
    for (const b of spots.slice(i + 1)) if (a.sheet === b.sheet) expect(a.x + a.w + 4 <= b.x || b.x + b.w + 4 <= a.x || a.y + a.h + 4 <= b.y || b.y + b.h + 4 <= a.y).toBe(true);
  });
});
