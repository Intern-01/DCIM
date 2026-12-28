import type { CSSProperties } from "react";

import { Button } from "@/shared/ui/Button";
import { Checkbox, Field, Select, TextInput } from "@/shared/ui/Field";

import { ADDRESS_HINT, DATA_TYPES, POINT_ROLES, TYPES_FOR } from "../api";
import type { ReadingEdits } from "../useReadingEdits";

/** Readings in the pop-up of a device: choose one, and its fields are below. */
export function ReadingFields({ edits, protocol, loading, err, labels }: { edits: ReadingEdits; protocol: string; loading: boolean; err: (key: string) => string | undefined; labels: CSSProperties }) {
  const { rows, current } = edits;
  const d = current?.draft;
  const types = TYPES_FOR[protocol] ?? DATA_TYPES;
  const text = (r: (typeof rows)[number]) => `${r.draft.name.trim() || "New reading"}${r.removed ? "  (removed on save)" : ""}`;
  return (
    <div className="form-horizontal" style={labels}>
      <Field label="Reading">
        {(id) => (
          <div className="reading-pick">
            <Select id={id} value={current?.key ?? ""} disabled={!current} onChange={(e) => edits.choose(e.target.value)}>
              {current ? null : <option value="">{loading ? "Loading…" : "No readings"}</option>}
              {rows.map((r) => (
                <option key={r.key} value={r.key}>
                  {text(r)}
                </option>
              ))}
            </Select>
            <Button disabled={loading} onClick={() => edits.add(protocol)}>
              Add
            </Button>
            <Button disabled={!current} onClick={current?.removed ? edits.keep : edits.remove}>
              {current?.removed ? "Keep" : "Remove"}
            </Button>
          </div>
        )}
      </Field>
      {current && d ? (
        <fieldset key={current.key} disabled={current.removed} className="contents">
          <Field label="Name" required error={err("name")}>
            {(id) => <TextInput id={id} value={d.name} maxLength={100} onChange={(e) => edits.set({ name: e.target.value })} />}
          </Field>
          <Field label="Role" required error={err("role")}>
            {(id) => (
              <>
                <TextInput id={id} list="point-roles" value={d.role} maxLength={50} onChange={(e) => edits.set({ role: e.target.value })} />
                <datalist id="point-roles">
                  {POINT_ROLES.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label="Address" required error={err("address")}>
            {(id) => <TextInput id={id} value={d.address} maxLength={200} title={ADDRESS_HINT[protocol]} placeholder={ADDRESS_HINT[protocol]} onChange={(e) => edits.set({ address: e.target.value })} />}
          </Field>
          <Field label="Data type" required error={err("dataType")}>
            {(id) => (
              <Select id={id} value={d.dataType} onChange={(e) => edits.set({ dataType: e.target.value })}>
                {types.includes(d.dataType) ? null : <option value={d.dataType}>{d.dataType}</option>}
                {types.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Scale" error={err("scale") ?? err("offset")}>
            {(id) => (
              <div className="reading-pair">
                <TextInput id={id} type="number" step="any" value={d.scale} onChange={(e) => edits.set({ scale: e.target.value })} />
                <label>
                  Offset
                  <TextInput type="number" step="any" value={d.offset} onChange={(e) => edits.set({ offset: e.target.value })} />
                </label>
              </div>
            )}
          </Field>
          <Field label="Unit" error={err("unit") ?? err("logIntervalS")}>
            {(id) => (
              <div className="reading-pair">
                <TextInput id={id} value={d.unit} maxLength={20} onChange={(e) => edits.set({ unit: e.target.value })} />
                <label>
                  Log every (s)
                  <TextInput type="number" min={1} value={d.logIntervalS} onChange={(e) => edits.set({ logIntervalS: e.target.value })} />
                </label>
              </div>
            )}
          </Field>
          <span />
          <div>
            <Checkbox label="Enabled" checked={d.enabled} onChange={(e) => edits.set({ enabled: e.target.checked })} />
          </div>
        </fieldset>
      ) : null}
    </div>
  );
}
