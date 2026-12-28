import { mdiArrowDown, mdiArrowUp, mdiPlus } from "@mdi/js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import { ApiError, errorMessage } from "@/shared/api/apiFetch";
import { humanize } from "@/shared/format";
import { ITEM_CLASSES, classLabel } from "@/shared/itemClasses";
import { DataTable } from "@/shared/table/DataTable";
import type { DataColumn } from "@/shared/table/DataTable";
import { usePage } from "@/shared/table/usePage";
import { TickButtons, useTicks } from "@/shared/table/useTicks";
import { Box } from "@/shared/ui/Box";
import { Button, ButtonGroup } from "@/shared/ui/Button";
import { DeleteDialog } from "@/shared/ui/DeleteDialog";
import { Checkbox, Field, Select, TextArea, TextInput } from "@/shared/ui/Field";
import { InfoRow } from "@/shared/ui/InfoTable";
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
const CRUMBS = [{ label: "Custom fields" }];
type View = "fields" | "lists" | "required";

/** Which of the three tables is shown; kept in the address. */
function ViewSwitch() {
  const [params, setParams] = useSearchParams();
  return (
    <ButtonGroup<View>
      label="Table"
      value={viewOf(params)}
      options={[{ value: "fields", label: "Custom fields" }, { value: "lists", label: "Pick-lists" }, { value: "required", label: "Required fields" }]}
      onChange={(view) => setParams(view === "fields" ? {} : { view }, { replace: true })}
    />
  );
}

const viewOf = (params: URLSearchParams): View => {
  const view = params.get("view");
  return view === "lists" || view === "required" ? view : "fields";
};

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

const NO_FIELDS: CustomField[] = [];

function CustomFieldsView() {
  const list = useQuery({ queryKey: customFieldsKey, queryFn: ({ signal }) => getCustomFields(signal), meta: { silent: true } });
  const fields = list.data ?? NO_FIELDS;
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<CustomField | "new" | null>(null);
  const [removing, setRemoving] = useState<ReadonlyArray<CustomField> | null>(null);
  const nextOrder = Math.max(0, ...fields.map((f) => f.displayOrder)) + 1;
  const q = search.trim().toLowerCase();
  const shown = fields.filter((f) => !q || f.label.toLowerCase().includes(q));
  const { page, ...paging } = usePage(q);
  const ticks = useTicks(shown, (f) => f.label);

  const columns: ReadonlyArray<DataColumn<CustomField>> = [
    ticks.column,
    { id: "order", header: "Order", numeric: true, width: 60, hideable: false, cell: (f) => f.displayOrder },
    {
      id: "label", header: "Label", hideable: false,
      cell: (f) => (
        <button
          type="button"
          className="link"
          onClick={(e) => {
            e.stopPropagation();
            setEditing(f);
          }}
        >
          {f.label}
        </button>
      ),
    },
    { id: "type", header: "Type", hideable: false, cell: (f) => FIELD_TYPE_LABEL[f.fieldType] ?? f.fieldType },
    { id: "options", header: "Options", hideable: false, cell: (f) => (f.options.length > 0 ? f.options.join(", ") : "—") },
    { id: "classes", header: "Item classes", hideable: false, cell: (f) => (f.itemClasses.length === 0 ? "All" : f.itemClasses.map(classLabel).join(", ")) },
    { id: "required", header: "Required", hideable: false, cell: (f) => (f.isRequired ? "Yes" : "—") },
    { id: "unique", header: "Unique", hideable: false, cell: (f) => (f.isUnique ? "Yes" : "—") },
    { id: "items", header: "Items", numeric: true, hideable: false, cell: (f) => f.usedBy.toLocaleString("en-GB") },
  ];

  return (
    <SettingsFrame
      fill
      crumbs={CRUMBS}
      tools={
        <Button variant="primary" icon={mdiPlus} onClick={() => setEditing("new")}>
          Add field
        </Button>
      }
    >
      <Box flush primary className="power-fill" bodyClassName="report-table">
        <DataTable
          fill
          label="Custom fields"
          columns={columns}
          rows={shown.slice((page - 1) * paging.pageSize, page * paging.pageSize)}
          rowKey={(f) => f.id}
          total={shown.length}
          page={page}
          {...paging}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error) : null}
          emptyLabel="No custom fields"
          onRowClick={ticks.toggle}
          toolbar={
            <>
              <ViewSwitch />
              <TickButtons picked={ticks.picked} onEdit={setEditing} onDelete={setRemoving} onClear={ticks.clear}>
                <TextInput type="search" className="auto ml-3 !w-[200px]" aria-label="Search" placeholder="Field" value={search} onChange={(e) => setSearch(e.target.value)} />
              </TickButtons>
            </>
          }
        />
      </Box>
      {editing ? <FieldDialog key={editing === "new" ? "new" : editing.id} field={editing === "new" ? null : editing} nextOrder={nextOrder} onClose={() => setEditing(null)} /> : null}
      {removing ? (
        <DeleteDialog one="custom field" many="custom fields" rows={removing.map((f) => ({ id: f.id, name: f.label }))} remove={deleteCustomField} queryKey={customFieldsKey} onClose={() => setRemoving(null)}>
          <InfoRow label="Values removed">{removing.reduce((sum, f) => sum + f.usedBy, 0).toLocaleString("en-GB")}</InfoRow>
        </DeleteDialog>
      ) : null}
    </SettingsFrame>
  );
}

