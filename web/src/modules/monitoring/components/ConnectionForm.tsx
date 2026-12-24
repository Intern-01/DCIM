import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { useDeferredValue, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

import { getItem, getItems } from "@/modules/assets/api";
import { numberOrNull } from "@/modules/settings/api";
import { classLabel } from "@/shared/itemClasses";
import { Button } from "@/shared/ui/Button";
import { Checkbox, Field, Select, TextInput } from "@/shared/ui/Field";

import { AUTH_PROTOCOLS, DEFAULT_PORT, PRIV_PROTOCOLS, PROTOCOLS, SNMP_VERSIONS, protocolLabel, toDeviceWrite } from "../api";
import type { DeviceRow, DeviceTemplate } from "../api";
import type { Connection } from "./useConnection";

const LABELS = { "--label-width": "130px" } as CSSProperties;

/** Text box for a stored secret: blank keeps it, the button clears it. */
function SecretInput({
  id,
  value,
  stored,
  onChange,
}: {
  id: string;
  value: string | null;
  stored: boolean;
  onChange: (v: string | null) => void;
}) {
  const cleared = value === "";
  return (
    <div className="flex items-center gap-2">
      <TextInput
        id={id}
        type="password"
        autoComplete="new-password"
        className="!w-[220px]"
        placeholder={stored && !cleared ? "*** stored" : ""}
        value={value ?? ""}
        onChange={(e) =>
          onChange(e.target.value === "" ? null : e.target.value)
        }
      />
      {stored && value === null ? (
        <Button size="sm" onClick={() => onChange("")}>
          Clear
        </Button>
      ) : null}
      {cleared ? <span className="text-muted">cleared on save</span> : null}
    </div>
  );
}

function readingsText(template: DeviceTemplate | undefined, protocol: string) {
  if (!template) return "—";
  if (template.readings.length === 0) return "None in this model";
  if (!template.protocols.includes(protocol)) return `None for ${protocolLabel(protocol)}`;
  return template.readings.join(", ");
}

interface ConnectionFormProps {
  /** What is typed; without it the saved device shows as text. */
  connection: Connection;
  /** The saved device; null for a new one. */
  device: DeviceRow | null;
  /** The asset whose page this is, which a new device belongs to; without it the form asks for the item. */
  itemName?: string;
}

function Section({ children }: { children: ReactNode }) {
  return (
    <div className="form-horizontal form-card form-rows" style={LABELS}>
      {children}
    </div>
  );
}

/** Connection settings in two columns; view mode is the same form read as text. */
export function ConnectionForm({ connection, device, itemName }: ConnectionFormProps) {
  const { draft, set, err, template, index, setIndex } = connection;
  const editing = draft !== null;
  const isNew = device === null;
  const form = draft ?? (device ? toDeviceWrite(device) : null);
  if (!form) return null;
  const snmp = form.protocol === "snmp";
  const v3 = snmp && form.snmpVersion === "v3";
  const num = (text: string) => numberOrNull(text);
  return (
    <fieldset
      disabled={!editing}
      className={clsx("connect-form", editing ? "form-typing" : "view")}
    >
      <div className="connect-column">
        <Section>
          <div className="form-section">Device</div>
          <Field label="Item" required error={err("itemId")}>
            {(id) =>
              isNew && itemName === undefined ? (
                <ItemPicker
                  id={id}
                  value={form.itemId}
                  onChange={(v) => set("itemId", v)}
                />
              ) : (
                <TextInput
                  id={id}
                  value={device?.itemName ?? itemName ?? ""}
                  disabled
                  readOnly
                />
              )
            }
          </Field>
          <Field label="Protocol" required error={err("protocol")}>
            {(id) => (
              <Select
                id={id}
                value={form.protocol}
                onChange={(e) => {
                  const p = e.target.value;
                  set("protocol", p);
                  set("port", DEFAULT_PORT[p] ?? form.port);
                  if (p === "snmp" && !form.snmpVersion)
                    set("snmpVersion", "v2c");
                }}
              >
                {PROTOCOLS.map((p) => (
                  <option key={p} value={p}>
                    {protocolLabel(p)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Host" required error={err("host")}>
            {(id) => (
              <TextInput
                id={id}
                value={form.host}
                maxLength={253}
                placeholder="IP address or name"
                onChange={(e) => set("host", e.target.value)}
              />
            )}
          </Field>
          <Field label="Port" required error={err("port")}>
            {(id) => (
              <TextInput
                id={id}
                type="number"
                min={1}
                max={65535}
                className="!w-[120px]"
                value={form.port}
                onChange={(e) => set("port", num(e.target.value) ?? 0)}
              />
            )}
          </Field>
          <span />
          <div>
            <Checkbox
              label="Enabled (polled)"
              checked={form.enabled}
              onChange={(e) => set("enabled", e.target.checked)}
            />
          </div>
        </Section>

        <Section>
          <div className="form-section">Polling</div>
          <Field label="Poll every (s)" required error={err("pollIntervalS")}>
            {(id) => (
              <TextInput
                id={id}
                type="number"
                min={1}
                className="!w-[120px]"
                value={form.pollIntervalS}
                onChange={(e) => set("pollIntervalS", num(e.target.value) ?? 0)}
              />
            )}
          </Field>
          <Field label="Timeout (ms)" required error={err("timeoutMs")}>
            {(id) => (
              <TextInput
                id={id}
                type="number"
                min={100}
                step={100}
                className="!w-[120px]"
                value={form.timeoutMs}
                onChange={(e) => set("timeoutMs", num(e.target.value) ?? 0)}
              />
            )}
          </Field>
          <Field label="Retries" required error={err("retries")}>
            {(id) => (
              <TextInput
                id={id}
                type="number"
                min={0}
                max={5}
                className="!w-[120px]"
                value={form.retries}
                onChange={(e) => set("retries", num(e.target.value) ?? 0)}
              />
            )}
          </Field>
        </Section>
      </div>

      <Section>
        <div className="form-section">{protocolLabel(form.protocol)}</div>
        {snmp ? (
          <>
            <Field label="Version" required error={err("snmpVersion")}>
              {(id) => (
                <Select
                  id={id}
                  className="!w-[120px]"
                  value={form.snmpVersion ?? "v2c"}
                  onChange={(e) => set("snmpVersion", e.target.value)}
                >
                  {SNMP_VERSIONS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {v3 ? (
              <>
                <Field label="User" required error={err("v3User")}>
                  {(id) => (
                    <TextInput
                      id={id}
                      className="!w-[220px]"
                      value={form.v3User ?? ""}
                      onChange={(e) => set("v3User", e.target.value)}
                    />
                  )}
                </Field>
                <Field label="Auth protocol" error={err("v3AuthProto")}>
                  {(id) => (
                    <Select
                      id={id}
                      className="!w-[120px]"
                      value={form.v3AuthProto ?? ""}
                      onChange={(e) =>
                        set("v3AuthProto", e.target.value || null)
                      }
                    >
                      <option value="">None</option>
                      {AUTH_PROTOCOLS.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Auth password" error={err("v3AuthSecret")}>
                  {(id) => (
                    <SecretInput
                      id={id}
                      value={form.v3AuthSecret}
                      stored={device?.hasV3AuthSecret ?? false}
                      onChange={(v) => set("v3AuthSecret", v)}
                    />
                  )}
                </Field>
                <Field label="Privacy protocol" error={err("v3PrivProto")}>
                  {(id) => (
                    <Select
                      id={id}
                      className="!w-[120px]"
                      value={form.v3PrivProto ?? ""}
                      onChange={(e) =>
                        set("v3PrivProto", e.target.value || null)
                      }
                    >
                      <option value="">None</option>
                      {PRIV_PROTOCOLS.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Privacy password" error={err("v3PrivSecret")}>
                  {(id) => (
                    <SecretInput
                      id={id}
                      value={form.v3PrivSecret}
                      stored={device?.hasV3PrivSecret ?? false}
                      onChange={(v) => set("v3PrivSecret", v)}
                    />
                  )}
                </Field>
              </>
            ) : (
              <Field label="Community" error={err("community")}>
                {(id) => (
                  <SecretInput
                    id={id}
                    value={form.community}
                    stored={device?.hasCommunity ?? false}
                    onChange={(v) => set("community", v)}
                  />
                )}
              </Field>
            )}
          </>
        ) : null}
        {form.protocol === "modbus" ? (
          <Field label="Unit id" required error={err("modbusUnitId")}>
            {(id) => (
              <TextInput
                id={id}
                type="number"
                min={0}
                max={255}
                className="!w-[120px]"
                value={form.modbusUnitId ?? ""}
                onChange={(e) => set("modbusUnitId", num(e.target.value))}
              />
            )}
          </Field>
        ) : null}
        {form.protocol === "bacnet" ? (
          <Field
            label="Device instance"
            required
            error={err("bacnetDeviceInstance")}
          >
            {(id) => (
              <TextInput
                id={id}
                type="number"
                min={0}
                max={4194302}
                className="!w-[140px]"
                value={form.bacnetDeviceInstance ?? ""}
                onChange={(e) =>
                  set("bacnetDeviceInstance", num(e.target.value))
                }
              />
            )}
          </Field>
        ) : null}
      </Section>
      {isNew ? (
        <div className="connect-readings form-horizontal form-card form-rows" style={LABELS}>
          <div className="form-section">Readings from the model</div>
          <Field label="Number {n}" required={template?.needsIndex} error={err("index")}>
            {(id) => (
              <TextInput
                id={id}
                type="number"
                min={0}
                className="!w-[120px]"
                placeholder="—"
                disabled={!template?.needsIndex}
                value={template?.needsIndex ? index : ""}
                onChange={(e) => setIndex(e.target.value)}
              />
            )}
          </Field>
          <span className="control-label">Readings</span>
          <div>{readingsText(template, form.protocol)}</div>
        </div>
      ) : null}
    </fieldset>
  );
}

/** Item search + select for a new device. */
function ItemPicker({
  id,
  value,
  onChange,
}: {
  id: string;
  value: number;
  onChange: (id: number) => void;
}) {
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search.trim());
  const query = {
    search: deferred,
    itemClass: "",
    status: "",
    locationId: null,
    page: 1,
    pageSize: 50,
    sort: "name",
  };
  const items = useQuery({
    queryKey: ["items", "list", query],
    queryFn: ({ signal }) => getItems(query, signal),
    enabled: deferred.length > 0,
    meta: { silent: true },
  });
  const chosen = useQuery({
    queryKey: ["items", "detail", value],
    queryFn: ({ signal }) => getItem(value, signal),
    enabled: value > 0,
  });
  const options = items.data?.items ?? [];
  return (
    <div className="flex flex-col gap-1">
      <TextInput
        aria-label="Find item"
        placeholder="Name, serial, asset tag, IP"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <Select
        id={id}
        value={value || ""}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
      >
        <option value="">
          {deferred ? `${options.length} found` : "Type to search"}
        </option>
        {chosen.data && !options.some((o) => o.id === value) ? (
          <option value={chosen.data.id}>{chosen.data.name}</option>
        ) : null}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name} ({classLabel(o.itemClass)}
            {o.cabinetName ? `, ${o.cabinetName}` : ""})
          </option>
        ))}
      </Select>
    </div>
  );
}
