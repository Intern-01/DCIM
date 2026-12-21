import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { routes } from "@/app/routes";
import { ApiError } from "@/shared/api/apiFetch";

import { formLine } from "./api";
import { recordLink } from "./pages/AuditPage";
import { childLevels, treeRows } from "./pages/LocationsPage";
import { rowErrors } from "./pages/ModelEditPage";

const node = (id: number, name: string, level: string, children: unknown[] = [], canContainAssets = false) => ({
  id, code: name.slice(0, 3).toUpperCase(), name, level, spaceType: level === "room" ? "white" : "other", canContainAssets, status: "active", itemCount: 0, children,
});

let rooms: Array<ReturnType<typeof node>> = [];
let required: Record<string, string[]> = {};
let calls: Array<{ method: string; url: string; body: unknown }> = [];

const tree = () => [node(1, "HQ Data Centre", "site", [node(2, "Main Building", "building", [node(3, "Level 1", "floor", rooms)])])];
const detail = (n: { id: number; code: string; name: string; level: string; canContainAssets: boolean; spaceType: string }, parentId: number | null) => ({
  ...n, parentId, path: n.name, timezone: "Asia/Singapore", status: "active", country: null, street: null, city: null, state: null, postalCode: null,
  latitude: null, longitude: null, areaM2: null, lengthM: null, widthM: null, raisedFloorHeightM: null, powerCapacityKw: null, coolingCapacityKw: null,
  childCount: 0, itemCount: 0,
});

function json(body: unknown, status = 200): Response {
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  rooms = [node(4, "Data Hall 1", "room", [], true)];
  required = { server: ["serial_no"], cabinet: [] };
  calls = [];
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input).replace(/^https?:\/\/[^/]+/, "");
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      if (method !== "GET") calls.push({ method, url, body });

      if (url === "/api/locations/tree") return json(tree());
      if (url === "/api/locations" && method === "POST") {
        if (!body.code) return json({ title: "Validation failed", status: 400, detail: "Code is required.", errors: { code: ["Code is required."] } }, 400);
        const created = node(50, body.name, body.level, [], body.canContainAssets);
        rooms = [...rooms, created];
        return json(detail({ ...created, code: body.code }, body.parentId), 201);
      }
      const location = /^\/api\/locations\/(\d+)$/.exec(url);
      if (location) {
        const id = Number(location[1]);
        const flat = treeRows(tree() as never);
        const found = flat.find((l) => l.id === id);
        return found ? json(detail(found, found.ancestors[found.ancestors.length - 1] ?? null)) : json({ title: "Not found", status: 404 }, 404);
      }
      if (/^\/api\/locations\/\d+\/rows$/.test(url)) return json([{ id: 1, roomId: 4, name: "A", aisleType: "cold", cabinetCount: 10 }]);

      if (url === "/api/custom-fields") return json([{ id: 7, label: "Contract no.", fieldType: "text", options: [], itemClasses: ["server"], isRequired: false, isUnique: true, displayOrder: 1, usedBy: 12 }]);
      if (url === "/api/picklists") return json([{ id: 1, listType: "customer", value: "Group IT", sortOrder: 1 }, { id: 2, listType: "vendor", value: "Dell", sortOrder: 1 }]);
      if (url === "/api/required-fields") {
        return json({ fields: [{ name: "serial_no", label: "Serial number" }, { name: "asset_tag", label: "Asset tag" }], byClass: required });
      }
      const requiredPut = /^\/api\/required-fields\/(\w+)$/.exec(url);
      if (requiredPut?.[1] && method === "PUT") {
        required = { ...required, [requiredPut[1]]: body };
        return json(body);
      }
      if (url === "/api/health") return json({ status: "Healthy", checks: [] });
      if (url === "/api/devices") return json([]);
      return json({ title: "Not Found", status: 404 }, 404);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderAt = (path: string) => render(<App router={createMemoryRouter(routes, { initialEntries: [path] })} />);

test("location tree rows carry depth, path and ancestors; child levels follow the parent", () => {
  const rows = treeRows(tree() as never);
  expect(rows.map((r) => [r.name, r.depth])).toEqual([["HQ Data Centre", 0], ["Main Building", 1], ["Level 1", 2], ["Data Hall 1", 3]]);
  expect(rows[3]?.path).toBe("HQ Data Centre › Main Building › Level 1 › Data Hall 1");
  expect(rows[3]?.ancestors).toEqual([1, 2, 3]);

  expect(childLevels(null)).toEqual(["site"]);
  expect(childLevels({ level: "site", canContainAssets: false })).toEqual(["building", "floor", "room"]);
  expect(childLevels({ level: "floor", canContainAssets: false })).toEqual(["room"]);
  expect(childLevels({ level: "room", canContainAssets: true })).toEqual([]);
});

