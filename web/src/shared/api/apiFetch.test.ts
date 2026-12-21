import { afterEach, expect, test, vi } from "vitest";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError, info: vi.fn() } }));

import { ApiError, apiFetch, apiUrl } from "./apiFetch";
import { getSession } from "./session";

function respond(body: unknown, status: number) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/problem+json" } })));
}

afterEach(() => {
  vi.unstubAllGlobals();
  toastError.mockClear();
});

test("apiUrl adds query values and leaves out empty ones", () => {
  const url = new URL(apiUrl("/api/items", { search: "srv", page: 2, status: "", cabinetId: null, pointIds: [1, 2] }));
  expect(url.pathname).toBe("/api/items");
  expect(Object.fromEntries(url.searchParams)).toEqual({ search: "srv", page: "2", pointIds: "1,2", access_token: "test-token-admin" });
});

test("a GET returns the parsed JSON", async () => {
  respond({ items: [], total: 0, page: 1, pageSize: 50 }, 200);
  await expect(apiFetch("/api/items")).resolves.toEqual({ items: [], total: 0, page: 1, pageSize: 50 });
});

test("204 resolves to undefined", async () => {
  respond(null, 204);
  await expect(apiFetch("/api/items/1", { method: "DELETE" })).resolves.toBeUndefined();
});

test("a failed change throws ApiError with the ProblemDetails and shows a toast", async () => {
  respond({ title: "Validation failed", status: 400, detail: "Name is required.", errors: { name: ["Name is required."] } }, 400);
  const error = await apiFetch("/api/items", { method: "POST", body: {} }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(400);
  expect((error as ApiError).message).toBe("Name is required.");
  expect((error as ApiError).fieldErrors).toEqual({ name: ["Name is required."] });
  expect(toastError).toHaveBeenCalledTimes(1);
  expect(toastError.mock.calls[0]?.[0]).toBe("Name is required.");
});

test("a failed GET throws without a toast", async () => {
  respond({ title: "Not Found", status: 404 }, 404);
  await expect(apiFetch("/api/items/999")).rejects.toMatchObject({ status: 404, message: "Not Found" });
  expect(toastError).not.toHaveBeenCalled();
});

test("a network failure reports that the API is not reachable", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
  await expect(apiFetch("/api/items", { method: "POST", body: {} })).rejects.toMatchObject({ status: 0, message: "API not reachable" });
  expect(toastError).toHaveBeenCalledTimes(1);
});

test("requests carry the session token; a 401 signs out without an error toast", async () => {
  respond({ items: [] }, 200);
  await apiFetch("/api/items");
  const headers = vi.mocked(fetch).mock.calls[0]?.[1]?.headers as Record<string, string> | undefined;
  expect(headers?.Authorization).toBe("Bearer test-token-admin");

  respond({ title: "Unauthorized", status: 401 }, 401);
  await expect(apiFetch("/api/items", { method: "POST", body: {} })).rejects.toMatchObject({ status: 401 });
  expect(getSession()).toBeNull();
  expect(toastError).not.toHaveBeenCalled();
});
