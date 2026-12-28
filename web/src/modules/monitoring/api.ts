import { apiFetch, apiUrl } from "@/shared/api/apiFetch";

import type { ItemPoint } from "@/modules/assets/api";
import { formatValue } from "@/shared/format";

export const PROTOCOLS = ["snmp", "modbus", "bacnet"] as const;
export const SNMP_VERSIONS = ["v1", "v2c", "v3"] as const;
export const AUTH_PROTOCOLS = ["MD5", "SHA", "SHA256", "SHA384", "SHA512"] as const;
export const PRIV_PROTOCOLS = ["DES", "AES", "AES192", "AES256"] as const;
export const DATA_TYPES = ["int16", "uint16", "int32", "uint32", "float32", "counter", "gauge", "real", "enum"] as const;
/** Default port per protocol, filled in when the protocol changes on a new device. */
export const DEFAULT_PORT: Record<string, number> = { snmp: 161, modbus: 502, bacnet: 47808 };
/** Point roles the app reads (scene, power chain, derived values); other roles are allowed. */
export const POINT_ROLES = [
  "temperature", "humidity",
  "pdu_kw", "pdu_inlet_a", "pdu_voltage", "pdu_kwh",
  "ups_mode", "ups_load_pct", "ups_battery_pct", "ups_battery_temp", "ups_runtime_min", "ups_output_kw", "ups_output_v", "ups_output_a", "ups_input_v", "ups_frequency", "ups_alarm",
  "gen_status", "gen_mode", "gen_ats_position", "gen_output_kw", "gen_output_v", "gen_output_a", "gen_frequency", "gen_fuel_pct", "gen_run_hours", "gen_engine_temp", "gen_oil_pressure", "gen_battery_v", "gen_alarm",
  "crac_status", "crac_supply_temp", "crac_return_temp", "crac_fan_pct", "crac_cooling_pct", "crac_alarm",
  "server_inlet_temp", "server_cpu_temp", "server_power_w", "server_alarm",
] as const;

export const protocolLabel = (p: string) => (p === "bacnet" ? "BACnet/IP" : p === "modbus" ? "Modbus TCP" : p.toUpperCase());

/** Data types that apply to each protocol (the drivers refuse the others). */
export const TYPES_FOR: Record<string, ReadonlyArray<string>> = {
  snmp: ["int32", "uint32", "int16", "uint16", "counter", "gauge", "float32", "real", "enum"],
  modbus: ["int16", "uint16", "int32", "uint32", "float32", "enum"],
  bacnet: ["real", "enum"],
};

/** Address format help per protocol, shown under the address field. */
export const ADDRESS_HINT: Record<string, string> = {
  snmp: "Numeric OID, e.g. 1.3.6.1.4.1.318.1.1.1.2.2.1.0",
  modbus: "Register 4xxxx (holding) or 3xxxx (input), e.g. 40001; 40005:lw = low word first",
  bacnet: "Object type and instance, e.g. analog-value:1, binary-input:2",
};

export interface DeviceRow {
  id: number;
  itemId: number;
  itemName: string;
  itemClass: string;
  protocol: string;
  host: string;
  port: number;
  snmpVersion: string | null;
  hasCommunity: boolean;
  v3User: string | null;
  v3AuthProto: string | null;
  hasV3AuthSecret: boolean;
  v3PrivProto: string | null;
  hasV3PrivSecret: boolean;
  modbusUnitId: number | null;
  bacnetDeviceInstance: number | null;
  pollIntervalS: number;
  timeoutMs: number;
  retries: number;
  enabled: boolean;
  commStatus: string;
  lastSuccessAt: string | null;
  lastError: string | null;
  pointCount: number;
}

/** Secrets: null keeps the stored value, "" clears it, anything else replaces it. */
export interface DeviceWrite {
  itemId: number;
  protocol: string;
  host: string;
  port: number;
  snmpVersion: string | null;
  community: string | null;
  v3User: string | null;
  v3AuthProto: string | null;
  v3AuthSecret: string | null;
  v3PrivProto: string | null;
  v3PrivSecret: string | null;
  modbusUnitId: number | null;
  bacnetDeviceInstance: number | null;
  pollIntervalS: number;
  timeoutMs: number;
  retries: number;
  enabled: boolean;
}

export type PointRow = ItemPoint;

export interface PointWrite {
  deviceConnectionId: number;
  name: string;
  role: string;
  address: string;
  dataType: string;
  scale: number;
  offset: number;
  unit: string | null;
  logIntervalS: number;
  enabled: boolean;
  itemId?: number | null;
}

export interface DeviceTestPoint {
  pointId: number;
  name: string;
  address: string;
  value: number | null;
  text: string | null;
  unit: string | null;
  error: string | null;
}

export interface DeviceTest {
  reached: boolean;
  error: string | null;
  durationMs: number;
  points: DeviceTestPoint[];
}

/** What connecting an item gives it: its model's readings, the protocols their addresses fit, and whether they need the {n} number. */
export interface DeviceTemplate {
  protocols: string[];
  needsIndex: boolean;
  readings: string[];
}

