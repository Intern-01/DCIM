import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { App } from "@/app/App";
import { countsBelow } from "@/app/layout/locations";
import { routes } from "@/app/routes";
import { ApiError } from "@/shared/api/apiFetch";
import { levelName } from "@/shared/locationLevels";

import { formLine } from "./api";
import { recordLink } from "./pages/AuditPage";
import { childLevels, treeRows, timeZoneGroups, addChoices } from "./pages/LocationsPage";
import { rowErrors } from "./pages/ModelEditPage";

const node = (id: number, name: string, level: string, children: unknown[] = [], canContainAssets = false) => ({
  id, code: name.slice(0, 3).toUpperCase(), name, level, spaceType: level === "room" ? "white" : "other", canContainAssets, status: "active", itemCount: level === "room" ? 12 : 0, rackCount: level === "room" ? 2 : 0, children,
});

let rooms: Array<ReturnType<typeof node>> = [];
let required: Record<string, string[]> = {};
let audits: string[] = [];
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
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
  rooms = [node(4, "Data Hall 1", "room", [], true)];
  required = { server: ["serial_no"], cabinet: [] };
  calls = [];
  audits = [];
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
        if (body.level === "room" && body.lengthM === null) return json({ title: "Validation failed", status: 400, detail: "Length is required.", errors: { lengthM: ["Length is required."] } }, 400);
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
      if (/^\/api\/locations\/\d+\/rows$/.test(url)) return method === "POST" ? json({ id: 2, roomId: 4, cabinetCount: 0, ...body }, 201) : json([{ id: 1, roomId: 4, name: "A", aisleType: "cold", cabinetCount: 10 }]);
      if (url === "/api/rows/1" && method === "PUT") return json({ id: 1, roomId: 4, cabinetCount: 10, ...body });
      const listValue = /^\/api\/picklists\/(\d+)$/.exec(url);
      if (listValue && method === "PUT") return json({ id: Number(listValue[1]), ...body });

      if (url === "/api/custom-fields") return json([{ id: 7, label: "Contract no.", fieldType: "text", options: [], itemClasses: ["server"], isRequired: false, isUnique: true, displayOrder: 1, usedBy: 12 }]);
      if (url === "/api/picklists") return json([{ id: 1, listType: "customer", value: "Group IT", sortOrder: 1 }, { id: 3, listType: "customer", value: "Finance", sortOrder: 2 }, { id: 2, listType: "vendor", value: "Dell", sortOrder: 1 }]);
      if (url === "/api/required-fields") {
        return json({ fields: [{ name: "serial_no", label: "Serial number" }, { name: "asset_tag", label: "Asset tag" }], byClass: required });
      }
      const requiredPut = /^\/api\/required-fields\/(\w+)$/.exec(url);
      if (requiredPut?.[1] && method === "PUT") {
        required = { ...required, [requiredPut[1]]: body };
        return json(body);
      }
      if (url.startsWith("/api/audit/facets")) return json({ entityTypes: ["items", "models"], users: ["admin"] });
      if (url.startsWith("/api/audit?")) {
        audits.push(url);
        return json({ items: [{ id: 1, ts: "2026-12-28T01:00:00Z", username: "admin", action: "update", entityType: "items", entityId: "42", field: "name", oldValue: "A", newValue: "B", ip: null }], total: 120, page: 1, pageSize: 50 });
      }
      if (/^\/api\/models\?/.test(url) && method === "GET") return json({ items: [], total: 0, page: 1, pageSize: 50 });
      if (url === "/api/makes") return json([{ id: 1, name: "Dell", modelCount: 3 }]);
      if (url === "/api/models/catalogue/makes") return json(["Cisco", "Dell"]);
      if (url === "/api/models/catalogue/import") return json({ id: 9, makeName: "Dell", name: "PowerEdge R760" }, 201);
      if (url.startsWith("/api/models/catalogue?")) {
        const model = (name: string, more: object) => ({
          key: `dell/${name.toLowerCase()}`, make: "Dell", name, partNumber: null, itemClass: "network", mounting: "rackable", u: 2, fullDepth: true, weightKg: 28.3, widthMm: null, depthMm: null,
          heightMm: null, nameplateW: null, psuCount: null, description: null, libraryId: null, ...more,
        });
        if (url.includes("search=nothing")) return json({ items: [], total: 0 });
        return json({ items: [model("PowerEdge R750", { libraryId: 9 }), model("PowerEdge R760", {})], total: 155 });
      }
      if (url === "/api/models/9") {
        return json({
          id: 9, makeId: 1, makeName: "Dell", name: "PowerEdge R750", partNumber: "210-AYCG", endOfLife: "2020-01-31", itemClass: "server", mounting: "rackable", ruHeight: 2, fullDepth: true,
          heightMm: 87, widthMm: 482, depthMm: 772, weightKg: 28, nameplateW: 1400, typicalW: 500, psuCount: 2, totalU: null, hasFrontImage: true, hasRearImage: false, itemCount: 40,
        });
      }
      if (/^\/api\/models(\?|$)/.test(url) && method === "POST") return json({ ...body, id: 60, makeName: "Dell", hasFrontImage: false, hasRearImage: false, itemCount: 0 }, 201);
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
  expect(screen.getByLabelText("Parent").textContent).toBe("Level 1");
  expect((screen.getByLabelText("Can contain assets") as HTMLInputElement).checked).toBe(true);

  // the server's field error is shown under the field
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Battery Room" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect((await screen.findAllByText("Code is required.")).length).toBeGreaterThan(0);

  fireEvent.change(screen.getByLabelText("Code"), { target: { value: "BAT" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  // a room needs its size
  expect((await screen.findAllByText("Length is required.")).length).toBeGreaterThan(0);
  fireEvent.change(screen.getByLabelText("Length (m)"), { target: { value: "8" } });
  fireEvent.change(screen.getByLabelText("Width (m)"), { target: { value: "6" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await within(table).findByText("Battery Room")).toBeTruthy();
  const post = calls.filter((c) => c.method === "POST" && c.url === "/api/locations").at(-1);
  expect(post?.body).toMatchObject({ code: "BAT", name: "Battery Room", level: "room", parentId: 3, spaceType: "white", canContainAssets: true, timezone: "Asia/Singapore", lengthM: 8, widthM: 6 });
  // the new room is selected and shows its rows box
  expect(await screen.findByRole("heading", { level: 2, name: "Rows" })).toBeTruthy();
});

test("custom fields shows one table at a time, and saves only the item classes whose required fields changed", async () => {
  renderAt("/settings/custom-fields");
  expect(await screen.findByRole("button", { name: "Contract no." })).toBeTruthy();
  expect(screen.queryByText("Group IT")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Required fields" }));

  const serialServer = (await screen.findByLabelText("Serial number required for Server")) as HTMLInputElement;
  expect(serialServer.checked).toBe(true);
  const saveButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save" });
  expect(saveButton().disabled).toBe(true);

  fireEvent.click(screen.getByLabelText("Asset tag required for Rack"));
  fireEvent.click(serialServer);
  fireEvent.click(serialServer); // back to the saved state: server is no longer a change
  expect(saveButton().disabled).toBe(false);
  // a look at another table does not lose the ticks
  fireEvent.click(screen.getByRole("button", { name: "Pick-lists" }));
  expect(await screen.findByRole("button", { name: "Group IT" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Required fields" }));
  expect(((await screen.findByLabelText("Asset tag required for Rack")) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(saveButton());

  await waitFor(() => expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1));
  expect(calls.find((c) => c.method === "PUT")).toMatchObject({ url: "/api/required-fields/cabinet", body: ["asset_tag"] });
  await waitFor(() => expect(saveButton().disabled).toBe(true));
});

test("pick-lists: the ticked value moves up and down, a value is renamed and added in a pop-up", async () => {
  renderAt("/settings/custom-fields?view=lists");
  const table = within(await screen.findByRole("table", { name: "Pick-list values" }));
  await table.findByRole("button", { name: "Finance" });
  const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
  expect([button("Up").disabled, button("Down").disabled]).toEqual([true, true]);
  fireEvent.click(table.getByRole("checkbox", { name: "Tick Finance" }));
  expect([button("Up").disabled, button("Down").disabled]).toEqual([false, true]); // it is the last
  fireEvent.click(button("Up"));
  await waitFor(() => expect(calls.filter((c) => c.method === "PUT").map((c) => [c.url, c.body])).toEqual([
    ["/api/picklists/3", { listType: "customer", value: "Finance", sortOrder: 1 }],
    ["/api/picklists/1", { listType: "customer", value: "Group IT", sortOrder: 2 }],
  ]));

  fireEvent.click(table.getByRole("button", { name: "Group IT" }));
  const edit = within(await screen.findByRole("dialog", { name: "Edit value" }));
  fireEvent.change(edit.getByLabelText("Value"), { target: { value: " Group IT Asia " } });
  fireEvent.click(edit.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(calls.at(-1)).toMatchObject({ method: "PUT", url: "/api/picklists/1", body: { listType: "customer", value: "Group IT Asia" } }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  fireEvent.click(button("Add value"));
  const add = within(await screen.findByRole("dialog", { name: "Add value" }));
  expect(document.activeElement).toBe(add.getByLabelText("Value")); // ready to type
  fireEvent.click(add.getByRole("button", { name: "Save" }));
  expect(add.getByText("Enter a value.")).toBeTruthy();
});

test("audit log: a filter starts again at page 1 and Clear empties all filters", async () => {
  renderAt("/settings/audit");
  const table = within(await screen.findByRole("table", { name: "Audit log" }));
  expect((await table.findByRole("link", { name: "42" })).getAttribute("href")).toBe("/assets/42");
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await waitFor(() => expect(audits.at(-1)).toContain("page=2"));
  fireEvent.change(await screen.findByLabelText("Table"), { target: { value: "items" } });
  await waitFor(() => expect(audits.at(-1)).toContain("entityType=items"));
  expect(audits.at(-1)).toContain("page=1");
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect((screen.getByLabelText("Table") as HTMLSelectElement).value).toBe("");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Clear" }).disabled).toBe(true);
});

test("models: full depth is asked for rack-mounted models only, and starts as yes", async () => {
  renderAt("/settings/models/new");
  await screen.findByRole("option", { name: "Dell" });
  const depth = () => screen.queryByLabelText("Full depth") as HTMLSelectElement | null;
  expect(depth()!.value).toBe("yes");
  fireEvent.change(screen.getByLabelText(/^Mounting/), { target: { value: "zero_u" } });
  expect(depth()).toBeNull();
  fireEvent.change(screen.getByLabelText(/^Mounting/), { target: { value: "rackable" } });

  fireEvent.change(screen.getByLabelText(/^Make/), { target: { value: "1" } });
  fireEvent.change(screen.getByLabelText(/^Model/), { target: { value: "Shallow switch" } });
  fireEvent.change(screen.getByLabelText(/^Height \(RU\)/), { target: { value: "1" } });
  fireEvent.change(depth()!, { target: { value: "no" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(calls.find((c) => c.url === "/api/models")?.body).toMatchObject({ name: "Shallow switch", ruHeight: 1, fullDepth: false }));
});

test("locations: racks and devices are counted with what is below, and a count opens that list", async () => {
  expect(countsBelow(tree()[0] as never)).toEqual({ racks: 2, devices: 10 });
  renderAt("/settings/locations?id=3");
  const table = await screen.findByRole("table");
  await within(table).findByText("Data Hall 1");
  expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Name", "Level", "Code", "Space", "Racks", "Devices"]);
  expect(within(table).getByRole("link", { name: "2 racks in HQ Data Centre" }).getAttribute("href")).toBe("/assets?class=cabinet");
  fireEvent.click(within(table).getByRole("link", { name: "10 devices in Data Hall 1" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Assets" }, { timeout: 5000 })).toBeTruthy();
  expect((screen.getByLabelText("Class") as HTMLSelectElement).selectedOptions[0]!.textContent).toBe("All devices");
  expect(localStorage.getItem("dcim.location")).toBe("4");
});

test("locations: save and add another keeps the form open for the next room on the same floor", async () => {
  renderAt("/settings/locations?id=3");
  await screen.findByRole("heading", { level: 2, name: "Level 1" });
  expect(screen.queryByRole("button", { name: "Save & add another" })).toBeNull(); // only for a new one
  fireEvent.click(screen.getByRole("button", { name: "Room" }));
  const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
  await screen.findByRole("heading", { level: 2, name: "New room" });
  for (const [label, value] of [["Code", "R2"], ["Name", "Room 2"], ["Length (m)", "8"], ["Width (m)", "6"]] as const) fireEvent.change(box(label), { target: { value } });
  fireEvent.change(box("Space type"), { target: { value: "grey" } });
  fireEvent.click(screen.getByRole("button", { name: "Save & add another" }));

  expect(await within(screen.getByRole("table")).findByText("Room 2")).toBeTruthy();
  await waitFor(() => expect(box("Code").value).toBe(""));
  expect(document.activeElement).toBe(box("Code"));
  expect(screen.getByRole("heading", { level: 2, name: "New room" })).toBeTruthy();
  expect([box("Name").value, box("Length (m)").value, box("Space type").value, box("Parent").textContent]).toEqual(["", "", "grey", "Level 1"]);
});

test("models: a clone starts filled in, without the part number and end of life, and tells the server where it comes from", async () => {
  renderAt("/settings/models/9");
  expect((await screen.findByLabelText("Part number") as HTMLInputElement).value).toBe("210-AYCG");
  expect(screen.getByText("Ended")).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Clone" }));

  expect(await screen.findByRole("heading", { level: 2, name: "New model" })).toBeTruthy();
  expect(screen.getByText("Copy of Dell PowerEdge R750")).toBeTruthy();
  const box = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;
  expect([box(/^Model/).value, box(/^Part number/).value, box(/^End of life/).value, box(/^Height \(RU\)/).value, box(/^Depth/).value]).toEqual(["PowerEdge R750", "", "", "2", "772"]);
  fireEvent.change(box(/^Model/), { target: { value: "PowerEdge R760" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(calls.find((c) => c.method === "POST" && c.url === "/api/models?copyFrom=9")?.body).toMatchObject({ name: "PowerEdge R760", makeId: 1, partNumber: null, endOfLife: null, weightKg: 28 }));
});

test("models: a ready-made model is found, checked and imported", async () => {
  renderAt("/settings/models");
  fireEvent.click(await screen.findByRole("button", { name: "Import from catalogue" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Import from catalogue" }));
  expect(dialog.getByText("Enter a make or model")).toBeTruthy();
  expect(dialog.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(true);

  const search = dialog.getByLabelText("Search the catalogue");
  fireEvent.change(search, { target: { value: "nothing" } });
  expect(await dialog.findByText("No match")).toBeTruthy();
  fireEvent.change(search, { target: { value: "dell r7" } });
  await dialog.findByRole("table", { name: "Catalogue" });
  expect(dialog.getByText("2 of 155 models")).toBeTruthy();

  // one that is there already opens instead
  fireEvent.click(dialog.getByRole("button", { name: "PowerEdge R750" }));
  expect(dialog.getByRole("link", { name: "Open model" }).getAttribute("href")).toBe("/settings/models/9");
  expect(dialog.queryByRole("button", { name: "Import" })).toBeNull();

  fireEvent.click(dialog.getByRole("button", { name: "PowerEdge R760" }));
  const facts = within(dialog.getByRole("table", { name: "Dell PowerEdge R760" }));
  expect(facts.getByText("28.3 kg")).toBeTruthy();
  fireEvent.change(facts.getByLabelText("Class"), { target: { value: "server" } });
  fireEvent.click(dialog.getByRole("button", { name: "Import" }));
  await waitFor(() => expect(calls.find((c) => c.url === "/api/models/catalogue/import")?.body).toEqual({ key: "dell/poweredge r760", itemClass: "server" }));
  expect(await screen.findByLabelText("Part number")).toBeTruthy(); // the model's page
});

test("form line leaves out errors already shown under a field", () => {
  const error = (errors: Record<string, string[]>) => new ApiError(400, "One or more validation errors occurred.", { title: "Invalid", status: 400, errors });
  expect(formLine(error({ smtp_host: ["Needed while email is on."] }), ["smtp_host", "smtp_from"])).toBeNull();
  expect(formLine(error({ Name: ["Taken."], parentId: ["A room cannot hold a room."] }), ["name"])).toBe("A room cannot hold a room.");
  expect(formLine(new ApiError(409, "Location has 3 items.", null), ["name"])).toBe("Location has 3 items.");
});

test("locations: the time zone dropdown groups zones by region and always offers UTC and the saved zone", () => {
  const groups = timeZoneGroups("Mars/Olympus");
  const all = groups.flatMap((g) => g.zones);
  expect(all).toContain("UTC");
  expect(all).toContain("Asia/Singapore");
  expect(groups.find((g) => g.region === "Mars")?.zones).toEqual(["Mars/Olympus"]);
  expect(groups.find((g) => g.region === "Asia")?.zones).toContain("Asia/Kuala_Lumpur");
  expect(groups.at(-1)?.region).toBe("Other");
  expect(new Set(all).size).toBe(all.length);
});

test("locations: no child button for a room, the room has no floor plan links, and Add row asks for a name", async () => {
  renderAt("/settings/locations?id=4");
  expect(await screen.findByRole("heading", { level: 2, name: "Data Hall 1" })).toBeTruthy();
  // in a room the only thing to add is another room
  expect(screen.getByRole("button", { name: "Room" })).toBeTruthy();
  for (const name of ["Facility", "Site", "Building", "Floor", "Child"]) expect(screen.queryByRole("button", { name })).toBeNull();
  expect(within(screen.getByRole("list", { name: "Level icons" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Facility", "Building", "Floor", "Room"]);
  expect(screen.queryByRole("link", { name: "Floor plan" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Floor map" })).toBeNull();
  expect((screen.getByLabelText("Time zone") as HTMLSelectElement).tagName).toBe("SELECT");
  expect((screen.getByLabelText("Time zone") as HTMLSelectElement).value).toBe("Asia/Singapore");

  const posts = () => calls.filter((c) => c.method === "POST" && c.url.includes("/rows")).length;
  const before = posts();
  fireEvent.click(await screen.findByRole("button", { name: "Add row" }));
  const add = within(await screen.findByRole("dialog", { name: "Add row" }));
  fireEvent.click(add.getByRole("button", { name: "Save" }));
  expect(add.getByLabelText("Row name").getAttribute("aria-invalid")).toBe("true");
  expect(posts()).toBe(before);
  fireEvent.change(add.getByLabelText("Row name"), { target: { value: "B" } });
  fireEvent.click(add.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls.at(-1)).toMatchObject({ method: "POST", url: "/api/locations/4/rows", body: { name: "B", aisleType: "none" } });

  // a tick and Edit opens the same pop-up, filled in
  fireEvent.click(screen.getByRole("checkbox", { name: "Tick row A" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  const edit = within(await screen.findByRole("dialog", { name: "Edit row" }));
  expect([(edit.getByLabelText("Row name") as HTMLInputElement).value, (edit.getByLabelText("Aisle containment") as HTMLSelectElement).value]).toEqual(["A", "cold"]);
  fireEvent.change(edit.getByLabelText("Aisle containment"), { target: { value: "hot" } });
  fireEvent.click(edit.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(calls.at(-1)).toMatchObject({ method: "PUT", url: "/api/rows/1", body: { name: "A", aisleType: "hot" } }));
});

test("locations: the add buttons offer the selected level and the one below it, and a site is called a facility", () => {
  const at = (id: number, level: string, ancestors: number[], canContainAssets = false) => ({ id, level, ancestors, canContainAssets });
  expect(addChoices(null)).toEqual([{ parentId: null, level: "site" }]);
  expect(addChoices(at(1, "site", []))).toEqual([{ parentId: null, level: "site" }, { parentId: 1, level: "building" }]);
  expect(addChoices(at(2, "building", [1]))).toEqual([{ parentId: 1, level: "building" }, { parentId: 2, level: "floor" }]);
  expect(addChoices(at(3, "floor", [1, 2]))).toEqual([{ parentId: 2, level: "floor" }, { parentId: 3, level: "room" }]);
  expect(addChoices(at(4, "room", [1, 2, 3], true))).toEqual([{ parentId: 3, level: "room" }]);
  expect(["site", "building", "floor", "room"].map(levelName)).toEqual(["Facility", "Building", "Floor", "Room"]);
});
