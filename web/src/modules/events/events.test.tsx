import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";

import { alarmCsvUrl, ruleText } from "./api";
import type { Alarm, AlarmRule } from "./api";
import { changesOf, commonDraft, sameReading } from "@/modules/settings/components/RuleDialogs";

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
  id: 3, pointId: 9, pointName: "Mode", unit: null, role: "ups_mode", itemId: 2, itemName: "UPS-1", itemClass: "ups", locationPath: "HQ › UPS Room", condition: "equals", threshold: 2,
  thresholdText: "On battery", delayS: 60, severity: "critical", message: "On battery", enabled: true, lastValue: 2, active: true,
};

let active: Alarm[] = [];
/** Acknowledged by somebody else since the list was read. */
const taken = new Set<number>();
let broken = false;
let rules: AlarmRule[] = [];
let calls: { method: string; url: string; body: unknown }[] = [];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

interface TestRecipient {
  id: number;
  name: string;
  [more: string]: unknown;
}
let recipients: TestRecipient[] = [];
const setting = (key: string, value: string, kind = "text") => ({ key, value, kind, isSet: value !== "", min: null, max: null, default: null });
let settings: Array<ReturnType<typeof setting>> = [];

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
  calls = [];
  recipients = [];
  settings = [setting("email_enabled", "true", "bool"), setting("smtp_host", "mail.old"), setting("sms_enabled", "false", "bool")];
  taken.clear();
  broken = false;
  const cpu = (id: number, itemName: string, extra: Partial<AlarmRule> = {}): AlarmRule => ({
    ...RULE, id, itemId: id, itemName, itemClass: "server", pointName: "CPU temperature", role: "server_cpu_temp", unit: "°C", condition: "above", threshold: 85, thresholdText: null, severity: "warning", message: null, active: false, lastValue: 51, ...extra,
  });
  rules = [
    RULE,
    { ...RULE, id: 4, pointName: "Load", role: "ups_load_pct", condition: "above", threshold: 80, thresholdText: null, unit: "%", severity: "warning", message: null, active: false, lastValue: 23 },
    ...Array.from({ length: 60 }, (_, i) => cpu(100 + i, `SRV-${100 + i}`, i === 0 ? { delayS: 30 } : {})),
  ];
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
      if (broken && method === "POST") return json({ title: "Error", detail: "Server is down", status: 500 }, 500);
      if (url === "/api/alarms/13/ack" && taken.has(13)) return json({ title: "Conflict", detail: "Alarm 13 was acknowledged by editor.", status: 409 }, 409);
      if (url === "/api/alarms/12/comment" && method === "PUT") return json(active[1]);
      if (url === "/api/alarms/11/ack" && method === "POST") {
        const body = JSON.parse(String(init!.body)) as { comment: string | null };
        active = active.map((a) => (a.id === 11 ? { ...a, acknowledgedAt: "2026-12-22T01:30:00Z", acknowledgedBy: "system", comment: body.comment } : a));
        return json(active[0]);
      }
      if (url === "/api/alarms/history") return json({ rows: [alarm(10, { state: "cleared", clearedAt: "2026-12-22T00:42:00Z", raisedAt: "2026-12-22T00:40:00Z" })], total: 1, page: 1, pageSize: 50 });
      if (url === "/api/alarm-rules" && method === "GET") return json(rules);
      if (url === "/api/alarm-rules/bulk") {
        const body = JSON.parse(String(init!.body)) as { ids: number[]; threshold?: number };
        if (body.threshold === 999) return json({ title: "Invalid", status: 400, errors: { threshold: ["Too high."] } }, 400);
        rules = rules.map((rule) => (body.ids.includes(rule.id) ? { ...rule, threshold: body.threshold ?? rule.threshold } : rule));
        return json({ changed: body.ids.length });
      }
      if (url === "/api/alarm-rules/bulk-delete") {
        const { ids } = JSON.parse(String(init!.body)) as { ids: number[] };
        rules = rules.filter((rule) => !ids.includes(rule.id));
        return json({ changed: ids.length });
      }
      if (url === "/api/notification-recipients") return json(recipients);
      if (/^\/api\/notification-recipients\/\d+$/.test(url) && method === "DELETE") {
        const id = Number(url.split("/").at(-1));
        if (id === 3) return json({ title: "Conflict", detail: "In use", status: 409 }, 409);
        recipients = recipients.filter((r) => r.id !== id);
        return new Response(null, { status: 204 });
      }
      if (url === "/api/notifications/test") return json({ results: [{ channel: "email", to: "ops@example.com", ok: false, response: "SMTP is not configured: no SMTP host in Settings › Notifications." }] });
      if (url === "/api/settings") {
        if (method === "PUT") {
          const changes = JSON.parse(String(init!.body)) as Record<string, string>;
          if (changes.smtp_host === "bad") return json({ title: "Invalid", status: 400, errors: { smtp_host: ["Host not valid."] } }, 400);
          settings = settings.map((s) => ({ ...s, value: changes[s.key] ?? s.value }));
        }
        return json(settings);
      }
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

