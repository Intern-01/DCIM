import { apiFetch } from "@/shared/api/apiFetch";

/** A live reading: number or text, unit, its point (for a trend), quality. */
export interface Live {
  pointId: number | null;
  value: number | null;
  text: string | null;
  unit: string | null;
  ts: string | null;
  quality: string;
}

type Comm = "none" | "unknown" | "online" | "offline";

export interface UpsTile {
  itemId: number;
  name: string;
  room: string;
  commStatus: Comm;
  mode: Live | null;
  loadPct: Live | null;
  batteryPct: Live | null;
  runtimeMin: Live | null;
  outputKw: Live | null;
  alarm: Live | null;
  ratingKw: number | null;
}

export interface GeneratorTile {
  itemId: number;
  name: string;
  room: string;
  commStatus: Comm;
  status: Live | null;
  mode: Live | null;
  fuelPct: Live | null;
  outputKw: Live | null;
  batteryV: Live | null;
  runHours: Live | null;
  alarm: Live | null;
  ratingKw: number | null;
}

export interface CoolingTile {
  itemId: number;
  name: string;
  room: string;
  commStatus: Comm;
  status: Live | null;
  supplyC: Live | null;
  returnC: Live | null;
  alarm: Live | null;
}

export interface FloorPduTile {
  itemId: number;
  name: string;
  room: string;
  commStatus: Comm;
  kw: Live | null;
  currentA: Live | null;
  voltageV: Live | null;
  kwh: Live | null;
  ratingKw: number | null;
}

export interface RoomEnv {
  locationId: number;
  name: string;
  spaceType: string;
  avgTempC: number | null;
  maxTempC: number | null;
  avgHumidityPct: number | null;
  maxHumidityPct: number | null;
  sensorCount: number;
}

export interface RackRow {
  cabinetId: number;
  name: string;
  roomId: number;
  room: string;
  rowName: string | null;
  totalU: number;
  usedU: number;
  reservedU: number;
  freeU: number;
  largestFreeBlockU: number;
  usedPct: number;
  budgetKw: number;
  measuredKw: number | null;
  limitKw: number | null;
  budgetPct: number | null;
  measuredPct: number | null;
  maxInletC: number | null;
  weightKg: number;
  maxWeightKg: number | null;
  itemCount: number;
}

export interface Count {
  key: string;
  count: number;
  /** The location, make or model the key names, where there is one. */
  id: number | null;
}

export interface DeviceCounts {
  total: number;
  online: number;
  offline: number;
  unknown: number;
  disabled: number;
}

export interface AlarmCounts {
  active: number;
  critical: number;
  warning: number;
  unacknowledged: number;
  anyEver: boolean;
}

export interface Overview {
  ups: UpsTile[];
  generators: GeneratorTile[];
  cooling: CoolingTile[];
  racks: number;
  items: number;
  totalU: number;
  usedU: number;
  usedPct: number;
  budgetKw: number;
  measuredKw: number | null;
  capacityKw: number | null;
  devices: DeviceCounts;
  alarms: AlarmCounts;
  rooms: RoomEnv[];
  hottestRacks: RackRow[];
  generatedAt: string;
}

export interface ClassStatus {
  itemClass: string;
  planned: number;
  installed: number;
  poweredOff: number;
  storage: number;
  archived: number;
}

export interface Inventory {
  items: number;
  byClass: Count[];
  byStatus: Count[];
  byRoom: Count[];
  byMake: Count[];
  byModel: Count[];
  classStatus: ClassStatus[];
  devicesByProtocol: Count[];
  devices: DeviceCounts;
}

export interface RoomSpace {
  locationId: number;
  name: string;
  racks: number;
  totalU: number;
  usedU: number;
  reservedU: number;
  freeU: number;
  usedPct: number;
  budgetKw: number;
  limitKw: number | null;
}

export interface Space {
  totalU: number;
  usedU: number;
  reservedU: number;
  freeU: number;
  usedPct: number;
  rooms: RoomSpace[];
  racks: RackRow[];
}

export interface PowerDash {
  ups: UpsTile[];
  generators: GeneratorTile[];
  floorPdus: FloorPduTile[];
  budgetKw: number;
  measuredKw: number | null;
  limitKw: number | null;
  racks: RackRow[];
  powerWarnings: number;
}

export interface TrendValue {
  ts: string;
  avg: number;
  min: number;
  max: number;
}

export interface RoomTrend {
  locationId: number;
  name: string;
  temperature: TrendValue[];
  humidity: TrendValue[];
}

export interface EnvironmentDash {
  rooms: RoomEnv[];
  racks: RackRow[];
  cooling: CoolingTile[];
  from: string;
  to: string;
  bucket: string;
  trends: RoomTrend[];
  /** Points to open the trend report with, room sensors first. */
  temperaturePoints: number[];
  humidityPoints: number[];
}

export interface PowerTrend {
  from: string;
  to: string;
  bucket: string;
  values: Array<{ ts: string; kw: number }>;
}

export interface AlarmRow {
  id: number;
  severity: "critical" | "warning";
  kind: string;
  message: string;
  itemName: string | null;
  itemId: number | null;
  raisedAt: string;
  acknowledged: boolean;
}

export interface AlarmsDash {
  counts: AlarmCounts;
  byRoom: Count[];
  recent: AlarmRow[];
}

/** Dashboards refetch this often; NOC mode uses the same. */
export const DASHBOARD_REFRESH_MS = 15_000;

