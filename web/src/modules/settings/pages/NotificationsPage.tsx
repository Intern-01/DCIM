import type { CSSProperties, FormEvent, ReactNode } from "react";

import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { Checkbox, Field, Select, TextInput } from "@/shared/ui/Field";
import { StatusBadge } from "@/shared/ui/Status";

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

/** Settings › Notifications: the mail server and SMS gateway alarms are sent through. Recipients are added with the alarm phase. */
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
    </SettingsFrame>
  );
}
