import { mdiContentCopy, mdiDeleteOutline, mdiMenuDown, mdiPencil } from "@mdi/js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import dayjs from "dayjs";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Workspace } from "@/app/layout/AppLayout";
import { flattenLocations, useLocationScope, useLocationTree } from "@/app/layout/locations";
import { fieldError, formLine, getCustomFields, getModels, getRows, numberOrNull } from "@/modules/settings/api";
import type { CustomField } from "@/modules/settings/api";
import { useCan } from "@/shared/api/session";
import { ApiError, errorMessage } from "@/shared/api/apiFetch";
import { formatDateTime, humanize } from "@/shared/format";
import { ITEM_CLASSES, classLabel } from "@/shared/itemClasses";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { Checkbox, Field, Select, TextArea, TextInput } from "@/shared/ui/Field";
import { Icon } from "@/shared/ui/Icon";
import { Modal } from "@/shared/ui/Modal";
import { PageHeader } from "@/shared/ui/PageHeader";
import { StatusBadge } from "@/shared/ui/Status";

import { POWER_CLASSES, RAILS, SENSOR_POSITIONS, STATUSES, cloneItem, createItem, deleteItem, getItem, getItems, itemKey, toWrite, updateItem } from "../api";
import type { CustomValues, Item } from "../api";
import { Datalists } from "../components/Datalists";
import { AttachmentsTab, HistoryTab, MonitoringTab, PowerTab } from "../components/ItemTabs";
import type { TabKey } from "../components/ItemTabs";
import { RackBox } from "../components/RackBox";
import { SHOWN_FIELDS, bodyFrom, fitFor, formFrom } from "../itemForm";
import type { ItemForm, NewItemDefaults, TextKey } from "../itemForm";
import { listId } from "../usePicklists";

const LABELS = { "--label-width": "128px" } as CSSProperties;

/** "2025-03-01" → "01-Mar-2025". */
const formatDate = (iso: string) => (iso ? dayjs(iso).format("DD-MMM-YYYY") : "—");

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="form-horizontal content-start" style={LABELS}>
      <div className="form-section">{title}</div>
      {children}
    </div>
  );
}

/** Text shown in a field's place (values that come from the model or the server). */
function Plain({ children }: { children: ReactNode }) {
  return <div className="min-h-[30px] pt-[6px]">{children}</div>;
}

