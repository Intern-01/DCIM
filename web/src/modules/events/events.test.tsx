import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";

import { alarmCsvUrl, ruleText } from "./api";
import type { Alarm, AlarmRule } from "./api";
import { durationText } from "./pages/EventsPage";

test("helpers: rule text, durations, CSV URL with only the filters that are set", () => {
  expect(ruleText({ condition: "above", threshold: 27, thresholdText: null, unit: "°C" })).toBe("> 27 °C");
  expect(ruleText({ condition: "equals", threshold: 2, thresholdText: "On battery", unit: null })).toBe("= On battery");
  expect(ruleText({ condition: "not_equals", threshold: 2, thresholdText: "Auto", unit: null })).toBe("≠ Auto");
  expect(durationText("2026-12-22T01:00:00Z", "2026-12-22T01:00:42Z")).toBe("42 s");
  expect(durationText("2026-12-22T01:00:00Z", "2026-12-22T01:02:10Z")).toBe("2 min");
  expect(durationText("2026-12-22T01:00:00Z", "2026-12-22T03:05:00Z")).toBe("2 h 05 min");
  expect(durationText("2026-12-20T01:00:00Z", "2026-12-23T04:00:00Z")).toBe("3 d 3 h");

  const url = new URL(alarmCsvUrl({ locationId: 5, severity: "critical", kind: "", state: "", search: " ups ", from: "", to: "" }), "http://x");
  expect(url.pathname).toBe("/api/reports/alarms.csv");
  expect(Object.fromEntries(url.searchParams)).toEqual({ locationId: "5", severity: "critical", search: "ups", access_token: "test-token-admin" });
  const ranged = new URL(alarmCsvUrl({ locationId: null, severity: "", kind: "", state: "", search: "", from: "2026-12-22T08:00", to: "" }), "http://x");
  expect(ranged.searchParams.get("from")).toBe(new Date("2026-12-22T08:00").toISOString());
});

// ---------------------------------------------------------------- screens
const alarm = (id: number, extra: Partial<Alarm> = {}): Alarm => ({
  id, kind: "threshold", severity: "critical", state: "active", message: "UPS-1 Mode: On battery", value: 2, unit: null, ruleId: 3, pointId: 9, pointName: "Mode",
  deviceId: 1, itemId: 2, itemName: "UPS-1", itemClass: "ups", locationId: 6, locationPath: "HQ › UPS Room", raisedAt: "2026-12-22T01:10:00Z",
  acknowledgedAt: null, acknowledgedBy: null, clearedAt: null, comment: null, ...extra,
});

const RULE: AlarmRule = {
  id: 3, pointId: 9, pointName: "Mode", unit: null, role: "ups_mode", itemId: 2, itemName: "UPS-1", locationPath: "HQ › UPS Room", condition: "equals", threshold: 2,
  thresholdText: "On battery", delayS: 60, severity: "critical", message: "On battery", enabled: true, lastValue: 2, active: true,
};