export const dashboardKey = (page: string, locationId: number | null, extra?: unknown) => ["dashboard", page, locationId, extra ?? null] as const;

const q = (locationId: number | null) => (locationId ? { locationId } : {});

export const getOverview = (locationId: number | null, signal?: AbortSignal) => apiFetch<Overview>("/api/dashboard/overview", { query: q(locationId), signal });
export const getInventory = (locationId: number | null, signal?: AbortSignal) => apiFetch<Inventory>("/api/dashboard/inventory", { query: q(locationId), signal });
export const getSpace = (locationId: number | null, signal?: AbortSignal) => apiFetch<Space>("/api/dashboard/space", { query: q(locationId), signal });
export const getPowerDash = (locationId: number | null, signal?: AbortSignal) => apiFetch<PowerDash>("/api/dashboard/power", { query: q(locationId), signal });
export const getPowerTrend = (locationId: number | null, hours: number, signal?: AbortSignal) =>
  apiFetch<PowerTrend>("/api/dashboard/power-trend", { query: { ...q(locationId), hours }, signal });
export const getEnvironment = (locationId: number | null, hours: number, signal?: AbortSignal) =>
  apiFetch<EnvironmentDash>("/api/dashboard/environment", { query: { ...q(locationId), hours }, signal });
export const getAlarmsDash = (locationId: number | null, signal?: AbortSignal) => apiFetch<AlarmsDash>("/api/dashboard/alarms", { query: q(locationId), signal });

/** Sum of the known values; null when none is known (so "no data" never shows as 0). */
export function sumKnown(values: ReadonlyArray<number | null | undefined>): number | null {
  const known = values.filter((v): v is number => typeof v === "number" && !Number.isNaN(v));
  return known.length === 0 ? null : Math.round(known.reduce((a, b) => a + b, 0) * 100) / 100;
}

/** Racks in groups by how full they are; the same five groups for every site, so two sites compare. */
export function fillGroups(racks: ReadonlyArray<Pick<RackRow, "usedU" | "usedPct">>): Array<{ label: string; count: number }> {
  const of = (r: Pick<RackRow, "usedU" | "usedPct">) => (r.usedU === 0 ? 0 : r.usedPct <= 25 ? 1 : r.usedPct <= 50 ? 2 : r.usedPct <= 75 ? 3 : 4);
  return ["Empty", "1–25 %", "26–50 %", "51–75 %", "76–100 %"].map((label, i) => ({ label, count: racks.filter((r) => of(r) === i).length }));
}

/** Racks by hottest inlet, in five groups around the limits: two steps of 2 °C below the warning, warning, critical. */
export function inletGroups(racks: ReadonlyArray<Pick<RackRow, "maxInletC">>, limits: { warn: number; crit: number }): Array<{ from: number | null; to: number | null; count: number; level: "ok" | "warn" | "crit" }> {
  const edges = [limits.warn - 4, limits.warn - 2, limits.warn, limits.crit];
  const levels = ["ok", "ok", "ok", "warn", "crit"] as const;
  return levels.map((level, i) => {
    const from = edges[i - 1] ?? null;
    const to = edges[i] ?? null;
    return { from, to, level, count: racks.filter((r) => r.maxInletC !== null && (from === null || r.maxInletC >= from) && (to === null || r.maxInletC < to)).length };
  });
}

/** The racks of each row, rows by name within their room. Racks without a row are left out. */
export function byRow<R extends Pick<RackRow, "rowName" | "roomId" | "room">>(racks: ReadonlyArray<R>): Array<{ key: string; name: string; room: string; roomId: number; racks: R[] }> {
  const rows = new Map<string, { key: string; name: string; room: string; roomId: number; racks: R[] }>();
  for (const r of racks) {
    if (!r.rowName) continue;
    const key = `${r.roomId}/${r.rowName}`;
    const row = rows.get(key) ?? { key, name: r.rowName, room: r.room, roomId: r.roomId, racks: [] };
    row.racks.push(r);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.room.localeCompare(b.room) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** Low is bad (battery, fuel): crit at or below 20 %, warn at or below 50 %. */
export function lowLevel(pct: number | null | undefined): "ok" | "warn" | "crit" | "off" {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return "off";
  if (pct <= 20) return "crit";
  if (pct <= 50) return "warn";
  return "ok";
}

/** UPS mode / generator status texts the simulator and common MIBs use, as a level. */
export function modeLevel(text: string | null | undefined): "ok" | "warn" | "crit" | "info" | "off" {
  const t = (text ?? "").toLowerCase();
  if (!t) return "off";
  if (/(fault|fail|alarm|overload|shutdown)/.test(t)) return "crit";
  if (/(battery|bypass|running|cranking|test)/.test(t)) return "warn";
  if (t === "on" || /(online|on line|normal|standby|auto|ready|stopped|off)/.test(t)) return "ok";
  return "info";
}

/** NOC mode pages, in rotation order. */
export const NOC_PAGES = [
  { key: "overview", label: "Overview" },
  { key: "power", label: "Power" },
  { key: "environment", label: "Environment" },
  { key: "space", label: "Space" },
] as const;
export type NocPage = (typeof NOC_PAGES)[number]["key"];
export const NOC_ROTATE_S = 30;

export const nextNocPage = (current: NocPage, step = 1): NocPage => {
  const i = NOC_PAGES.findIndex((p) => p.key === current);
  return NOC_PAGES[(i + step + NOC_PAGES.length) % NOC_PAGES.length]!.key;
};
