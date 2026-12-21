import { apiFetch } from "@/shared/api/apiFetch";
import type { Role, Session, SessionUser } from "@/shared/api/session";

export interface LoginPage {
  banner: string | null;
  passwordMinLength: number;
}

export const getLoginPage = (signal?: AbortSignal) => apiFetch<LoginPage>("/api/auth/login-page", { signal });
export const login = (username: string, password: string) =>
  apiFetch<Session>("/api/auth/login", { method: "POST", body: { username, password }, toastError: false });
export const changePassword = (currentPassword: string, newPassword: string) =>
  apiFetch<Session>("/api/auth/change-password", { method: "POST", body: { currentPassword, newPassword }, toastError: false });

// ---------------------------------------------------------------- users (admin)
export type User = SessionUser;

export interface UserWrite {
  username: string;
  fullName: string | null;
  email: string | null;
  mobile: string | null;
  role: Role;
  isActive: boolean;
  /** Empty = keep (edit); required when creating. */
  password: string | null;
  mustChangePassword: boolean;
}

export const ROLES: ReadonlyArray<{ value: Role; label: string }> = [
  { value: "admin", label: "Administrator" },
  { value: "editor", label: "Editor" },
  { value: "viewer", label: "Viewer" },
];
export const roleLabel = (r: string) => ROLES.find((x) => x.value === r)?.label ?? r;

export const USERS_KEY = ["users"] as const;
export const getUsers = (signal?: AbortSignal) => apiFetch<User[]>("/api/users", { signal });
export const createUser = (body: UserWrite) => apiFetch<User>("/api/users", { method: "POST", body, toastError: false });
export const updateUser = (id: number, body: UserWrite) => apiFetch<User>(`/api/users/${id}`, { method: "PUT", body, toastError: false });
export const deleteUser = (id: number) => apiFetch<void>(`/api/users/${id}`, { method: "DELETE" });
export const unlockUser = (id: number) => apiFetch<User>(`/api/users/${id}/unlock`, { method: "POST" });
export const setUserScopes = (id: number, locationIds: number[]) => apiFetch<User>(`/api/users/${id}/scopes`, { method: "PUT", body: { locationIds } });
