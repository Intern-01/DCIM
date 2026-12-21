import { apiFetch } from "@/shared/api/apiFetch";
import type { Paged } from "@/shared/api/apiFetch";

export interface SceneGrid {
  cols: number;
  rows: number;
  tileSizeM: number;
  lengthM: number;
  widthM: number;
  originCorner: string;
  columnLabels: string[];
  rowLabels: string[];
}

export interface Calibration {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  distanceM: number;
}

export interface Background {
  type: string;
  displayType: string | null;
  displayable: boolean;
  note: string | null;
  opacity: number;
  show: boolean;
  /** Two points in image pixels and the real distance between them. */
  calibration: Calibration | null;
}

export interface LiveValue {
  pointId: number;
  role: string;
  name: string;
  value: number | null;
  text: string | null;
  unit: string | null;
  ts: string | null;
  quality: string;
}

export interface SceneRack {
  totalU: number;
  usedU: number;
  usedPct: number;
  budgetedKw: number;
  measuredKw: number | null;
  powerLimitKw: number | null;
  budgetPct: number | null;
  measuredPct: number | null;
  maxInletTempC: number | null;
  rowName: string | null;
  aisleType: string | null;
  itemCount: number;
  sensorCount: number;
}

export interface SceneSensor {
  cabinetId: number | null;
  cabinetName: string | null;
  sensorPosition: string | null;
  /** Position in tile coordinates (column, row; may be fractional). */
  x: number;
  y: number;
  heightM: number;
  temperatureC: number | null;
  humidityPct: number | null;
  ts: string | null;
}

export interface SceneObject {
  id: number;
  name: string;
  itemClass: string;
  status: string;
  makeName: string | null;
  modelName: string | null;
  customer: string | null;
  /** Top-left tile of the footprint; null for sensors mounted in racks. */
  gridCol: number | null;
  gridRow: number | null;
  rotationDeg: number;
  footprintCols: number;
  footprintRows: number;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  tiles: string | null;
  commStatus: "none" | "unknown" | "online" | "offline";
  alarm: { state: "none" | "warning" | "critical"; count: number };
  rack?: SceneRack;
  sensor?: SceneSensor;
  values?: LiveValue[];
}

export interface SceneEnvironment {
  avgTempC: number | null;
  maxTempC: number | null;
  avgHumidityPct: number | null;
  maxHumidityPct: number | null;
  sensorCount: number;
}

export interface Scene {
  roomId: number;
  roomName: string;
  spaceType: string;
  grid: SceneGrid;
  background: Background | null;
  objects: SceneObject[];
  unplacedCount: number;
  generatedAt: string;
  environment?: SceneEnvironment | null;
}

export interface Footprint {
  cols: number;
  rows: number;
  widthMm: number;
  depthMm: number;
}

export interface UnplacedItem {
  id: number;
  name: string;
  itemClass: string;
  status: string;
  makeName: string | null;
  modelName: string | null;
  modelId: number | null;
  rowName: string | null;
  customer: string | null;
  /** Footprint at rotation 0. */
  footprint: Footprint;
}

export interface NewPlacedItem {
  name: string;
  modelId: number;
  rowName?: string | null;
  status: string;
  customer?: string | null;
  powerLimitKw?: number | null;
}

export interface PlacementWrite {
  itemId?: number;
  newItem?: NewPlacedItem;
  gridCol: number;
  gridRow: number;
  rotationDeg: number;
}

export interface Placement {
  itemId: number;
  name: string;
  itemClass: string;
  roomId: number;
  gridCol: number;
  gridRow: number;
  rotationDeg: number;
  footprintCols: number;
  footprintRows: number;
  tiles: string;
  created: boolean;
}

export interface Model {
  id: number;
  makeName: string;
  name: string;
  itemClass: string;
  widthMm: number | null;
  depthMm: number | null;
  heightMm: number | null;
  totalU: number | null;
}

export interface FloorPlan {
  roomId: number;
  roomName: string;
  roomPath: string;
  spaceType: string;
  lengthM: number;
  widthM: number;
  tileSizeM: number;
  originCorner: string;
  cols: number;
  rows: number;
  columnLabels: string[];
  rowLabels: string[];
  background: Background | null;
  placedCount: number;
  updatedAt: string | null;
}

export interface FloorPlanWrite {
  lengthM: number;
  widthM: number;
  tileSizeM: number;
  originCorner: string;
  calibX1: number | null;
  calibY1: number | null;
  calibX2: number | null;
  calibY2: number | null;
  calibDistanceM: number | null;
  backgroundOpacity: number;
  showBackground: boolean;
}