let active: Alarm[] = [];
let calls: { method: string; url: string; body: unknown }[] = [];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
  calls = [];
  active = [alarm(11), alarm(12, { severity: "warning", message: "TH-A04 Temperature 28.1 °C above 27 °C", value: 28.1, unit: "°C", pointName: "Temperature", itemId: 30, itemName: "TH-A04", locationPath: "HQ › Data Hall 1", acknowledgedAt: "2026-12-22T01:20:00Z", acknowledgedBy: "system", comment: "Checked" })];
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const full = String(input).replace(/^https?:\/\/[^/]+/, "");
      const [url = ""] = full.split("?");
      const method = init?.method ?? "GET";
      calls.push({ method, url: full, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (url === "/api/alarms/active") return json(active);
      if (url === "/api/alarms/counts")
        return json({ active: active.length, critical: active.filter((a) => a.severity === "critical").length, warning: active.filter((a) => a.severity === "warning").length, unacknowledged: active.filter((a) => !a.acknowledgedAt).length });
      if (url === "/api/alarms/11/ack" && method === "POST") {
        const body = JSON.parse(String(init!.body)) as { comment: string | null };
        active = active.map((a) => (a.id === 11 ? { ...a, acknowledgedAt: "2026-12-22T01:30:00Z", acknowledgedBy: "system", comment: body.comment } : a));
        return json(active[0]);
      }
      if (url === "/api/alarms/history") return json({ rows: [alarm(10, { state: "cleared", clearedAt: "2026-12-22T00:42:00Z", raisedAt: "2026-12-22T00:40:00Z" })], total: 1, page: 1, pageSize: 50 });
      if (url === "/api/alarm-rules") return json([RULE, { ...RULE, id: 4, pointName: "Load", condition: "above", threshold: 80, thresholdText: null, unit: "%", severity: "warning", message: null, active: false, lastValue: 23 }]);
      if (url === "/api/notification-recipients") return json([]);
      if (url === "/api/notifications/test") return json({ results: [{ channel: "email", to: "ops@example.com", ok: false, response: "SMTP is not configured: no SMTP host in Settings › Notifications." }] });
      if (url === "/api/settings") return json([]);
      if (url === "/api/locations/tree") return json([{ id: 6, name: "UPS Room", level: "room", itemCount: 3, children: [] }]);
      if (url === "/api/health") return json({ status: "Healthy", checks: [] });
      return json({ title: "Not Found", status: 404 }, 404);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderAt = (path: string) => {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  return router;
};

test("Events › Active alarms lists critical first, the top bar counts them, and Ack records the comment", async () => {
  const router = renderAt("/events");
  const table = await screen.findByRole("table", { name: "Active alarms" });
  expect(router.state.location.pathname).toBe("/events/active");
  await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(3));
  const [, first, second] = within(table).getAllByRole("row");
  expect(within(first!).getByText("Critical")).toBeTruthy();
  expect(within(first!).getByRole("link", { name: "UPS-1" }).getAttribute("href")).toBe("/assets/2");
  expect(within(second!).getByText("Warning")).toBeTruthy();
  expect(within(second!).getByText("Checked")).toBeTruthy();
  expect(within(second!).getByText("system")).toBeTruthy();
  expect(await screen.findByText("1 critical")).toBeTruthy();
  expect(screen.getByText("1 not acknowledged")).toBeTruthy();
  const bell = screen.getByRole("link", { name: "Active alarms: 2" });
  expect(bell.className).toContain("topbar-alarms-crit");

  fireEvent.click(within(first!).getByRole("button", { name: "Ack" }));
  const dialog = await screen.findByRole("dialog", { name: "Acknowledge alarm" });
  fireEvent.change(within(dialog).getByLabelText("Comment"), { target: { value: "  Utility down  " } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Acknowledge" }));
  await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url === "/api/alarms/11/ack")).toBe(true));
  expect(calls.find((c) => c.url === "/api/alarms/11/ack")!.body).toEqual({ comment: "Utility down" });
  await waitFor(() => expect(within(table).queryByRole("button", { name: "Ack" })).toBeNull());
  expect(within(table).getByText("Utility down")).toBeTruthy();
});

test("Events › Alarm history shows the cleared alarm with its duration and a CSV link with the filters", async () => {
  renderAt("/events/history");
  expect(await screen.findByText("2 min")).toBeTruthy();
  expect(screen.getByText("Critical", { selector: ".label" }).className).toContain("label-off");
  fireEvent.change(screen.getByLabelText("Severity"), { target: { value: "critical" } });
  await waitFor(() => expect(calls.some((c) => c.url.startsWith("/api/alarms/history?") && c.url.includes("severity=critical"))).toBe(true));
  const csv = screen.getByRole("link", { name: "CSV" });
  expect(csv.getAttribute("href")).toContain("/api/reports/alarms.csv?severity=critical");
});

test("Settings › Alarm rules shows each rule as one line and filters to rules in alarm", async () => {
  renderAt("/settings/alarm-rules");
  const table = await screen.findByRole("table", { name: "Alarm rules" });
  expect(await within(table).findByText("= On battery")).toBeTruthy();
  expect(within(table).getByText("> 80 %")).toBeTruthy();
  expect(within(table).getByText("In alarm")).toBeTruthy();
  expect(screen.getByText("2 of 2")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("In alarm"));
  await waitFor(() => expect(within(table).queryByText("> 80 %")).toBeNull());
  expect(screen.getByText("1 of 2")).toBeTruthy();
});

test("Settings › Notifications test send shows the server's answer", async () => {
  renderAt("/settings/notifications");
  expect(await screen.findByText("No recipients")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Email to"), { target: { value: "ops@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: "Send test" }));
  const results = await screen.findByRole("table", { name: "Test results" });
  expect(within(results).getByText("Failed")).toBeTruthy();
  expect(within(results).getByText(/SMTP is not configured/)).toBeTruthy();
  expect(calls.find((c) => c.url === "/api/notifications/test")!.body).toEqual({ email: "ops@example.com", mobile: null });
});