// ---------------------------------------------------------------- pick-lists
function ValueDialog({ row, listType, onClose }: { row: PicklistValue | null; listType: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState(row?.value ?? "");
  const [missing, setMissing] = useState(false);
  const save = useMutation({
    mutationFn: () => (row ? updatePicklist(row.id, { listType, value: value.trim() }) : createPicklist({ listType, value: value.trim() })),
    onSuccess: async () => {
      toast.success(row ? "Value saved" : "Value added");
      await queryClient.invalidateQueries({ queryKey: picklistsKey });
      onClose();
    },
  });
  const submit = () => {
    if (!value.trim()) setMissing(true);
    else if (!save.isPending) save.mutate();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={row ? "Edit value" : "Add value"}
      width={460}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={submit}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="form-horizontal"
        style={{ "--label-width": "80px" } as CSSProperties}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="List">{() => <div className="pt-[6px]">{humanize(listType)}</div>}</Field>
        <Field label="Value" required error={missing ? "Enter a value." : undefined}>
          {(id) => (
            <TextInput
              id={id}
              autoFocus
              value={value}
              invalid={missing}
              onChange={(e) => {
                setValue(e.target.value);
                setMissing(false);
              }}
            />
          )}
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function PicklistsView() {
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: picklistsKey, queryFn: ({ signal }) => getPicklists(signal), meta: { silent: true } });
  const all = list.data;
  const types = useMemo(() => [...new Set([...LIST_TYPES, ...(all ?? []).map((p) => p.listType)])], [all]);
  const [listType, setListType] = useState("customer");
  const [editing, setEditing] = useState<PicklistValue | "new" | null>(null);
  const [removing, setRemoving] = useState<ReadonlyArray<PicklistValue> | null>(null);
  const values = (all ?? []).filter((p) => p.listType === listType);
  const { page, ...paging } = usePage(listType);
  const ticks = useTicks(values, (v) => v.value);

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
    onSettled: () => queryClient.invalidateQueries({ queryKey: picklistsKey }),
  });
  // the one that is ticked can move; it stays ticked, so it can move on
  const at = ticks.picked.length === 1 ? values.findIndex((v) => v.id === ticks.picked[0]!.id) : -1;

  const columns: ReadonlyArray<DataColumn<PicklistValue>> = [
    ticks.column,
    { id: "no", header: "#", numeric: true, width: 50, hideable: false, cell: (v) => <span className="text-muted">{values.indexOf(v) + 1}</span> },
    {
      id: "value", header: "Value", hideable: false,
      cell: (v) => (
        <button
          type="button"
          className="link"
          onClick={(e) => {
            e.stopPropagation();
            setEditing(v);
          }}
        >
          {v.value}
        </button>
      ),
    },
  ];

  return (
    <SettingsFrame
      fill
      crumbs={CRUMBS}
      tools={
        <Button variant="primary" icon={mdiPlus} onClick={() => setEditing("new")}>
          Add value
        </Button>
      }
    >
      <Box flush primary className="power-fill" bodyClassName="report-table">
        <DataTable
          fill
          label="Pick-list values"
          columns={columns}
          rows={values.slice((page - 1) * paging.pageSize, page * paging.pageSize)}
          rowKey={(v) => v.id}
          total={values.length}
          page={page}
          {...paging}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error) : null}
          emptyLabel="No values"
          onRowClick={ticks.toggle}
          toolbar={
            <>
              <ViewSwitch />
              <label className="control-label ml-2" htmlFor="picklist-type">
                List
              </label>
              <Select id="picklist-type" className="auto" value={listType} onChange={(e) => setListType(e.target.value)}>
                {types.map((t) => (
                  <option key={t} value={t}>
                    {humanize(t)}
                  </option>
                ))}
              </Select>
              <TickButtons
                picked={ticks.picked}
                onEdit={setEditing}
                onDelete={setRemoving}
                onClear={ticks.clear}
                before={
                  <>
                    <Button icon={mdiArrowUp} disabled={at <= 0 || move.isPending} onClick={() => move.mutate({ index: at, by: -1 })}>
                      Up
                    </Button>
                    <Button icon={mdiArrowDown} disabled={at < 0 || at === values.length - 1 || move.isPending} onClick={() => move.mutate({ index: at, by: 1 })}>
                      Down
                    </Button>
                  </>
                }
              />
            </>
          }
        />
      </Box>
      {editing ? <ValueDialog key={editing === "new" ? "new" : editing.id} row={editing === "new" ? null : editing} listType={listType} onClose={() => setEditing(null)} /> : null}
      {removing ? <DeleteDialog one="value" many="values" rows={removing.map((v) => ({ id: v.id, name: v.value }))} remove={deletePicklist} queryKey={picklistsKey} onClose={() => setRemoving(null)} /> : null}
    </SettingsFrame>
  );
}

