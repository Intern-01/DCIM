import { apiFetch, apiUrl } from "@/shared/api/apiFetch";
import type { Level } from "@/shared/thresholds";

// ---------------------------------------------------------------- alarms (plan 14.2)
export interface Alarm {
  id: number;
  kind: "threshold" | "comm_loss";
  severity: "critical" | "warning";
  state: "active" | "cleared";
  message: string;
  value: number | null;
  unit: string | null;
  ruleId: number | null;
  pointId: number | null;
  pointName: string | null;
  deviceId: number | null;
  itemId: number | null;
  itemName: string | null;
  itemClass: string | null;
  locationId: number | null;
  locationPath: string | null;
  raisedAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  clearedAt: string | null;
  comment: string | null;
}

export interface AlarmPage {
  rows: Alarm[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AlarmCounts {
  active: number;
  critical: number;
  warning: number;
  unacknowledged: number;
}

export interface AlarmFilter {
  locationId: number | null;
  severity: string;
  kind: string;
  state: string;
  search: string;
  /** datetime-local values (local time), "" = open. */
  from: string;
  to: string;
}

export const EMPTY_FILTER: Omit<AlarmFilter, "locationId"> = { severity: "", kind: "", state: "", search: "", from: "", to: "" };
export const SEVERITIES = ["critical", "warning"] as const;
export const KINDS = [
  { value: "threshold", label: "Threshold" },
  { value: "comm_loss", label: "Comm loss" },
] as const;
export const STATES = [
  { value: "active", label: "Active" },
  { value: "cleared", label: "Cleared" },
  { value: "unacknowledged", label: "Not acknowledged" },
] as const;

export const SEVERITY_LEVEL: Record<string, Level> = { critical: "crit", warning: "warn" };
export const kindLabel = (kind: string) => (kind === "comm_loss" ? "Comm loss" : "Threshold");

/** Every alarm query starts with this key: ack, comment and rule changes refresh them all. */
export const ALARMS_KEY = ["alarms"] as const;
export const ALARM_REFRESH_MS = 15_000;

const iso = (local: string) => (local ? new Date(local).toISOString() : undefined);
const filterQuery = (f: AlarmFilter) => ({
  locationId: f.locationId ?? undefined,
  severity: f.severity || undefined,
  kind: f.kind || undefined,
  state: f.state || undefined,
  search: f.search.trim() || undefined,
  from: iso(f.from),
  to: iso(f.to),
});

export const getActiveAlarms = (locationId: number | null, signal?: AbortSignal) =>
  apiFetch<Alarm[]>("/api/alarms/active", { query: { locationId: locationId ?? undefined }, signal });
export const getAlarmCounts = (locationId: number | null, signal?: AbortSignal) =>
  apiFetch<AlarmCounts>("/api/alarms/counts", { query: { locationId: locationId ?? undefined }, signal });
export const getAlarmHistory = (f: AlarmFilter, page: number, pageSize: number, signal?: AbortSignal) =>
  apiFetch<AlarmPage>("/api/alarms/history", { query: { ...filterQuery(f), page, pageSize }, signal });
/** Shows no toast itself: many are sent at once, and one that is acknowledged already is no failure. */
export const ackAlarm = (id: number, comment: string) => apiFetch<Alarm>(`/api/alarms/${id}/ack`, { method: "POST", body: { comment: comment.trim() || null }, toastError: false });
export const commentAlarm = (id: number, comment: string) => apiFetch<Alarm>(`/api/alarms/${id}/comment`, { method: "PUT", body: { comment: comment.trim() || null } });

/** Alarm CSV (plan §4: GET /reports/alarms.csv) with the history filters. */
export const alarmCsvUrl = (f: AlarmFilter) => apiUrl("/api/reports/alarms.csv", filterQuery(f));

// ---------------------------------------------------------------- rules (plan 14.1)
export interface AlarmRule {
  id: number;
  pointId: number;
  pointName: string;
  unit: string | null;
  role: string | null;
  itemId: number;
  itemName: string;
  itemClass: string;
  locationPath: string | null;
  condition: string;
  threshold: number;
  thresholdText: string | null;
  delayS: number;
  severity: string;
  message: string | null;
  enabled: boolean;
  lastValue: number | null;
  active: boolean;
}

export interface AlarmRuleWrite {
  pointId: number;
  condition: string;
  threshold: number;
  delayS: number;
  severity: string;
  message: string | null;
  enabled: boolean;
}

export const CONDITIONS = [
  { value: "above", label: "Above", sign: ">" },
  { value: "below", label: "Below", sign: "<" },
  { value: "equals", label: "Equals", sign: "=" },
  { value: "not_equals", label: "Not equal", sign: "≠" },
] as const;
export const conditionSign = (c: string) => CONDITIONS.find((x) => x.value === c)?.sign ?? c;

export const RULES_KEY = ["alarm-rules"] as const;
export const getAlarmRules = (locationId: number | null, signal?: AbortSignal) =>
  apiFetch<AlarmRule[]>("/api/alarm-rules", { query: { locationId: locationId ?? undefined }, signal });
export const createAlarmRule = (body: AlarmRuleWrite) => apiFetch<AlarmRule>("/api/alarm-rules", { method: "POST", body, toastError: false });
/** The same change on one or many rules: what is left out stays as it is, an empty message is removed. */
export type RuleChanges = Partial<Omit<AlarmRuleWrite, "pointId" | "message"> & { message: string }>;
export const changeAlarmRules = (ids: ReadonlyArray<number>, changes: RuleChanges) =>
  apiFetch<{ changed: number }>("/api/alarm-rules/bulk", { method: "PATCH", body: { ids, ...changes }, toastError: false });
export const deleteAlarmRules = (ids: ReadonlyArray<number>) => apiFetch<{ changed: number }>("/api/alarm-rules/bulk-delete", { method: "POST", body: { ids } });
export const createDefaultRules = () => apiFetch<{ created: number; pointsWithRules: number }>("/api/alarm-rules/defaults", { method: "POST" });

/** The rule as one line: "> 27 °C", "= On battery". */
export function ruleText(r: Pick<AlarmRule, "condition" | "threshold" | "thresholdText" | "unit">): string {
  const value = r.thresholdText ?? `${r.threshold}${r.unit ? ` ${r.unit}` : ""}`;
  return `${conditionSign(r.condition)} ${value}`;
}

// ---------------------------------------------------------------- recipients and test (plan 14.3)
export interface Recipient {
  id: number;
  locationId: number | null;
  locationPath: string | null;
  name: string;
  email: string | null;
  mobile: string | null;
  minSeverity: string;
  emailEnabled: boolean;
  smsEnabled: boolean;
}

export type RecipientWrite = Omit<Recipient, "id" | "locationPath">;

export interface ChannelResult {
  channel: "email" | "sms";
  to: string;
  ok: boolean;
  response: string;
}

export const RECIPIENTS_KEY = ["notification-recipients"] as const;
export const getRecipients = (signal?: AbortSignal) => apiFetch<Recipient[]>("/api/notification-recipients", { signal });
export const createRecipient = (body: RecipientWrite) => apiFetch<Recipient>("/api/notification-recipients", { method: "POST", body, toastError: false });
export const updateRecipient = (id: number, body: RecipientWrite) => apiFetch<Recipient>(`/api/notification-recipients/${id}`, { method: "PUT", body, toastError: false });
export const deleteRecipient = (id: number) => apiFetch<void>(`/api/notification-recipients/${id}`, { method: "DELETE" });
export const testNotification = (body: { email: string | null; mobile: string | null }) =>
  apiFetch<{ results: ChannelResult[] }>("/api/notifications/test", { method: "POST", body });
