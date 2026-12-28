import { apiFetch, apiUrl } from "@/shared/api/apiFetch";
import type { Paged } from "@/shared/api/apiFetch";
import type { Size } from "@/shared/ui/SizeInputs";

// ---------------------------------------------------------------- items
export const STATUSES = ["planned", "installed", "powered_off", "storage", "archived"] as const;
export const FACES = ["front", "back"] as const;
export const SENSOR_POSITIONS = ["front_top", "front_mid", "front_bottom", "rear_top", "rear_mid", "rear_bottom", "room"] as const;
export const ATTACHMENT_KINDS = ["photo", "datasheet", "manual", "warranty", "other"] as const;
/** Classes with power details (rating, voltages, phase…). */
export const POWER_CLASSES = ["ups", "generator", "floor_pdu", "rack_pdu"];
/** Classes with a rating: the power classes, and cooling units with their cooling capacity. */
export const RATED_CLASSES = [...POWER_CLASSES, "crac"];

/** In place of a class in a filter: everything that is not a rack. */
export const DEVICES = "device";

export interface ItemRow {
  id: number;
  name: string;
  itemClass: string;
  status: string;
  makeName: string | null;
  modelName: string | null;
  ruHeight: number | null;
  locationId: number;
  locationPath: string;
  cabinetId: number | null;
  cabinetName: string | null;
  /** Row of the cabinet: its own for a cabinet, the holding cabinet's for an item in one. */
  rowName: string | null;
  /** Cabinets, in the by-location list only: U that hold an item, and the height of the cabinet. */
  usedU?: number | null;
  totalU?: number | null;
  /** Cabinets, in the by-location list only: measured by the rack PDUs, budgeted for the contents, and the limit. */
  measuredKw?: number | null;
  budgetedKw?: number | null;
  powerLimitKw?: number | null;
  uPosition: number | null;
  face: string | null;
  serialNo: string | null;
  assetTag: string | null;
  hostname: string | null;
  mgmtIp: string | null;
  customer: string | null;
  department: string | null;
  owner: string | null;
  budgetedW: number | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface CabinetDetails {
  totalU: number;
  rowId: number | null;
  rowName: string | null;
  maxWeightKg: number | null;
  powerLimitKw: number | null;
}

export interface PowerDetails {
  ratingKva: number | null;
  ratingKw: number | null;
  inputVoltage: number | null;
  outputVoltage: number | null;
  phase: number | null;
  redundancyGroup: string | null;
  fuelTankL: number | null;
  fuelUseLPerKwh: number | null;
  ratingA: number | null;
  metered: boolean;
}

export interface PowerPort {
  id: number;
  name: string;
  portIndex: number;
  kind: string;
  connector: string | null;
  budgetedW: number | null;
}

export type CustomValues = Record<string, string | number | boolean | string[] | null>;

export interface Item {
  id: number;
  name: string;
  alias: string | null;
  itemClass: string;
  modelId: number | null;
  modelName: string | null;
  makeName: string | null;
  mounting: string | null;
  ruHeight: number | null;
  /** Size in effect: the own size, else the model's. */
  widthMm: number | null;
  heightMm: number | null;
  depthMm: number | null;
  /** Own size; an empty part follows the model. */
  size?: Size;
  locationId: number;
  locationPath: string;
  cabinetId: number | null;
  cabinetName: string | null;
  uPosition: number | null;
  face: string | null;
  rails: string | null;
  zeroUSide: string | null;
  sensorPosition: string | null;
  gridCol: number | null;
  gridRow: number | null;
  rotationDeg: number;
  serialNo: string | null;
  assetTag: string | null;
  function: string | null;
  owner: string | null;
  department: string | null;
  customer: string | null;
  hostname: string | null;
  mgmtIp: string | null;
  budgetedW: number | null;
  status: string;
  poNo: string | null;
  purchaseDate: string | null;
  installDate: string | null;
  warrantyExpiry: string | null;
  vendor: string | null;
  notes: string | null;
  customFields: CustomValues;
  cabinet: CabinetDetails | null;
  power: PowerDetails | null;
  powerPorts: PowerPort[];
  contentCount: number;
  attachmentCount: number;
  createdAt: string;
  updatedAt: string | null;
}

export interface ItemWrite {
  name: string;
  alias: string | null;
  itemClass: string;
  modelId: number | null;
  locationId: number | null;
  cabinetId: number | null;
  uPosition: number | null;
  face: string | null;
  rails: string | null;
  zeroUSide: string | null;
  sensorPosition: string | null;
  serialNo: string | null;
  assetTag: string | null;
  function: string | null;
  owner: string | null;
  department: string | null;
  customer: string | null;
  hostname: string | null;
  mgmtIp: string | null;
  budgetedW: number | null;
  status: string;
  poNo: string | null;
  purchaseDate: string | null;
  installDate: string | null;
  warrantyExpiry: string | null;
  vendor: string | null;
  notes: string | null;
  size: Size | null;
  customFields: CustomValues;
  cabinet: { rowId: number | null; maxWeightKg: number | null; powerLimitKw: number | null } | null;
  power: PowerDetails | null;
}

/** The write body that leaves an item as it is (for status changes and other one-field edits). */
export function toWrite(i: Item): ItemWrite {
  return {
    name: i.name, alias: i.alias, itemClass: i.itemClass, modelId: i.modelId, locationId: i.locationId,
    cabinetId: i.cabinetId, uPosition: i.uPosition, face: i.face, rails: i.rails, zeroUSide: i.zeroUSide, sensorPosition: i.sensorPosition,
    serialNo: i.serialNo, assetTag: i.assetTag, function: i.function, owner: i.owner, department: i.department, customer: i.customer,
    hostname: i.hostname, mgmtIp: i.mgmtIp, budgetedW: i.budgetedW, status: i.status, poNo: i.poNo, purchaseDate: i.purchaseDate,
    installDate: i.installDate, warrantyExpiry: i.warrantyExpiry, vendor: i.vendor, notes: i.notes, size: i.size ?? null, customFields: i.customFields ?? {},
    cabinet: i.itemClass === "cabinet" ? { rowId: i.cabinet?.rowId ?? null, maxWeightKg: i.cabinet?.maxWeightKg ?? null, powerLimitKw: i.cabinet?.powerLimitKw ?? null } : null,
    power: RATED_CLASSES.includes(i.itemClass) ? i.power : null,
  };
}

export interface ItemQuery {
  search: string;
  itemClass: string;
  status: string;
  locationId: number | null;
  cabinetId?: number | null;
  page: number;
  pageSize: number;
  sort: string;
}

export interface HistoryEntry {
  ts: string;
  username: string;
  action: string;
  entityType: string;
  field: string | null;
  oldValue: string | null;
  newValue: string | null;
}

export interface Attachment {
  id: number;
  fileName: string;
  contentType: string | null;
  sizeBytes: number | null;
  kind: string;
  description: string | null;
  uploadedBy: string | null;
  createdAt: string;
}

export interface BulkChanges {
  status?: string | null;
  owner?: string | null;
  department?: string | null;
  customer?: string | null;
  function?: string | null;
  vendor?: string | null;
}

export interface ImportResult {
  dryRun: boolean;
  committed: boolean;
  rows: number;
  valid: number;
  errors: Array<{ sheet: string; row: number; field: string | null; message: string }>;
}

export const itemKey = (id: number) => ["items", "detail", id] as const;
export const itemListKey = ["items", "list"] as const;

const listQuery = (q: Omit<ItemQuery, "page" | "pageSize" | "sort">) => ({
  search: q.search, class: q.itemClass, status: q.status, locationId: q.locationId, cabinetId: q.cabinetId,
});

export const getItems = (q: ItemQuery, signal?: AbortSignal) =>
  apiFetch<Paged<ItemRow>>("/api/items", { query: { ...listQuery(q), page: q.page, pageSize: q.pageSize, sort: q.sort }, signal });
/** Every match at once (the server stops at 5,000; `total` is the full number). */
export const getPlacedItems = (q: Omit<ItemQuery, "page" | "pageSize" | "sort" | "cabinetId">, signal?: AbortSignal) =>
  apiFetch<{ items: ItemRow[]; total: number }>("/api/items/by-location", { query: listQuery(q), signal });
/** The items of the tree of locations. The answer carries its search: a page may still be showing the one before. */
export const placedItems = (search = "") => ({
  queryKey: ["items", "tree", search],
  queryFn: async ({ signal }: { signal: AbortSignal }) => ({ ...(await getPlacedItems({ search, itemClass: "", status: "", locationId: null }, signal)), search }),
  meta: { silent: true },
});
export const getItem = (id: number, signal?: AbortSignal) => apiFetch<Item>(`/api/items/${id}`, { signal });
export const createItem = (body: ItemWrite) => apiFetch<Item>("/api/items", { method: "POST", body, toastError: false });
export const updateItem = (id: number, body: ItemWrite) => apiFetch<Item>(`/api/items/${id}`, { method: "PUT", body, toastError: false });
export const deleteItem = (id: number) => apiFetch<void>(`/api/items/${id}`, { method: "DELETE" });
export const cloneItem = (id: number, count: number, withContents: boolean) =>
  apiFetch<Item[]>(`/api/items/${id}/clone`, { method: "POST", body: { count, withContents } });
export const bulkPatch = (ids: number[], changes: BulkChanges) =>
  apiFetch<{ updated: number }>("/api/items/bulk", { method: "PATCH", body: { ids, changes }, toastError: false });
export const setRackPosition = (id: number, body: { cabinetId: number | null; uPosition: number | null; face?: string | null; rails?: string | null; zeroUSide?: string | null }) =>
  apiFetch<Item>(`/api/items/${id}/rack-position`, { method: "PUT", body });
export const getHistory = (id: number, page: number, pageSize: number, signal?: AbortSignal) =>
  apiFetch<Paged<HistoryEntry>>(`/api/items/${id}/history`, { query: { page, pageSize }, signal });

export const exportUrl = (q: Omit<ItemQuery, "page" | "pageSize" | "sort">, format: "xlsx" | "csv") => apiUrl("/api/items/export", { format, ...listQuery(q) });
export const importTemplateUrl = () => apiUrl("/api/items/import-template");
export function importItems(file: File, dryRun: boolean) {
  const body = new FormData();
  body.append("file", file);
  return apiFetch<ImportResult>("/api/items/import", { method: "POST", query: { dryRun }, body, toastError: false });
}

export const getAttachments = (itemId: number, signal?: AbortSignal) => apiFetch<Attachment[]>(`/api/items/${itemId}/attachments`, { signal });
export function uploadAttachment(itemId: number, file: File, kind: string, description: string) {
  const body = new FormData();
  body.append("file", file);
  body.append("kind", kind);
  if (description.trim()) body.append("description", description.trim());
  return apiFetch<Attachment>(`/api/items/${itemId}/attachments`, { method: "POST", body });
}
export const attachmentUrl = (id: number) => apiUrl(`/api/attachments/${id}`);
export const deleteAttachment = (id: number) => apiFetch<void>(`/api/attachments/${id}`, { method: "DELETE" });

// ---------------------------------------------------------------- racks
export interface RackItem {
  id: number;
  name: string;
  itemClass: string;
  status: string;
  makeName: string | null;
  modelName: string | null;
  mounting: string;
  uPosition: number | null;
  ruHeight: number;
  face: "front" | "back" | null;
  rails: "front" | "back" | "both" | null;
  /** The model is as deep as the rack: the item blocks the other face too. */
  fullDepth?: boolean;
  zeroUSide: "left" | "right" | null;
  budgetedW: number | null;
  weightKg: number | null;
  modelId: number | null;
  hasFrontImage: boolean;
  hasRearImage: boolean;
}

export interface Reservation {
  id: number;
  uFrom: number;
  uTo: number;
  face: "front" | "back";
  reservedFor: string | null;
  requestedBy: string | null;
  expiresAt: string | null;
  expired: boolean;
}

export interface RackSummary {
  cabinetId: number;
  name: string;
  totalU: number;
  usedU: number;
  freeU: number;
  reservedU: number;
  largestFreeBlockU: number;
  usedPct: number;
  itemCount: number;
  deviceCount: number;
  budgetedW: number;
  powerLimitKw: number | null;
  budgetPct: number | null;
  measuredKw: number | null;
  weightKg: number;
  maxWeightKg: number | null;
  ampsCapacity: number | null;
  budgetedAmps: number;
  measuredAmps: number | null;
  btuCapacity: number | null;
  budgetedBtu: number;
  measuredBtu: number | null;
  maxInletC: number | null;
}

export interface RackElevation {
  cabinetId: number;
  name: string;
  locationPath: string;
  rowName: string | null;
  totalU: number;
  items: RackItem[];
  zeroU: RackItem[];
  unpositioned: RackItem[];
  reservations: Reservation[];
  summary: RackSummary;
  status: string;
  /** Outside size from the cabinet's model. */
  widthMm?: number | null;
  depthMm?: number | null;
}

export const elevationKey = (cabinetId: number) => ["elevation", cabinetId] as const;
export const getRackElevation = (cabinetId: number, signal?: AbortSignal) => apiFetch<RackElevation>(`/api/racks/${cabinetId}/elevation`, { signal });
export interface RackRow {
  /** Null: the racks of the room that stand in no row. */
  rowName: string | null;
  locationPath: string;
  racks: RackElevation[];
}

export const rackRowKey = (cabinetId: number) => ["elevation", cabinetId, "row"] as const;
export const getRackRow = (cabinetId: number, signal?: AbortSignal) => apiFetch<RackRow>(`/api/racks/${cabinetId}/row`, { signal });
export const createReservation = (cabinetId: number, body: { uFrom: number; uTo: number; face: string; reservedFor: string | null; expiresAt: string | null }) =>
  apiFetch<Reservation>(`/api/racks/${cabinetId}/reservations`, { method: "POST", body });
export const deleteReservation = (id: number) => apiFetch<void>(`/api/reservations/${id}`, { method: "DELETE" });
export const modelImageUrl = (modelId: number, face: "front" | "back") => apiUrl(`/api/models/${modelId}/image`, { face: face === "back" ? "rear" : "front" });

// ---------------------------------------------------------------- monitoring points of an item
export interface ItemPoint {
  id: number;
  deviceConnectionId: number;
  itemId: number;
  itemName: string;
  name: string;
  role: string;
  address: string;
  dataType: string;
  scale: number;
  offset: number;
  unit: string | null;
  logIntervalS: number;
  enabled: boolean;
  lastValue: number | null;
  lastText: string | null;
  lastTs: string | null;
  quality: string;
}

export const getItemPoints = (itemId: number, signal?: AbortSignal) => apiFetch<ItemPoint[]>("/api/points", { query: { itemId }, signal });

// ---------------------------------------------------------------- pick-lists by type
export interface PicklistValue {
  id: number;
  listType: string;
  value: string;
  sortOrder: number;
}
export const getPicklistValues = (signal?: AbortSignal) => apiFetch<PicklistValue[]>("/api/picklists", { signal });
