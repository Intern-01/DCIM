import { mdiArrowDown, mdiArrowUp, mdiCheck, mdiClose, mdiDeleteOutline, mdiPencil, mdiPlus } from "@mdi/js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { toast } from "sonner";

import { ApiError, errorMessage } from "@/shared/api/apiFetch";
import { humanize } from "@/shared/format";
import { ITEM_CLASSES, classLabel } from "@/shared/itemClasses";
import { Box } from "@/shared/ui/Box";
import { Button, ToolButton } from "@/shared/ui/Button";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { Checkbox, Field, Select, TextArea, TextInput } from "@/shared/ui/Field";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { Modal } from "@/shared/ui/Modal";

import {
  FIELD_TYPES, FIELD_TYPE_LABEL, createCustomField, createPicklist, customFieldsKey, deleteCustomField, deletePicklist, fieldError, formLine,
  getCustomFields, getPicklists, getRequiredFields, picklistsKey, putRequiredFields, requiredFieldsKey, updateCustomField, updatePicklist,
} from "../api";
import type { CustomField, CustomFieldWrite, PicklistValue } from "../api";
import { SettingsFrame } from "../SettingsFrame";

const CLASSES = Object.keys(ITEM_CLASSES);
/** Item fields that are filled from a pick-list. */
const LIST_TYPES = ["customer", "department", "function", "vendor"];