test("template errors from the API land on their cells", () => {
  const error = new ApiError(400, "Validation failed", { errors: { "[1].address": ["'Address' must not be empty."], name: ["'Load' appears more than once."] } });
  expect(rowErrors(error)).toEqual({ cells: { "1.address": "'Address' must not be empty." }, form: "'Load' appears more than once." });
  expect(rowErrors(new ApiError(400, "x", { errors: { "[0].scale": ["Must not be 0."] } })).form).toBe("Check the marked cells");
});

test("audit records link to the screen that shows them", () => {
  expect(recordLink({ entityType: "items", entityId: "42" })).toBe("/assets/42");
  expect(recordLink({ entityType: "cabinet_details", entityId: "13" })).toBe("/assets/13");
  expect(recordLink({ entityType: "locations", entityId: "4" })).toBe("/settings/locations?id=4");
  expect(recordLink({ entityType: "models", entityId: "9" })).toBe("/settings/models/9");
  expect(recordLink({ entityType: "settings", entityId: "smtp_host" })).toBeNull();
  expect(recordLink({ entityType: "items", entityId: null })).toBeNull();
});

test("locations: a room added under a floor is saved and appears in the tree", async () => {
  renderAt("/settings/locations?id=3");
  const table = await screen.findByRole("table");
  expect(await within(table).findByText("Data Hall 1")).toBeTruthy();
  expect(await screen.findByRole("heading", { level: 2, name: "Level 1" })).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Room" }));
  expect(await screen.findByRole("heading", { level: 2, name: "New room" })).toBeTruthy();
  expect((screen.getByLabelText("Parent") as HTMLSelectElement).value).toBe("3");
  expect((screen.getByLabelText("Can contain assets") as HTMLInputElement).checked).toBe(true);

  // the server's field error is shown under the field
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Battery Room" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect((await screen.findAllByText("Code is required.")).length).toBeGreaterThan(0);

  fireEvent.change(screen.getByLabelText("Code"), { target: { value: "BAT" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await within(table).findByText("Battery Room")).toBeTruthy();
  const post = calls.filter((c) => c.method === "POST" && c.url === "/api/locations").at(-1);
  expect(post?.body).toMatchObject({ code: "BAT", name: "Battery Room", level: "room", parentId: 3, spaceType: "white", canContainAssets: true, timezone: "Asia/Singapore" });
  // the new room is selected and shows its rows box
  expect(await screen.findByRole("heading", { level: 2, name: "Rows" })).toBeTruthy();
});

test("custom fields page lists fields and saves only the item classes whose required fields changed", async () => {
  renderAt("/settings/custom-fields");
  expect(await screen.findByRole("button", { name: "Contract no." })).toBeTruthy();
  expect(await screen.findByText("Group IT")).toBeTruthy();

  const serialServer = (await screen.findByLabelText("Serial number required for Server")) as HTMLInputElement;
  expect(serialServer.checked).toBe(true);
  const save = screen.getAllByRole("button", { name: "Save" }).at(-1) as HTMLButtonElement;
  expect(save.disabled).toBe(true);

  fireEvent.click(screen.getByLabelText("Asset tag required for Cabinet"));
  fireEvent.click(serialServer);
  fireEvent.click(serialServer); // back to the saved state: server is no longer a change
  expect(save.disabled).toBe(false);
  fireEvent.click(save);

  await waitFor(() => expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1));
  expect(calls.find((c) => c.method === "PUT")).toMatchObject({ url: "/api/required-fields/cabinet", body: ["asset_tag"] });
  await waitFor(() => expect(save.disabled).toBe(true));
});

test("form line leaves out errors already shown under a field", () => {
  const error = (errors: Record<string, string[]>) => new ApiError(400, "One or more validation errors occurred.", { title: "Invalid", status: 400, errors });
  expect(formLine(error({ smtp_host: ["Needed while email is on."] }), ["smtp_host", "smtp_from"])).toBeNull();
  expect(formLine(error({ Name: ["Taken."], parentId: ["A room cannot hold a room."] }), ["name"])).toBe("A room cannot hold a room.");
  expect(formLine(new ApiError(409, "Location has 3 items.", null), ["name"])).toBe("Location has 3 items.");
});
