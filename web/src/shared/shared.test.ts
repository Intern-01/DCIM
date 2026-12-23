import { expect, test } from "vitest";

import { formatNumber, formatValue, humanize } from "./format";
import { pageWindow } from "./table/DataTable";
import { levelFor, tempColor } from "./thresholds";

test("formatValue adds the unit and shows a dash for no value", () => {
  expect(formatValue(23.84, "°C")).toBe("23.8 °C");
  expect(formatValue(81.94, "%")).toBe("81.9 %");
  expect(formatValue(null, "kW")).toBe("—");
  expect(formatNumber(22349, 0)).toBe("22,349");
});

test("humanize turns API codes into labels", () => {
  expect(humanize("rack_pdu")).toBe("Rack PDU");
  expect(humanize("powered_off")).toBe("Powered off");
  expect(humanize(null)).toBe("—");
});

test("levelFor applies warn and critical thresholds", () => {
  const t = { warn: 25, crit: 27 };
  expect(levelFor(24.9, t)).toBe("ok");
  expect(levelFor(25, t)).toBe("warn");
  expect(levelFor(28.2, t)).toBe("crit");
  expect(levelFor(null, t)).toBe("off");
});

test("tempColor clamps at the ends and blends between stops", () => {
  expect(tempColor(10)).toBe("#1f5fe0");
  expect(tempColor(35)).toBe("#e3281e");
  expect(tempColor(24)).toBe("#2ec04f");
  expect(tempColor(22)).toMatch(/^#[0-9a-f]{6}$/);
});

test("pageWindow keeps the first, last and nearby pages", () => {
  expect(pageWindow(1, 3)).toEqual([1, 2, 3]);
  expect(pageWindow(10, 20)).toEqual([1, 0, 8, 9, 10, 11, 12, 0, 20]);
});
