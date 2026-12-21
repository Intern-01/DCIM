import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { CSSProperties } from "react";
import { toast } from "sonner";

import { fieldError, formLine, numberOrNull } from "@/modules/settings/api";
import { ApiError } from "@/shared/api/apiFetch";
import { Button } from "@/shared/ui/Button";
import { Checkbox, Field, Select, TextInput } from "@/shared/ui/Field";
import { Modal } from "@/shared/ui/Modal";

import { ADDRESS_HINT, DATA_TYPES, MONITORING_KEY, POINT_ROLES, createPoint, updatePoint } from "../api";
import type { PointRow, PointWrite } from "../api";

const SHOWN = ["name", "role", "address", "dataType", "scale", "offset", "unit", "logIntervalS", "enabled"];
const LABELS = { "--label-width": "110px" } as CSSProperties;

/** Data types that apply to each protocol (the drivers refuse the others). */
export const TYPES_FOR: Record<string, ReadonlyArray<string>> = {
  snmp: ["int32", "uint32", "int16", "uint16", "counter", "gauge", "float32", "real", "enum"],
  modbus: ["int16", "uint16", "int32", "uint32", "float32", "enum"],
  bacnet: ["real", "enum"],
};

interface Draft {
  name: string;
  role: string;
  address: string;
  dataType: string;
  scale: string;
  offset: string;
  unit: string;
  logIntervalS: string;
  enabled: boolean;
}

function toDraft(p: PointRow | null, protocol: string): Draft {
  return {
    name: p?.name ?? "",
    role: p?.role ?? "",
    address: p?.address ?? "",
    dataType: p?.dataType ?? (TYPES_FOR[protocol] ?? DATA_TYPES)[0]!,
    scale: String(p?.scale ?? 1),
    offset: String(p?.offset ?? 0),
    unit: p?.unit ?? "",
    logIntervalS: String(p?.logIntervalS ?? 60),
    enabled: p?.enabled ?? true,
  };
}

/** Add or change one monitoring point of a device. */
export function PointDialog({ deviceId, protocol, point, onClose }: { deviceId: number; protocol: string; point: PointRow | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [d, setD] = useState<Draft>(() => toDraft(point, protocol));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const err = (k: string) => fieldError(errors, k);
  const types = TYPES_FOR[protocol] ?? DATA_TYPES;

  const save = useMutation({
    mutationFn: () => {
      const body: PointWrite = {
        deviceConnectionId: deviceId,
        name: d.name.trim(),
        role: d.role.trim(),
        address: d.address.trim(),
        dataType: d.dataType,
        scale: numberOrNull(d.scale) ?? 1,
        offset: numberOrNull(d.offset) ?? 0,
        unit: d.unit.trim() || null,
        logIntervalS: numberOrNull(d.logIntervalS) ?? 60,
        enabled: d.enabled,
        itemId: point?.itemId ?? null,
      };
      return point ? updatePoint(point.id, body) : createPoint(body);
    },
    onSuccess: (saved) => {
      toast.success(`${saved.name} saved`);
      void queryClient.invalidateQueries({ queryKey: MONITORING_KEY });
      void queryClient.invalidateQueries({ queryKey: ["points"] });
      onClose();
    },
    onError: (error) => {
      setErrors(error instanceof ApiError ? error.fieldErrors : {});
      setFormError(formLine(error, SHOWN));
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={point ? `Edit point ${point.name}` : "New point"}
      width={540}
      footer={
        <>
          {formError ? (
            <span className="help-error mr-auto !mt-0" role="alert">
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
      <form
        className="form-horizontal"
        style={LABELS}
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Name" required error={err("name")}>
          {(id) => <TextInput id={id} value={d.name} maxLength={100} onChange={(e) => set("name", e.target.value)} />}
        </Field>
        <Field label="Role" required error={err("role")}>
          {(id) => (
            <>
              <TextInput id={id} list="point-roles" value={d.role} maxLength={50} onChange={(e) => set("role", e.target.value)} />
              <datalist id="point-roles">
                {POINT_ROLES.map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <Field label="Address" required error={err("address")}>
          {(id) => (
            <>
              <TextInput id={id} value={d.address} maxLength={200} onChange={(e) => set("address", e.target.value)} />
              <div className="text-muted mt-1 text-[12px]">{ADDRESS_HINT[protocol]}</div>
            </>
          )}
        </Field>
        <Field label="Data type" required error={err("dataType")}>
          {(id) => (
            <Select id={id} value={d.dataType} onChange={(e) => set("dataType", e.target.value)}>
              {types.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Scale" error={err("scale")}>
          {(id) => <TextInput id={id} type="number" step="any" className="!w-[140px]" value={d.scale} onChange={(e) => set("scale", e.target.value)} />}
        </Field>
        <Field label="Offset" error={err("offset")}>
          {(id) => <TextInput id={id} type="number" step="any" className="!w-[140px]" value={d.offset} onChange={(e) => set("offset", e.target.value)} />}
        </Field>
        <Field label="Unit" error={err("unit")}>
          {(id) => <TextInput id={id} className="!w-[140px]" value={d.unit} maxLength={20} onChange={(e) => set("unit", e.target.value)} />}
        </Field>
        <Field label="Log every (s)" error={err("logIntervalS")}>
          {(id) => <TextInput id={id} type="number" min={1} className="!w-[140px]" value={d.logIntervalS} onChange={(e) => set("logIntervalS", e.target.value)} />}
        </Field>
        <span />
        <div>
          <Checkbox label="Enabled" checked={d.enabled} onChange={(e) => set("enabled", e.target.checked)} />
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
