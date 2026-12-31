import { mdiPencil } from "@mdi/js";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Suspense, lazy, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Link, useBlocker, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import { flattenLocations, useLocationScope, useLocationTree } from "@/app/layout/locations";
import type { LocationNode } from "@/app/layout/locations";
import { fieldError, formLine, getCustomFields, getModels, getRows, numberOrNull } from "@/modules/settings/api";
import type { CustomField } from "@/modules/settings/api";
import { useCan } from "@/shared/api/session";
import { ApiError, errorMessage } from "@/shared/api/apiFetch";
import { formatDate, formatDateTime, humanize } from "@/shared/format";
import { ITEM_CLASSES, classLabel } from "@/shared/itemClasses";
import { levelName } from "@/shared/locationLevels";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { Checkbox, Field, Select, TextArea, TextInput } from "@/shared/ui/Field";
import { Clearable } from "@/shared/ui/Clearable";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { MenuButton } from "@/shared/ui/MenuButton";
import { Modal } from "@/shared/ui/Modal";
import { SizeLine } from "@/shared/ui/SizeInputs";
import { StatusBadge, statusLevel } from "@/shared/ui/Status";

import { FUEL_USE_L_PER_KWH } from "@/modules/visualization/generator";
import { POWER_CLASSES, SENSOR_POSITIONS, STATUSES, cloneItem, createItem, deleteItem, elevationKey, getItem, getItems, getRackElevation, itemKey, toWrite, updateItem } from "../api";
import type { CustomValues, Item, RackElevation, RackItem } from "../api";
import { SHOWN_FIELDS, bodyFrom, fitFor, formFrom, nextForm, sizeOf } from "../itemForm";
import type { ItemForm, NewItemDefaults, TextKey } from "../itemForm";
import { chainTo, placeBoxes, settle, withRoom } from "@/app/layout/place";
import { useAssetPath } from "../useAssetPath";
import { listId } from "../usePicklists";
import { uRange } from "./AssetTable";
import { Datalists } from "./Datalists";
import { FilesList, HistoryTab, PowerTab } from "./ItemTabs";
import type { TabKey } from "./ItemTabs";
import { MonitoringTab } from "./MonitoringTab";
import { RackDrawing } from "./RackDrawing";
import type { Face } from "./RackDrawing";
import { conflictAt, firstFreeU } from "./RackElevation";
import type { Placing } from "./RackElevation";
import { RowView } from "./RowView";

const AssetOverview = lazy(() => import("./AssetOverview"));

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="form-horizontal form-card form-rows">
      <div className="form-section">{title}</div>
      {children}
    </div>
  );
}

