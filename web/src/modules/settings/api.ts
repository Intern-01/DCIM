import dayjs from "dayjs";

import { ApiError, apiFetch, errorMessage } from "@/shared/api/apiFetch";
import type { Paged } from "@/shared/api/apiFetch";

// ---------------------------------------------------------------- locations
export const LEVELS = ["site", "building", "floor", "room"] as const;
export type Level = (typeof LEVELS)[number];

export interface LocationDetail {
  id: number;
  code: string;
  name: string;
  level: string;
  parentId: number | null;
  path: string;
  spaceType: string;
  canContainAssets: boolean;
  timezone: string;
  status: string;
  country: string | null;
  street: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  latitude: number | null;
  longitude: number | null;
  areaM2: number | null;
  lengthM: number | null;
  widthM: number | null;
  raisedFloorHeightM: number | null;
  powerCapacityKw: number | null;
  coolingCapacityKw: number | null;
  childCount: number;
  itemCount: number;
}

export type LocationWrite = Omit<LocationDetail, "id" | "path" | "childCount" | "itemCount">;

export interface RoomRow {
  id: number;
  roomId: number;
  name: string;
  aisleType: string;
  cabinetCount: number;
}

export const locationKey = (id: number) => ["locations", "detail", id] as const;
export const rowsKey = (roomId: number) => ["locations", "rows", roomId] as const;

export const getLocation = (id: number, signal?: AbortSignal) => apiFetch<LocationDetail>(`/api/locations/${id}`, { signal });
export const createLocation = (body: LocationWrite) => apiFetch<LocationDetail>("/api/locations", { method: "POST", body, toastError: false });
export const updateLocation = (id: number, body: LocationWrite) => apiFetch<LocationDetail>(`/api/locations/${id}`, { method: "PUT", body, toastError: false });
export const deleteLocation = (id: number) => apiFetch<void>(`/api/locations/${id}`, { method: "DELETE" });

export const getRows = (roomId: number, signal?: AbortSignal) => apiFetch<RoomRow[]>(`/api/locations/${roomId}/rows`, { signal });
export const createRow = (roomId: number, body: { name: string; aisleType: string }) => apiFetch<RoomRow>(`/api/locations/${roomId}/rows`, { method: "POST", body });
export const updateRow = (id: number, body: { name: string; aisleType: string }) => apiFetch<RoomRow>(`/api/rows/${id}`, { method: "PUT", body });
export const deleteRow = (id: number) => apiFetch<void>(`/api/rows/${id}`, { method: "DELETE" });

// ---------------------------------------------------------------- models
export interface Make {
  id: number;
  name: string;
  modelCount: number;
}

export interface Model {
  id: number;
  makeId: number;
  makeName: string;
  name: string;
  partNumber: string | null;
  /** Day the maker stops supporting the model. */
  endOfLife: string | null;
  itemClass: string;
  mounting: string;
  ruHeight: number | null;
  /** As deep as the rack: an item of this model blocks the other face too. */
  fullDepth: boolean;
  heightMm: number | null;
  widthMm: number | null;
  depthMm: number | null;
  weightKg: number | null;
  nameplateW: number | null;
  typicalW: number | null;
  psuCount: number | null;
  totalU: number | null;
  hasFrontImage: boolean;
  hasRearImage: boolean;
  itemCount: number;
}

export type ModelWrite = Omit<Model, "id" | "makeName" | "hasFrontImage" | "hasRearImage" | "itemCount">;

export interface PointTemplate {
  id?: number | null;
  name: string;
  role: string;
  address: string;
  dataType: string;
  scale: number;
  offset: number;
  unit: string | null;
  defaultLow: number | null;
  defaultHigh: number | null;
  defaultSeverity: string | null;
}

export interface PowerPortTemplate {
  id?: number | null;
  name: string;
  portIndex: number;
  kind: string;
  connector: string | null;
}

export type Face = "front" | "rear";

export const MOUNTINGS = ["rackable", "zero_u", "shelf", "free_standing", "none"] as const;
export const DATA_TYPES = ["int16", "uint16", "int32", "uint32", "float32", "counter", "gauge", "real", "enum"] as const;

export interface ModelQuery {
  itemClass: string;
  makeId: string;
  search: string;
  page: number;
  pageSize: number;
  sort: string;
}

export const makesKey = ["makes"] as const;
export const modelKey = (id: number) => ["models", "detail", id] as const;

