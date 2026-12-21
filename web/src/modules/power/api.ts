import { apiFetch } from "@/shared/api/apiFetch";

export const FEEDS = ["A", "B"] as const;
export const SOURCE_CLASSES = ["generator", "ups", "floor_pdu", "rack_pdu"];
export const isSource = (itemClass: string) => SOURCE_CLASSES.includes(itemClass);

export interface PowerLink {
  id: number;
  sourceItemId: number;
  sourceItemName: string;
  sourceItemClass: string;
  sourcePortId: number | null;
  sourcePortName: string | null;
  loadItemId: number;
  loadItemName: string;
  loadItemClass: string;
  loadPortId: number | null;
  loadPortName: string | null;
  feed: "A" | "B";
  status: "planned" | "installed";
}

export interface PowerLinkWrite {
  sourceItemId: number;
  sourcePortId: number | null;
  loadItemId: number;
  loadPortId: number | null;
  feed: string;
  status: string;
}

export interface PortUse {
  id: number;
  name: string;
  portIndex: number;
  kind: "inlet" | "outlet";
  connector: string | null;
  budgetedW: number | null;
  linkId: number | null;
  otherItemId: number | null;
  otherItemName: string | null;
  otherPortName: string | null;
  feed: "A" | "B" | null;
  linkStatus: string | null;
}

export interface PowerSource {
  id: number;
  name: string;
  itemClass: string;
  status: string;
  cabinetId: number | null;
  cabinetName: string | null;
  locationPath: string;
  outlets: number;
  freeOutlets: number;
}

export interface TraceHop {
  itemId: number;
  name: string;
  itemClass: string;
  status: string;
  linkId: number | null;
  sourcePortName: string | null;
  loadPortName: string | null;
  linkStatus: string | null;
}

export interface TracePath {
  feed: "A" | "B";
  hops: TraceHop[];
  upsId: number | null;
  upsName: string | null;
  planned: boolean;
}

export interface Trace {
  itemId: number;
  name: string;
  itemClass: string;
  paths: TracePath[];
}

export interface DownstreamItem {
  itemId: number;
  name: string;
  itemClass: string;
  status: string;
  cabinetId: number | null;
  cabinetName: string | null;
  depth: number;
  feed: "A" | "B";
  losesPower: boolean;
  budgetW: number | null;
}

export interface DownstreamRack {
  cabinetId: number;
  name: string;
  locationId: number;
  locationName: string;
  feeds: string[];
  items: number;
  losesPower: boolean;
}

export interface Downstream {
  itemId: number;
  name: string;
  itemClass: string;
  items: DownstreamItem[];
  racks: DownstreamRack[];
  budgetW: number;
  budgetLostW: number;
}

export interface TreeNode {
  itemId: number;
  name: string;
  itemClass: string;
  status: string;
  cabinetId: number | null;
  cabinetName: string | null;
  linkId: number | null;
  feed: "A" | "B" | null;
  linkStatus: string | null;
  sourcePortName: string | null;
  loadPortName: string | null;
  budgetW: number | null;
  capacityKw: number | null;
  measuredKw: number | null;
  loads: number;
  children: TreeNode[];
}

export interface PowerTree {
  roots: TreeNode[];
  links: number;
}

export interface PowerWarning {
  kind: "same_ups" | "single_feed" | "no_feed" | "no_upstream";
  severity: "critical" | "warning";
  itemId: number;
  itemName: string;
  itemClass: string;
  cabinetId: number | null;
  cabinetName: string | null;
  locationPath: string;
  message: string;
  relatedItemIds: number[];
}

export const WARNING_LABEL: Record<PowerWarning["kind"], string> = {
  same_ups: "A and B on one UPS",
  single_feed: "Single feed",
  no_feed: "No feed",
  no_upstream: "No upstream",
};

const loc = (locationId: number | null) => (locationId === null ? {} : { locationId });

export const getTree = (locationId: number | null, signal?: AbortSignal) => apiFetch<PowerTree>("/api/power/tree", { query: loc(locationId), signal });
export const getWarnings = (locationId: number | null, signal?: AbortSignal) => apiFetch<PowerWarning[]>("/api/power/warnings", { query: loc(locationId), signal });
export const getTrace = (itemId: number, signal?: AbortSignal) => apiFetch<Trace>(`/api/power/trace/${itemId}`, { signal });
export const getDownstream = (itemId: number, signal?: AbortSignal) => apiFetch<Downstream>(`/api/power/downstream/${itemId}`, { signal });
export const getLinks = (itemId: number, signal?: AbortSignal) => apiFetch<PowerLink[]>("/api/power/links", { query: { itemId }, signal });
export const getPorts = (itemId: number, signal?: AbortSignal) => apiFetch<PortUse[]>("/api/power/ports", { query: { itemId }, signal });
export const getSources = (locationId: number | null, signal?: AbortSignal) => apiFetch<PowerSource[]>("/api/power/sources", { query: loc(locationId), signal });
export const createLink = (body: PowerLinkWrite) => apiFetch<PowerLink>("/api/power/links", { method: "POST", body, toastError: false });
export const updateLink = (id: number, body: PowerLinkWrite) => apiFetch<PowerLink>(`/api/power/links/${id}`, { method: "PUT", body, toastError: false });
export const deleteLink = (id: number) => apiFetch<void>(`/api/power/links/${id}`, { method: "DELETE" });

/** Every power query: invalidate after a link changes. */
export const POWER_KEY = ["power"] as const;
