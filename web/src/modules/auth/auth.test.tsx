import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";
import { clearSession, getSession, setSession } from "@/shared/api/session";
import { testSession } from "@/test-setup";

import { userStatus } from "../settings/pages/UsersPage";

const TREE = [
  {
    id: 1, code: "HQ", name: "HQ Data Centre", level: "site", spaceType: "other", canContainAssets: false, status: "active", itemCount: 0, rackCount: 0,
    children: [{ id: 4, code: "DH1", name: "Data Hall 1", level: "room", spaceType: "white", canContainAssets: true, status: "active", itemCount: 271, rackCount: 20, children: [] }],
  },
];
const USERS = [
  { ...testSession("admin").user, lastLoginAt: "2026-12-22T08:00:00Z" },
  { ...testSession("viewer").user, id: 7, username: "ops.viewer", lockedUntil: "2026-12-22T09:00:00Z", scopes: [{ locationId: 4, path: "HQ › Data Hall 1" }] },
];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

let calls: { url: string; method: string; body: unknown; auth: string | undefined }[] = [];

beforeEach(() => {
  calls = [];
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ url, method, body, auth: (init?.headers as Record<string, string> | undefined)?.Authorization });
      if (url.includes("/api/auth/login-page")) return json({ banner: "Authorised users only. All activity is logged.", passwordMinLength: 10 });
      if (url.includes("/api/auth/login")) {
        return body.password === "Right-pass-1"
          ? json(testSession(body.username === "admin" ? "admin" : "viewer"))
          : json({ title: "Unauthorized", status: 401, detail: "Wrong user name or password." }, 401);
      }
      if (url.includes("/api/auth/change-password")) return json(testSession("editor"));
      if (url.includes("/api/locations/tree")) return json(TREE);
      if (url.endsWith("/api/users/7/unlock")) return json({ ...USERS[1], lockedUntil: null });
      if (url.endsWith("/api/users/7") && method === "DELETE") return new Response(null, { status: 204 });
      if (url.endsWith("/api/users") && method === "POST") return json({ ...USERS[1], id: 9, username: body.username });
      if (url.endsWith("/api/users")) return json(USERS);
      if (url.includes("/api/health")) return json({ status: "Healthy", durationMs: 1, checks: [] });
      return json({ title: "Not Found", status: 404 }, 404);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderAt = (path: string) => render(<App router={createMemoryRouter(routes, { initialEntries: [path] })} />);

test("signed out, any screen opens the login page with the banner; a wrong password is shown, the right one opens that screen", async () => {
  clearSession();
  renderAt("/assets");
  expect(await screen.findByRole("note")).toHaveProperty("textContent", "Authorised users only. All activity is logged.");
  fireEvent.change(screen.getByLabelText("User name"), { target: { value: "admin" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "nope" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Wrong user name or password.");
  expect(getSession()).toBeNull();

  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Right-pass-1" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Assets" }, { timeout: 5000 })).toBeTruthy();
  expect(getSession()?.user.username).toBe("admin");
  await waitFor(() => expect(calls.some((c) => c.url.includes("/api/locations/tree") && c.auth === "Bearer test-token-admin")).toBe(true));
});

test("a password to change opens the change page first, then the screen", async () => {
  setSession(testSession("editor", true));
  renderAt("/power");
  expect(await screen.findByRole("heading", { name: "New password for editor" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "ChangeMe!123" } });
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: "Better-pass-77" } });
  fireEvent.change(screen.getByLabelText("Repeat"), { target: { value: "Better-pass-78" } });
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
  expect((await screen.findByRole("alert")).textContent).toBe("The two new passwords differ.");
  fireEvent.change(screen.getByLabelText("Repeat"), { target: { value: "Better-pass-77" } });
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Power" }, { timeout: 5000 })).toBeTruthy();
  expect(calls.find((c) => c.url.includes("change-password"))?.body).toEqual({ currentPassword: "ChangeMe!123", newPassword: "Better-pass-77" });
});

test("a viewer or editor has no Settings tab and Settings › Users is refused", async () => {
  for (const role of ["viewer", "editor"] as const) {
    setSession(testSession(role));
    renderAt("/settings/users");
    expect(await screen.findByText("Access denied")).toBeTruthy();
    expect(screen.getByText(`Role ${role}, required admin`)).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).queryByRole("link", { name: "Settings" })).toBeNull();
    expect(calls.some((c) => c.url.endsWith("/api/users"))).toBe(false);
    cleanup();
  }
});

