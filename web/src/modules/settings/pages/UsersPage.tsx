import { mdiDeleteOutline, mdiLockOpenVariantOutline, mdiPencil, mdiPlus } from "@mdi/js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { toast } from "sonner";

import { flattenLocations, useLocationTree } from "@/app/layout/locations";
import { ROLES, USERS_KEY, createUser, deleteUser, getUsers, roleLabel, setUserScopes, unlockUser, updateUser } from "@/modules/auth/api";
import type { User, UserWrite } from "@/modules/auth/api";
import { ApiError, errorMessage } from "@/shared/api/apiFetch";
import { useSession } from "@/shared/api/session";
import type { Role } from "@/shared/api/session";
import { formatDateTime } from "@/shared/format";
import type { Level } from "@/shared/thresholds";
import { Box } from "@/shared/ui/Box";
import { Button, ToolButton } from "@/shared/ui/Button";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { Checkbox, Field, Select, TextInput } from "@/shared/ui/Field";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { Modal } from "@/shared/ui/Modal";
import { StatusBadge } from "@/shared/ui/Status";

import { fieldError, formLine } from "../api";
import { SettingsFrame } from "../SettingsFrame";

const LABELS = { "--label-width": "130px" } as CSSProperties;
const ROLE_LEVEL: Record<string, Level> = { admin: "crit", editor: "info", viewer: "off" };

/** Status shown in the list: locked beats disabled beats "must change". */
export function userStatus(u: Pick<User, "isActive" | "lockedUntil" | "mustChangePassword">): { level: Level; text: string } {
  if (u.lockedUntil) return { level: "crit", text: "Locked" };
  if (!u.isActive) return { level: "off", text: "Disabled" };
  if (u.mustChangePassword) return { level: "warn", text: "Must change password" };
  return { level: "ok", text: "Active" };
}

