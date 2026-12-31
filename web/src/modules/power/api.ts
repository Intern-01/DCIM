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
  /** The rack of what is plugged in, and what it draws now. */
  otherCabinetId: number | null;
  otherCabinetName: string | null;
  otherMeasuredKw: number | null;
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
  /** What a UPS or PDU delivers now. */
  measuredKw: number | null;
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

/** A generator, UPS or floor PDU. The list is in tree order. */
export interface ChainNode {
  itemId: number;
  name: string;
  itemClass: string;
  status: string;
  depth: number;
  parentId: number | null;
  parentName: string | null;
  measuredKw: number | null;
  /** What it carries when the other feed of its racks is off. */
  otherFailsKw: number | null;
  limit: number | null;
  limitUnit: "kW" | "kVA";
  outlets: number;
  freeOutlets: number;
}

/** A rack and what feeds it (null = nothing). */
export interface RackFeeds {
  id: number;
  name: string;
  status: string;
  room: string;
  /** Rack PDUs in the rack. */
  pdus: number;
  feedA: string | null;
  feedB: string | null;
  /** Devices that are not plugged in. */
  notPlugged: number;
}

export interface RackFeed {
  feed: "A" | "B";
  pduId: number;
  pduName: string;
  status: string;
  measuredKw: number | null;
  /** The floor PDU and the breaker it is plugged into (null = nothing). */
  sourceId: number | null;
  sourceName: string | null;
  breakerId: number | null;
  breaker: string | null;
  /** Every way the power comes to this rack PDU, from the top down; `port` feeds the next one. */
  paths: Array<Array<{ itemId: number; name: string; itemClass: string; port: string | null }>>;
  freeOutlets: Array<{ id: number; name: string }>;
}

export interface RackSupply {
  inletId: number | null;
  inlet: string | null;
  feed: "A" | "B";
  linkId: number | null;
  sourceId: number | null;
  sourceName: string | null;
  outletId: number | null;
  outlet: string | null;
  linkStatus: string | null;
}

export interface RackDevice {
  id: number;
  name: string;
  itemClass: string;
  status: string;
  supplies: RackSupply[];
}

export interface RackPower {
  id: number;
  name: string;
  status: string;
  locationPath: string;
  feeds: RackFeed[];
  devices: RackDevice[];
  /** UPSs that both feeds hang on. */
  sharedUps: string[];
}

/** Changes to one rack: only what changes, saved together. */
export interface SaveRackBody {
  feeds: Array<{ pduId: number; sourceId: number | null; breakerId: number | null }>;
  supplies: Array<{ deviceId: number; inletId: number | null; linkId: number | null; outletId: number | null }>;
}

export interface PowerWarning {
  kind: "same_ups" | "single_feed" | "no_feed" | "no_upstream" | "not_connected";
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

const loc = (locationId: number | null) => (locationId === null ? {} : { locationId });

export const getChain = (locationId: number | null, signal?: AbortSignal) => apiFetch<ChainNode[]>("/api/power/chain", { query: loc(locationId), signal });
export const getRackFeeds = (locationId: number | null, signal?: AbortSignal) => apiFetch<RackFeeds[]>("/api/power/racks", { query: loc(locationId), signal });
export const getRackPower = (rackId: number, signal?: AbortSignal) => apiFetch<RackPower>(`/api/power/racks/${rackId}`, { signal });
export const saveRack = (rackId: number, body: SaveRackBody) => apiFetch<RackPower>(`/api/power/racks/${rackId}`, { method: "PUT", body, toastError: false });
export const getWarnings = (locationId: number | null, signal?: AbortSignal) => apiFetch<PowerWarning[]>("/api/power/warnings", { query: loc(locationId), signal });
export const getTrace = (itemId: number, signal?: AbortSignal) => apiFetch<Trace>(`/api/power/trace/${itemId}`, { signal });
/** A generator, UPS, floor PDU or rack on the way of the power: up = it feeds the item, down = the item feeds it. */
export interface PowerPathNode {
  itemId: number;
  name: string;
  itemClass: string;
  side: "up" | "down";
  feeds: string[];
}

/** The way of the power to an item and on from it; a line runs from the source to what it feeds. */
export interface PowerPath {
  itemId: number;
  name: string;
  itemClass: string;
  nodes: PowerPathNode[];
  lines: Array<{ fromId: number; toId: number; feed: string }>;
}

export const getPowerPath = (itemId: number, signal?: AbortSignal) => apiFetch<PowerPath>(`/api/power/path/${itemId}`, { signal });
export const getDownstream = (itemId: number, signal?: AbortSignal) => apiFetch<Downstream>(`/api/power/downstream/${itemId}`, { signal });
export const getLinks = (itemId: number, signal?: AbortSignal) => apiFetch<PowerLink[]>("/api/power/links", { query: { itemId }, signal });
export const getPorts = (itemId: number, signal?: AbortSignal) => apiFetch<PortUse[]>("/api/power/ports", { query: { itemId }, signal });
export const getSources = (locationId: number | null, signal?: AbortSignal) => apiFetch<PowerSource[]>("/api/power/sources", { query: loc(locationId), signal });
export const createLink = (body: PowerLinkWrite) => apiFetch<PowerLink>("/api/power/links", { method: "POST", body, toastError: false });
export const updateLink = (id: number, body: PowerLinkWrite) => apiFetch<PowerLink>(`/api/power/links/${id}`, { method: "PUT", body, toastError: false });
export const deleteLink = (id: number) => apiFetch<void>(`/api/power/links/${id}`, { method: "DELETE" });

/** Every power query: invalidate after a link changes. */
export const POWER_KEY = ["power"] as const;