export interface ApplyTemplateResult {
  created: number;
  skipped: number;
  points: PointRow[];
}

/** A point's last value as text: its label, or the figure with its unit. */
export const pointValue = (p: Pick<PointRow, "lastValue" | "lastText" | "unit">) =>
  p.lastText || formatValue(p.lastValue, p.unit, p.unit === "%" || p.unit === "W" ? 0 : 2);

export const MONITORING_KEY = ["monitoring"] as const;
export const devicePointsKey = (id: number) => [...MONITORING_KEY, "points", id] as const;

/** Every device this user may see, by name. */
export const allDevices = {
  queryKey: [...MONITORING_KEY, "devices", "all"],
  queryFn: ({ signal }: { signal: AbortSignal }) => apiFetch<DeviceRow[]>("/api/devices", { signal }),
  meta: { silent: true },
};
export const getItemDevices = (itemId: number, signal?: AbortSignal) => apiFetch<DeviceRow[]>("/api/devices", { query: { itemId }, signal });
/** Every device in a rack, and their points. */
export const getRackDevices = (cabinetId: number, signal?: AbortSignal) => apiFetch<DeviceRow[]>("/api/devices", { query: { cabinetId }, signal });
export const getRackPoints = (cabinetId: number, signal?: AbortSignal) => apiFetch<PointRow[]>("/api/points", { query: { cabinetId }, signal });
export const deviceTemplate = (itemId: number) => ({
  queryKey: ["devices", "template", itemId],
  queryFn: ({ signal }: { signal: AbortSignal }) => apiFetch<DeviceTemplate>("/api/devices/template", { query: { itemId }, signal }),
  meta: { silent: true },
});
/** Adds a device with the readings of its item's model. */
export const createDevice = (body: DeviceWrite, index: number | null) =>
  apiFetch<DeviceRow>("/api/devices", { method: "POST", body, query: { applyTemplate: true, index: index ?? undefined }, toastError: false });
export const updateDevice = (id: number, body: DeviceWrite) => apiFetch<DeviceRow>(`/api/devices/${id}`, { method: "PUT", body, toastError: false });
export const deleteDevice = (id: number) => apiFetch<void>(`/api/devices/${id}`, { method: "DELETE" });
export const testDevice = (id: number) => apiFetch<DeviceTest>(`/api/devices/${id}/test`, { method: "POST" });
export const applyTemplate = (id: number, index: number | null) =>
  apiFetch<ApplyTemplateResult>(`/api/devices/${id}/apply-template`, { method: "POST", query: { index: index ?? undefined }, toastError: false });

export const getDevicePoints = (deviceId: number, signal?: AbortSignal) => apiFetch<PointRow[]>("/api/points", { query: { deviceId }, signal });
export const createPoint = (body: PointWrite) => apiFetch<PointRow>("/api/points", { method: "POST", body, toastError: false });
export const updatePoint = (id: number, body: PointWrite) => apiFetch<PointRow>(`/api/points/${id}`, { method: "PUT", body, toastError: false });
export const deletePoint = (id: number) => apiFetch<void>(`/api/points/${id}`, { method: "DELETE" });

export const trendExportUrl = (pointIds: ReadonlyArray<number>, from: Date, to: Date) =>
  apiUrl("/api/telemetry/export", { pointIds: pointIds.join(","), from: from.toISOString(), to: to.toISOString() });

/** Device row → write body with secrets left as they are (null). */
export function toDeviceWrite(d: DeviceRow): DeviceWrite {
  return {
    itemId: d.itemId, protocol: d.protocol, host: d.host, port: d.port,
    snmpVersion: d.snmpVersion, community: null, v3User: d.v3User, v3AuthProto: d.v3AuthProto, v3AuthSecret: null,
    v3PrivProto: d.v3PrivProto, v3PrivSecret: null, modbusUnitId: d.modbusUnitId, bacnetDeviceInstance: d.bacnetDeviceInstance,
    pollIntervalS: d.pollIntervalS, timeoutMs: d.timeoutMs, retries: d.retries, enabled: d.enabled,
  };
}

/** The body actually sent: fields and secrets of other protocols are cleared so the server stores one consistent connection. */
export function deviceBody(w: DeviceWrite): DeviceWrite {
  const snmp = w.protocol === "snmp";
  const v3 = snmp && w.snmpVersion === "v3";
  return {
    ...w,
    host: w.host.trim(),
    snmpVersion: snmp ? w.snmpVersion : null,
    // a secret the chosen protocol does not use is cleared ("") so no stale password stays stored
    community: snmp && !v3 ? w.community : "",
    v3User: v3 ? w.v3User?.trim() || null : null,
    v3AuthProto: v3 ? w.v3AuthProto : null,
    v3AuthSecret: v3 ? w.v3AuthSecret : "",
    v3PrivProto: v3 ? w.v3PrivProto : null,
    v3PrivSecret: v3 ? w.v3PrivSecret : "",
    modbusUnitId: w.protocol === "modbus" ? w.modbusUnitId : null,
    bacnetDeviceInstance: w.protocol === "bacnet" ? w.bacnetDeviceInstance : null,
  };
}
