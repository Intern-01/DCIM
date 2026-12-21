import { mdiDeleteOutline, mdiPencil, mdiPlus, mdiSend } from "@mdi/js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { CSSProperties, FormEvent, ReactNode } from "react";
import { toast } from "sonner";

import { flattenLocations, useLocationTree } from "@/app/layout/locations";
import { RECIPIENTS_KEY, SEVERITIES, SEVERITY_LEVEL, createRecipient, deleteRecipient, getRecipients, testNotification, updateRecipient } from "@/modules/events/api";
import type { ChannelResult, Recipient, RecipientWrite } from "@/modules/events/api";
import { ApiError, errorMessage } from "@/shared/api/apiFetch";
import { Box } from "@/shared/ui/Box";
import { Button, ToolButton } from "@/shared/ui/Button";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { Checkbox, Field, Select, TextInput } from "@/shared/ui/Field";
import { Modal } from "@/shared/ui/Modal";
import { StatusBadge } from "@/shared/ui/Status";

import { fieldError, formLine } from "../api";

import { SettingsFrame } from "../SettingsFrame";
import { useSettingsGroup } from "../useSettingsGroup";
import type { SettingsGroup } from "../useSettingsGroup";

const LABEL_WIDTH = { "--label-width": "128px" } as CSSProperties;
const SECURITY = [
  { value: "none", label: "None" },
  { value: "starttls", label: "STARTTLS" },
  { value: "ssl", label: "SSL/TLS" },
];

function Text({ g, k, label, type = "text", width, required }: { g: SettingsGroup; k: string; label: string; type?: string; width?: number; required?: boolean }) {
  return (
    <Field label={label} required={required} error={g.error(k)}>
      {(id) => <TextInput id={id} type={type} style={width ? { width } : undefined} value={g.value(k)} invalid={Boolean(g.error(k))} onChange={(e) => g.set(k, e.target.value)} />}
    </Field>
  );
}

function Secret({ g, k, label }: { g: SettingsGroup; k: string; label: string }) {
  const state = g.secretState(k);
  return (
    <Field label={label} error={g.error(k)}>
      {(id) => (
        <div className="flex items-center gap-2">
          <TextInput
            id={id}
            type="password"
            autoComplete="new-password"
            className="!w-[240px]"
            placeholder={state === "set" ? "Stored" : state === "clear" ? "Removed on save" : ""}
            value={state === "new" ? g.value(k) : ""}
            invalid={Boolean(g.error(k))}
            onChange={(e) => g.set(k, e.target.value)}
          />
          {state === "set" ? <Button onClick={() => g.clearSecret(k)}>Clear</Button> : null}
          {state === "clear" ? <Button onClick={() => g.set(k, "")}>Keep</Button> : null}
        </div>
      )}
    </Field>
  );
}

function SettingsBox({ g, title, enabledKey, children }: { g: SettingsGroup; title: string; enabledKey: string; children: ReactNode }) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (g.dirty && !g.saving) g.save();
  };
  const on = g.def(enabledKey)?.value === "true";
  return (
    <Box
      primary
      title={title}
      tools={g.loaded ? <StatusBadge level={on ? "ok" : "off"}>{on ? "On" : "Off"}</StatusBadge> : null}
      footer={
        <div className="flex items-center gap-2">
          <Button variant="primary" busy={g.saving} disabled={!g.dirty} onClick={g.save}>
            Save
          </Button>
          {g.dirty ? <Button onClick={g.revert}>Revert</Button> : null}
          {g.formError ? (
            <span className="help-error !mt-0" role="alert">
              {g.formError}
            </span>
          ) : null}
        </div>
      }
    >
      {g.loaded ? (
        <form className="form-horizontal" style={LABEL_WIDTH} onSubmit={submit}>
          {children}
          <button type="submit" hidden />
        </form>
      ) : (
        <div className="table-empty" role={g.loadError ? "alert" : undefined}>
          {g.loadError ?? "Loading…"}
        </div>
      )}
    </Box>
  );
}

const severityText = (s: string) => (s === "critical" ? "Critical only" : "Warning and critical");