// ---------------------------------------------------------------- custom fields
function CustomFieldInput({ def, value, onChange, error }: { def: CustomField; value: CustomValues[string] | undefined; onChange: (v: CustomValues[string]) => void; error?: string }) {
  const text = value === null || value === undefined ? "" : String(value);
  return (
    <Field label={def.label} required={def.isRequired} error={error}>
      {(id) => {
        switch (def.fieldType) {
          case "textarea":
            return <TextArea id={id} rows={3} value={text} invalid={Boolean(error)} onChange={(e) => onChange(e.target.value)} />;
          case "number":
            return <TextInput id={id} type="number" step="any" className="!w-[160px]" value={text} invalid={Boolean(error)} onChange={(e) => onChange(e.target.value)} />;
          case "date":
            return <TextInput id={id} type="date" className="!w-[160px]" value={text} invalid={Boolean(error)} onChange={(e) => onChange(e.target.value)} />;
          case "checkbox":
            return (
              <div className="pt-[6px]">
                <Checkbox id={id} label="Yes" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
              </div>
            );
          case "select":
            return (
              <Select id={id} value={text} invalid={Boolean(error)} onChange={(e) => onChange(e.target.value)}>
                <option value="" />
                {def.options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </Select>
            );
          case "multiselect": {
            const chosen = Array.isArray(value) ? value : [];
            return (
              <div id={id} className="flex flex-wrap gap-x-4 gap-y-1 pt-[6px]">
                {def.options.map((o) => (
                  <Checkbox key={o} label={o} checked={chosen.includes(o)} onChange={(e) => onChange(e.target.checked ? [...chosen, o] : chosen.filter((c) => c !== o))} />
                ))}
              </div>
            );
          }
          default:
            return <TextInput id={id} value={text} invalid={Boolean(error)} onChange={(e) => onChange(e.target.value)} />;
        }
      }}
    </Field>
  );
}

// ---------------------------------------------------------------- dialogs
function CloneDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [count, setCount] = useState("1");
  const [withContents, setWithContents] = useState(false);
  const clone = useMutation({
    mutationFn: () => cloneItem(item.id, Number(count) || 1, withContents),
    onSuccess: async (copies) => {
      toast.success(copies.length === 1 ? `${copies[0]!.name} created` : `${copies.length} copies created`);
      await queryClient.invalidateQueries({ queryKey: ["items"] });
      onClose();
      const first = copies[0];
      if (copies.length === 1 && first) void navigate(`/assets/${first.id}`);
      else void navigate(`/assets?q=${encodeURIComponent(`${item.name}-copy`)}`);
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Clone ${item.name}`}
      width={440}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={clone.isPending} onClick={() => clone.mutate()}>
            Clone
          </Button>
        </>
      }
    >
      <div className="form-horizontal" style={{ "--label-width": "110px" } as CSSProperties}>
        <Field label="Copies">{(id) => <TextInput id={id} type="number" min={1} max={50} className="!w-[90px]" value={count} onChange={(e) => setCount(e.target.value)} />}</Field>
        {item.itemClass === "cabinet" ? (
          <Field label="Contents">{(id) => <div className="pt-[6px]"><Checkbox id={id} label={`With ${item.contentCount} items`} checked={withContents} onChange={(e) => setWithContents(e.target.checked)} /></div>}</Field>
        ) : null}
        <label>Name</label>
        <Plain>{item.name}-copy-1…</Plain>
        <label>Status</label>
        <Plain>Planned</Plain>
      </div>
    </Modal>
  );
}

function StatusMenu({ item }: { item: Item }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const change = useMutation({
    mutationFn: (status: string) => updateItem(item.id, { ...toWrite(item), status }),
    onSuccess: async (saved) => {
      toast.success(`${saved.name} ${humanize(saved.status).toLowerCase()}`);
      queryClient.setQueryData(itemKey(item.id), saved);
      await queryClient.invalidateQueries({ queryKey: ["items"] });
      await queryClient.invalidateQueries({ queryKey: ["elevation"] });
      await queryClient.invalidateQueries({ queryKey: ["history", item.id] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="relative" ref={ref}>
      <Button size="sm" busy={change.isPending} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Status
        <Icon path={mdiMenuDown} size={14} />
      </Button>
      {open ? (
        <div className="dropdown-menu right-0">
          {STATUSES.map((s) => (
            <button
              type="button"
              key={s}
              className={s === item.status ? "active" : undefined}
              disabled={s === item.status}
              onClick={() => {
                setOpen(false);
                change.mutate(s);
              }}
            >
              {humanize(s)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- editor
interface EditorProps {
  item: Item | null;
  defaults: NewItemDefaults;
}

function ItemEditor({ item, defaults }: EditorProps) {
  const canEdit = useCan("editor");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isNew = item === null;
  const [editing, setEditing] = useState(isNew);
  const [draft, setDraft] = useState<ItemForm>(() => formFrom(item, defaults));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>(isNew ? "info" : "power");
  const [cloning, setCloning] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [today] = useState(() => new Date().toISOString().slice(0, 10));

  // in view mode the panels show the item as the server has it now
  const f = editing ? draft : formFrom(item, defaults);
  const set = <K extends keyof ItemForm>(key: K, value: ItemForm[K]) => setDraft((old) => ({ ...old, [key]: value }));
  const bind = (key: TextKey) => ({ value: f[key], onChange: (e: { target: { value: string } }) => set(key, e.target.value) });
  const err = (key: string) => fieldError(errors, key);

  // ---- lookups
  const tree = useLocationTree();
  const rooms = useMemo(() => flattenLocations(tree.data ?? []).filter((l) => l.canContainAssets), [tree.data]);
  const modelQuery = { itemClass: f.itemClass, makeId: "", search: "", page: 1, pageSize: 500, sort: "makeName" };
  const models = useQuery({ queryKey: ["models", "list", modelQuery], queryFn: ({ signal }) => getModels(modelQuery, signal), meta: { silent: true } });
  const locationId = numberOrNull(f.locationId);
  const cabinetQuery = { search: "", itemClass: "cabinet", status: "", locationId, page: 1, pageSize: 500, sort: "name" };
  const cabinets = useQuery({
    queryKey: ["items", "list", cabinetQuery],
    queryFn: ({ signal }) => getItems(cabinetQuery, signal),
    enabled: locationId !== null && f.itemClass !== "cabinet",
    meta: { silent: true },
  });
  const rows = useQuery({ queryKey: ["locations", "rows", locationId], queryFn: ({ signal }) => getRows(locationId!, signal), enabled: locationId !== null && f.itemClass === "cabinet", meta: { silent: true } });
  const customDefs = useQuery({ queryKey: ["custom-fields"], queryFn: ({ signal }) => getCustomFields(signal), meta: { silent: true } });
  const defs = (customDefs.data ?? []).filter((d) => d.itemClasses.length === 0 || d.itemClasses.includes(f.itemClass)).sort((a, b) => a.displayOrder - b.displayOrder);

  const modelList = models.data?.items ?? [];
  const makes = [...new Set(modelList.map((m) => m.makeName))].sort((a, b) => a.localeCompare(b));
  const model = modelList.find((m) => String(m.id) === f.modelId);
  const mounting = model?.mounting ?? item?.mounting ?? null;
  const fit = fitFor(f.itemClass, mounting);
  const ru = model?.ruHeight ?? item?.ruHeight ?? null;
  const cabinetList = cabinets.data?.items ?? [];
  const cabinetId = numberOrNull(f.cabinetId);
  const rackId = f.itemClass === "cabinet" ? (item?.id ?? null) : fit === "floor" ? null : cabinetId;

  // ---- actions
  const refreshAll = async (id: number) => {
    await queryClient.invalidateQueries({ queryKey: ["items"] });
    await queryClient.invalidateQueries({ queryKey: ["elevation"] });
    await queryClient.invalidateQueries({ queryKey: ["history", id] });
    await queryClient.invalidateQueries({ queryKey: ["scene"] });
    await queryClient.invalidateQueries({ queryKey: ["locations"] });
  };

  const save = useMutation({
    mutationFn: () => {
      const body = bodyFrom(draft, mounting);
      return item ? updateItem(item.id, body) : createItem(body);
    },
    onMutate: () => {
      setErrors({});
      setFormError(null);
    },
    onSuccess: async (saved) => {
      toast.success(item ? `${saved.name} saved` : `${saved.name} added`);
      queryClient.setQueryData(itemKey(saved.id), saved);
      await refreshAll(saved.id);
      setEditing(false);
      if (!item) void navigate(`/assets/${saved.id}`, { replace: true });
    },
    onError: (error) => {
      setFormError(formLine(error, [...SHOWN_FIELDS, ...defs.map((d) => `customFields.${d.id}`)]));
      if (error instanceof ApiError) {
        setErrors(error.fieldErrors);
        const keys = Object.keys(error.fieldErrors).map((k) => k.toLowerCase());
        if (keys.some((k) => k.startsWith("customfields."))) setTab("custom");
        else if (keys.some((k) => ["pono", "purchasedate", "warrantyexpiry", "vendor"].includes(k))) setTab("info");
      }
    },
  });

  const remove = useMutation({
    mutationFn: () => deleteItem(item!.id),
    onSuccess: async () => {
      toast.success(`${item!.name} deleted`);
      await queryClient.invalidateQueries({ queryKey: ["items"] });
      await queryClient.invalidateQueries({ queryKey: ["elevation"] });
      void navigate("/assets", { replace: true });
    },
    onError: () => setRemoving(false),
  });

  const startEdit = () => {
    setDraft(formFrom(item, defaults));
    setErrors({});
    setFormError(null);
    setEditing(true);
  };
  const cancel = () => {
    if (isNew) void navigate(-1);
    else {
      setEditing(false);
      setErrors({});
      setFormError(null);
    }
  };

  // ---- fields
  const text = (key: TextKey, label: string, opts: { required?: boolean; list?: string; type?: string; width?: string } = {}) => (
    <Field label={label} required={opts.required} error={err(key)}>
      {(id) =>
        opts.type === "date" && !editing ? (
          <Plain>{formatDate(f[key])}</Plain>
        ) : (
          <TextInput
            id={id}
            type={opts.type}
            list={opts.list ? listId(opts.list) : undefined}
            className={opts.width}
            placeholder={editing ? undefined : "—"}
            invalid={Boolean(err(key))}
            {...bind(key)}
          />
        )
      }
    </Field>
  );
  const number = (key: TextKey, label: string, errKey: string = key) => (
    <Field label={label} error={err(errKey)}>
      {(id) => <TextInput id={id} type="number" step="any" min="0" className="!w-[120px]" placeholder={editing ? undefined : "—"} invalid={Boolean(err(errKey))} {...bind(key)} />}
    </Field>
  );

  const hardware = (
    <Section title="Hardware">
      <Field label="Class" required>
        {(id) =>
          isNew ? (
            <Select
              id={id}
              value={f.itemClass}
              onChange={(e) => setDraft((old) => ({ ...old, itemClass: e.target.value, modelId: "", makeName: "" }))}
            >
              {Object.entries(ITEM_CLASSES).map(([value, c]) => (
                <option key={value} value={value}>
                  {c.label}
                </option>
              ))}
            </Select>
          ) : (
            <Plain>{classLabel(f.itemClass)}</Plain>
          )
        }
      </Field>
      <Field label="Make">
        {(id) => (
          <Select id={id} value={f.makeName || model?.makeName || ""} onChange={(e) => setDraft((old) => ({ ...old, makeName: e.target.value, modelId: "" }))}>
            <option value="">All</option>
            {makes.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Model" required error={err("modelId")}>
        {(id) => (
          <Select id={id} value={f.modelId} invalid={Boolean(err("modelId"))} onChange={(e) => set("modelId", e.target.value)}>
            <option value="" />
            {modelList
              .filter((m) => !f.makeName || m.makeName === f.makeName || String(m.id) === f.modelId)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.makeName} {m.name}
                </option>
              ))}
            {item?.modelId && !modelList.some((m) => m.id === item.modelId) ? <option value={item.modelId}>{`${item.makeName ?? ""} ${item.modelName ?? ""}`}</option> : null}
          </Select>
        )}
      </Field>
      <label>Mounting</label>
      <Plain>
        {mounting ? humanize(mounting) : "—"}
        {f.itemClass === "cabinet" ? `, ${model?.totalU ?? item?.cabinet?.totalU ?? 42} U` : ru ? `, ${ru} U` : ""}
        {model?.nameplateW ? `, ${model.nameplateW.toLocaleString("en-GB")} W nameplate` : ""}
      </Plain>
      {text("serialNo", "Serial number")}
      {f.itemClass === "cabinet" ? (
        <>
          <Field label="Row" error={err("cabinet.rowId")}>
            {(id) => (
              <Select id={id} className="!w-[160px]" invalid={Boolean(err("cabinet.rowId"))} {...bind("rowId")}>
                <option value="" />
                {(rows.data ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {number("powerLimitKw", "Power limit (kW)", "cabinet.powerLimitKw")}
          {number("maxWeightKg", "Max weight (kg)", "cabinet.maxWeightKg")}
        </>
      ) : null}
      {POWER_CLASSES.includes(f.itemClass) ? (
        <>
          {f.itemClass !== "rack_pdu" ? number("ratingKva", "Rating (kVA)", "power.ratingKva") : null}
          {f.itemClass !== "rack_pdu" ? number("ratingKw", "Rating (kW)", "power.ratingKw") : null}
          {f.itemClass === "rack_pdu" || f.itemClass === "floor_pdu" ? number("ratingA", "Rating (A)", "power.ratingA") : null}
          {f.itemClass !== "rack_pdu" ? number("inputVoltage", "Input (V)", "power.inputVoltage") : null}
          {number("outputVoltage", "Output (V)", "power.outputVoltage")}
          <Field label="Phase" error={err("power.phase")}>
            {(id) => (
              <Select id={id} className="!w-[120px]" {...bind("phase")}>
                <option value="" />
                <option value="1">1-phase</option>
                <option value="3">3-phase</option>
              </Select>
            )}
          </Field>
          {f.itemClass === "ups" || f.itemClass === "generator" ? text("redundancyGroup", "Redundancy group") : null}
          {f.itemClass === "generator" ? number("fuelTankL", "Fuel tank (L)", "power.fuelTankL") : null}
          {f.itemClass === "rack_pdu" || f.itemClass === "floor_pdu" ? (
            <Field label="Metered">{(id) => <div className="pt-[6px]"><Checkbox id={id} label="Yes" checked={f.metered} onChange={(e) => set("metered", e.target.checked)} /></div>}</Field>
          ) : null}
        </>
      ) : null}
    </Section>
  );

  const identity = (
    <Section title="Identity">
      {text("name", "Name", { required: true })}
      {text("alias", "Alias")}
      {text("assetTag", "Asset tag")}
      {text("hostname", "Hostname")}
      {text("mgmtIp", "Management IP", { width: "!w-[180px]" })}
      {text("function", "Function", { list: "function" })}
      {text("owner", "Owner")}
      {text("department", "Department", { list: "department" })}
      {text("customer", "Customer", { list: "customer" })}
    </Section>
  );

  const placement = (
    <Section title="Placement">
      <Field label="Location" required error={err("locationId")}>
        {(id) => (
          <Select
            id={id}
            value={f.locationId}
            invalid={Boolean(err("locationId"))}
            onChange={(e) => setDraft((old) => ({ ...old, locationId: e.target.value, cabinetId: "", uPosition: "", rowId: "" }))}
          >
            <option value="" />
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.path}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {fit === "rack" || fit === "zero_u" || fit === "sensor" ? (
        <Field label="Cabinet" error={err("cabinetId")}>
          {(id) => (
            <Select id={id} invalid={Boolean(err("cabinetId"))} {...bind("cabinetId")}>
              <option value="">{fit === "sensor" ? "Room sensor" : "Not in a cabinet"}</option>
              {cabinetList.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              {item?.cabinetId && !cabinetList.some((c) => c.id === item.cabinetId) ? <option value={item.cabinetId}>{item.cabinetName}</option> : null}
            </Select>
          )}
        </Field>
      ) : null}
      {fit === "rack" && cabinetId !== null ? (
        <>
          <Field label="U position" required error={err("uPosition")}>
            {(id) => (
              <div className="flex items-center gap-2">
                <TextInput id={id} type="number" min={1} className="!w-[80px]" invalid={Boolean(err("uPosition"))} {...bind("uPosition")} />
                {ru && ru > 1 && f.uPosition ? <span className="text-muted">{`to U${Number(f.uPosition) + ru - 1}`}</span> : null}
              </div>
            )}
          </Field>
          <Field label="Face" error={err("face")}>
            {(id) => (
              <Select id={id} className="!w-[120px]" disabled={f.rails === "both"} {...bind("face")}>
                <option value="front">Front</option>
                <option value="back">Back</option>
              </Select>
            )}
          </Field>
          <Field label="Rails" error={err("rails")}>
            {(id) => (
              <Select id={id} className="!w-[120px]" {...bind("rails")}>
                <option value="">Face only</option>
                {RAILS.map((r) => (
                  <option key={r} value={r}>
                    {humanize(r)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </>
      ) : null}
      {fit === "zero_u" && cabinetId !== null ? (
        <Field label="Zero-U side" error={err("zeroUSide")}>
          {(id) => (
            <Select id={id} className="!w-[120px]" {...bind("zeroUSide")}>
              <option value="left">Left</option>
              <option value="right">Right</option>
            </Select>
          )}
        </Field>
      ) : null}
      {fit === "sensor" && cabinetId !== null ? (
        <Field label="Sensor position" error={err("sensorPosition")}>
          {(id) => (
            <Select id={id} className="!w-[160px]" {...bind("sensorPosition")}>
              {SENSOR_POSITIONS.filter((p) => p !== "room").map((p) => (
                <option key={p} value={p}>
                  {humanize(p)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : null}
      {(fit === "cabinet" || fit === "floor" || (fit === "sensor" && cabinetId === null)) && item ? (
        <>
          <label>Floor map</label>
          <Plain>
            {item.gridCol !== null ? "Placed" : "Not placed"}
            <Link className="ml-3" to={`/visualization?room=${item.locationId}`}>
              Open
            </Link>
          </Plain>
        </>
      ) : null}
    </Section>
  );

  const status = (
    <Section title="Status">
      <Field label="Status" required error={err("status")}>
        {(id) => (
          <Select id={id} className="!w-[160px]" invalid={Boolean(err("status"))} {...bind("status")}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {number("budgetedW", "Budgeted power (W)")}
      {text("installDate", "Install date", { type: "date", width: "!w-[160px]" })}
      {item ? (
        <>
          <label>Created</label>
          <Plain>{formatDateTime(item.createdAt, false)}</Plain>
          <label>Updated</label>
          <Plain>{formatDateTime(item.updatedAt, false)}</Plain>
        </>
      ) : null}
    </Section>
  );

  const warrantyEnded = f.warrantyExpiry !== "" && f.warrantyExpiry < today;
  const assetInfo = (
    <fieldset disabled={!editing} className={clsx("p-[10px]", !editing && "view")}>
      <div className="form-horizontal max-w-[560px]" style={LABELS}>
        {text("poNo", "PO number")}
        {text("purchaseDate", "Purchase date", { type: "date", width: "!w-[160px]" })}
        <Field label="Warranty expiry" error={err("warrantyExpiry")}>
          {(id) => (
            <div className="flex items-center gap-2">
              {editing ? (
                <TextInput id={id} type="date" className="!w-[160px]" invalid={Boolean(err("warrantyExpiry"))} {...bind("warrantyExpiry")} />
              ) : (
                <Plain>{formatDate(f.warrantyExpiry)}</Plain>
              )}
              {warrantyEnded ? <StatusBadge level="warn">Expired</StatusBadge> : null}
            </div>
          )}
        </Field>
        {text("vendor", "Vendor", { list: "vendor" })}
      </div>
    </fieldset>
  );

  const customFields = (
    <fieldset disabled={!editing} className={clsx("p-[10px]", !editing && "view")}>
      {defs.length === 0 ? (
        <div className="table-empty">No custom fields for {classLabel(f.itemClass)}</div>
      ) : (
        <div className="form-horizontal max-w-[640px]" style={LABELS}>
          {defs.map((d) => (
            <CustomFieldInput
              key={d.id}
              def={d}
              value={f.customFields[String(d.id)]}
              error={err(`customFields.${d.id}`)}
              onChange={(v) => set("customFields", { ...f.customFields, [String(d.id)]: v })}
            />
          ))}
        </div>
      )}
    </fieldset>
  );

  const tabs: Array<{ key: TabKey; label: string; count?: number }> = [
    ...(item
      ? [
          { key: "power" as const, label: "Power", count: item.powerPorts.length },
          { key: "monitoring" as const, label: "Monitoring" },
        ]
      : []),
    { key: "info", label: "Asset info" },
    { key: "custom", label: "Custom fields", count: defs.length },
    ...(item
      ? [
          { key: "attachments" as const, label: "Attachments", count: item.attachmentCount },
          { key: "history" as const, label: "History" },
        ]
      : []),
  ];

  const title = isNew ? "New item" : item.name;

  return (
    <>
      <PageHeader title="Assets" breadcrumb={[{ label: "Assets", to: "/assets" }, ...(item?.cabinetId ? [{ label: item.cabinetName ?? "Cabinet", to: `/assets/${item.cabinetId}` }] : []), { label: title }]} />
      <Workspace>
        <Datalists />
        <div className="flex items-start gap-[15px]">
          <div className="flex min-w-0 flex-1 flex-col gap-[15px]">
            <Box
              primary
              title={
                <span className="inline-flex items-center gap-2">
                  {title}
                  {item ? <StatusBadge status={item.status} /> : null}
                  {item ? <span className="text-muted text-[13px] font-normal">{[classLabel(item.itemClass), item.makeName, item.modelName].filter(Boolean).join("  ")}</span> : null}
                </span>
              }
              tools={
                editing ? (
                  <>
                    <Button size="sm" variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
                      Save
                    </Button>
                    <Button size="sm" onClick={cancel}>
                      Cancel
                    </Button>
                  </>
                ) : item && canEdit ? (
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="primary" icon={mdiPencil} onClick={startEdit}>
                      Edit
                    </Button>
                    <Button size="sm" icon={mdiContentCopy} onClick={() => setCloning(true)}>
                      Clone
                    </Button>
                    <StatusMenu item={item} />
                    <Button size="sm" icon={mdiDeleteOutline} onClick={() => setRemoving(true)}>
                      Delete
                    </Button>
                  </div>
                ) : null
              }
              footer={
                formError ? (
                  <span className="help-error !mt-0" role="alert">
                    {formError}
                  </span>
                ) : undefined
              }
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (editing && !save.isPending) save.mutate();
                }}
              >
                <button type="submit" hidden />
                <fieldset disabled={!editing} className={clsx(!editing && "view")}>
                  <div className="grid grid-cols-1 gap-x-[30px] gap-y-[18px] xl:grid-cols-2">
                    {hardware}
                    {identity}
                    {placement}
                    {status}
                  </div>
                </fieldset>
              </form>
            </Box>

            <Box flush>
              <div className="nav-tabs" role="tablist" aria-label="Item details">
                {tabs.map((t) => (
                  <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? "active" : undefined} onClick={() => setTab(t.key)}>
                    {t.label}
                    {t.count ? <span className="count">{t.count}</span> : null}
                  </button>
                ))}
              </div>
              <div role="tabpanel">
                {tab === "info" ? assetInfo : null}
                {tab === "custom" ? customFields : null}
                {item && tab === "power" ? <PowerTab item={item} /> : null}
                {item && tab === "monitoring" ? <MonitoringTab item={item} /> : null}
                {item && tab === "attachments" ? <AttachmentsTab item={item} /> : null}
                {item && tab === "history" ? <HistoryTab item={item} /> : null}
              </div>
            </Box>
          </div>

          {rackId !== null ? (
            <RackBox
              cabinetId={rackId}
              highlightId={item?.id ?? null}
              onFreeU={
                editing && fit === "rack" && f.itemClass !== "cabinet"
                  ? (u, face) => setDraft((old) => ({ ...old, uPosition: String(u), face }))
                  : item?.itemClass === "cabinet"
                    ? undefined
                    : (u, face) => void navigate(`/assets/new?cabinetId=${rackId}&u=${u}&face=${face}`)
              }
            />
          ) : null}
        </div>
      </Workspace>

      {cloning && item ? <CloneDialog item={item} onClose={() => setCloning(false)} /> : null}
      <ConfirmDialog open={removing} title={`Delete ${item?.name ?? ""}`} busy={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setRemoving(false)}>
        {item ? (
          <dl className="props">
            <dt>Class</dt>
            <dd>{classLabel(item.itemClass)}</dd>
            <dt>Location</dt>
            <dd>{item.locationPath}</dd>
            {item.cabinetName ? (
              <>
                <dt>Cabinet</dt>
                <dd>
                  {item.cabinetName}
                  {item.uPosition ? `  U${item.uPosition}` : ""}
                </dd>
              </>
            ) : null}
            <dt>Status</dt>
            <dd>{humanize(item.status)}</dd>
          </dl>
        ) : null}
      </ConfirmDialog>
    </>
  );
}

/** Assets › item page (/assets/:id, /assets/new?cabinetId=&u=&face=&class=). */
export function ItemPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { locationId: scopeId } = useLocationScope();
  const tree = useLocationTree();
  const isNew = id === "new";
  const itemId = isNew ? null : Number(id);
  const cabinetParam = Number(params.get("cabinetId")) || null;

  const item = useQuery({ queryKey: itemKey(itemId ?? 0), queryFn: ({ signal }) => getItem(itemId!, signal), enabled: itemId !== null && itemId > 0 });
  const cabinet = useQuery({ queryKey: itemKey(cabinetParam ?? 0), queryFn: ({ signal }) => getItem(cabinetParam!, signal), enabled: isNew && cabinetParam !== null });

  const scopeRoom = flattenLocations(tree.data ?? []).find((l) => l.id === scopeId && l.canContainAssets)?.id ?? null;
  const waiting = isNew ? cabinetParam !== null && cabinet.isPending : item.isPending;
  const failed = isNew ? cabinet.error : item.error;

  if (waiting || failed || (!isNew && !item.data)) {
    return (
      <>
        <PageHeader title="Assets" breadcrumb={[{ label: "Assets", to: "/assets" }, { label: isNew ? "New item" : `#${id}` }]} />
        <Workspace>
          <Box primary>
            <div className="table-empty">{failed ? errorMessage(failed) : "Loading…"}</div>
          </Box>
        </Workspace>
      </>
    );
  }

  const defaults: NewItemDefaults = {
    itemClass: params.get("class") ?? "server",
    locationId: cabinet.data?.locationId ?? scopeRoom,
    cabinetId: cabinet.data?.itemClass === "cabinet" ? cabinet.data.id : null,
    uPosition: Number(params.get("u")) || null,
    face: params.get("face") === "back" ? "back" : "front",
  };
  return <ItemEditor key={isNew ? `new?${params.toString()}` : itemId} item={isNew ? null : item.data!} defaults={defaults} />;
}
