import { toast } from "sonner";

import { apiBaseUrl } from "./config";
import { clearSession, getSession, renewIfActive } from "./session";

/** RFC 7807 body the API returns for every error. */
export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  /** Field errors of a validation failure: { fieldName: [messages] }. */
  errors?: Record<string, string[]>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly problem: ProblemDetails | null;

  constructor(status: number, message: string, problem: ProblemDetails | null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.problem = problem;
  }

  /** Messages per field for forms (empty when the error is not a validation failure). */
  get fieldErrors(): Record<string, string[]> {
    return this.problem?.errors ?? {};
  }
}

/** Every list endpoint returns this shape. */
export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

type QueryValue = string | number | boolean | null | undefined | ReadonlyArray<string | number>;

export interface ApiOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Query-string values; null/undefined/"" are left out, arrays become comma lists. */
  query?: Record<string, QueryValue>;
  /** JSON body, or FormData for uploads. */
  body?: unknown;
  signal?: AbortSignal;
  /** Show a toast when the call fails. Default: on for changes, off for GET (queries report through the query client). */
  toastError?: boolean;
}

function buildUrl(path: string, query?: ApiOptions["query"]): URL {
  const url = new URL(apiBaseUrl + (path.startsWith("/") ? path : `/${path}`));
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === null || value === undefined || value === "") continue;
    url.searchParams.set(key, Array.isArray(value) ? value.join(",") : String(value));
  }
  return url;
}

/**
 * Address of an API file for a link or an image (downloads, model pictures, floor plan backgrounds).
 * These cannot send a header, so the token goes in the query string (the API accepts it on GET only).
 */
export function apiUrl(path: string, query?: ApiOptions["query"]): string {
  const url = buildUrl(path, query);
  const token = getSession()?.token;
  if (token) url.searchParams.set("access_token", token);
  return url.toString();
}

/** One line for a toast or an inline error. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Unexpected error";
}

function problemMessage(status: number, problem: ProblemDetails | null): string {
  if (status === 403 && !problem?.detail) {
    const role = getSession()?.user.role;
    return role ? `Your role (${role}) cannot do this.` : "Not allowed.";
  }
  if (problem?.detail) return problem.detail;
  if (problem?.title) return problem.title;
  return `Request failed (${status})`;
}

/**
 * Calls the API and returns the parsed JSON (undefined for 204).
 * Failures throw ApiError; the ProblemDetails text is shown as a toast for changes.
 * Sends the session's token; a 401 signs out (the app then shows the login page).
 */
export async function apiFetch<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const method = options.method ?? "GET";
  const showToast = options.toastError ?? method !== "GET";
  const isForm = options.body instanceof FormData;

  const token = getSession()?.token;
  if (token) renewIfActive();

  let response: Response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method,
      signal: options.signal,
      headers: {
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.body !== undefined && !isForm ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body === undefined ? undefined : isForm ? (options.body as FormData) : JSON.stringify(options.body),
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
    const error = new ApiError(0, "API not reachable", null);
    if (showToast) toast.error(error.message, { id: "api-unreachable" });
    throw error;
  }

  if (response.ok) {
    if (response.status === 204) return undefined as T;
    const type = response.headers.get("Content-Type") ?? "";
    return (type.includes("json") ? await response.json() : await response.text()) as T;
  }

  let problem: ProblemDetails | null = null;
  try {
    problem = (await response.json()) as ProblemDetails;
  } catch {
    problem = null;
  }
  const error = new ApiError(response.status, problemMessage(response.status, problem), problem);
  // An expired or revoked token: sign out once; the login page explains nothing further is needed.
  if (response.status === 401 && token && getSession()?.token === token && !path.startsWith("/api/auth/login")) {
    clearSession();
    toast.info("Signed out: the session ended.", { id: "session-ended" });
    throw error;
  }
  if (showToast) toast.error(error.message, { id: `${method} ${path} ${response.status}` });
  throw error;
}
