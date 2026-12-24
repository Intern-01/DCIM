import { mdiContentCopy, mdiDeleteOutline, mdiPlus, mdiUpload } from "@mdi/js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";

import { ApiError, apiUrl, errorMessage } from "@/shared/api/apiFetch";
import { humanize } from "@/shared/format";
import { ITEM_CLASSES, classLabel } from "@/shared/itemClasses";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { Field, Select, TextInput } from "@/shared/ui/Field";
import { Icon } from "@/shared/ui/Icon";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { StatusBadge } from "@/shared/ui/Status";

import {
  DATA_TYPES, MOUNTINGS, createMake, createModel, deleteModel, deleteModelImage, fieldError, formLine, getMakes, getModel, getPointTemplates,
  getPortTemplates, isPast, makesKey, modelKey, numberOrNull, putPointTemplates, putPortTemplates, textOrNull, updateModel, uploadModelImage,
} from "../api";
import { POINT_ROLES } from "@/modules/monitoring/api";
import type { Face, Model, ModelWrite, PointTemplate, PowerPortTemplate } from "../api";
import { RowsEditor } from "../components/RowsEditor";
import type { RowsColumn } from "../components/RowsEditor";
import { SettingsFrame } from "../SettingsFrame";

const LABEL_WIDTH = { "--label-width": "128px" } as CSSProperties;
const text = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v));