function RecipientDialog({ recipient, onClose }: { recipient: Recipient | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const tree = useLocationTree();
  const locations = useMemo(() => flattenLocations(tree.data ?? []), [tree.data]);
  const [form, setForm] = useState<RecipientWrite>({
    name: recipient?.name ?? "", email: recipient?.email ?? "", mobile: recipient?.mobile ?? "", locationId: recipient?.locationId ?? null,
    minSeverity: recipient?.minSeverity ?? "warning", emailEnabled: recipient?.emailEnabled ?? true, smsEnabled: recipient?.smsEnabled ?? false,
  });
  const set = <K extends keyof RecipientWrite>(k: K, v: RecipientWrite[K]) => setForm((f) => ({ ...f, [k]: v }));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const err = (key: string) => fieldError(errors, key);

  const save = useMutation({
    mutationFn: () => {
      const body = { ...form, name: form.name.trim(), email: form.email?.trim() || null, mobile: form.mobile?.trim() || null };
      return recipient ? updateRecipient(recipient.id, body) : createRecipient(body);
    },
    onMutate: () => {
      setErrors({});
      setFormError(null);
    },
    onSuccess: async () => {
      toast.success(recipient ? "Recipient saved" : "Recipient added");
      await queryClient.invalidateQueries({ queryKey: RECIPIENTS_KEY });
      onClose();
    },
    onError: (error) => {
      setFormError(formLine(error, ["name", "email", "mobile", "locationId", "minSeverity"]));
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
      title={recipient ? "Edit recipient" : "Add recipient"}
      width={560}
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
      <form className="form-horizontal" style={LABEL_WIDTH} onSubmit={submit}>
        <Field label="Name" required error={err("name")}>
          {(id) => <TextInput id={id} autoFocus maxLength={100} value={form.name} invalid={Boolean(err("name"))} onChange={(e) => set("name", e.target.value)} />}
        </Field>
        <Field label="Email" error={err("email")}>
          {(id) => (
            <span className="flex items-center gap-3">
              <TextInput id={id} type="email" value={form.email ?? ""} invalid={Boolean(err("email"))} onChange={(e) => set("email", e.target.value)} />
              <Checkbox label="Send" checked={form.emailEnabled} onChange={(e) => set("emailEnabled", e.target.checked)} />
            </span>
          )}
        </Field>
        <Field label="Mobile" error={err("mobile")}>
          {(id) => (
            <span className="flex items-center gap-3">
              <TextInput id={id} type="tel" placeholder="+60 12 345 6789" value={form.mobile ?? ""} invalid={Boolean(err("mobile"))} onChange={(e) => set("mobile", e.target.value)} />
              <Checkbox label="Send" checked={form.smsEnabled} onChange={(e) => set("smsEnabled", e.target.checked)} />
            </span>
          )}
        </Field>
        <Field label="Location" error={err("locationId")}>
          {(id) => (
            <Select id={id} value={form.locationId ?? ""} onChange={(e) => set("locationId", Number(e.target.value) || null)}>
              <option value="">All locations</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {"\u00a0\u00a0".repeat(l.depth)}
                  {l.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Alarms" error={err("minSeverity")}>
          {(id) => (
            <Select id={id} className="!w-[220px]" value={form.minSeverity} onChange={(e) => set("minSeverity", e.target.value)}>
              {SEVERITIES.toReversed().map((s) => (
                <option key={s} value={s}>
                  {severityText(s)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function RecipientsBox() {
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: RECIPIENTS_KEY, queryFn: ({ signal }) => getRecipients(signal), meta: { silent: true } });
  const [editing, setEditing] = useState<Recipient | "new" | null>(null);
  const [removing, setRemoving] = useState<Recipient | null>(null);
  const remove = useMutation({
    mutationFn: (id: number) => deleteRecipient(id),
    onSuccess: async () => {
      toast.success("Recipient deleted");
      setRemoving(null);
      await queryClient.invalidateQueries({ queryKey: RECIPIENTS_KEY });
    },
    onError: () => setRemoving(null),
  });
  const rows = list.data ?? [];

  return (
    <Box
      primary
      flush
      title="Recipients"
      tools={
        <Button size="sm" variant="primary" icon={mdiPlus} onClick={() => setEditing("new")}>
          Add recipient
        </Button>
      }
    >
      <table className="table table-hover" aria-label="Notification recipients">
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Mobile</th>
            <th>Location</th>
            <th>Alarms</th>
            <th style={{ width: 76 }} />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <button type="button" className="link" onClick={() => setEditing(r)}>
                  {r.name}
                </button>
              </td>
              <td className={r.emailEnabled ? undefined : "text-muted line-through"}>{r.email ?? "—"}</td>
              <td className={r.smsEnabled ? undefined : "text-muted line-through"}>{r.mobile ?? "—"}</td>
              <td>{r.locationPath ?? "All locations"}</td>
              <td>
                <StatusBadge level={SEVERITY_LEVEL[r.minSeverity]}>{severityText(r.minSeverity)}</StatusBadge>
              </td>
              <td className="actions">
                <ToolButton icon={mdiPencil} label={`Edit ${r.name}`} onClick={() => setEditing(r)} />
                <ToolButton icon={mdiDeleteOutline} label={`Delete ${r.name}`} onClick={() => setRemoving(r)} />
              </td>
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={6} className="table-empty" role={list.isError ? "alert" : undefined}>
                {list.isPending ? "Loading…" : list.isError ? errorMessage(list.error) : "No recipients"}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
      {editing ? <RecipientDialog key={editing === "new" ? "new" : editing.id} recipient={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
      <ConfirmDialog open={removing !== null} title="Delete recipient" busy={remove.isPending} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing.id)}>
        <dl className="props">
          <dt>Name</dt>
          <dd>{removing?.name}</dd>
          <dt>Email</dt>
          <dd>{removing?.email ?? "—"}</dd>
          <dt>Mobile</dt>
          <dd>{removing?.mobile ?? "—"}</dd>
        </dl>
      </ConfirmDialog>
    </Box>
  );
}

/** Sends one test email and/or SMS with the saved settings and shows the server's answer. */
function TestBox() {
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [results, setResults] = useState<ChannelResult[] | null>(null);
  const send = useMutation({
    mutationFn: () => testNotification({ email: email.trim() || null, mobile: mobile.trim() || null }),
    onMutate: () => setResults(null),
    onSuccess: (r) => setResults(r.results),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!send.isPending && (email.trim() || mobile.trim())) send.mutate();
  };

  return (
    <Box title="Test">
      <form className="form-horizontal" style={LABEL_WIDTH} onSubmit={submit}>
        <Field label="Email to">{(id) => <TextInput id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="SMS to">{(id) => <TextInput id={id} type="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} />}</Field>
        <Field label="">
          {() => (
            <Button type="submit" variant="primary" icon={mdiSend} busy={send.isPending} disabled={!email.trim() && !mobile.trim()}>
              Send test
            </Button>
          )}
        </Field>
      </form>
      {results ? (
        <table className="table mt-[10px]" aria-label="Test results">
          <thead>
            <tr>
              <th style={{ width: 70 }}>Channel</th>
              <th>To</th>
              <th style={{ width: 70 }}>Result</th>
              <th>Response</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.channel}>
                <td>{r.channel === "sms" ? "SMS" : "Email"}</td>
                <td>{r.to}</td>
                <td>
                  <StatusBadge level={r.ok ? "ok" : "crit"}>{r.ok ? "Sent" : "Failed"}</StatusBadge>
                </td>
                <td className="[overflow-wrap:anywhere]">{r.response}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </Box>
  );
}

/** Settings › Notifications: the mail server and SMS gateway alarms are sent through, the recipients, and a test send. */
export function NotificationsPage() {
  const email = useSettingsGroup("Email settings saved");
  const sms = useSettingsGroup("SMS settings saved");

  return (
    <SettingsFrame crumbs={[{ label: "Notifications" }]}>
      <div className="grid grid-cols-2 items-start gap-[15px]">
        <SettingsBox g={email} title="Email (SMTP)" enabledKey="email_enabled">
          <Field label="Email alerts" error={email.error("email_enabled")}>
            {() => (
              <div className="pt-[5px]">
                <Checkbox label="Enabled" checked={email.value("email_enabled") === "true"} onChange={(e) => email.set("email_enabled", e.target.checked ? "true" : "false")} />
              </div>
            )}
          </Field>
          <Text g={email} k="smtp_host" label="SMTP host" />
          <Text g={email} k="smtp_port" label="Port" type="number" width={110} />
          <Field label="Security" error={email.error("smtp_security")}>
            {(id) => (
              <Select id={id} className="!w-[160px]" value={email.value("smtp_security")} onChange={(e) => email.set("smtp_security", e.target.value)}>
                {SECURITY.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Text g={email} k="smtp_username" label="User name" width={240} />
          <Secret g={email} k="smtp_password" label="Password" />
          <Text g={email} k="smtp_from" label="From address" type="email" />
          <Text g={email} k="smtp_from_name" label="From name" width={240} />
        </SettingsBox>

        <SettingsBox g={sms} title="SMS gateway" enabledKey="sms_enabled">
          <Field label="SMS alerts" error={sms.error("sms_enabled")}>
            {() => (
              <div className="pt-[5px]">
                <Checkbox label="Enabled" checked={sms.value("sms_enabled") === "true"} onChange={(e) => sms.set("sms_enabled", e.target.checked ? "true" : "false")} />
              </div>
            )}
          </Field>
          <Text g={sms} k="sms_gateway_url" label="Gateway URL" type="url" />
          <Secret g={sms} k="sms_api_key" label="API key" />
          <Text g={sms} k="sms_sender" label="Sender" width={240} />
        </SettingsBox>
      </div>
      <div className="mt-[15px] grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start gap-[15px]">
        <RecipientsBox />
        <TestBox />
      </div>
    </SettingsFrame>
  );
}