/** Text shown in a field's place (values that come from the model or the server). */
function Plain({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="plain" title={title ?? (typeof children === "string" ? children : undefined)}>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- custom fields
function CustomFieldInput({ def, value, editing, onChange, error }: { def: CustomField; value: CustomValues[string] | undefined; editing: boolean; onChange: (v: CustomValues[string]) => void; error?: string }) {
  const text = value === null || value === undefined ? "" : String(value);
  return (
    <Field label={def.label} required={def.isRequired} error={error}>
      {(id) => {
        switch (def.fieldType) {
          case "textarea":
            return <TextArea id={id} placeholder={editing ? undefined : "—"} rows={3} value={text} invalid={Boolean(error)} onChange={(e) => onChange(e.target.value)} />;
          case "number":
            return <TextInput id={id} placeholder={editing ? undefined : "—"} type="number" step="any" className="!w-[160px]" value={text} invalid={Boolean(error)} onChange={(e) => onChange(e.target.value)} />;
          case "date":
            return <TextInput id={id} placeholder={editing ? undefined : "—"} type="date" className="!w-[160px]" value={text} invalid={Boolean(error)} onChange={(e) => onChange(e.target.value)} />;
          case "checkbox":
            return (
              <div>
                <Checkbox id={id} label="Yes" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
              </div>
            );
          case "select":
            return (
              <Select id={id} value={text} invalid={Boolean(error)} onChange={(e) => onChange(e.target.value)}>
                <option value="">{editing ? "" : "—"}</option>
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
              <div id={id} className="flex flex-wrap gap-x-4 gap-y-1">
                {def.options.map((o) => (
                  <Checkbox key={o} label={o} checked={chosen.includes(o)} onChange={(e) => onChange(e.target.checked ? [...chosen, o] : chosen.filter((c) => c !== o))} />
                ))}
              </div>
            );
          }
          default:
            return <TextInput id={id} placeholder={editing ? undefined : "—"} value={text} invalid={Boolean(error)} onChange={(e) => onChange(e.target.value)} />;
        }
      }}
    </Field>
  );
}

interface PlacingDrawingProps {
  data: RackElevation;
  /** The face the form has the item on. */
  chosen: Face;
  /** An item with a U position: a click on the rack, or a drag, moves it in the form. */
  placing: Placing | null;
  sensor?: { name: string; position: string };
  /** Outlined, e.g. the vertical PDU the form is about. */
  pickedId?: number;
}

/** The rack beside the form, with the item where the form has it. The face in view follows the form. */
function PlacingDrawing({ data, chosen, placing, sensor, pickedId }: PlacingDrawingProps) {
  const [face, setFace] = useState<Face>(chosen);
  const [followed, setFollowed] = useState(chosen);
  if (chosen !== followed) {
    setFollowed(chosen);
    setFace(chosen);
  }
  return <RackDrawing data={data} face={face} onFace={setFace} placing={placing} sensor={sensor} still={!placing} pickedId={pickedId} />;
}

const NO_RACK: RackElevation = {
  cabinetId: 0, name: "", locationPath: "", rowName: null, status: "installed", totalU: 42, items: [], zeroU: [], unpositioned: [], reservations: [],
  summary: {
    cabinetId: 0, name: "", totalU: 42, usedU: 0, freeU: 42, reservedU: 0, largestFreeBlockU: 42, usedPct: 0, itemCount: 0, deviceCount: 0, budgetedW: 0, powerLimitKw: null, budgetPct: null,
    measuredKw: null, weightKg: 0, maxWeightKg: null, ampsCapacity: null, budgetedAmps: 0, measuredAmps: null, btuCapacity: null, budgetedBtu: 0, measuredBtu: null, maxInletC: null,
  },
};

/** Stands in the place of the rack until one is chosen (and has loaded). */
function EmptyRack({ label }: { label: string | null }) {
  return (
    <div className="rack-none">
      <div aria-hidden className="contents">
        <RackDrawing data={NO_RACK} face="front" onFace={() => undefined} still />
      </div>
      {label ? <span>{label}</span> : null}
    </div>
  );
}

// ---------------------------------------------------------------- dialogs
function CloneDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const navigate = useNavigate();
  const assetPath = useAssetPath();
  const queryClient = useQueryClient();
  const [count, setCount] = useState("1");
  const [withContents, setWithContents] = useState(false);
  const clone = useMutation({
    mutationFn: () => cloneItem(item.id, Number(count) || 1, withContents),
    onSuccess: async (copies) => {
      toast.success(copies.length === 1 ? `${copies[0]!.name} created` : `${copies.length} copies created`);
      await queryClient.invalidateQueries({ queryKey: ["items"] });
      await queryClient.invalidateQueries({ queryKey: ["locations"] });
      onClose();
      const first = copies[0];
      if (copies.length === 1 && first) void navigate(assetPath(first.id));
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
          <Field label="Contents">{(id) => <div><Checkbox id={id} label={`With ${item.contentCount} items`} checked={withContents} onChange={(e) => setWithContents(e.target.checked)} /></div>}</Field>
        ) : null}
        <label>Name</label>
        <Plain>{item.name}-copy-1…</Plain>
        <label>Status</label>
        <Plain>Planned</Plain>
      </div>
    </Modal>
  );
}

/** Everything done to an asset besides editing it. "Change status" shows the statuses in the same list. */
function MoreMenu({ item, onClone, onDelete }: { item: Item; onClone: () => void; onDelete: () => void }) {
  const queryClient = useQueryClient();
  const [statuses, setStatuses] = useState(false);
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
    <MenuButton label="More" busy={change.isPending} onOpen={() => setStatuses(false)}>
      {(close) => {
        const act = (run: () => void) => () => {
          close();
          run();
        };
        return statuses ? (
          STATUSES.map((s) => (
            <button type="button" key={s} className={s === item.status ? "active" : undefined} disabled={s === item.status} onClick={act(() => change.mutate(s))}>
              {humanize(s)}
            </button>
          ))
        ) : (
          <>
            <button type="button" onClick={act(onClone)}>
              Clone
            </button>
            <button type="button" onClick={() => setStatuses(true)}>
              Change status
            </button>
            <button type="button" onClick={act(onDelete)}>
              Delete
            </button>
          </>
        );
      }}
    </MenuButton>
  );
}

// ---------------------------------------------------------------- editor
interface EditorProps {
  item: Item | null;
  defaults: NewItemDefaults;
  tab: TabKey;
  onTab: (tab: TabKey) => void;
}