// ---------------------------------------------------------------- model form
/** A model, or a new one: empty, or filled in from `source` (which keeps its part number and end of life to itself). */
function ModelForm({ model, source = null }: { model: Model | null; source?: Model | null }) {
  const from = model ?? source;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const makes = useQuery({ queryKey: makesKey, queryFn: ({ signal }) => getMakes(signal) });
  const [f, setF] = useState({
    makeId: text(from?.makeId),
    name: from?.name ?? "",
    partNumber: text(model?.partNumber),
    endOfLife: text(model?.endOfLife),
    itemClass: from?.itemClass ?? "server",
    mounting: from?.mounting ?? "rackable",
    ruHeight: text(from?.ruHeight),
    fullDepth: (from?.fullDepth ?? true) ? "yes" : "no",
    totalU: text(from?.totalU ?? 42),
    heightMm: text(from?.heightMm),
    widthMm: text(from?.widthMm),
    depthMm: text(from?.depthMm),
    weightKg: text(from?.weightKg),
    nameplateW: text(from?.nameplateW),
    typicalW: text(from?.typicalW),
    psuCount: text(from?.psuCount),
  });
  const [newMake, setNewMake] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => setF((old) => ({ ...old, [key]: e.target.value }));
  const err = (key: string) => fieldError(errors, key);

  const isCabinet = f.itemClass === "cabinet";
  const mounting = isCabinet ? "free_standing" : f.mounting;
  const hasRu = mounting === "rackable" || mounting === "shelf";

  const addMake = useMutation({
    mutationFn: () => createMake((newMake ?? "").trim()),
    onSuccess: async (make) => {
      await queryClient.invalidateQueries({ queryKey: makesKey });
      setF((old) => ({ ...old, makeId: String(make.id) }));
      setNewMake(null);
    },
  });

  const save = useMutation({
    mutationFn: () => {
      const body: ModelWrite = {
        makeId: Number(f.makeId) || 0, name: f.name.trim(), partNumber: textOrNull(f.partNumber), endOfLife: textOrNull(f.endOfLife), itemClass: f.itemClass, mounting,
        ruHeight: hasRu ? numberOrNull(f.ruHeight) : null, fullDepth: hasRu && f.fullDepth === "yes", totalU: isCabinet ? numberOrNull(f.totalU) : null,
        heightMm: numberOrNull(f.heightMm), widthMm: numberOrNull(f.widthMm), depthMm: numberOrNull(f.depthMm), weightKg: numberOrNull(f.weightKg),
        nameplateW: numberOrNull(f.nameplateW), typicalW: numberOrNull(f.typicalW), psuCount: numberOrNull(f.psuCount),
      };
      return model ? updateModel(model.id, body) : createModel(body, source?.id);
    },
    onMutate: () => {
      setErrors({});
      setFormError(null);
    },
    onSuccess: async (saved) => {
      toast.success(model ? "Model saved" : "Model added");
      await queryClient.invalidateQueries({ queryKey: ["models"] });
      await queryClient.invalidateQueries({ queryKey: makesKey });
      if (!model) navigate(`/settings/models/${saved.id}`, { replace: true });
    },
    onError: (error) => {
      setFormError(formLine(error, Object.keys(f)));
      if (error instanceof ApiError) setErrors(error.fieldErrors);
    },
  });

  const remove = useMutation({
    mutationFn: () => deleteModel(model?.id ?? 0),
    onSuccess: async () => {
      toast.success("Model deleted");
      await queryClient.invalidateQueries({ queryKey: ["models", "list"] });
      await queryClient.invalidateQueries({ queryKey: makesKey });
      navigate("/settings/models", { replace: true });
    },
    onError: () => setRemoving(false),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!save.isPending) save.mutate();
  };
  const number = (key: keyof typeof f, label: string, required = false) => (
    <Field label={label} required={required} error={err(key)}>
      {(id) => <TextInput id={id} type="number" step="any" min="0" className="!w-[120px]" value={f[key]} invalid={Boolean(err(key))} onChange={set(key)} />}
    </Field>
  );

  return (
    <Box
      primary
      title={model ? `${model.makeName} ${model.name}` : "New model"}
      tools={
        model ? <span className="text-muted">Items {model.itemCount.toLocaleString("en-GB")}</span> : source ? <span className="text-muted">{`Copy of ${source.makeName} ${source.name}`}</span> : null
      }
      footer={
        <div className="flex items-center gap-2">
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
          <Link className="btn" to="/settings/models">
            {model ? "Back to list" : "Cancel"}
          </Link>
          {model ? (
            <Link className="btn" to={`/settings/models/new?from=${model.id}`}>
              <Icon path={mdiContentCopy} size={16} />
              Clone
            </Link>
          ) : null}
          {model ? (
            <Button icon={mdiDeleteOutline} disabled={model.itemCount > 0} title={model.itemCount > 0 ? "In use by items" : undefined} onClick={() => setRemoving(true)}>
              Delete
            </Button>
          ) : null}
          {formError ? (
            <span className="help-error !mt-0" role="alert">
              {formError}
            </span>
          ) : null}
        </div>
      }
    >
      <form onSubmit={submit} className="grid grid-cols-2 gap-x-[24px] gap-y-[14px]">
        <button type="submit" hidden />
        <div className="form-horizontal content-start" style={LABEL_WIDTH}>
          <Field label="Make" required error={err("makeId")}>
            {(id) =>
              newMake === null ? (
                <div className="flex gap-2">
                  <Select id={id} value={f.makeId} invalid={Boolean(err("makeId"))} onChange={set("makeId")}>
                    <option value="" />
                    {(makes.data ?? []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </Select>
                  <Button icon={mdiPlus} onClick={() => setNewMake("")}>
                    New
                  </Button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <TextInput
                    id={id}
                    autoFocus
                    placeholder="Make name"
                    value={newMake}
                    onChange={(e) => setNewMake(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (newMake.trim() && !addMake.isPending) addMake.mutate();
                      }
                    }}
                  />
                  <Button busy={addMake.isPending} disabled={!newMake.trim()} onClick={() => addMake.mutate()}>
                    Add
                  </Button>
                  <Button onClick={() => setNewMake(null)}>Cancel</Button>
                </div>
              )
            }
          </Field>
          <Field label="Model" required error={err("name")}>
            {(id) => <TextInput id={id} autoFocus={source !== null} onFocus={source ? (e) => e.target.select() : undefined} value={f.name} invalid={Boolean(err("name"))} onChange={set("name")} />}
          </Field>
          <Field label="Part number" error={err("partNumber")}>
            {(id) => <TextInput id={id} value={f.partNumber} invalid={Boolean(err("partNumber"))} onChange={set("partNumber")} />}
          </Field>
          <Field label="Class" required error={err("itemClass")}>
            {(id) => (
              <Select id={id} className="!w-[180px]" value={f.itemClass} invalid={Boolean(err("itemClass"))} onChange={set("itemClass")}>
                {Object.entries(ITEM_CLASSES).map(([value, c]) => (
                  <option key={value} value={value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Mounting" required error={err("mounting")}>
            {(id) => (
              <Select id={id} className="!w-[180px]" value={mounting} disabled={isCabinet} invalid={Boolean(err("mounting"))} onChange={set("mounting")}>
                {MOUNTINGS.map((m) => (
                  <option key={m} value={m}>
                    {humanize(m)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {hasRu ? number("ruHeight", "Height (RU)", mounting === "rackable") : null}
          {hasRu ? (
            <Field label="Full depth" error={err("fullDepth")}>
              {(id) => (
                <Select id={id} className="!w-[120px]" value={f.fullDepth} onChange={set("fullDepth")}>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </Select>
              )}
            </Field>
          ) : null}
          {isCabinet ? number("totalU", "Total U") : null}
        </div>
        <div className="form-horizontal content-start" style={LABEL_WIDTH}>
          {number("heightMm", "Height (mm)")}
          {number("widthMm", "Width (mm)")}
          {number("depthMm", "Depth (mm)")}
          {number("weightKg", "Weight (kg)")}
          {number("nameplateW", "Nameplate (W)")}
          {number("typicalW", "Typical (W)")}
          {number("psuCount", "Power supplies")}
          <Field label="End of life" error={err("endOfLife")}>
            {(id) => (
              <div className="flex items-center gap-2">
                <TextInput id={id} type="date" className="!w-[160px]" value={f.endOfLife} invalid={Boolean(err("endOfLife"))} onChange={set("endOfLife")} />
                {isPast(f.endOfLife) ? <StatusBadge level="warn">Ended</StatusBadge> : null}
              </div>
            )}
          </Field>
        </div>
      </form>

      <ConfirmDialog open={removing} title="Delete model" busy={remove.isPending} onClose={() => setRemoving(false)} onConfirm={() => remove.mutate()}>
        <InfoTable>
          <InfoRow label="Model">{model ? `${model.makeName} ${model.name}` : ""}</InfoRow>
          <InfoRow label="Class">{classLabel(model?.itemClass ?? "")}</InfoRow>
        </InfoTable>
      </ConfirmDialog>
    </Box>
  );
}

// ---------------------------------------------------------------- images
function ImageSlot({ model, face }: { model: Model; face: Face }) {
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [version, setVersion] = useState(0);
  const has = face === "front" ? model.hasFrontImage : model.hasRearImage;
  const done = async (saved: Model) => {
    queryClient.setQueryData(modelKey(model.id), saved);
    setVersion((v) => v + 1);
    await queryClient.invalidateQueries({ queryKey: ["models", "list"] });
  };
  const upload = useMutation({ mutationFn: (file: File) => uploadModelImage(model.id, face, file), onSuccess: done });
  const remove = useMutation({ mutationFn: () => deleteModelImage(model.id, face), onSuccess: done });

  return (
    <div>
      <div className="control-label mb-[6px]">{humanize(face)}</div>
      <div className="thumb">
        {has ? <img src={`${apiUrl(`/api/models/${model.id}/image`, { face })}&v=${version}`} alt={`${model.name} ${face}`} /> : <span className="text-muted">No image</span>}
      </div>
      <div className="mt-2 flex gap-2">
        <input
          ref={input}
          type="file"
          hidden
          accept=".png,.jpg,.jpeg,image/png,image/jpeg"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) upload.mutate(file);
          }}
        />
        <Button size="sm" icon={mdiUpload} busy={upload.isPending} onClick={() => input.current?.click()}>
          Upload
        </Button>
        {has ? (
          <Button size="sm" icon={mdiDeleteOutline} busy={remove.isPending} onClick={() => remove.mutate()}>
            Remove
          </Button>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- templates
type PointRow = Record<"name" | "role" | "address" | "dataType" | "scale" | "offset" | "unit" | "defaultLow" | "defaultHigh" | "defaultSeverity", string>;
type PortRow = Record<"kind" | "portIndex" | "name" | "connector", string>;

const POINT_COLUMNS: ReadonlyArray<RowsColumn<PointRow>> = [
  { key: "name", header: "Point" },
  { key: "role", header: "Role", width: 170, list: "point-roles" },
  { key: "address", header: "Address", width: 190 },
  { key: "dataType", header: "Data type", width: 100, type: "select", options: DATA_TYPES.map((d) => ({ value: d, label: d })) },
  { key: "scale", header: "Scale", width: 80, type: "number" },
  { key: "offset", header: "Offset", width: 80, type: "number" },
  { key: "unit", header: "Unit", width: 70 },
  { key: "defaultLow", header: "Low limit", width: 90, type: "number" },
  { key: "defaultHigh", header: "High limit", width: 90, type: "number" },
  { key: "defaultSeverity", header: "Severity", width: 105, type: "select", optional: true, options: [{ value: "warning", label: "Warning" }, { value: "critical", label: "Critical" }] },
];

const PORT_COLUMNS: ReadonlyArray<RowsColumn<PortRow>> = [
  { key: "kind", header: "Kind", width: 110, type: "select", options: [{ value: "inlet", label: "Inlet" }, { value: "outlet", label: "Outlet" }] },
  { key: "portIndex", header: "No.", width: 80, type: "number" },
  { key: "name", header: "Port" },
  { key: "connector", header: "Connector", width: 200 },
];

const pointRow = (t: PointTemplate): PointRow => ({
  name: t.name, role: t.role, address: t.address, dataType: t.dataType, scale: text(t.scale), offset: text(t.offset), unit: text(t.unit),
  defaultLow: text(t.defaultLow), defaultHigh: text(t.defaultHigh), defaultSeverity: text(t.defaultSeverity),
});
const portRow = (t: PowerPortTemplate): PortRow => ({ kind: t.kind, portIndex: text(t.portIndex), name: t.name, connector: text(t.connector) });

/** Server keys look like "[2].address"; the editor wants "2.address". Errors without a row go to the form line. */
export function rowErrors(error: unknown): { cells: Record<string, string>; form: string | null } {
  const cells: Record<string, string> = {};
  let form: string | null = null;
  if (error instanceof ApiError) {
    for (const [key, messages] of Object.entries(error.fieldErrors)) {
      const m = /^\[(\d+)\]\.(\w+)$/.exec(key);
      if (m?.[1] && m[2] && messages[0]) cells[`${m[1]}.${m[2]}`] = messages[0];
      else form = messages[0] ?? form;
    }
  }
  return { cells, form: form ?? (Object.keys(cells).length > 0 ? "Check the marked cells" : errorMessage(error)) };
}

function TemplateBox<T extends Record<string, string>>({ title, columns, initial, newRow, onSave, addLabel, emptyLabel }: {
  title: string;
  columns: ReadonlyArray<RowsColumn<T>>;
  initial: T[];
  newRow: (rows: T[]) => T;
  onSave: (rows: T[]) => Promise<T[]>;
  addLabel: string;
  emptyLabel: string;
}) {
  const [rows, setRows] = useState<T[]>(initial);
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<{ cells: Record<string, string>; form: string | null }>({ cells: {}, form: null });
  const save = useMutation({
    mutationFn: () => onSave(rows),
    onMutate: () => setErrors({ cells: {}, form: null }),
    onSuccess: (saved) => {
      setRows(saved);
      setDirty(false);
      toast.success(`${title} saved`);
    },
    onError: (error) => setErrors(rowErrors(error)),
  });

  return (
    <Box title={title} flush className="mt-[15px]" tools={<span className="text-muted">{rows.length}</span>}>
      <RowsEditor
        columns={columns}
        rows={rows}
        errors={errors.cells}
        addLabel={addLabel}
        emptyLabel={emptyLabel}
        newRow={() => newRow(rows)}
        onChange={(next) => {
          setRows(next);
          setDirty(true);
        }}
        footer={
          <>
            <Button size="sm" variant="primary" busy={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>
              Save
            </Button>
            {dirty ? (
              <Button
                size="sm"
                onClick={() => {
                  setRows(initial);
                  setDirty(false);
                  setErrors({ cells: {}, form: null });
                }}
              >
                Revert
              </Button>
            ) : null}
            {errors.form ? (
              <span className="help-error !mt-0" role="alert">
                {errors.form}
              </span>
            ) : null}
          </>
        }
      />
    </Box>
  );
}

function Templates({ model }: { model: Model }) {
  const queryClient = useQueryClient();
  const points = useQuery({ queryKey: [...modelKey(model.id), "points"], queryFn: ({ signal }) => getPointTemplates(model.id, signal) });
  const ports = useQuery({ queryKey: [...modelKey(model.id), "ports"], queryFn: ({ signal }) => getPortTemplates(model.id, signal) });

  return (
    <>
      <datalist id="point-roles">
        {[...POINT_ROLES, "other"].map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      {points.data ? (
        <TemplateBox<PointRow>
          key={`points:${points.dataUpdatedAt}`}
          title="Monitoring points"
          columns={POINT_COLUMNS}
          initial={points.data.map(pointRow)}
          addLabel="Add point"
          emptyLabel="No points"
          newRow={() => ({ name: "", role: "other", address: "", dataType: "uint16", scale: "1", offset: "0", unit: "", defaultLow: "", defaultHigh: "", defaultSeverity: "" })}
          onSave={async (rows) => {
            const saved = await putPointTemplates(
              model.id,
              rows.map((r) => ({
                name: r.name, role: r.role.trim(), address: r.address, dataType: r.dataType, scale: r.scale.trim() === "" ? 1 : Number(r.scale),
                offset: r.offset.trim() === "" ? 0 : Number(r.offset), unit: textOrNull(r.unit), defaultLow: numberOrNull(r.defaultLow),
                defaultHigh: numberOrNull(r.defaultHigh), defaultSeverity: textOrNull(r.defaultSeverity),
              })),
            );
            queryClient.setQueryData([...modelKey(model.id), "points"], saved);
            return saved.map(pointRow);
          }}
        />
      ) : null}
      {ports.data ? (
        <TemplateBox<PortRow>
          key={`ports:${ports.dataUpdatedAt}`}
          title="Power ports"
          columns={PORT_COLUMNS}
          initial={ports.data.map(portRow)}
          addLabel="Add port"
          emptyLabel="No power ports"
          newRow={(rows) => {
            const kind = rows[rows.length - 1]?.kind ?? "inlet";
            const next = Math.max(0, ...rows.filter((r) => r.kind === kind).map((r) => Number(r.portIndex) || 0)) + 1;
            return { kind, portIndex: String(next), name: `${kind === "inlet" ? "PSU" : "Outlet "}${next}`, connector: rows[rows.length - 1]?.connector ?? "" };
          }}
          onSave={async (rows) => {
            const saved = await putPortTemplates(
              model.id,
              rows.map((r) => ({ kind: r.kind, portIndex: Number(r.portIndex), name: r.name, connector: textOrNull(r.connector) })),
            );
            queryClient.setQueryData([...modelKey(model.id), "ports"], saved);
            return saved.map(portRow);
          }}
        />
      ) : null}
    </>
  );
}

/** Settings › Models › one model: specification, front and rear pictures, and the point and power-port templates new items copy. */
export function ModelEditPage() {
  const { id } = useParams();
  const isNew = id === "new";
  const modelId = isNew ? 0 : Number(id);
  const [params] = useSearchParams();
  const sourceId = isNew ? Number(params.get("from")) || 0 : 0;
  const source = useQuery({ queryKey: modelKey(sourceId), queryFn: ({ signal }) => getModel(sourceId, signal), enabled: sourceId > 0, meta: { silent: true } });
  const query = useQuery({ queryKey: modelKey(modelId), queryFn: ({ signal }) => getModel(modelId, signal), enabled: modelId > 0, meta: { silent: true } });
  const model = query.data ?? null;

  return (
    <SettingsFrame crumbs={[{ label: "Models", to: "/settings/models" }, { label: isNew ? "New model" : model ? `${model.makeName} ${model.name}` : "Model" }]}>
      {isNew && (sourceId === 0 || source.data) ? (
        <ModelForm key={`new/${sourceId}`} model={null} source={source.data} />
      ) : model ? (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)_360px] items-start gap-[15px]">
            <ModelForm key={model.id} model={model} />
            <Box title="Images" tools={<span className="text-muted">PNG or JPEG, 2 MB</span>}>
              <div className="grid grid-cols-2 gap-[12px]">
                <ImageSlot model={model} face="front" />
                <ImageSlot model={model} face="rear" />
              </div>
            </Box>
          </div>
          <Templates model={model} />
        </>
      ) : (
        <Box>
          <div className="table-empty" role={query.isError || source.isError ? "alert" : undefined}>
            {query.isError || source.isError ? errorMessage(query.error ?? source.error) : "Loading…"}
          </div>
        </Box>
      )}
    </SettingsFrame>
  );
}