// ---------------------------------------------------------------- required fields
/** Unsaved ticks per class; a class is absent until one of its boxes changes. */
type RequiredDraft = Record<string, string[]>;

function RequiredFieldsView({ draft, setDraft }: { draft: RequiredDraft; setDraft: (next: RequiredDraft) => void }) {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, error } = useQuery({ queryKey: requiredFieldsKey, queryFn: ({ signal }) => getRequiredFields(signal), meta: { silent: true } });
  const current = (itemClass: string) => draft[itemClass] ?? data?.byClass[itemClass] ?? [];
  const changed = Object.keys(draft);

  const toggle = (itemClass: string, field: string) => {
    const now = current(itemClass);
    const next = now.includes(field) ? now.filter((f) => f !== field) : [...now, field];
    const saved = data?.byClass[itemClass] ?? [];
    const same = next.length === saved.length && next.every((f) => saved.includes(f));
    const { [itemClass]: _, ...rest } = draft;
    setDraft(same ? rest : { ...rest, [itemClass]: next });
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
    <SettingsFrame
      fill
      crumbs={CRUMBS}
      tools={
        <>
          <Button disabled={changed.length === 0 || save.isPending} onClick={() => setDraft({})}>
            Revert
          </Button>
          <Button variant="primary" busy={save.isPending} disabled={changed.length === 0} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <Box flush primary className="power-fill" bodyClassName="report-table">
        <div className="flex flex-none items-center px-[16px] py-[12px]">
          <ViewSwitch />
        </div>
        <div className="table-scroll">
          <table className="table table-hover table-sticky matrix" aria-label="Required fields">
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
                  <td colSpan={CLASSES.length + 1} className="table-empty" role={isError ? "alert" : undefined}>
                    {isLoading ? "Loading…" : isError ? errorMessage(error) : "—"}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Box>
    </SettingsFrame>
  );
}

/** Settings › Custom fields: admin-defined item fields, the pick-list values and the built-in fields that are mandatory per item class. One table at a time. */
export function CustomFieldsPage() {
  const [params] = useSearchParams();
  // unsaved ticks stay while another table is looked at
  const [draft, setDraft] = useState<RequiredDraft>({});
  const view = viewOf(params);
  if (view === "lists") return <PicklistsView />;
  if (view === "required") return <RequiredFieldsView draft={draft} setDraft={setDraft} />;
  return <CustomFieldsView />;
}