const TABS: ReadonlyArray<{ key: TabKey; label: string }> = [
  { key: "overview", label: "Overview" },
  { key: "details", label: "Details" },
  { key: "power", label: "Power" },
  { key: "monitoring", label: "Monitoring" },
  { key: "history", label: "History" },
];
/** A rack has one more: the row it stands in. */
const RACK_TABS: typeof TABS = [...TABS, { key: "row", label: "Row" }];

function ItemEditor({ item, defaults, tab: wantedTab, onTab: setTab }: EditorProps) {
  const canEdit = useCan("editor");
  const navigate = useNavigate();
  const assetPath = useAssetPath();
  const queryClient = useQueryClient();
  const isNew = item === null;
  const [editing, setEditing] = useState(isNew);
  const [draft, setDraft] = useState<ItemForm>(() => formFrom(item, defaults));
  /** The U box was emptied by hand: leave it empty instead of filling in the first free U. */
  const [uCleared, setUCleared] = useState(false);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const isCabinet = item?.itemClass === "cabinet";
  const tab = isNew ? "details" : wantedTab === "row" && !isCabinet ? "overview" : wantedTab;
  const [cloning, setCloning] = useState(false);
  const [removing, setRemoving] = useState(false);
  // Going from asset to asset keeps this panel (and its 3D view) and starts it afresh.
  const [shownId, setShownId] = useState(item?.id);
  if (shownId !== item?.id) {
    setShownId(item?.id);
    setEditing(false);
    setErrors({});
    setFormError(null);
    setCloning(false);
    setRemoving(false);
  }
  const [today] = useState(() => new Date().toISOString().slice(0, 10));

  // ---- the place, chosen from the facility down; a level with one choice fills itself in
  const tree = useLocationTree();
  const roots = useMemo(() => withRoom(tree.data ?? []), [tree.data]);
  /** How far down it is chosen while there is no room yet; undefined until a box is touched. */
  const [placeId, setPlaceId] = useState<number | null>();

  // in view mode the panels show the item as the server has it now
  const form = editing ? draft : formFrom(item, defaults);
  const start = placeId === undefined ? settle(roots) : null;
  const f = form.locationId || !start?.canContainAssets ? form : { ...form, locationId: String(start.id) };
  const boxes = placeBoxes(roots, chainTo(roots, numberOrNull(f.locationId) ?? (placeId === undefined ? (start?.id ?? null) : placeId)));
  const choosePlace = (node: LocationNode | null) => {
    setPlaceId(node?.id ?? null);
    setDraft((old) => ({ ...old, locationId: node?.canContainAssets ? String(node.id) : "", cabinetId: "", uPosition: "", rowId: "" }));
  };
  const set = <K extends keyof ItemForm>(key: K, value: ItemForm[K]) => setDraft((old) => ({ ...old, [key]: value }));
  const bind = (key: TextKey) => ({ value: f[key], onChange: (e: { target: { value: string } }) => set(key, e.target.value) });
  const err = (key: string) => fieldError(errors, key);

  // ---- lookups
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

  // ---- position in the rack: the first free U until one is chosen
  const inRack = fit === "rack" && cabinetId !== null;
  // what hangs at the side or on the door has no U, but does have a place in the rack
  const goesInRack = fit === "rack" || fit === "zero_u" || fit === "sensor";
  const elevation = useQuery({
    queryKey: elevationKey(cabinetId ?? 0),
    queryFn: ({ signal }) => getRackElevation(cabinetId!, signal),
    enabled: editing && goesInRack && cabinetId !== null,
    meta: { silent: true },
  });
  const unit = {
    id: item?.id ?? 0,
    ruHeight: Math.max(1, ru ?? 1),
    mounting: mounting ?? "rackable",
    face: f.face === "back" ? ("back" as const) : ("front" as const),
    rails: f.rails === "both" ? ("both" as const) : null,
    fullDepth: model?.fullDepth ?? false,
  };
  const rack = editing && inRack ? elevation.data : undefined;
  const freeU = rack && f.modelId ? firstFreeU(rack, unit) : null;
  const uPosition = f.uPosition || (freeU !== null && !uCleared ? String(freeU) : "");
  const conflict = rack && uPosition ? conflictAt(rack, unit, Number(uPosition)) : null;
  const uProblem = conflict ? `Conflict: ${conflict}` : rack && f.modelId && freeU === null && !uPosition ? `No free space of ${unit.ruHeight} U` : undefined;
  const placing: Placing | null = editing && inRack
    ? {
        ...unit,
        name: f.name || (model ? model.name : "New item"),
        itemClass: f.itemClass,
        modelName: model?.name ?? null,
        status: f.status,
        u: numberOrNull(uPosition),
        onPlace: (u, face) => setDraft((old) => ({ ...old, uPosition: String(u), face: old.rails === "both" ? old.face : face })),
      }
    : null;

  const shownName = f.name || (model ? model.name : "New item");
  const drawnRack = (): ReactNode => {
    if (!editing || !goesInRack) return null;
    const data = cabinetId === null ? undefined : elevation.data;
    if (!data) return <EmptyRack label={cabinetId === null ? "No rack chosen" : null} />;
    if (placing) return <PlacingDrawing data={data} chosen={placing.rails === "both" ? "front" : (placing.face ?? "front")} placing={placing} />;
    if (fit === "sensor") {
      const position = f.sensorPosition && f.sensorPosition !== "room" ? f.sensorPosition : "front_mid";
      return <PlacingDrawing data={data} chosen={position.startsWith("rear") ? "back" : "front"} placing={null} sensor={{ name: shownName, position }} />;
    }
    const strip: RackItem = {
      id: unit.id, name: shownName, itemClass: f.itemClass, status: f.status, makeName: null, modelName: model?.name ?? null, mounting: "zero_u", uPosition: null, ruHeight: 0,
      face: null, rails: null, zeroUSide: f.zeroUSide === "right" ? "right" : "left", budgetedW: null, weightKg: null, modelId: null, hasFrontImage: false, hasRearImage: false,
    };
    return <PlacingDrawing data={{ ...data, zeroU: [...data.zeroU.filter((i) => i.id !== strip.id), strip] }} chosen="front" placing={null} pickedId={strip.id} />;
  };

  // ---- leaving with changes that are not saved
  const leaving = useRef(false);
  const [atStart, setAtStart] = useState(() => JSON.stringify(draft));
  const changed = editing && JSON.stringify(draft) !== atStart;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => changed && !leaving.current && currentLocation.pathname !== nextLocation.pathname);

  // ---- actions
  const refreshAll = async (id: number) => {
    await queryClient.invalidateQueries({ queryKey: ["items"] });
    await queryClient.invalidateQueries({ queryKey: ["elevation"] });
    await queryClient.invalidateQueries({ queryKey: ["history", id] });
    await queryClient.invalidateQueries({ queryKey: ["scene"] });
    await queryClient.invalidateQueries({ queryKey: ["locations"] });
  };

  const formBox = useRef<HTMLDivElement>(null);
  const save = useMutation({
    /** `another`: the form of a new item stays open for the next one. */
    mutationFn: (_another: boolean) => {
      const body = bodyFrom({ ...draft, locationId: f.locationId, uPosition }, mounting);
      return item ? updateItem(item.id, body) : createItem(body);
    },
    onMutate: () => {
      setErrors({});
      setFormError(null);
    },
    onSuccess: async (saved, another) => {
      toast.success(item ? `${saved.name} saved` : `${saved.name} added`);
      queryClient.setQueryData(itemKey(saved.id), saved);
      await refreshAll(saved.id);
      if (another) {
        const next = nextForm({ ...draft, locationId: f.locationId });
        setDraft(next);
        setAtStart(JSON.stringify(next));
        setUCleared(false);
        formBox.current?.querySelector<HTMLInputElement>(".asset-identity input")?.focus();
        return;
      }
      setEditing(false);
      if (!item) {
        leaving.current = true;
        void navigate(assetPath(saved.id), { replace: true });
      }
    },
    onError: (error) => {
      setFormError(formLine(error, [...SHOWN_FIELDS, ...defs.map((d) => `customFields.${d.id}`)]));
      if (error instanceof ApiError) {
        setErrors(error.fieldErrors);
        if (Object.keys(error.fieldErrors).length > 0) setTab("details");
      }
    },
  });

  const remove = useMutation({
    mutationFn: () => deleteItem(item!.id),
    onSuccess: async () => {
      toast.success(`${item!.name} deleted`);
      void navigate(assetPath(item!.cabinetId), { replace: true });
      await queryClient.invalidateQueries({ queryKey: ["items"] });
      await queryClient.invalidateQueries({ queryKey: ["locations"] });
      await queryClient.invalidateQueries({ queryKey: ["elevation"] });
    },
    onError: () => setRemoving(false),
  });

  const startEdit = () => {
    const start = formFrom(item, defaults);
    setDraft(start);
    setAtStart(JSON.stringify(start));
    setTab("details");
    setUCleared(false);
    setPlaceId(undefined);
    setErrors({});
    setFormError(null);
    setEditing(true);
  };
  const cancel = () => {
    if (isNew) {
      leaving.current = true;
      void navigate(assetPath(defaults.cabinetId ?? null));
    } else {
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
  const number = (key: TextKey, label: string, errKey: string = key, usual?: number) => (
    <Field label={label} error={err(errKey)}>
      {(id) => <TextInput id={id} type="number" step="any" min="0" className="!w-[120px]" placeholder={usual !== undefined ? String(usual) : editing ? undefined : "—"} invalid={Boolean(err(errKey))} {...bind(key)} />}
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
        {(id) => !editing ? <Plain>{item?.makeName ?? "—"}</Plain> : (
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
        {(id) => !editing ? <Plain>{item?.modelName ?? "—"}</Plain> : (
          <Select id={id} value={f.modelId} invalid={Boolean(err("modelId"))} onChange={(e) => set("modelId", e.target.value)}>
            <option value="" />
            {modelList
              .filter((m) => !f.makeName || m.makeName === f.makeName || String(m.id) === f.modelId)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.makeName} {m.name}
                  {m.ruHeight ? ` (${m.ruHeight} U)` : ""}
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
      </Plain>
      {/* from the model; one object on the floor can be given its own size in Edit layout */}
      <label>Size (mm)</label>
      <SizeLine size={f.itemClass === "sensor" ? null : sizeOf(f, item, model)} />
      <label>Nameplate</label>
      <Plain>{model?.nameplateW ? `${model.nameplateW.toLocaleString("en-GB")} W` : "—"}</Plain>
      {text("serialNo", "Serial number")}
      {f.itemClass === "cabinet" ? (
        <>
          {number("powerLimitKw", "Power limit (kW)", "cabinet.powerLimitKw")}
          {number("maxWeightKg", "Max weight (kg)", "cabinet.maxWeightKg")}
        </>
      ) : null}
      {f.itemClass === "crac" ? number("ratingKw", "Cooling (kW)", "power.ratingKw") : null}
      {POWER_CLASSES.includes(f.itemClass) ? (
        <>
          {/* what all power classes have comes first, so it stays in place */}
          {number("outputVoltage", "Output (V)", "power.outputVoltage")}
          <Field label="Phase" error={err("power.phase")}>
            {(id) => (
              <Select id={id} className="!w-[120px]" {...bind("phase")}>
                <option value="">{editing ? "" : "—"}</option>
                <option value="1">1-phase</option>
                <option value="3">3-phase</option>
              </Select>
            )}
          </Field>
          {f.itemClass !== "rack_pdu" ? number("inputVoltage", "Input (V)", "power.inputVoltage") : null}
          {f.itemClass !== "rack_pdu" ? number("ratingKva", "Rating (kVA)", "power.ratingKva") : null}
          {f.itemClass !== "rack_pdu" ? number("ratingKw", "Rating (kW)", "power.ratingKw") : null}
          {f.itemClass === "rack_pdu" || f.itemClass === "floor_pdu" ? number("ratingA", "Rating (A)", "power.ratingA") : null}
          {f.itemClass === "ups" || f.itemClass === "generator" ? text("redundancyGroup", "Redundancy group") : null}
          {f.itemClass === "generator" ? number("fuelTankL", "Fuel tank (L)", "power.fuelTankL") : null}
          {f.itemClass === "generator" ? number("fuelUseLPerKwh", "Fuel use (L/kWh)", "power.fuelUseLPerKwh", FUEL_USE_L_PER_KWH) : null}
          {f.itemClass === "rack_pdu" || f.itemClass === "floor_pdu" ? (
            <Field label="Metered">{(id) => <div><Checkbox id={id} label="Yes" checked={f.metered} onChange={(e) => set("metered", e.target.checked)} /></div>}</Field>
          ) : null}
        </>
      ) : null}
    </Section>
  );

  const onNetwork = f.itemClass !== "cabinet" && f.itemClass !== "passive";
  const identity = (
    <Section title="Identity">
      {text("name", "Name", { required: true })}
      {text("alias", "Alias")}
      {text("assetTag", "Asset tag")}
      {text("function", "Function", { list: "function" })}
      {text("owner", "Owner")}
      {text("department", "Department", { list: "department" })}
      {text("customer", "Customer", { list: "customer" })}
      {onNetwork || f.hostname ? text("hostname", "Hostname") : null}
      {onNetwork || f.mgmtIp ? text("mgmtIp", "Management IP", { width: "!w-[180px]" }) : null}
    </Section>
  );

  // a missing room is told at the box to fill in next
  const missing = boxes.find((b) => b.node === null && b.options.length > 0)?.level ?? "room";
  const placement = (
    <Section title="Placement">
      {boxes.map(({ level, node, options, above }) => {
        const problem = level === missing ? err("locationId")?.replace(/^Location is/, `${levelName(level)} is`) : undefined;
        return (
          <Field key={level} label={levelName(level)} required={level === "site" || options.length > 0} error={problem}>
            {(id) => !editing ? <Plain title={node?.name}>{node?.name ?? "—"}</Plain> : (
              <Clearable label={`Clear ${levelName(level).toLowerCase()}`} on={node !== null} onClear={() => choosePlace(above)}>
                <Select
                  id={id}
                  value={node?.id ?? ""}
                  disabled={options.length === 0}
                  invalid={Boolean(problem)}
                  onChange={(e) => {
                    const chosen = options.filter((o) => String(o.id) === e.target.value);
                    choosePlace(chosen.length > 0 ? settle(chosen) : above);
                  }}
                >
                  <option value="" />
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              </Clearable>
            )}
          </Field>
        );
      })}
      {/* the rows belong to the chosen room, so the box waits for one that has rows */}
      {f.itemClass === "cabinet" && (rows.data ?? []).length > 0 ? (
        <Field label="Row" error={err("cabinet.rowId")}>
          {(id) => !editing ? <Plain>{item?.cabinet?.rowName ?? "—"}</Plain> : (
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
      ) : null}
      {fit === "rack" || fit === "zero_u" || fit === "sensor" ? (
        <Field label="Rack" error={err("cabinetId")}>
          {(id) => !editing && item?.cabinetName ? <Plain>{item.cabinetName}</Plain> : (
            <Select
              id={id}
              value={f.cabinetId}
              invalid={Boolean(err("cabinetId"))}
              onChange={(e) => {
                const cabinet = e.target.value;
                setUCleared(false);
                // another rack: look for a free U there; back to its own rack: back to its own U
                setDraft((old) => ({ ...old, cabinetId: cabinet, uPosition: item?.uPosition && cabinet === String(item.cabinetId) ? String(item.uPosition) : "" }));
              }}
            >
              <option value="">{fit === "sensor" ? "Room sensor" : "Not in a rack"}</option>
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
      {fit === "rack" && (editing || cabinetId !== null) ? (
        <>
          <Field label="U position" required={cabinetId !== null} error={err("uPosition") ?? uProblem}>
            {(id) => !editing && item ? <Plain>{uRange(item) || "—"}</Plain> : (
              <div className="flex items-center gap-2">
                <TextInput
                  id={id}
                  type="number"
                  min={1}
                  className="!w-[80px]"
                  disabled={cabinetId === null}
                  invalid={Boolean(err("uPosition") ?? uProblem)}
                  value={uPosition}
                  onChange={(e) => {
                    setUCleared(e.target.value === "");
                    set("uPosition", e.target.value);
                  }}
                />
                {ru && ru > 1 && uPosition ? <span className="whitespace-nowrap text-muted">{`to U${Number(uPosition) + ru - 1}`}</span> : null}
              </div>
            )}
          </Field>
          <Field label="Face" error={err("face") ?? err("rails")}>
            {(id) => (
              <Select
                id={id}
                className="!w-[160px]"
                disabled={cabinetId === null}
                value={cabinetId === null ? "" : f.rails === "both" ? "both" : f.face}
                onChange={(e) => {
                  const both = e.target.value === "both";
                  setDraft((old) => ({ ...old, face: both ? "front" : e.target.value, rails: both ? "both" : "" }));
                }}
              >
                {cabinetId === null ? <option value="" /> : null}
                <option value="front">Front</option>
                <option value="back">Back</option>
                {model?.fullDepth && f.rails !== "both" ? null : <option value="both">Front and back</option>}
              </Select>
            )}
          </Field>
        </>
      ) : null}
      {fit === "zero_u" && (editing || cabinetId !== null) ? (
        <Field label="Zero-U side" error={err("zeroUSide")}>
          {(id) => (
            <Select id={id} className="!w-[120px]" {...bind("zeroUSide")} disabled={cabinetId === null} value={cabinetId === null ? "" : f.zeroUSide}>
              {cabinetId === null ? <option value="" /> : null}
              <option value="left">Left</option>
              <option value="right">Right</option>
            </Select>
          )}
        </Field>
      ) : null}
      {fit === "sensor" && (editing || cabinetId !== null) ? (
        <Field label="Sensor position" error={err("sensorPosition")}>
          {(id) => (
            <Select id={id} className="!w-[160px]" {...bind("sensorPosition")} disabled={cabinetId === null} value={cabinetId === null ? "" : f.sensorPosition}>
              {cabinetId === null ? <option value="" /> : null}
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
        {(id) => !editing ? (
          <Plain title={humanize(f.status)}>
            <span className={`text-level-${statusLevel(f.status)}`}>{humanize(f.status)}</span>
          </Plain>
        ) : (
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
  const purchase = (
    <Section title="Purchase">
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
    </Section>
  );
  const notes = (
    <Section title="Notes">
      <div className="col-span-2">
        <TextArea aria-label="Notes" className={f.itemClass === "generator" ? "asset-notes asset-notes-low" : "asset-notes"} placeholder={editing ? undefined : "—"} invalid={Boolean(err("notes"))} {...bind("notes")} />
        {err("notes") ? <span className="help-error">{err("notes")}</span> : null}
      </div>
    </Section>
  );
  const customFields = defs.map((d) => (
    <CustomFieldInput
      key={d.id}
      def={d}
      value={f.customFields[String(d.id)]}
      editing={editing}
      error={err(`customFields.${d.id}`)}
      onChange={(v) => set("customFields", { ...f.customFields, [String(d.id)]: v })}
    />
  ));

  const submit = (e: { preventDefault: () => void }) => {
    e.preventDefault();
    if (editing && !save.isPending) save.mutate(false);
  };
  const fields = clsx("asset-fields", !editing && "view");
  // the files are saved by themselves, so they stand outside the form
  const details = (
    <div className="asset-edit" ref={formBox}>
      <div className={clsx("asset-form", editing && "form-typing")}>
        <form className="asset-fields" onSubmit={submit}>
          <button type="submit" hidden />
          <fieldset disabled={!editing} className={fields}>
            <div className="asset-column">
              {hardware}
              {notes}
            </div>
            <div className="asset-column">
              <div className={clsx("asset-identity", isNew && "asset-identity-new")}>{identity}</div>
              {placement}
            </div>
            <div>
              {status}
              {purchase}
            </div>
          </fieldset>
        </form>
        {item || (customDefs.data ?? []).length > 0 ? (
          <div className="asset-extra form-card">
            <div className="form-section">{item ? "Custom fields and files" : "Custom fields"}</div>
            {defs.length > 0 ? (
              <form onSubmit={submit}>
                <button type="submit" hidden />
                <fieldset disabled={!editing} className={clsx("form-horizontal form-rows", !editing && "view")}>
                  {customFields}
                </fieldset>
              </form>
            ) : (
              <Plain>
                <span className="text-muted">No custom fields</span>
              </Plain>
            )}
            {item ? (
              <div className="form-horizontal form-rows">
                <label>Files</label>
                <FilesList key={item.id} item={item} />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      {editing && (isNew || goesInRack) ? <div className="asset-rack">{drawnRack()}</div> : null}
    </div>
  );

  return (
    <>
      <Datalists />
      <Box
        primary
        flush
        className="asset-panel"
        bodyClassName="flex min-h-0 flex-1 flex-col"
        title={
          <>
            {item?.cabinetId ? (
              <>
                <Link to={assetPath(item.cabinetId)}>{item.cabinetName}</Link>
                {" › "}
              </>
            ) : null}
            {isNew ? "New item" : item.name}
          </>
        }
        tools={
          <>
            {editing ? (
              <>
                <Button size="sm" variant="primary" busy={save.isPending} onClick={() => save.mutate(false)}>
                  Save
                </Button>
                {isNew ? (
                  <Button size="sm" disabled={save.isPending} onClick={() => save.mutate(true)}>
                    Save & add another
                  </Button>
                ) : null}
                <Button size="sm" onClick={cancel}>
                  Cancel
                </Button>
              </>
            ) : item && canEdit ? (
              <>
                <Button size="sm" variant="primary" icon={mdiPencil} onClick={startEdit}>
                  Edit
                </Button>
                <MoreMenu key={item.id} item={item} onClone={() => setCloning(true)} onDelete={() => setRemoving(true)} />
              </>
            ) : null}
          </>
        }
        footer={
          formError ? (
            <span className="help-error !mt-0" role="alert">
              {formError}
            </span>
          ) : undefined
        }
      >
        {isNew ? null : (
          <div className="nav-tabs flex-none" role="tablist" aria-label="Asset">
            {(isCabinet ? RACK_TABS : TABS).map((t) => (
              <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? "active" : undefined} onClick={() => setTab(t.key)}>
                {t.label}
              </button>
            ))}
          </div>
        )}
        <div role={isNew ? undefined : "tabpanel"} className="min-h-0 flex-1 overflow-auto">
          {tab === "details" ? details : null}
          {item && tab === "overview" ? (
            <Suspense fallback={<div className="table-empty">Loading…</div>}>
              <AssetOverview item={item} />
            </Suspense>
          ) : null}
          {item && tab === "power" ? <PowerTab key={item.id} item={item} /> : null}
          {item && tab === "monitoring" ? <MonitoringTab key={item.id} item={item} /> : null}
          {item && tab === "history" ? <HistoryTab key={item.id} item={item} /> : null}
          {item && tab === "row" ? <RowView item={item} onOpen={() => setTab("overview")} /> : null}
        </div>
      </Box>

      <ConfirmDialog
        open={blocker.state === "blocked"}
        title="Discard changes?"
        confirmLabel="Discard"
        onConfirm={() => blocker.proceed?.()}
        onClose={() => blocker.reset?.()}
      >
        <InfoTable head={false}>
          <InfoRow label="Not saved">{f.name || "New item"}</InfoRow>
        </InfoTable>
      </ConfirmDialog>
      {cloning && item ? <CloneDialog item={item} onClose={() => setCloning(false)} /> : null}
      <ConfirmDialog open={removing} title={`Delete ${item?.name ?? ""}`} busy={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setRemoving(false)}>
        {item ? (
          <InfoTable>
            <InfoRow label="Class">{classLabel(item.itemClass)}</InfoRow>
            <InfoRow label="Location">{item.locationPath}</InfoRow>
            {item.cabinetName ? (
              <InfoRow label="Rack">
              {item.cabinetName}
              {item.uPosition ? `  U${item.uPosition}` : ""}
              </InfoRow>
            ) : null}
            <InfoRow label="Status">{humanize(item.status)}</InfoRow>
          </InfoTable>
        ) : null}
      </ConfirmDialog>
    </>
  );
}

interface AssetPanelProps {
  /** The open asset; null for a new one. */
  itemId: number | null;
  isNew: boolean;
  tab: TabKey;
  onTab: (tab: TabKey) => void;
}

/** Everything about one asset beside the tree, viewed and edited in place; or the form of a new one (?cabinetId=&u=&face=&class=). */
export function AssetPanel({ itemId, isNew, tab, onTab }: AssetPanelProps) {
  const [params] = useSearchParams();
  const { locationId: scopeId } = useLocationScope();
  const tree = useLocationTree();
  const cabinetParam = isNew ? Number(params.get("cabinetId")) || null : null;

  const item = useQuery({ queryKey: itemKey(itemId ?? 0), queryFn: ({ signal }) => getItem(itemId!, signal), enabled: itemId !== null, placeholderData: keepPreviousData, meta: { silent: true } });
  const cabinet = useQuery({ queryKey: itemKey(cabinetParam ?? 0), queryFn: ({ signal }) => getItem(cabinetParam!, signal), enabled: cabinetParam !== null });

  const scopeRoom = flattenLocations(tree.data ?? []).find((l) => l.id === scopeId && l.canContainAssets)?.id ?? null;
  const failed = isNew ? cabinet.error : item.error;
  const waiting = isNew ? cabinetParam !== null && cabinet.isPending : itemId !== null && item.isPending;

  if (waiting || failed || (!isNew && !item.data)) {
    return (
      <Box primary flush className="asset-panel" title={isNew ? "New item" : "Asset"}>
        <div className="table-empty">{waiting ? "Loading…" : failed ? errorMessage(failed) : "Not found"}</div>
      </Box>
    );
  }

  const u = Number(params.get("u")) || null;
  const face = params.get("face") === "back" ? "back" : "front";
  const defaults: NewItemDefaults = {
    itemClass: params.get("class") || "server",
    locationId: cabinet.data?.locationId ?? scopeRoom,
    cabinetId: cabinet.data?.itemClass === "cabinet" ? cabinet.data.id : null,
    uPosition: u,
    face,
  };
  return <ItemEditor key={isNew ? `new/${cabinetParam}/${u}/${face}` : "asset"} item={isNew ? null : item.data!} defaults={defaults} tab={tab} onTab={onTab} />;
}