export const getMakes = (signal?: AbortSignal) => apiFetch<Make[]>("/api/makes", { signal });
export const createMake = (name: string) => apiFetch<Make>("/api/makes", { method: "POST", body: { name } });
export const getModels = (q: ModelQuery, signal?: AbortSignal) =>
  apiFetch<Paged<Model>>("/api/models", { query: { class: q.itemClass, makeId: q.makeId, search: q.search, page: q.page, pageSize: q.pageSize, sort: q.sort }, signal });
export const getModel = (id: number, signal?: AbortSignal) => apiFetch<Model>(`/api/models/${id}`, { signal });
/** With `copyFrom` the new model also gets the pictures, points and power ports of that one. */
export const createModel = (body: ModelWrite, copyFrom?: number) => apiFetch<Model>("/api/models", { query: { copyFrom }, method: "POST", body, toastError: false });

/** A ready-made model of the catalogue that comes with the software. */
export interface CatalogueModel {
  key: string;
  make: string;
  name: string;
  partNumber: string | null;
  itemClass: string;
  mounting: string;
  u: number;
  fullDepth: boolean;
  weightKg: number | null;
  widthMm: number | null;
  depthMm: number | null;
  heightMm: number | null;
  nameplateW: number | null;
  psuCount: number | null;
  description: string | null;
  /** The model of the library that is the same one. */
  libraryId: number | null;
}

export const getCatalogueMakes = (signal?: AbortSignal) => apiFetch<string[]>("/api/models/catalogue/makes", { signal });
export const searchCatalogue = (make: string, search: string, signal?: AbortSignal) => apiFetch<{ items: CatalogueModel[]; total: number }>("/api/models/catalogue", { query: { make, search }, signal });
export const importModel = (key: string, itemClass: string) => apiFetch<Model>("/api/models/catalogue/import", { method: "POST", body: { key, itemClass }, toastError: false });

export const updateModel = (id: number, body: ModelWrite) => apiFetch<Model>(`/api/models/${id}`, { method: "PUT", body, toastError: false });
export const deleteModel = (id: number) => apiFetch<void>(`/api/models/${id}`, { method: "DELETE" });

export function uploadModelImage(id: number, face: Face, file: File) {
  const body = new FormData();
  body.append("file", file);
  return apiFetch<Model>(`/api/models/${id}/image`, { method: "POST", query: { face }, body });
}
export const deleteModelImage = (id: number, face: Face) => apiFetch<Model>(`/api/models/${id}/image`, { method: "DELETE", query: { face } });

export const getPointTemplates = (id: number, signal?: AbortSignal) => apiFetch<PointTemplate[]>(`/api/models/${id}/point-templates`, { signal });
export const putPointTemplates = (id: number, list: PointTemplate[]) =>
  apiFetch<PointTemplate[]>(`/api/models/${id}/point-templates`, { method: "PUT", body: list, toastError: false });
export const getPortTemplates = (id: number, signal?: AbortSignal) => apiFetch<PowerPortTemplate[]>(`/api/models/${id}/power-port-templates`, { signal });
export const putPortTemplates = (id: number, list: PowerPortTemplate[]) =>
  apiFetch<PowerPortTemplate[]>(`/api/models/${id}/power-port-templates`, { method: "PUT", body: list, toastError: false });

// ---------------------------------------------------------------- custom fields, pick-lists, required fields
export const FIELD_TYPES = ["text", "textarea", "number", "date", "checkbox", "select", "multiselect"] as const;
export const FIELD_TYPE_LABEL: Record<string, string> = {
  text: "Text",
  textarea: "Text area",
  number: "Number",
  date: "Date",
  checkbox: "Checkbox",
  select: "List",
  multiselect: "Multi-select list",
};

export interface CustomField {
  id: number;
  label: string;
  fieldType: string;
  options: string[];
  itemClasses: string[];
  isRequired: boolean;
  isUnique: boolean;
  displayOrder: number;
  usedBy: number;
}

export type CustomFieldWrite = Omit<CustomField, "id" | "usedBy">;

export interface PicklistValue {
  id: number;
  listType: string;
  value: string;
  sortOrder: number;
}

export interface RequiredFields {
  fields: Array<{ name: string; label: string }>;
  byClass: Record<string, string[]>;
}

export const customFieldsKey = ["custom-fields"] as const;
export const picklistsKey = ["picklists"] as const;
export const requiredFieldsKey = ["required-fields"] as const;