test("Events › Active alarms: tick, acknowledge with one comment; the filter decides what is counted", async () => {
  active.push(alarm(13, { message: "Fan fault", itemId: 4, itemName: "CRAC-1" }));
  taken.add(13);
  const router = renderAt("/events");
  const table = within(await screen.findByRole("table", { name: "Active alarms" }));
  expect(router.state.location.pathname).toBe("/events/active");
  expect((await table.findByRole("link", { name: "UPS-1" })).getAttribute("href")).toBe("/assets/2");
  expect(table.getAllByRole("row")).toHaveLength(4);
  // an acknowledged one has nothing to tick
  expect(table.getAllByRole("checkbox")).toHaveLength(3);
  expect(screen.getByRole("link", { name: "Active alarms: 3" }).className).toContain("topbar-alarms-crit");
  const main = () => screen.getByRole("button", { name: /^Acknowledge/ }) as HTMLButtonElement;
  expect(main().disabled).toBe(true);

  // a click on the line ticks it too
  fireEvent.click(table.getByText("CRAC-1").closest("tr")!);
  expect(main().textContent).toBe("Acknowledge 1 alarm");
  fireEvent.change(screen.getByPlaceholderText("Alarm or asset"), { target: { value: "ups" } });
  expect(main().disabled).toBe(true);
  fireEvent.change(screen.getByPlaceholderText("Alarm or asset"), { target: { value: "" } });
  fireEvent.click(table.getByRole("checkbox", { name: "Tick all" }));
  expect(main().textContent).toBe("Acknowledge 2 alarms");

  fireEvent.click(main());
  const dialog = within(await screen.findByRole("dialog", { name: "Acknowledge 2 alarms" }));
  fireEvent.change(dialog.getByLabelText("Comment"), { target: { value: "  Utility down  " } });
  fireEvent.click(dialog.getByRole("button", { name: "Acknowledge" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  // the second was acknowledged by somebody else meanwhile (409): that is not a failure
  expect(calls.filter((c) => c.method === "POST").map((c) => [c.url, c.body])).toEqual([
    ["/api/alarms/11/ack", { comment: "Utility down" }],
    ["/api/alarms/13/ack", { comment: "Utility down" }],
  ]);
  await waitFor(() => expect(table.queryByRole("checkbox", { name: "Tick UPS-1 Mode: On battery" })).toBeNull());
  expect(main().disabled).toBe(true);
  expect(screen.queryByText(/was acknowledged by editor/)).toBeNull();
});

test("Events: the pop-up stays open when an alarm could not be acknowledged", async () => {
  broken = true;
  renderAt("/events/active");
  const table = within(await screen.findByRole("table", { name: "Active alarms" }));
  fireEvent.click(await table.findByRole("checkbox", { name: "Tick UPS-1 Mode: On battery" }));
  fireEvent.click(screen.getByRole("button", { name: "Acknowledge 1 alarm" }));
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: "Acknowledge" }));
  expect(await screen.findByText("Server is down")).toBeTruthy();
  expect(screen.getByRole("dialog")).toBeTruthy();
});