function UserDialog({ user, onClose }: { user: User | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const tree = useLocationTree();
  const locations = useMemo(() => flattenLocations(tree.data ?? []), [tree.data]);
  const [form, setForm] = useState<UserWrite>({
    username: user?.username ?? "", fullName: user?.fullName ?? "", email: user?.email ?? "", mobile: user?.mobile ?? "",
    role: user?.role ?? "viewer", isActive: user?.isActive ?? true, password: "", mustChangePassword: user?.mustChangePassword ?? true,
  });
  const [scopes, setScopes] = useState<number[]>(user?.scopes.map((s) => s.locationId) ?? []);
  const set = <K extends keyof UserWrite>(k: K, v: UserWrite[K]) => setForm((f) => ({ ...f, [k]: v }));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const err = (key: string) => fieldError(errors, key);

  const save = useMutation({
    mutationFn: async () => {
      const body: UserWrite = {
        ...form, username: form.username.trim().toLowerCase(), fullName: form.fullName?.trim() || null, email: form.email?.trim() || null,
        mobile: form.mobile?.trim() || null, password: form.password || null,
      };
      const saved = user ? await updateUser(user.id, body) : await createUser(body);
      const before = (user?.scopes.map((s) => s.locationId) ?? []).toSorted().join(",");
      if (scopes.toSorted().join(",") !== before) await setUserScopes(saved.id, scopes);
      return saved;
    },
    onMutate: () => {
      setErrors({});
      setFormError(null);
    },
    onSuccess: async () => {
      toast.success(user ? "User saved" : "User added");
      await queryClient.invalidateQueries({ queryKey: USERS_KEY });
      onClose();
    },
    onError: (error) => {
      setFormError(formLine(error, ["username", "fullName", "email", "mobile", "role", "password"]));
      if (error instanceof ApiError) setErrors(error.fieldErrors);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!save.isPending) save.mutate();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={user ? `Edit user ${user.username}` : "Add user"}
      width={640}
      footer={
        <>
          {formError ? (
            <span className="help-error !mt-0 mr-auto" role="alert">
              {formError}
            </span>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <form className="form-horizontal" style={LABELS} onSubmit={submit}>
        <Field label="User name" required={!user} error={err("username")}>
          {(id) =>
            user ? (
              <div className="pt-[6px]">{user.username}</div>
            ) : (
              <TextInput id={id} autoFocus autoComplete="off" className="!w-[240px]" value={form.username} invalid={Boolean(err("username"))} onChange={(e) => set("username", e.target.value)} />
            )
          }
        </Field>
        <Field label="Full name" error={err("fullName")}>
          {(id) => <TextInput id={id} value={form.fullName ?? ""} onChange={(e) => set("fullName", e.target.value)} />}
        </Field>
        <Field label="Email" error={err("email")}>
          {(id) => <TextInput id={id} type="email" value={form.email ?? ""} invalid={Boolean(err("email"))} onChange={(e) => set("email", e.target.value)} />}
        </Field>
        <Field label="Mobile" error={err("mobile")}>
          {(id) => <TextInput id={id} type="tel" className="!w-[240px]" value={form.mobile ?? ""} onChange={(e) => set("mobile", e.target.value)} />}
        </Field>
        <Field label="Role" required error={err("role")}>
          {(id) => (
            <Select id={id} className="!w-[240px]" value={form.role} onChange={(e) => set("role", e.target.value as Role)}>
              {ROLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Status">
          {() => (
            <div className="pt-[5px]">
              <Checkbox label="Active" checked={form.isActive} onChange={(e) => set("isActive", e.target.checked)} />
            </div>
          )}
        </Field>
        <Field label={user ? "Reset password" : "First password"} required={!user} error={err("password")}>
          {(id) => (
            <span className="flex items-center gap-3">
              <TextInput id={id} type="password" autoComplete="new-password" className="!w-[240px]" value={form.password ?? ""} invalid={Boolean(err("password"))} onChange={(e) => set("password", e.target.value)} />
              <Checkbox label="Change at next sign-in" checked={form.mustChangePassword} onChange={(e) => set("mustChangePassword", e.target.checked)} />
            </span>
          )}
        </Field>
        <Field label="Locations">
          {() => (
            <div className="max-h-[180px] overflow-auto rounded-[2px] border border-[var(--color-control-line)] px-[8px] py-[5px]">
              <Checkbox label="All locations" checked={scopes.length === 0} onChange={() => setScopes([])} />
              {locations.map((l) => (
                <div key={l.id} style={{ paddingLeft: l.depth * 16 }}>
                  <Checkbox
                    label={l.name}
                    checked={scopes.includes(l.id)}
                    onChange={(e) => setScopes(e.target.checked ? [...scopes, l.id] : scopes.filter((x) => x !== l.id))}
                  />
                </div>
              ))}
            </div>
          )}
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

const PERMISSIONS: ReadonlyArray<{ label: string; roles: Role[] }> = [
  { label: "View every screen, reports, exports", roles: ["viewer", "editor", "admin"] },
  { label: "Assets, rack placement, floor layout, power links", roles: ["editor", "admin"] },
  { label: "Acknowledge and comment alarms", roles: ["editor", "admin"] },
  { label: "Devices and points", roles: ["admin"] },
  { label: "Settings: locations, models, alarm rules, notifications, system", roles: ["admin"] },
  { label: "Users and roles, audit log", roles: ["admin"] },
];

/** Settings › Users: accounts, role, status, location scope; and what each role may do. */
export function UsersPage() {
  const queryClient = useQueryClient();
  const me = useSession()?.user;
  const users = useQuery({ queryKey: USERS_KEY, queryFn: ({ signal }) => getUsers(signal), meta: { silent: true } });
  const [editing, setEditing] = useState<User | "new" | null>(null);
  const [removing, setRemoving] = useState<User | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: USERS_KEY });
  const unlock = useMutation({
    mutationFn: (id: number) => unlockUser(id),
    onSuccess: async () => {
      toast.success("Account unlocked");
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: number) => deleteUser(id),
    onSuccess: async () => {
      toast.success("User deleted");
      setRemoving(null);
      await refresh();
    },
    onError: () => setRemoving(null),
  });
  const rows = users.data ?? [];

  return (
    <SettingsFrame crumbs={[{ label: "Users" }]}>
      <Box
        primary
        flush
        title="Users"
        tools={
          <Button size="sm" variant="primary" icon={mdiPlus} onClick={() => setEditing("new")}>
            Add user
          </Button>
        }
      >
        <table className="table table-hover" aria-label="Users">
          <thead>
            <tr>
              <th>User name</th>
              <th>Name</th>
              <th>Role</th>
              <th>Status</th>
              <th>Locations</th>
              <th>Last sign-in</th>
              <th>Password changed</th>
              <th style={{ width: 100 }} />
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => {
              const status = userStatus(u);
              return (
                <tr key={u.id}>
                  <td>
                    <button type="button" className="link" onClick={() => setEditing(u)}>
                      {u.username}
                    </button>
                    {u.id === me?.id ? <span className="text-muted"> (you)</span> : null}
                  </td>
                  <td>{u.fullName ?? "—"}</td>
                  <td>
                    <StatusBadge level={ROLE_LEVEL[u.role]}>{roleLabel(u.role)}</StatusBadge>
                  </td>
                  <td>
                    <StatusBadge level={status.level}>{status.text}</StatusBadge>
                  </td>
                  <td>{u.scopes.length === 0 ? "All" : u.scopes.map((s) => s.path.split(" › ").at(-1)).join(", ")}</td>
                  <td>{u.lastLoginAt ? formatDateTime(u.lastLoginAt, false) : "—"}</td>
                  <td>{u.passwordChangedAt ? formatDateTime(u.passwordChangedAt, false) : "—"}</td>
                  <td className="actions">
                    {u.lockedUntil ? <ToolButton icon={mdiLockOpenVariantOutline} label={`Unlock ${u.username}`} onClick={() => unlock.mutate(u.id)} /> : null}
                    <ToolButton icon={mdiPencil} label={`Edit ${u.username}`} onClick={() => setEditing(u)} />
                    {u.id !== me?.id ? <ToolButton icon={mdiDeleteOutline} label={`Delete ${u.username}`} onClick={() => setRemoving(u)} /> : null}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="table-empty" role={users.isError ? "alert" : undefined}>
                  {users.isPending ? "Loading…" : users.isError ? errorMessage(users.error) : "No users"}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Box>

      <Box flush title="Roles" className="mt-[15px]">
        <table className="table" aria-label="Roles">
          <thead>
            <tr>
              <th>Permission</th>
              {ROLES.toReversed().map((r) => (
                <th key={r.value} className="text-center" style={{ width: 130 }}>
                  {r.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PERMISSIONS.map((p) => (
              <tr key={p.label}>
                <td>{p.label}</td>
                {ROLES.toReversed().map((r) => (
                  <td key={r.value} className="text-center">
                    {p.roles.includes(r.value) ? "Yes" : "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Box>

      {editing ? <UserDialog key={editing === "new" ? "new" : editing.id} user={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
      <ConfirmDialog open={removing !== null} title="Delete user" busy={remove.isPending} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing.id)}>
        <InfoTable>
          <InfoRow label="User name">{removing?.username}</InfoRow>
          <InfoRow label="Role">{removing ? roleLabel(removing.role) : ""}</InfoRow>
          <InfoRow label="Audit log">Rows kept with the user name</InfoRow>
        </InfoTable>
      </ConfirmDialog>
    </SettingsFrame>
  );
}
