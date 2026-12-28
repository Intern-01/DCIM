import { mdiPlus, mdiSend } from "@mdi/js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { CSSProperties, FormEvent, KeyboardEvent } from "react";
import { toast } from "sonner";

import { LocationPicker } from "@/app/layout/LocationPicker";
import { RECIPIENTS_KEY, SEVERITIES, SEVERITY_LEVEL, createRecipient, deleteRecipient, getRecipients, testNotification, updateRecipient } from "@/modules/events/api";
import type { Recipient, RecipientWrite } from "@/modules/events/api";
import { ApiError, errorMessage } from "@/shared/api/apiFetch";
import { DataTable } from "@/shared/table/DataTable";
import type { DataColumn } from "@/shared/table/DataTable";
import { usePage } from "@/shared/table/usePage";
import { TickButtons, useTicks } from "@/shared/table/useTicks";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { DeleteDialog } from "@/shared/ui/DeleteDialog";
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

const severityText = (s: string) => (s === "critical" ? "Critical only" : "Warning and critical");

function RecipientDialog({ recipient, onClose }: { recipient: Recipient | null; onClose: () => void }) {
  const queryClient = useQueryClient();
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
          {(id) => <LocationPicker id={id} pick="filter" value={form.locationId ?? null} invalid={Boolean(err("locationId"))} onChange={(next) => set("locationId", next)} />}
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

/** Sends one test with the settings as they are in the form (saved first when changed) and shows the server's answer. */
function TestSend({ g, channel, label }: { g: SettingsGroup; channel: "email" | "sms"; label: string }) {
  const [to, setTo] = useState("");
  const send = useMutation({
    mutationFn: async () => {
      if (g.dirty && !(await g.saveNow())) return null;
      const { results } = await testNotification({ email: channel === "email" ? to.trim() : null, mobile: channel === "sms" ? to.trim() : null });
      return results.find((r) => r.channel === channel) ?? null;
    },
  });
  const result = send.data;
  const sendOnEnter = (e: KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault(); // it would save and close the pop-up
    if (to.trim() && !send.isPending) send.mutate();
  };
  return (
    <Field label={label}>
      {(id) => (
        <>
          <span className="flex items-center gap-2">
            <TextInput id={id} type={channel === "email" ? "email" : "tel"} value={to} onChange={(e) => setTo(e.target.value)} onKeyDown={sendOnEnter} />
            <Button className="flex-none" icon={mdiSend} busy={send.isPending} disabled={!to.trim()} onClick={() => send.mutate()}>
              {g.dirty ? "Save and send" : "Send test"}
            </Button>
          </span>
          {result ? (
            <div className="mt-[6px] flex items-start gap-2" role="status">
              <StatusBadge level={result.ok ? "ok" : "crit"}>{result.ok ? "Sent" : "Failed"}</StatusBadge>
              <span className="min-w-0 [overflow-wrap:anywhere]">{result.response}</span>
            </div>
          ) : null}
        </>
      )}
    </Field>
  );
}

/** The mail server at the left, the SMS gateway at the right, a test under each; one Save. */
function SetupDialog({ g, onClose }: { g: SettingsGroup; onClose: () => void }) {
  const close = () => {
    g.revert();
    onClose();
  };
  const save = async () => {
    if (g.dirty && !g.saving && (await g.saveNow())) onClose();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save();
  };
  return (
    <Modal
      open
      onClose={close}
      title="Email and SMS setup"
      width={960}
      footer={
        <>
          {g.formError ? (
            <span className="help-error !mt-0 mr-auto" role="alert">
              {g.formError}
            </span>
          ) : null}
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" busy={g.saving} disabled={!g.dirty} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      {g.loaded ? (
        <form className="grid grid-cols-2 items-start gap-x-[28px]" onSubmit={submit}>
          <div className="form-horizontal content-start" style={LABEL_WIDTH}>
            <Field label="Email alerts" error={g.error("email_enabled")}>
              {() => (
                <div className="pt-[5px]">
                  <Checkbox label="Enabled" checked={g.value("email_enabled") === "true"} onChange={(e) => g.set("email_enabled", e.target.checked ? "true" : "false")} />
                </div>
              )}
            </Field>
            <Text g={g} k="smtp_host" label="SMTP host" />
            <Text g={g} k="smtp_port" label="Port" type="number" width={110} />
            <Field label="Security" error={g.error("smtp_security")}>
              {(id) => (
                <Select id={id} className="!w-[160px]" value={g.value("smtp_security")} onChange={(e) => g.set("smtp_security", e.target.value)}>
                  {SECURITY.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Text g={g} k="smtp_username" label="User name" />
            <Secret g={g} k="smtp_password" label="Password" />
            <Text g={g} k="smtp_from" label="From address" type="email" />
            <Text g={g} k="smtp_from_name" label="From name" />
            <TestSend g={g} channel="email" label="Test email to" />
          </div>
          <div className="form-horizontal content-start" style={LABEL_WIDTH}>
            <Field label="SMS alerts" error={g.error("sms_enabled")}>
              {() => (
                <div className="pt-[5px]">
                  <Checkbox label="Enabled" checked={g.value("sms_enabled") === "true"} onChange={(e) => g.set("sms_enabled", e.target.checked ? "true" : "false")} />
                </div>
              )}
            </Field>
            <Text g={g} k="sms_gateway_url" label="Gateway URL" type="url" />
            <Secret g={g} k="sms_api_key" label="API key" />
            <Text g={g} k="sms_sender" label="Sender" />
            <TestSend g={g} channel="sms" label="Test SMS to" />
          </div>
          <button type="submit" hidden />
        </form>
      ) : (
        <div className="table-empty" role={g.loadError ? "alert" : undefined}>
          {g.loadError ?? "Loading…"}
        </div>
      )}
    </Modal>
  );
}

const NONE: Recipient[] = [];
/** An address that gets nothing is crossed out. */
const address = (value: string | null, on: boolean) => <span className={on ? undefined : "text-muted line-through"}>{value ?? "—"}</span>;

/** Settings › Notifications: who gets an alarm; the mail server, the SMS gateway and the tests are in one pop-up. */
export function NotificationsPage() {
  const g = useSettingsGroup("Email and SMS settings saved");
  const list = useQuery({ queryKey: RECIPIENTS_KEY, queryFn: ({ signal }) => getRecipients(signal), meta: { silent: true } });
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Recipient | "new" | null>(null);
  const [removing, setRemoving] = useState<ReadonlyArray<Recipient> | null>(null);
  const [setup, setSetup] = useState(false);
  const q = search.trim().toLowerCase();
  const shown = (list.data ?? NONE).filter((r) => !q || `${r.name}\n${r.email ?? ""}\n${r.mobile ?? ""}`.toLowerCase().includes(q));
  const { page, ...paging } = usePage(q);
  const ticks = useTicks(shown, (r) => r.name);

  const columns: ReadonlyArray<DataColumn<Recipient>> = [
    ticks.column,
    {
      id: "name", header: "Name", hideable: false,
      cell: (r) => (
        <button
          type="button"
          className="link"
          onClick={(e) => {
            e.stopPropagation();
            setEditing(r);
          }}
        >
          {r.name}
        </button>
      ),
    },
    { id: "email", header: "Email", hideable: false, cell: (r) => address(r.email, r.emailEnabled) },
    { id: "mobile", header: "Mobile", hideable: false, cell: (r) => address(r.mobile, r.smsEnabled) },
    { id: "location", header: "Location", hideable: false, cell: (r) => r.locationPath ?? "All locations" },
    { id: "alarms", header: "Alarms", hideable: false, cell: (r) => <StatusBadge level={SEVERITY_LEVEL[r.minSeverity]}>{severityText(r.minSeverity)}</StatusBadge> },
  ];
  const state = (label: string, key: string) => {
    const on = g.def(key)?.value === "true";
    return (
      <>
        <span className="control-label">{label}</span>
        <StatusBadge level={on ? "ok" : "off"}>{g.loaded ? (on ? "Enabled" : "Disabled") : "—"}</StatusBadge>
      </>
    );
  };

  return (
    <SettingsFrame
      fill
      crumbs={[{ label: "Notifications" }]}
      tools={
        <>
          <Button onClick={() => setSetup(true)}>Email and SMS setup</Button>
          <Button variant="primary" icon={mdiPlus} onClick={() => setEditing("new")}>
            Add recipient
          </Button>
        </>
      }
    >
      <Box flush primary className="power-fill" bodyClassName="report-table">
        <DataTable
          fill
          label="Notification recipients"
          columns={columns}
          rows={shown.slice((page - 1) * paging.pageSize, page * paging.pageSize)}
          rowKey={(r) => r.id}
          total={shown.length}
          page={page}
          {...paging}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error) : null}
          emptyLabel="No recipients"
          onRowClick={ticks.toggle}
          toolbar={
            <>
              {state("Email", "email_enabled")}
              <span className="ml-2" />
              {state("SMS", "sms_enabled")}
              <TickButtons picked={ticks.picked} onEdit={setEditing} onDelete={setRemoving} onClear={ticks.clear}>
                <TextInput type="search" className="auto ml-3 !w-[230px]" aria-label="Search" placeholder="Name, email or mobile" value={search} onChange={(e) => setSearch(e.target.value)} />
              </TickButtons>
            </>
          }
        />
      </Box>
      {editing ? <RecipientDialog key={editing === "new" ? "new" : editing.id} recipient={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
      {removing ? <DeleteDialog one="recipient" many="recipients" rows={removing} remove={deleteRecipient} queryKey={RECIPIENTS_KEY} onClose={() => setRemoving(null)} /> : null}
      {setup ? <SetupDialog g={g} onClose={() => setSetup(false)} /> : null}
    </SettingsFrame>
  );
}