test("Events: the text of an alarm opens it, with its comment", async () => {
  renderAt("/events/active");
  fireEvent.click(await screen.findByRole("button", { name: /TH-A04 Temperature/ }));
  const dialog = within(await screen.findByRole("dialog", { name: "Alarm" }));
  expect(dialog.getByText("HQ › Data Hall 1")).toBeTruthy();
  expect(dialog.getByText("28.1 °C")).toBeTruthy();
  const comment = dialog.getByLabelText("Comment") as HTMLTextAreaElement;
  expect(comment.value).toBe("Checked");
  expect((dialog.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(comment, { target: { value: "Filter changed" } });
  fireEvent.click(dialog.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(calls.find((c) => c.method === "PUT")).toEqual({ method: "PUT", url: "/api/alarms/12/comment", body: { comment: "Filter changed" } }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("Events › Alarm history: one request after typing, the export has the filters, Clear empties them", async () => {
  const router = renderAt("/reports/alarms");
  expect(await screen.findByText("2 min")).toBeTruthy();
  expect(router.state.location.pathname).toBe("/events/history");
  expect(screen.getByText("Critical", { selector: ".label" }).className).toContain("label-off");
  const asked = (part: string) => calls.filter((c) => c.url.startsWith("/api/alarms/history?") && c.url.includes(part));
  fireEvent.change(screen.getByLabelText("Severity"), { target: { value: "critical" } });
  await waitFor(() => expect(asked("severity=critical")).toHaveLength(1));
  for (const value of ["t", "te", "tem"]) fireEvent.change(screen.getByPlaceholderText("Alarm or asset"), { target: { value } });
  await waitFor(() => expect(asked("search=")).toHaveLength(1));
  expect(asked("search=tem")).toHaveLength(1);
  expect(screen.getByRole("link", { name: "Export CSV" }).getAttribute("href")).toContain("/api/reports/alarms.csv?severity=critical&search=tem");
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(screen.getByRole("link", { name: "Export CSV" }).getAttribute("href")).not.toContain("severity");
  expect((screen.getByRole("button", { name: "Clear" }) as HTMLButtonElement).disabled).toBe(true);
});

test("rules: what they have in common, and what was typed", () => {
  const [ups, load, first, second] = rules;
  expect(commonDraft([first!, second!])).toEqual({ draft: { condition: "above", threshold: "85", delayS: "", severity: "warning", message: "", enabled: "yes" }, mixed: new Set(["delayS"]) });
  expect(sameReading([first!, second!])).toBe(true);
  expect(sameReading([ups!, load!])).toBe(false);
  const { draft } = commonDraft([ups!]);
  expect(changesOf(draft, draft)).toEqual({ changes: {}, errors: {} });
  expect(changesOf(draft, { ...draft, message: " ", enabled: "no", delayS: "0" })).toEqual({ changes: { message: "", enabled: false, delayS: 0 }, errors: {} });
  expect(Object.keys(changesOf(draft, { ...draft, threshold: "" }).errors)).toEqual(["threshold"]);
});

const patches = () => calls.filter((c) => c.method === "PATCH").map((c) => c.body as Record<string, unknown>);

test("Settings › Alarm rules: a page at a time; filter, tick all, one change for all of them", async () => {
  renderAt("/settings/alarm-rules");
  const table = within(await screen.findByRole("table", { name: "Alarm rules" }));
  expect(await table.findByText("= On battery")).toBeTruthy();
  expect(table.getAllByRole("row")).toHaveLength(51);
  expect(screen.getByText("1–50 of 62")).toBeTruthy();
  const edit = () => screen.getByRole("button", { name: "Edit" }) as HTMLButtonElement;
  expect(edit().disabled).toBe(true);

  // the readings are those of the class
  fireEvent.change(screen.getByLabelText("Class"), { target: { value: "server" } });
  expect(within(screen.getByLabelText("Reading")).getAllByRole("option").map((o) => o.textContent)).toEqual(["All", "CPU temperature"]);
  fireEvent.click(table.getByRole("checkbox", { name: "Tick all" }));
  expect(screen.getByText("60 rules ticked")).toBeTruthy();
  // ticks count only while the filter shows them
  fireEvent.change(screen.getByLabelText("Class"), { target: { value: "ups" } });
  expect(screen.getByText("0 rules ticked")).toBeTruthy();
  // a reading that the next class does not have is let go for good
  fireEvent.change(screen.getByLabelText("Reading"), { target: { value: "Load" } });
  expect(screen.getByText("1–1 of 1")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Class"), { target: { value: "server" } });
  expect((screen.getByLabelText("Reading") as HTMLSelectElement).value).toBe("");

  fireEvent.click(edit());
  const dialog = within(await screen.findByRole("dialog", { name: "Edit 60 rules" }));
  const save = dialog.getByRole("button", { name: "Save 60 rules" }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  expect((dialog.getByLabelText("Delay") as HTMLInputElement).placeholder).toBe("No change");
  fireEvent.change(dialog.getByLabelText("Threshold"), { target: { value: "999" } });
  fireEvent.click(save);
  expect(await dialog.findByText("Too high.")).toBeTruthy();
  fireEvent.change(dialog.getByLabelText("Threshold"), { target: { value: "80" } });
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(patches().at(-1)).toEqual({ ids: Array.from({ length: 60 }, (_, i) => 100 + i), threshold: 80 });
  expect((await table.findAllByText("> 80 °C")).length).toBe(50);
  expect(screen.getByText("0 rules ticked")).toBeTruthy();
});

test("Settings › Alarm rules: different readings share no threshold; one rule is opened by its text", async () => {
  renderAt("/settings/alarm-rules");
  const table = within(await screen.findByRole("table", { name: "Alarm rules" }));
  await table.findByText("= On battery");
  fireEvent.change(screen.getByLabelText("Class"), { target: { value: "ups" } });
  fireEvent.click(table.getByRole("checkbox", { name: "Tick all" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  let dialog = within(await screen.findByRole("dialog", { name: "Edit 2 rules" }));
  expect((dialog.getByLabelText("Threshold") as HTMLInputElement).disabled).toBe(true);
  expect((dialog.getByLabelText("Condition") as HTMLSelectElement).disabled).toBe(true);
  fireEvent.change(dialog.getByLabelText("Enabled"), { target: { value: "no" } });
  fireEvent.click(dialog.getByRole("button", { name: "Save 2 rules" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(patches()).toEqual([{ ids: [3, 4], enabled: false }]);

  fireEvent.click(table.getByRole("button", { name: "> 80 %" }));
  dialog = within(await screen.findByRole("dialog", { name: "Edit rule" }));
  expect(dialog.getByText("23.0 %")).toBeTruthy();
  fireEvent.change(dialog.getByLabelText("Threshold"), { target: { value: "" } });
  fireEvent.click(dialog.getByRole("button", { name: "Save" }));
  expect(await dialog.findByText("Threshold must be a number.")).toBeTruthy();
  fireEvent.change(dialog.getByLabelText("Threshold"), { target: { value: "7" } });
  expect(dialog.queryByText("Threshold must be a number.")).toBeNull();
  expect(patches()).toHaveLength(1);
});

test("Settings › Alarm rules: the low and the high rule of one reading are told apart by the Rule filter", async () => {
  const humid = (id: number, condition: string, threshold: number): AlarmRule => ({
    ...RULE, id, itemId: 70 + (id % 2), itemName: `TH-${id % 2}`, itemClass: "sensor", pointName: "Humidity", role: "humidity", unit: "%", condition, threshold, thresholdText: null, severity: "warning", message: null, active: false,
  });
  rules = [...rules, humid(300, "below", 20), humid(301, "below", 20), humid(302, "above", 60), humid(303, "above", 60)];
  renderAt("/settings/alarm-rules");
  const table = within(await screen.findByRole("table", { name: "Alarm rules" }));
  await table.findByText("= On battery");
  fireEvent.change(screen.getByLabelText("Reading"), { target: { value: "Humidity" } });
  expect(within(screen.getByLabelText("Rule")).getAllByRole("option").map((o) => o.textContent).toSorted()).toEqual(["< 20 %", "> 60 %", "All"]);
  fireEvent.change(screen.getByLabelText("Rule"), { target: { value: "> 60 %" } });
  expect(screen.getByText("1–2 of 2")).toBeTruthy();
  fireEvent.click(table.getByRole("checkbox", { name: "Tick all" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Edit 2 rules" }));
  expect((dialog.getByLabelText("Threshold") as HTMLInputElement).value).toBe("60");
  fireEvent.change(dialog.getByLabelText("Threshold"), { target: { value: "65" } });
  fireEvent.click(dialog.getByRole("button", { name: "Save 2 rules" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(patches()).toEqual([{ ids: [302, 303], threshold: 65 }]);
  // the changed rules stay in sight
  expect((screen.getByLabelText("Rule") as HTMLSelectElement).value).toBe("");
  expect(await table.findAllByText("> 65 %")).toHaveLength(2);
  // another reading does not have the rule that is chosen
  fireEvent.change(screen.getByLabelText("Rule"), { target: { value: "< 20 %" } });
  fireEvent.change(screen.getByLabelText("Reading"), { target: { value: "Load" } });
  expect((screen.getByLabelText("Rule") as HTMLSelectElement).value).toBe("");
  expect(screen.getByText("1–1 of 1")).toBeTruthy();
});

test("Settings › Alarm rules: state filter, and delete asks first", async () => {
  renderAt("/settings/alarm-rules");
  const table = within(await screen.findByRole("table", { name: "Alarm rules" }));
  await table.findByText("= On battery");
  fireEvent.change(screen.getByLabelText("State"), { target: { value: "alarm" } });
  expect(screen.getByText("1–1 of 1")).toBeTruthy();
  fireEvent.click(table.getByText("Mode").closest("tr")!);
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Delete 1 rule" }));
  expect(calls.some((c) => c.url.includes("bulk-delete"))).toBe(false);
  fireEvent.click(dialog.getByRole("button", { name: "Delete 1 rule" }));
  await waitFor(() => expect(calls.find((c) => c.url.includes("bulk-delete"))?.body).toEqual({ ids: [3] }));
  expect(await screen.findByText("No alarm rules")).toBeTruthy();
});

test("Settings › Notifications: the setup pop-up tests what is typed: it saves first, and shows the server's answer", async () => {
  renderAt("/settings/notifications");
  expect(await screen.findByText("No recipients")).toBeTruthy();
  expect(await screen.findByText("Enabled")).toBeTruthy();
  expect(screen.getByText("Disabled")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Email and SMS setup" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Email and SMS setup" }));
  const save = dialog.getByRole<HTMLButtonElement>("button", { name: "Save" });
  expect(save.disabled).toBe(true);
  const tests = () => calls.filter((c) => c.url === "/api/notifications/test");

  // what the server refuses is not tested
  fireEvent.change(dialog.getByLabelText("Test email to"), { target: { value: "ops@example.com" } });
  fireEvent.change(dialog.getByLabelText("SMTP host"), { target: { value: "bad" } });
  fireEvent.click(dialog.getAllByRole("button", { name: "Save and send" })[0]!);
  expect(await dialog.findByText("Host not valid.")).toBeTruthy();
  expect(tests()).toHaveLength(0);

  fireEvent.change(dialog.getByLabelText("SMTP host"), { target: { value: "mail.new" } });
  fireEvent.click(dialog.getAllByRole("button", { name: "Save and send" })[0]!);
  expect(await dialog.findByText("Failed")).toBeTruthy();
  expect(dialog.getByText(/SMTP is not configured/)).toBeTruthy();
  expect(tests().map((c) => c.body)).toEqual([{ email: "ops@example.com", mobile: null }]);
  expect(calls.filter((c) => c.method === "PUT").at(-1)?.body).toEqual({ smtp_host: "mail.new" });

  // Save closes, Cancel forgets
  fireEvent.click(dialog.getByLabelText("SMTP host"));
  fireEvent.change(dialog.getByLabelText("SMTP host"), { target: { value: "mail.typed" } });
  fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Email and SMS setup" }));
  const again = within(await screen.findByRole("dialog", { name: "Email and SMS setup" }));
  expect((again.getByLabelText("SMTP host") as HTMLInputElement).value).toBe("mail.new");
  fireEvent.click(again.getAllByLabelText("Enabled")[1]!);
  fireEvent.click(again.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getAllByText("Enabled")).toHaveLength(2);
});

test("Settings › Notifications: ticked recipients are deleted; one the server keeps stays in the list", async () => {
  recipients = ["Duty desk", "Facility", "Night shift"].map((name, i) => ({ id: i + 1, name, email: `r${i + 1}@example.com`, mobile: null, locationId: null, locationPath: null, minSeverity: "warning", emailEnabled: true, smsEnabled: false }));
  renderAt("/settings/notifications");
  const table = within(await screen.findByRole("table", { name: "Notification recipients" }));
  await table.findByRole("button", { name: "Facility" });
  fireEvent.click(table.getByRole("checkbox", { name: "Tick Duty desk" }));
  fireEvent.click(table.getByText("r3@example.com")); // a click on the line ticks it too
  expect(screen.getByText("2 ticked")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Edit" }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  const ask = within(await screen.findByRole("dialog", { name: "Delete 2 recipients" }));
  expect(ask.getByText("Duty desk, Night shift")).toBeTruthy();
  fireEvent.click(ask.getByRole("button", { name: "Delete 2 recipients" }));
  await waitFor(() => expect(table.queryByRole("button", { name: "Duty desk" })).toBeNull());
  expect(await screen.findByText("Recipient deleted")).toBeTruthy();
  expect(table.getByRole("button", { name: "Night shift" })).toBeTruthy();
});