export interface ElevationItem {
  id: number;
  name: string;
  itemClass: string;
  status: string;
  makeName: string | null;
  modelName: string | null;
  mounting: string;
  /** Lowest U the item occupies. */
  uPosition: number | null;
  ruHeight: number;
  face: "front" | "back" | "both" | null;
  zeroUSide: string | null;
  budgetedW: number | null;
}

export interface RackSummary {
  cabinetId: number;
  name: string;
  totalU: number;
  usedU: number;
  freeU: number;
  largestFreeBlockU: number;
  usedPct: number;
  itemCount: number;
  budgetedW: number;
  powerLimitKw: number | null;
  budgetPct: number | null;
  measuredKw: number | null;
  measuredAmps: number | null;
  measuredBtu: number | null;
  weightKg: number | null;
  maxWeightKg: number | null;
  maxInletC: number | null;
}

export interface Elevation {
  cabinetId: number;
  name: string;
  locationPath: string;
  rowName: string | null;
  totalU: number;
  items: ElevationItem[];
  zeroU: ElevationItem[];
  unpositioned: ElevationItem[];
  summary: RackSummary;
}

export interface TrendSeries {
  pointId: number;
  itemName: string;
  name: string;
  unit: string | null;
  values: Array<{ ts: string; avg: number | null; min: number | null; max: number | null }>;
}

export interface Trend {
  from: string;
  to: string;
  bucket: string;
  series: TrendSeries[];
}

export const getTrend = (pointIds: ReadonlyArray<number>, from: Date, to: Date, signal?: AbortSignal) =>
  apiFetch<Trend>("/api/telemetry/trend", { query: { pointIds: pointIds.join(","), from: from.toISOString(), to: to.toISOString() }, signal });

export const sceneKey = (roomId: number) => ["scene", roomId] as const;
export const unplacedKey = (roomId: number) => ["unplaced", roomId] as const;
export const floorPlanKey = (roomId: number) => ["floorplan", roomId] as const;

export const getScene = (roomId: number, signal?: AbortSignal) => apiFetch<Scene>(`/api/floorplans/${roomId}/scene`, { signal });
export const getUnplaced = (roomId: number, signal?: AbortSignal) => apiFetch<UnplacedItem[]>(`/api/floorplans/${roomId}/unplaced`, { signal });
export const getFloorPlan = (roomId: number, signal?: AbortSignal) => apiFetch<FloorPlan>(`/api/floorplans/${roomId}`, { signal });
export const putFloorPlan = (roomId: number, body: FloorPlanWrite) => apiFetch<FloorPlan>(`/api/floorplans/${roomId}`, { method: "PUT", body });
export const getElevation = (cabinetId: number, signal?: AbortSignal) => apiFetch<Elevation>(`/api/racks/${cabinetId}/elevation`, { signal });
export const getModels = (itemClass: string, signal?: AbortSignal) =>
  apiFetch<Paged<Model>>("/api/models", { query: { class: itemClass, pageSize: 200, sort: "name" }, signal }).then((p) => p.items);

/** Layout changes report their own errors (the edit bar shows them), so the automatic toast is off. */
export const placeItem = (roomId: number, body: PlacementWrite) =>
  apiFetch<Placement>(`/api/floorplans/${roomId}/placements`, { method: "POST", body, toastError: false });
export const movePlacement = (roomId: number, itemId: number, body: { gridCol?: number; gridRow?: number; rotationDeg?: number }) =>
  apiFetch<Placement>(`/api/floorplans/${roomId}/placements/${itemId}`, { method: "PATCH", body, toastError: false });
export const removePlacement = (roomId: number, itemId: number) =>
  apiFetch<void>(`/api/floorplans/${roomId}/placements/${itemId}`, { method: "DELETE", toastError: false });
export const deleteItem = (itemId: number) => apiFetch<void>(`/api/items/${itemId}`, { method: "DELETE", toastError: false });

export function uploadBackground(roomId: number, file: File, png?: Blob) {
  const form = new FormData();
  form.append("file", file);
  if (png) form.append("png", png, "page1.png");
  return apiFetch<FloorPlan>(`/api/floorplans/${roomId}/background`, { method: "POST", body: form });
}
export const deleteBackground = (roomId: number) => apiFetch<void>(`/api/floorplans/${roomId}/background`, { method: "DELETE" });
