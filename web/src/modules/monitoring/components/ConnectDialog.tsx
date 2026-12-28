import { mdiChevronDown, mdiChevronRight } from "@mdi/js";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { toast } from "sonner";

import { getItem, itemKey, placedItems } from "@/modules/assets/api";
import { fieldError, formLine, numberOrNull } from "@/modules/settings/api";
import { ApiError } from "@/shared/api/apiFetch";
import { Button } from "@/shared/ui/Button";
import { Checkbox, Field, Select, TextInput } from "@/shared/ui/Field";
import { Icon } from "@/shared/ui/Icon";
import { Modal } from "@/shared/ui/Modal";

import { AUTH_PROTOCOLS, DEFAULT_PORT, PRIV_PROTOCOLS, PROTOCOLS, SNMP_VERSIONS, allDevices, createDevice, deviceBody, devicePointsKey, deviceTemplate, getDevicePoints, protocolLabel, toDeviceWrite, updateDevice } from "../api";
import type { DeviceRow, DeviceTemplate, DeviceWrite } from "../api";
import { connectChoices } from "../connectChoices";
import { useDeviceRefresh } from "../useDeviceActions";
import { useReadingEdits } from "../useReadingEdits";
import { ReadingFields } from "./ReadingFields";

/** Edit a device, connect this asset, or connect one that is still to be chosen. */
export type ConnectStart = { device: DeviceRow } | { itemId: number } | { rackId: number | null };

const LABELS = { "--label-width": "112px" } as CSSProperties;
const MORE = ["pollIntervalS", "timeoutMs", "retries", "enabled"];
const SHOWN = [
  "itemId", "protocol", "host", "port", "snmpVersion", "community", "v3User", "v3AuthProto", "v3AuthSecret", "v3PrivProto", "v3PrivSecret",
  "modbusUnitId", "bacnetDeviceInstance", "index", ...MORE,
];
const READING_FIELDS = ["name", "role", "address", "dataType", "scale", "offset", "unit", "logIntervalS"];
const TABS = [
  { key: "connection", label: "Connection" },
  { key: "readings", label: "Readings" },
] as const;
const NEW_DEVICE: DeviceWrite = {
  itemId: 0, protocol: "snmp", host: "", port: 161, snmpVersion: "v2c", community: null,
  v3User: null, v3AuthProto: null, v3AuthSecret: null, v3PrivProto: null, v3PrivSecret: null,
  modbusUnitId: 1, bacnetDeviceInstance: null, pollIntervalS: 30, timeoutMs: 3000, retries: 1, enabled: true,
};

function readingsText(template: DeviceTemplate | undefined, protocol: string) {
  if (!template) return "—";
  if (template.readings.length === 0) return "None in this model";
  return template.protocols.includes(protocol) ? template.readings.join(", ") : `None for ${protocolLabel(protocol)}`;
}

/** Text box for a stored secret: blank keeps it, the button clears it. */
function SecretInput({ id, label, value, stored, onChange }: { id?: string; label?: string; value: string | null; stored: boolean; onChange: (v: string | null) => void }) {
  const cleared = value === "";
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <TextInput
        id={id}
        aria-label={label}
        type="password"
        autoComplete="new-password"
        className="min-w-0 flex-1"
        placeholder={cleared ? "Cleared on save" : stored ? "*** stored" : ""}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}
      />
      {stored && value === null ? (
        <Button size="sm" onClick={() => onChange("")}>
          Clear
        </Button>
      ) : null}
    </div>
  );
}

/**
 * The one pop-up for the connection of a device, on the Monitoring page and on an asset.
 * A new device gets the readings of its model in the same step; the readings of a connected one are on the second tab.
 */
