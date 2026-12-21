import { useSyncExternalStore } from "react";

import { apiBaseUrl } from "./config";

export type Role = "admin" | "editor" | "viewer";

export interface SessionUser {
  id: number;
  username: string;
  fullName: string | null;
  email: string | null;
  mobile: string | null;
  role: Role;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  passwordChangedAt: string | null;
  scopes: { locationId: number; path: string }[];
}

/** What POST /api/auth/login, /refresh and /change-password return. */
export interface Session {
  token: string;
  expiresAt: string;
  sessionMinutes: number;
  user: SessionUser;
}

const KEY = "dcim.session";
const listeners = new Set<() => void>();
let current: Session | null = read();
/** When the current token was stored, and when the user last clicked or typed. */
let issuedAt = Date.now();
let lastActivity = 0;
let refreshing = false;

function read(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as Session | null;
    return s && typeof s.token === "string" && Date.parse(s.expiresAt) > Date.now() ? s : null;
  } catch {
    return null;
  }
}

function emit() {
  for (const l of listeners) l();
}

export function getSession(): Session | null {
  return current;
}

export function setSession(session: Session) {
  current = session;
  issuedAt = Date.now();
  localStorage.setItem(KEY, JSON.stringify(session));
  emit();
}

/** Sign out locally (log out, 401, expired token). */
export function clearSession() {
  if (current === null) return;
  current = null;
  localStorage.removeItem(KEY);
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSession(): Session | null {
  return useSyncExternalStore(subscribe, getSession, getSession);
}

const RANK: Record<Role, number> = { viewer: 1, editor: 2, admin: 3 };

/** true when the signed-in user has at least this role. */
export function hasRole(session: Session | null, role: Role): boolean {
  return session !== null && RANK[session.user.role] >= RANK[role];
}

export function useCan(role: Role): boolean {
  return hasRole(useSession(), role);
}

// ---- idle timeout: the token lives for the session timeout; it is renewed only while the user is working ----
if (typeof window !== "undefined") {
  const mark = () => {
    lastActivity = Date.now();
  };
  window.addEventListener("pointerdown", mark, { passive: true });
  window.addEventListener("keydown", mark, { passive: true });
  // Another tab signed in or out.
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    current = read();
    emit();
  });
}

/**
 * Called before each API request: past half the token's life, and the user has clicked or typed since it was
 * issued, fetch a new one in the background. Polling alone never renews it, so an idle session times out.
 */
export function renewIfActive() {
  const s = current;
  if (!s || refreshing || lastActivity <= issuedAt || s.user.mustChangePassword) return;
  const left = Date.parse(s.expiresAt) - Date.now();
  if (left > (s.sessionMinutes * 60_000) / 2) return;
  refreshing = true;
  fetch(`${apiBaseUrl}/api/auth/refresh`, { method: "POST", headers: { Accept: "application/json", Authorization: `Bearer ${s.token}` } })
    .then(async (r) => {
      if (r.ok && current?.token === s.token) setSession((await r.json()) as Session);
    })
    .catch(() => undefined)
    .finally(() => {
      refreshing = false;
    });
}

/** Signs out when the token has run out (a timer, so the screen does not wait for the next request). */
export function expiryDelay(session: Session): number {
  return Math.max(0, Date.parse(session.expiresAt) - Date.now());
}
