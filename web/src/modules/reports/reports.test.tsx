import { expect, test } from "vitest";

import { assetReportUrl } from "./api";
import { seriesStats, unitAxes } from "./pages/TrendReportPage";

test("asset report URL carries only the filters that are set", () => {
  const url = new URL(assetReportUrl({ search: " srv ", itemClass: "server", status: "", locationId: 4 }, "csv"), "http://x");
  expect(url.pathname).toBe("/api/reports/assets.csv");
  expect(Object.fromEntries(url.searchParams)).toEqual({ search: "srv", class: "server", locationId: "4", access_token: "test-token-admin" });
  expect(new URL(assetReportUrl({ search: "", itemClass: "", status: "", locationId: null }, "xlsx"), "http://x").search).toBe("?access_token=test-token-admin");
});

test("trend statistics: last, min of mins, average of bucket averages, max of maxes", () => {
  const s = seriesStats({
    pointId: 1, itemName: "UPS-1", name: "Load", unit: "%",
    values: [
      { ts: "t1", avg: 20, min: 18, max: 22 },
      { ts: "t2", avg: null, min: null, max: null },
      { ts: "t3", avg: 30, min: 25, max: 40 },
    ],
  });
  expect(s).toEqual({ last: 30, min: 18, avg: 25, max: 40, buckets: 2 });
  expect(seriesStats(undefined)).toEqual({ last: null, min: null, avg: null, max: null, buckets: 0 });
});

test("one y axis per unit, at most two", () => {
  expect(unitAxes(["%", "kW", "%"])).toEqual(["%", "kW"]);
  expect(unitAxes(["°C", null, "%"])).toEqual(["°C", ""]);
  expect(unitAxes([])).toEqual([]);
});