export const getCustomFields = (signal?: AbortSignal) => apiFetch<CustomField[]>("/api/custom-fields", { signal });
export const createCustomField = (body: CustomFieldWrite) => apiFetch<CustomField>("/api/custom-fields", { method: "POST", body, toastError: false });
export const updateCustomField = (id: number, body: CustomFieldWrite) => apiFetch<CustomField>(`/api/custom-fields/${id}`, { method: "PUT", body, toastError: false });
export const deleteCustomField = (id: number) => apiFetch<void>(`/api/custom-fields/${id}`, { method: "DELETE" });

export const getPicklists = (signal?: AbortSignal) => apiFetch<PicklistValue[]>("/api/picklists", { signal });
export const createPicklist = (body: { listType: string; value: string }) => apiFetch<PicklistValue>("/api/picklists", { method: "POST", body });
export const updatePicklist = (id: number, body: { listType: string; value: string; sortOrder?: number }) =>
  apiFetch<PicklistValue>(`/api/picklists/${id}`, { method: "PUT", body });
export const deletePicklist = (id: number) => apiFetch<void>(`/api/picklists/${id}`, { method: "DELETE" });

export const getRequiredFields = (signal?: AbortSignal) => apiFetch<RequiredFields>("/api/required-fields", { signal });
export const putRequiredFields = (itemClass: string, fields: string[]) =>
  apiFetch<string[]>(`/api/required-fields/${itemClass}`, { method: "PUT", body: fields });

// ---------------------------------------------------------------- system settings
export interface Setting {
  key: string;
  group: string;
  kind: "text" | "int" | "number" | "bool" | "choice" | "email" | "url" | "secret";
  /** Always null for a secret. */
  value: string | null;
  isSet: boolean;
  default: string | null;
  min: number | null;
  max: number | null;
  choices: string[] | null;
}

export const settingsKey = ["settings"] as const;
export const getSettings = (signal?: AbortSignal) => apiFetch<Setting[]>("/api/settings", { signal });
/** "" clears a value; a secret left out (or null) is kept. */
export const putSettings = (changes: Record<string, string | null>) =>
  apiFetch<Setting[]>("/api/settings", { method: "PUT", body: changes, toastError: false });

// ---------------------------------------------------------------- audit log
export interface AuditEntry {
  id: number;
  ts: string;
  username: string;
  entityType: string;
  entityId: string | null;
  action: string;
  field: string | null;
  oldValue: string | null;
  newValue: string | null;
  ip: string | null;
}

export interface AuditQuery {
  entityType: string;
  entityId: string;
  user: string;
  action: string;
  search: string;
  from: string;
  to: string;
  page: number;
  pageSize: number;
}

export const getAudit = (q: AuditQuery, signal?: AbortSignal) =>
  apiFetch<Paged<AuditEntry>>("/api/audit", {
    query: {
      entityType: q.entityType, entityId: q.entityId, user: q.user, action: q.action, search: q.search,
      from: q.from ? new Date(q.from).toISOString() : "", to: q.to ? new Date(q.to).toISOString() : "",
      page: q.page, pageSize: q.pageSize,
    },
    signal,
  });
export const getAuditFacets = (signal?: AbortSignal) => apiFetch<{ entityTypes: string[]; users: string[] }>("/api/audit/facets", { signal });

// ---------------------------------------------------------------- form helpers
/** A date ("2026-12-24") that is before today. */
export const isPast = (date: string | null) => Boolean(date) && date! < dayjs().format("YYYY-MM-DD");

/** "" → null, otherwise the number (NaN stays NaN so the server reports it). */
export function numberOrNull(text: string): number | null {
  const t = text.trim();
  return t === "" ? null : Number(t);
}

export function textOrNull(text: string): string | null {
  const t = text.trim();
  return t === "" ? null : t;
}

/** First message for a field; the API names fields in camelCase, sometimes with a capital. */
export function fieldError(errors: Record<string, string[]>, key: string): string | undefined {
  return errors[key]?.[0] ?? errors[key.charAt(0).toUpperCase() + key.slice(1)]?.[0];
}

/**
 * The line next to a form's Save button: the error when it is not about a field the form shows.
 * Field errors are already under their fields, so they are not repeated here.
 */
export function formLine(error: unknown, shownFields: ReadonlyArray<string>): string | null {
  if (!(error instanceof ApiError)) return errorMessage(error);
  const entries = Object.entries(error.fieldErrors);
  if (entries.length === 0) return error.message;
  const shown = new Set(shownFields.map((k) => k.toLowerCase()));
  const elsewhere = entries.filter(([key]) => !shown.has(key.toLowerCase())).flatMap(([, messages]) => messages);
  return elsewhere.length > 0 ? elsewhere.join(" ") : null;
}