export function ConnectDialog({ start, onClose, onSaved }: { start: ConnectStart; onClose: () => void; onSaved: (saved: DeviceRow) => void }) {
  const device = "device" in start ? start.device : null;
  const givenId = device?.itemId ?? ("itemId" in start ? start.itemId : null);
  const refresh = useDeviceRefresh();

  const [typed, setTyped] = useState<DeviceWrite>(() => (device ? toDeviceWrite(device) : { ...NEW_DEVICE, itemId: givenId ?? 0 }));
  const [ownProtocol, setOwnProtocol] = useState(false);
  const [index, setIndex] = useState("");
  const [more, setMore] = useState(false);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("connection");
  const [failed, setFailed] = useState<string | null>(null);
  const err = (k: string) => fieldError(errors, k);

  const placed = useQuery({ ...placedItems(), enabled: givenId === null });
  const devices = useQuery({ ...allDevices, enabled: givenId === null });
  const given = useQuery({ queryKey: itemKey(givenId ?? 0), queryFn: ({ signal }) => getItem(givenId!, signal), enabled: givenId !== null && device === null, meta: { silent: true } });
  const rackId = "rackId" in start ? start.rackId : null;
  const groups = useMemo(() => (placed.data && devices.data ? connectChoices(placed.data.items, devices.data, rackId) : null), [placed.data, devices.data, rackId]);

  const template = useQuery({ ...deviceTemplate(typed.itemId), enabled: device === null && typed.itemId > 0 }).data;
  // until a protocol is chosen by hand, the one the model's addresses are written for
  const fits = template?.protocols ?? [];
  const wanted = fits[0];
  const form =
    wanted && !ownProtocol && !fits.includes(typed.protocol)
      ? { ...typed, protocol: wanted, port: typed.port === DEFAULT_PORT[typed.protocol] ? (DEFAULT_PORT[wanted] ?? typed.port) : typed.port }
      : typed;
  const set = (changes: Partial<DeviceWrite>) => setTyped({ ...form, ...changes });
  const num = (text: string) => numberOrNull(text);
  const v3 = form.protocol === "snmp" && form.snmpVersion === "v3";

  const points = useQuery({ queryKey: devicePointsKey(device?.id ?? 0), queryFn: ({ signal }) => getDevicePoints(device!.id, signal), enabled: device !== null, meta: { silent: true } });
  const edits = useReadingEdits(points.data ?? []);
  const connectionChanged = device === null || JSON.stringify(form) !== JSON.stringify(toDeviceWrite(device));

  const sending = useRef<string | null>(null);
  const saveAll = async (d: DeviceRow) => {
    const failing = (key: string | null) => (sending.current = key);
    // first what goes: the protocol can only change when no reading is left
    await edits.saveRemoved(failing);
    const saved = connectionChanged ? await updateDevice(d.id, deviceBody(form)) : d;
    await edits.saveRest(d.id, failing);
    return { ...saved, pointCount: edits.count };
  };
  const save = useMutation({
    mutationFn: () => (device ? saveAll(device) : createDevice(deviceBody(form), numberOrNull(index))),
    onSuccess: (saved) => {
      toast.success(device ? `${saved.itemName} saved` : `${saved.itemName} connected`);
      refresh();
      onClose();
      onSaved(saved);
    },
    onError: (error) => {
      const fields = error instanceof ApiError ? error.fieldErrors : {};
      const reading = sending.current;
      setErrors(fields);
      setFailed(reading);
      setFormError(formLine(error, reading ? READING_FIELDS : SHOWN));
      if (device) {
        setTab(reading ? "readings" : "connection");
        if (reading) edits.choose(reading);
        refresh(); // what was sent before it is saved
      }
      if (reading === null && MORE.some((k) => fieldError(fields, k))) setMore(true);
    },
  });

  const number = (key: "pollIntervalS" | "timeoutMs" | "retries", label: string, min: number, max?: number) => (
    <Field label={label} required error={err(key)}>
      {(id) => <TextInput id={id} type="number" min={min} max={max} className="!w-[120px]" value={form[key]} onChange={(e) => set({ [key]: num(e.target.value) ?? 0 })} />}
    </Field>
  );

  const ready = form.itemId > 0 && form.host.trim() !== "" && (device === null || connectionChanged || edits.changed);

  return (
    <Modal
      open
      onClose={onClose}
      title={device ? `Edit ${device.itemName}` : "Connect device"}
      width={600}
      footer={
        <>
          {formError ? (
            <span className="help-error mr-auto !mt-0" role="alert">
              {formError}
            </span>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} disabled={!ready} onClick={() => save.mutate()}>
            {device ? "Save" : "Connect"}
          </Button>
        </>
      }
    >
      {device ? (
        <div className="nav-tabs connect-tabs" role="tablist" aria-label="Device">
          {TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? "active" : undefined} onClick={() => setTab(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
      ) : null}
      <form
        className={device ? "connect-form" : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !save.isPending) save.mutate();
        }}
      >
        {tab === "readings" ? (
          <ReadingFields edits={edits} protocol={form.protocol} loading={points.data === undefined} err={(k) => (failed !== null && failed === edits.current?.key ? err(k) : undefined)} labels={LABELS} />
        ) : (
          <div className="form-horizontal" style={LABELS}>
            <Field label="Device" required error={err("itemId")}>
              {(id) =>
                givenId !== null ? (
                  <TextInput id={id} value={device?.itemName ?? given.data?.name ?? ""} disabled readOnly />
                ) : (
                  <Select id={id} value={form.itemId || ""} disabled={!groups} onChange={(e) => set({ itemId: Number(e.target.value) || 0 })}>
                    <option value="">{groups ? "Choose device" : "Loading…"}</option>
                    {groups?.map((g) => (
                      <optgroup key={g.label} label={g.label}>
                        {g.items.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </Select>
                )
              }
            </Field>
            <Field label="Protocol" required error={err("protocol") ?? err("snmpVersion")}>
              {(id) => (
                <div className="connect-pair">
                  <Select
                    id={id}
                    value={form.protocol}
                    onChange={(e) => {
                      const protocol = e.target.value;
                      setOwnProtocol(true);
                      set({ protocol, port: DEFAULT_PORT[protocol] ?? form.port, snmpVersion: form.snmpVersion ?? "v2c", modbusUnitId: form.modbusUnitId ?? 1 });
                    }}
                  >
                    {PROTOCOLS.map((p) => (
                      <option key={p} value={p}>
                        {protocolLabel(p)}
                      </option>
                    ))}
                  </Select>
                  {form.protocol === "snmp" ? (
                    <Select aria-label="SNMP version" value={form.snmpVersion ?? "v2c"} onChange={(e) => set({ snmpVersion: e.target.value })}>
                      {SNMP_VERSIONS.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </Select>
                  ) : null}
                </div>
              )}
            </Field>
            <Field label="IP address" required error={err("host") ?? err("port")}>
              {(id) => (
                <div className="connect-pair">
                  <TextInput id={id} value={form.host} maxLength={253} placeholder="IP address or name" onChange={(e) => set({ host: e.target.value })} />
                  <label className="connect-port">
                    Port
                    <TextInput type="number" min={1} max={65535} value={form.port || ""} onChange={(e) => set({ port: num(e.target.value) ?? 0 })} />
                  </label>
                </div>
              )}
            </Field>
            {form.protocol === "snmp" && !v3 ? (
              <Field label="Community" error={err("community")}>
                {(id) => <SecretInput id={id} value={form.community} stored={device?.hasCommunity ?? false} onChange={(community) => set({ community })} />}
              </Field>
            ) : null}
            {v3 ? (
              <>
                <Field label="User" required error={err("v3User")}>
                  {(id) => <TextInput id={id} value={form.v3User ?? ""} onChange={(e) => set({ v3User: e.target.value })} />}
                </Field>
                <Field label="Authentication" error={err("v3AuthProto") ?? err("v3AuthSecret")}>
                  {(id) => (
                    <div className="connect-secret">
                      <Select id={id} value={form.v3AuthProto ?? ""} onChange={(e) => set({ v3AuthProto: e.target.value || null })}>
                        <option value="">None</option>
                        {AUTH_PROTOCOLS.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </Select>
                      <SecretInput label="Authentication password" value={form.v3AuthSecret} stored={device?.hasV3AuthSecret ?? false} onChange={(v3AuthSecret) => set({ v3AuthSecret })} />
                    </div>
                  )}
                </Field>
                <Field label="Encryption" error={err("v3PrivProto") ?? err("v3PrivSecret")}>
                  {(id) => (
                    <div className="connect-secret">
                      <Select id={id} value={form.v3PrivProto ?? ""} onChange={(e) => set({ v3PrivProto: e.target.value || null })}>
                        <option value="">None</option>
                        {PRIV_PROTOCOLS.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </Select>
                      <SecretInput label="Encryption password" value={form.v3PrivSecret} stored={device?.hasV3PrivSecret ?? false} onChange={(v3PrivSecret) => set({ v3PrivSecret })} />
                    </div>
                  )}
                </Field>
              </>
            ) : null}
            {form.protocol === "modbus" ? (
              <Field label="Unit ID" required error={err("modbusUnitId")}>
                {(id) => <TextInput id={id} type="number" min={0} max={255} className="!w-[120px]" value={form.modbusUnitId ?? ""} onChange={(e) => set({ modbusUnitId: num(e.target.value) })} />}
              </Field>
            ) : null}
            {form.protocol === "bacnet" ? (
              <Field label="Device instance" required error={err("bacnetDeviceInstance")}>
                {(id) => (
                  <TextInput id={id} type="number" min={0} max={4194302} className="!w-[120px]" value={form.bacnetDeviceInstance ?? ""} onChange={(e) => set({ bacnetDeviceInstance: num(e.target.value) })} />
                )}
              </Field>
            ) : null}
            {template?.needsIndex ? (
              <Field label="Device number" required error={err("index")}>
                {(id) => <TextInput id={id} type="number" min={0} className="!w-[120px]" value={index} onChange={(e) => setIndex(e.target.value)} />}
              </Field>
            ) : null}
            {device ? null : (
              <>
                <span className="control-label connect-label">Readings</span>
                <div className="connect-readings">{readingsText(template, form.protocol)}</div>
              </>
            )}
            <button type="button" className="connect-more" aria-expanded={more} onClick={() => setMore(!more)}>
              <Icon path={more ? mdiChevronDown : mdiChevronRight} size={18} />
              More settings
            </button>
            {more ? (
              <>
                {number("pollIntervalS", "Read every (s)", 1)}
                {number("timeoutMs", "Timeout (ms)", 100)}
                {number("retries", "Retries", 0, 5)}
                <span />
                <div>
                  <Checkbox label="Enabled" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
                </div>
              </>
            ) : null}
          </div>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