test("the user menu shows the role and logs out", async () => {
  setSession(testSession("viewer"));
  renderAt("/assets");
  fireEvent.click(await screen.findByRole("button", { name: /viewer/ }));
  expect(screen.getByText("Role: Viewer")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
  expect(getSession()).toBeNull();
});

test("Settings › Users lists accounts with role, status and scope; Add user posts the form", async () => {
  renderAt("/settings/users");
  const table = await screen.findByRole("table", { name: "Users" }, { timeout: 5000 });
  const row = (await within(table).findByRole("button", { name: "ops.viewer" })).closest("tr")!;
  expect(within(row).getByText("Locked")).toBeTruthy();
  expect(within(row).getByText("Data Hall 1")).toBeTruthy();
  // your own account cannot be ticked, so not deleted
  const mine = within(table).getByRole("button", { name: "admin" }).closest("tr")!;
  expect(within(mine).queryByRole("checkbox")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Add user" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("User name"), { target: { value: "New.Tech" } });
  fireEvent.change(within(dialog).getByLabelText("Role"), { target: { value: "editor" } });
  fireEvent.change(within(dialog).getByLabelText("First password"), { target: { value: "Start-pass-2026" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(calls.find((c) => c.method === "POST" && c.url.endsWith("/api/users"))).toBeTruthy());
  expect(calls.find((c) => c.method === "POST" && c.url.endsWith("/api/users"))?.body).toMatchObject({
    username: "new.tech", role: "editor", isActive: true, password: "Start-pass-2026", mustChangePassword: true,
  });
});

test("Settings › Users: one tick edits and unlocks, ticks delete, and the roles open from the top", async () => {
  renderAt("/settings/users");
  const table = within(await screen.findByRole("table", { name: "Users" }, { timeout: 5000 }));
  await table.findByRole("button", { name: "ops.viewer" });
  const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
  expect([button("Edit").disabled, button("Delete").disabled]).toEqual([true, true]);
  fireEvent.click(table.getByRole("checkbox", { name: "Tick all" }));
  expect(screen.getByText("1 ticked")).toBeTruthy();

  fireEvent.click(button("Edit"));
  const edit = within(await screen.findByRole("dialog", { name: "Edit user ops.viewer" }));
  fireEvent.click(edit.getByRole("button", { name: "Unlock" }));
  await waitFor(() => expect(edit.queryByRole("button", { name: "Unlock" })).toBeNull());
  expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/api/users/7/unlock"))).toBe(true);
  fireEvent.click(edit.getByRole("button", { name: "Cancel" }));

  fireEvent.click(button("Delete"));
  const ask = within(await screen.findByRole("dialog", { name: "Delete user" }));
  expect(ask.getByText("ops.viewer")).toBeTruthy();
  fireEvent.click(ask.getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls.filter((c) => c.method === "DELETE").map((c) => c.url.replace(/^.*\/api/, "/api"))).toEqual(["/api/users/7"]);

  fireEvent.click(button("Roles"));
  expect(await screen.findByRole("table", { name: "Roles" })).toBeTruthy();
  fireEvent.click(within(screen.getByRole("dialog", { name: "Roles" })).getAllByRole("button", { name: "Close" })[1]!);

  fireEvent.change(screen.getByLabelText("Role"), { target: { value: "admin" } });
  expect(table.queryByRole("button", { name: "ops.viewer" })).toBeNull();
});

test("user status order: locked, disabled, must change, active", () => {
  expect(userStatus({ isActive: false, lockedUntil: "x", mustChangePassword: true }).text).toBe("Locked");
  expect(userStatus({ isActive: false, lockedUntil: null, mustChangePassword: true }).text).toBe("Disabled");
  expect(userStatus({ isActive: true, lockedUntil: null, mustChangePassword: true }).text).toBe("Must change password");
  expect(userStatus({ isActive: true, lockedUntil: null, mustChangePassword: false }).text).toBe("Active");
});

test("a viewer sees the asset list without Add item, Bulk edit or Import; an editor sees them", async () => {
  setSession(testSession("viewer"));
  renderAt("/assets");
  fireEvent.click(await screen.findByRole("button", { name: "More" }, { timeout: 5000 }));
  expect(screen.getByRole("link", { name: "Export to Excel" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Add item" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Bulk edit" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Import" })).toBeNull();
  cleanup();

  setSession(testSession("editor"));
  renderAt("/assets");
  expect(await screen.findByRole("link", { name: "Add item" }, { timeout: 5000 })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  expect(screen.getByRole("button", { name: "Bulk edit" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Import" })).toBeTruthy();
});