// ---------------------------------------------------------------- custom fields
function FieldDialog({ field, nextOrder, onClose }: { field: CustomField | null; nextOrder: number; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [label, setLabel] = useState(field?.label ?? "");
  const [fieldType, setFieldType] = useState(field?.fieldType ?? "text");
  const [options, setOptions] = useState((field?.options ?? []).join("\n"));
  const [classes, setClasses] = useState<string[]>(field?.itemClasses ?? []);
  const [isRequired, setRequired] = useState(field?.isRequired ?? false);
  const [isUnique, setUnique] = useState(field?.isUnique ?? false);
  const [displayOrder, setOrder] = useState(String(field?.displayOrder ?? nextOrder));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const err = (key: string) => fieldError(errors, key);
  const isList = fieldType === "select" || fieldType === "multiselect";
  const canBeUnique = fieldType === "text" || fieldType === "number";

  const save = useMutation({
    mutationFn: () => {
      const body: CustomFieldWrite = {
        label: label.trim(), fieldType, options: isList ? options.split("\n").map((o) => o.trim()).filter(Boolean) : [], itemClasses: classes,
        isRequired: fieldType === "checkbox" ? false : isRequired, isUnique: canBeUnique && isUnique, displayOrder: Number(displayOrder) || 0,
      };
      return field ? updateCustomField(field.id, body) : createCustomField(body);
    },
    onMutate: () => {
      setErrors({});
      setFormError(null);
    },
    onSuccess: async () => {
      toast.success(field ? "Custom field saved" : "Custom field added");
      await queryClient.invalidateQueries({ queryKey: customFieldsKey });
      onClose();
    },
    onError: (error) => {
      setFormError(formLine(error, ["label", "fieldType", "options", "itemClasses", "isUnique", "isRequired", "displayOrder"]));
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
      title={field ? "Edit custom field" : "Add custom field"}
      width={620}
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
      <form className="form-horizontal" style={{ "--label-width": "120px" } as CSSProperties} onSubmit={submit}>
        <Field label="Label" required error={err("label")}>
          {(id) => <TextInput id={id} autoFocus value={label} invalid={Boolean(err("label"))} onChange={(e) => setLabel(e.target.value)} />}
        </Field>
        <Field label="Type" required error={err("fieldType")}>
          {(id) => (
            <Select id={id} className="!w-[200px]" value={fieldType} onChange={(e) => setFieldType(e.target.value)}>
              {FIELD_TYPES.map((t) => (
                <option key={t} value={t}>
                  {FIELD_TYPE_LABEL[t]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {isList ? (
          <Field label="Options" required error={err("options")}>
            {(id) => <TextArea id={id} rows={5} placeholder="One option per line" value={options} invalid={Boolean(err("options"))} onChange={(e) => setOptions(e.target.value)} />}
          </Field>
        ) : null}
        <Field label="Item classes" error={err("itemClasses")}>
          {() => (
            <div className="grid grid-cols-3 gap-x-[12px] gap-y-[5px] pt-[5px]">
              <Checkbox label="All classes" checked={classes.length === 0} onChange={() => setClasses([])} />
              {CLASSES.map((c) => (
                <Checkbox
                  key={c}
                  label={classLabel(c)}
                  checked={classes.includes(c)}
                  onChange={(e) => setClasses(e.target.checked ? [...classes, c] : classes.filter((x) => x !== c))}
                />
              ))}
            </div>
          )}
        </Field>
        <Field label="Rules" error={err("isUnique") ?? err("isRequired")}>
          {() => (
            <div className="flex gap-[18px] pt-[5px]">
              <Checkbox label="Required" checked={fieldType !== "checkbox" && isRequired} disabled={fieldType === "checkbox"} onChange={(e) => setRequired(e.target.checked)} />
              <Checkbox label="Unique" checked={canBeUnique && isUnique} disabled={!canBeUnique} onChange={(e) => setUnique(e.target.checked)} />
            </div>
          )}
        </Field>
        <Field label="Display order" error={err("displayOrder")}>
          {(id) => <TextInput id={id} type="number" className="!w-[100px]" value={displayOrder} onChange={(e) => setOrder(e.target.value)} />}
        </Field>
        {field ? <Field label="Items with a value">{() => <div className="pt-[6px]">{field.usedBy.toLocaleString("en-GB")}</div>}</Field> : null}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function CustomFieldsBox() {
  const queryClient = useQueryClient();
  const { data: fields, isLoading, isError, error } = useQuery({ queryKey: customFieldsKey, queryFn: ({ signal }) => getCustomFields(signal), meta: { silent: true } });
  const [editing, setEditing] = useState<CustomField | "new" | null>(null);
  const [removing, setRemoving] = useState<CustomField | null>(null);
  const remove = useMutation({
    mutationFn: (id: number) => deleteCustomField(id),
    onSuccess: async () => {
      toast.success("Custom field deleted");
      setRemoving(null);
      await queryClient.invalidateQueries({ queryKey: customFieldsKey });
    },
    onError: () => setRemoving(null),
  });
  const nextOrder = Math.max(0, ...(fields ?? []).map((f) => f.displayOrder)) + 1;

  return (
    <Box
      primary
      flush
      title="Custom fields"
      tools={
        <Button size="sm" variant="primary" icon={mdiPlus} onClick={() => setEditing("new")}>
          Add field
        </Button>
      }
    >
      <table className="table table-hover">
        <thead>
          <tr>
            <th className="num" style={{ width: 60 }}>Order</th>
            <th>Label</th>
            <th>Type</th>
            <th>Options</th>
            <th>Item classes</th>
            <th>Required</th>
            <th>Unique</th>
            <th className="num">Items</th>
            <th style={{ width: 76 }} />
          </tr>
        </thead>
        <tbody>
          {(fields ?? []).map((f) => (
            <tr key={f.id}>
              <td className="num">{f.displayOrder}</td>
              <td>
                <button type="button" className="link" onClick={() => setEditing(f)}>
                  {f.label}
                </button>
              </td>
              <td>{FIELD_TYPE_LABEL[f.fieldType] ?? f.fieldType}</td>
              <td>{f.options.length > 0 ? f.options.join(", ") : "—"}</td>
              <td>{f.itemClasses.length === 0 ? "All" : f.itemClasses.map(classLabel).join(", ")}</td>
              <td>{f.isRequired ? "Yes" : "—"}</td>
              <td>{f.isUnique ? "Yes" : "—"}</td>
              <td className="num">{f.usedBy.toLocaleString("en-GB")}</td>
              <td className="actions">
                <ToolButton icon={mdiPencil} label={`Edit ${f.label}`} onClick={() => setEditing(f)} />
                <ToolButton icon={mdiDeleteOutline} label={`Delete ${f.label}`} onClick={() => setRemoving(f)} />
              </td>
            </tr>
          ))}
          {!fields || fields.length === 0 ? (
            <tr>
              <td colSpan={9} className="table-empty" role={isError ? "alert" : undefined}>
                {isLoading ? "Loading…" : isError ? errorMessage(error) : "No custom fields"}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>

      {editing ? <FieldDialog key={editing === "new" ? "new" : editing.id} field={editing === "new" ? null : editing} nextOrder={nextOrder} onClose={() => setEditing(null)} /> : null}
      <ConfirmDialog open={removing !== null} title="Delete custom field" busy={remove.isPending} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing.id)}>
        <InfoTable>
          <InfoRow label="Field">{removing?.label}</InfoRow>
          <InfoRow label="Type">{FIELD_TYPE_LABEL[removing?.fieldType ?? ""]}</InfoRow>
          <InfoRow label="Values removed">{removing?.usedBy.toLocaleString("en-GB")} item(s)</InfoRow>
        </InfoTable>
      </ConfirmDialog>
    </Box>
  );
}

// ---------------------------------------------------------------- pick-lists
function PicklistsBox() {
  const queryClient = useQueryClient();
  const { data: all, isLoading } = useQuery({ queryKey: picklistsKey, queryFn: ({ signal }) => getPicklists(signal), meta: { silent: true } });
  const types = useMemo(() => [...new Set([...LIST_TYPES, ...(all ?? []).map((p) => p.listType)])], [all]);
  const [listType, setListType] = useState("customer");
  const [value, setValue] = useState("");
  const [editing, setEditing] = useState<{ id: number; value: string } | null>(null);
  const values = (all ?? []).filter((p) => p.listType === listType);
  const refresh = () => queryClient.invalidateQueries({ queryKey: picklistsKey });

  const add = useMutation({
    mutationFn: () => createPicklist({ listType, value: value.trim() }),
    onSuccess: async () => {
      setValue("");
      await refresh();
    },
  });
  const rename = useMutation({
    mutationFn: (row: { id: number; value: string }) => updatePicklist(row.id, { listType, value: row.value.trim() }),
    onSuccess: async () => {
      setEditing(null);
      await refresh();
    },
  });
  const remove = useMutation({ mutationFn: (id: number) => deletePicklist(id), onSuccess: refresh });
  // Swap the sort order with the neighbour; equal orders are spread first so the swap always shows.
  const move = useMutation({
    mutationFn: async ({ index, by }: { index: number; by: -1 | 1 }) => {
      const order = values.map((v) => v.id);
      const [moved] = order.splice(index, 1);
      if (moved === undefined) return;
      order.splice(index + by, 0, moved);
      const byId = new Map(values.map((v) => [v.id, v] as const));
      await Promise.all(
        order.map((id, i) => {
          const row = byId.get(id) as PicklistValue;
          return row.sortOrder === i + 1 ? null : updatePicklist(id, { listType, value: row.value, sortOrder: i + 1 });
        }),
      );
    },
    onSettled: refresh,
  });
  const busy = move.isPending || remove.isPending;

  return (
    <Box
      flush
      title="Pick-lists"
      tools={
        <>
          <label className="control-label" htmlFor="picklist-type">
            List
          </label>
          <Select
            id="picklist-type"
            className="auto"
            value={listType}
            onChange={(e) => {
              setListType(e.target.value);
              setEditing(null);
            }}
          >
            {types.map((t) => (
              <option key={t} value={t}>
                {humanize(t)}
              </option>
            ))}
          </Select>
        </>
      }
    >
      <table className="table table-edit">
        <thead>
          <tr>
            <th className="num" style={{ width: 44 }}>#</th>
            <th>Value</th>
            <th style={{ width: 132 }} />
          </tr>
        </thead>
        <tbody>
          {values.map((v, index) => (
            <tr key={v.id}>
              <td className="num text-muted">{index + 1}</td>
              {editing?.id === v.id ? (
                <>
                  <td>
                    <TextInput
                      aria-label="Value"
                      autoFocus
                      value={editing.value}
                      onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && editing.value.trim()) rename.mutate(editing);
                        if (e.key === "Escape") setEditing(null);
                      }}
                    />
                  </td>
                  <td className="actions">
                    <ToolButton icon={mdiCheck} label="Save value" disabled={!editing.value.trim() || rename.isPending} onClick={() => rename.mutate(editing)} />
                    <ToolButton icon={mdiClose} label="Cancel" onClick={() => setEditing(null)} />
                  </td>
                </>
              ) : (
                <>
                  <td>{v.value}</td>
                  <td className="actions">
                    <ToolButton icon={mdiArrowUp} label={`Move ${v.value} up`} disabled={index === 0 || busy} onClick={() => move.mutate({ index, by: -1 })} />
                    <ToolButton icon={mdiArrowDown} label={`Move ${v.value} down`} disabled={index === values.length - 1 || busy} onClick={() => move.mutate({ index, by: 1 })} />
                    <ToolButton icon={mdiPencil} label={`Rename ${v.value}`} onClick={() => setEditing({ id: v.id, value: v.value })} />
                    <ToolButton icon={mdiDeleteOutline} label={`Delete ${v.value}`} disabled={busy} onClick={() => remove.mutate(v.id)} />
                  </td>
                </>
              )}
            </tr>
          ))}
          {values.length === 0 ? (
            <tr>
              <td colSpan={3} className="table-empty">
                {isLoading ? "Loading…" : "No values"}
              </td>
            </tr>
          ) : null}
        </tbody>
        <tfoot>
          <tr>
            <td />
            <td>
              <TextInput
                aria-label={`New ${humanize(listType)} value`}
                placeholder="New value"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && value.trim() && !add.isPending) add.mutate();
                }}
              />
            </td>
            <td className="actions">
              <Button size="sm" icon={mdiPlus} busy={add.isPending} disabled={!value.trim()} onClick={() => add.mutate()}>
                Add
              </Button>
            </td>
          </tr>
        </tfoot>
      </table>
    </Box>
  );
}

// ---------------------------------------------------------------- required fields
function RequiredFieldsBox() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: requiredFieldsKey, queryFn: ({ signal }) => getRequiredFields(signal), meta: { silent: true } });
  // Unsaved ticks per class; a class is absent until one of its boxes changes.
  const [draft, setDraft] = useState<Record<string, string[]>>({});
  const current = (itemClass: string) => draft[itemClass] ?? data?.byClass[itemClass] ?? [];
  const changed = Object.keys(draft);

  const toggle = (itemClass: string, field: string) => {
    const now = current(itemClass);
    const next = now.includes(field) ? now.filter((f) => f !== field) : [...now, field];
    const saved = data?.byClass[itemClass] ?? [];
    const same = next.length === saved.length && next.every((f) => saved.includes(f));
    setDraft((old) => {
      const copy = { ...old };
      if (same) delete copy[itemClass];
      else copy[itemClass] = next;
      return copy;
    });
  };

  const save = useMutation({
    mutationFn: () => Promise.all(changed.map((c) => putRequiredFields(c, draft[c] ?? []))),
    onSuccess: async () => {
      toast.success("Required fields saved");
      await queryClient.invalidateQueries({ queryKey: requiredFieldsKey });
      setDraft({});
    },
  });

  return (
    <Box
      flush
      title="Required fields"
      footer={
        <div className="flex items-center gap-2">
          <Button variant="primary" busy={save.isPending} disabled={changed.length === 0} onClick={() => save.mutate()}>
            Save
          </Button>
          {changed.length > 0 ? <Button onClick={() => setDraft({})}>Revert</Button> : null}
        </div>
      }
    >
      <div className="overflow-x-auto">
        <table className="table table-bordered table-hover matrix">
          <thead>
            <tr>
              <th>Field</th>
              {CLASSES.map((c) => (
                <th key={c}>{classLabel(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(data?.fields ?? []).map((f) => (
              <tr key={f.name}>
                <th scope="row">{f.label}</th>
                {CLASSES.map((c) => (
                  <td key={c}>
                    <input type="checkbox" aria-label={`${f.label} required for ${classLabel(c)}`} checked={current(c).includes(f.name)} onChange={() => toggle(c, f.name)} />
                  </td>
                ))}
              </tr>
            ))}
            {!data ? (
              <tr>
                <td colSpan={CLASSES.length + 1} className="table-empty">
                  {isLoading ? "Loading…" : "—"}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </Box>
  );
}

/** Settings › Custom fields: admin-defined item fields, the pick-list values and the built-in fields that are mandatory per item class. */
export function CustomFieldsPage() {
  return (
    <SettingsFrame crumbs={[{ label: "Custom fields" }]}>
      <CustomFieldsBox />
      <div className="mt-[15px] grid grid-cols-[minmax(320px,3fr)_minmax(0,9fr)] items-start gap-[15px]">
        <PicklistsBox />
        <RequiredFieldsBox />
      </div>
    </SettingsFrame>
  );
}
