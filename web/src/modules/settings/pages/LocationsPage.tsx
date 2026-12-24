import {
  mdiCheck, mdiChevronDown, mdiChevronRight, mdiClose, mdiDeleteOutline, mdiPencil, mdiPlus,
} from "@mdi/js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useMemo, useRef, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";

import { LocationPicker } from "@/app/layout/LocationPicker";
import { countsBelow, useLocationScope, useLocationTree } from "@/app/layout/locations";
import type { LocationNode } from "@/app/layout/locations";
import { ApiError, errorMessage } from "@/shared/api/apiFetch";
import { humanize } from "@/shared/format";
import { LEVEL_NAMES, levelIcon, levelName } from "@/shared/locationLevels";
import { Box } from "@/shared/ui/Box";
import { Button, ToolButton } from "@/shared/ui/Button";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { Checkbox, Field, Select, TextInput } from "@/shared/ui/Field";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { Icon } from "@/shared/ui/Icon";
import { StatusBadge } from "@/shared/ui/Status";

import {
  LEVELS, createLocation, createRow, deleteLocation, deleteRow, fieldError, formLine, getLocation, getRows, locationKey, numberOrNull, rowsKey,
  textOrNull, updateLocation, updateRow,
} from "../api";
import { DEVICES } from "@/modules/assets/api";
import type { Level, LocationDetail, LocationWrite, RoomRow } from "../api";
import { SettingsFrame } from "../SettingsFrame";

const SPACE_TYPES = [
  { value: "white", label: "White space" },
  { value: "grey", label: "Grey space" },
  { value: "other", label: "Other" },
];
const AISLES = [
  { value: "none", label: "None" },
  { value: "cold", label: "Cold aisle" },
  { value: "hot", label: "Hot aisle" },
];

const LABEL_WIDTH = { "--label-width": "128px" } as CSSProperties;

export interface TreeRow extends LocationNode {
  depth: number;
  path: string;
  /** Ids from the site down to the parent. */
  ancestors: number[];
}

export function treeRows(nodes: ReadonlyArray<LocationNode>, ancestors: number[] = [], parentPath = ""): TreeRow[] {
  return nodes.flatMap((n) => {
    const path = parentPath ? `${parentPath} › ${n.name}` : n.name;
    return [{ ...n, depth: ancestors.length, path, ancestors }, ...treeRows(n.children, [...ancestors, n.id], path)];
  });
}

const rank = (level: string) => LEVELS.indexOf(level as Level);

/** Levels a new location may have under this parent (any deeper level; a site when there is no parent). */
/**
 * The time zones a location can be given, grouped by region for the dropdown: every zone the browser knows, plus UTC and the
 * location's own zone when the browser's list leaves them out.
 */
export function timeZoneGroups(current: string): Array<{ region: string; zones: string[] }> {
  let known: string[] = [];
  try {
    known = Intl.supportedValuesOf("timeZone");
  } catch {
    // an old browser: the dropdown still offers UTC and the current zone
  }
  const groups = new Map<string, string[]>();
  for (const zone of [...new Set(["UTC", current, ...known])].filter(Boolean).sort()) {
    const region = zone.includes("/") ? zone.slice(0, zone.indexOf("/")) : "Other";
    groups.set(region, [...(groups.get(region) ?? []), zone]);
  }
  return [...groups].map(([region, zones]) => ({ region, zones })).sort((a, b) => (a.region === "Other" ? 1 : b.region === "Other" ? -1 : a.region.localeCompare(b.region)));
}

export function childLevels(parent: { level: string; canContainAssets: boolean } | null): Level[] {
  if (!parent) return ["site"];
  if (parent.canContainAssets) return [];
  return LEVELS.filter((l) => rank(l) > rank(parent.level));
}

interface Draft {
  parentId: number | null;
  level: Level;
}

/**
 * What the add buttons offer for the selected location: one more at its own level, then the level below it.
 * A facility is offered only from a facility (or an empty list), a room offers only another room.
 */
export function addChoices(selected: Pick<TreeRow, "id" | "level" | "canContainAssets" | "ancestors"> | null): Draft[] {
  if (!selected) return [{ parentId: null, level: "site" }];
  const below = childLevels(selected)[0];
  return [
    { parentId: selected.ancestors[selected.ancestors.length - 1] ?? null, level: selected.level as Level },
    ...(below ? [{ parentId: selected.id, level: below }] : []),
  ];
}

const text = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v));

function LocationForm({ detail, draft, all, onSaved, onCancel }: {
  detail: LocationDetail | null;
  draft: Draft | null;
  all: TreeRow[];
  /** `another`: the form stays open for the next one. */
  onSaved: (saved: LocationDetail, another: boolean) => void;
  onCancel: () => void;
}) {
  const parentOfDraft = draft ? (all.find((l) => l.id === draft.parentId) ?? null) : null;
  const [level, setLevel] = useState<string>(detail?.level ?? draft?.level ?? "site");
  const [parentId, setParentId] = useState<number | null>(detail?.parentId ?? draft?.parentId ?? null);
  const [f, setF] = useState({
    code: detail?.code ?? "",
    name: detail?.name ?? "",
    status: detail?.status ?? "active",
    spaceType: detail?.spaceType ?? (draft?.level === "room" ? "white" : "other"),
    timezone: detail?.timezone ?? "Asia/Singapore",
    country: text(detail?.country),
    street: text(detail?.street),
    city: text(detail?.city),
    state: text(detail?.state),
    postalCode: text(detail?.postalCode),
    latitude: text(detail?.latitude),
    longitude: text(detail?.longitude),
    areaM2: text(detail?.areaM2),
    lengthM: text(detail?.lengthM),
    widthM: text(detail?.widthM),
    raisedFloorHeightM: text(detail?.raisedFloorHeightM),
    powerCapacityKw: text(detail?.powerCapacityKw),
    coolingCapacityKw: text(detail?.coolingCapacityKw),
  });
  const [canContainAssets, setCanContainAssets] = useState(detail?.canContainAssets ?? draft?.level === "room");
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => setF((old) => ({ ...old, [key]: e.target.value }));
  const err = (key: string) => fieldError(errors, key);

  const zoneGroups = useMemo(() => timeZoneGroups(detail?.timezone ?? "Asia/Singapore"), [detail?.timezone]);

  // Possible parents: a higher level, not this location or anything under it, and not a place that holds assets.
  const parentIds = new Set(all.filter((l) => rank(l.level) < rank(level) && !l.canContainAssets && l.id !== detail?.id && !l.ancestors.includes(detail?.id ?? -1)).map((l) => l.id));
  const levels = detail ? [detail.level as Level] : childLevels(parentOfDraft);

  const form = useRef<HTMLFormElement>(null);
  const save = useMutation({
    mutationFn: (_another: boolean) => {
      const body: LocationWrite = {
        code: f.code.trim(), name: f.name.trim(), level, parentId: level === "site" ? null : parentId, spaceType: f.spaceType, canContainAssets,
        timezone: f.timezone.trim(), status: f.status, country: textOrNull(f.country), street: textOrNull(f.street), city: textOrNull(f.city),
        state: textOrNull(f.state), postalCode: textOrNull(f.postalCode), latitude: numberOrNull(f.latitude), longitude: numberOrNull(f.longitude),
        areaM2: numberOrNull(f.areaM2), lengthM: numberOrNull(f.lengthM), widthM: numberOrNull(f.widthM),
        raisedFloorHeightM: numberOrNull(f.raisedFloorHeightM), powerCapacityKw: numberOrNull(f.powerCapacityKw), coolingCapacityKw: numberOrNull(f.coolingCapacityKw),
      };
      return detail ? updateLocation(detail.id, body) : createLocation(body);
    },
    onMutate: () => {
      setErrors({});
      setFormError(null);
    },
    onSuccess: (saved, another) => {
      toast.success(`${saved.name} ${detail ? "saved" : "added"}`);
      onSaved(saved, another);
      if (!another) return;
      // the next one: same place and kind, its own code, name and size
      setF((old) => ({ ...old, code: "", name: "", areaM2: "", lengthM: "", widthM: "", raisedFloorHeightM: "", powerCapacityKw: "", coolingCapacityKw: "" }));
      form.current?.querySelector<HTMLInputElement>('input[type="text"]')?.focus();
    },
    onError: (error) => {
      setFormError(formLine(error, ["level", "parentId", ...Object.keys(f)]));
      if (error instanceof ApiError) setErrors(error.fieldErrors);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!save.isPending) save.mutate(false);
  };
  const input = (key: keyof typeof f, label: string, opts: { required?: boolean; number?: boolean; width?: number } = {}) => (
    <Field label={label} required={opts.required} error={err(key)}>
      {(id) => (
        <TextInput
          id={id}
          type={opts.number ? "number" : "text"}
          step={opts.number ? "any" : undefined}
          style={opts.width ? { width: opts.width } : undefined}
          value={f[key]}
          invalid={Boolean(err(key))}
          onChange={set(key)}
        />
      )}
    </Field>
  );
  const hasAddress = level === "site" || level === "building";
  const isRoomLike = level === "room" || level === "floor";

  return (
    <Box
      primary
      title={detail ? detail.name : `New ${levelName(level).toLowerCase()}`}
      tools={detail ? <StatusBadge status={detail.status} /> : null}
      footer={
        <div className="flex items-center gap-2">
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate(false)}>
            Save
          </Button>
          {draft ? (
            <>
              <Button disabled={save.isPending} onClick={() => save.mutate(true)}>
                Save & add another
              </Button>
              <Button onClick={onCancel}>Cancel</Button>
            </>
          ) : null}
          {formError ? (
            <span className="help-error !mt-0" role="alert">
              {formError}
            </span>
          ) : null}
        </div>
      }
    >
      <form ref={form} onSubmit={submit} className="grid grid-cols-2 gap-x-[24px] gap-y-[14px]">
        <button type="submit" hidden />
        <div className="form-horizontal content-start" style={LABEL_WIDTH}>
          <Field label="Level" required error={err("level")}>
            {(id) => (
              <Select id={id} value={level} disabled={levels.length < 2} onChange={(e) => setLevel(e.target.value)}>
                {levels.map((l) => (
                  <option key={l} value={l}>
                    {levelName(l)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {level !== "site" ? (
            <Field label="Parent" required error={err("parentId")}>
              {(id) => (
                <LocationPicker id={id} pick="parent" allowed={parentIds} value={parentId} invalid={Boolean(err("parentId"))} onChange={setParentId} />
              )}
            </Field>
          ) : null}
          {input("code", "Code", { required: true, width: 160 })}
          {input("name", "Name", { required: true })}
          <Field label="Status" error={err("status")}>
            {(id) => (
              <Select id={id} className="!w-[160px]" value={f.status} onChange={set("status")}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
            )}
          </Field>
          <Field label="Space type" error={err("spaceType")}>
            {(id) => (
              <Select id={id} className="!w-[160px]" value={f.spaceType} onChange={set("spaceType")}>
                {SPACE_TYPES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Assets">
            {() => (
              <div className="pt-[5px]">
                <Checkbox label="Can contain assets" checked={canContainAssets} onChange={(e) => setCanContainAssets(e.target.checked)} />
              </div>
            )}
          </Field>
          <Field label="Time zone" required error={err("timezone")}>
            {(id) => (
              <Select id={id} value={f.timezone} invalid={Boolean(err("timezone"))} onChange={set("timezone")}>
                {zoneGroups.map((g) => (
                  <optgroup key={g.region} label={g.region}>
                    {g.zones.map((z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            )}
          </Field>
        </div>

        <div className="form-horizontal content-start" style={LABEL_WIDTH}>
          <div className="form-section">Size and capacity</div>
          {input("areaM2", "Area (m²)", { number: true, width: 120 })}
          {isRoomLike ? input("lengthM", "Length (m)", { required: level === "room", number: true, width: 120 }) : null}
          {isRoomLike ? input("widthM", "Width (m)", { required: level === "room", number: true, width: 120 }) : null}
          {isRoomLike ? input("raisedFloorHeightM", "Raised floor (m)", { number: true, width: 120 }) : null}
          {input("powerCapacityKw", "Power (kW)", { number: true, width: 120 })}
          {input("coolingCapacityKw", "Cooling (kW)", { number: true, width: 120 })}
          {hasAddress ? (
            <>
              <div className="form-section">Address</div>
              {input("street", "Street")}
              {input("city", "City")}
              {input("state", "State")}
              {input("postalCode", "Postal code", { width: 120 })}
              {input("country", "Country")}
              {input("latitude", "Latitude", { number: true, width: 120 })}
              {input("longitude", "Longitude", { number: true, width: 120 })}
            </>
          ) : null}
        </div>
      </form>
    </Box>
  );
}

function RowsBox({ roomId }: { roomId: number }) {
  const queryClient = useQueryClient();
  const { data: rows, isLoading } = useQuery({ queryKey: rowsKey(roomId), queryFn: ({ signal }) => getRows(roomId, signal) });
  const [name, setName] = useState("");
  const [aisle, setAisle] = useState("none");
  const [editing, setEditing] = useState<{ id: number; name: string; aisleType: string } | null>(null);
  const [removing, setRemoving] = useState<RoomRow | null>(null);
  // set when Add row is pressed with no name: the name box is marked and takes the cursor
  const [nameMissing, setNameMissing] = useState(false);
  const nameId = useId();
  const refresh = () => queryClient.invalidateQueries({ queryKey: rowsKey(roomId) });

  const addRow = () => {
    if (add.isPending) return;
    if (name.trim()) return add.mutate();
    setNameMissing(true);
    document.getElementById(nameId)?.focus();
  };
  const add = useMutation({
    mutationFn: () => createRow(roomId, { name: name.trim(), aisleType: aisle }),
    onSuccess: async () => {
      setName("");
      await refresh();
    },
  });
  const save = useMutation({
    mutationFn: (row: { id: number; name: string; aisleType: string }) => updateRow(row.id, { name: row.name.trim(), aisleType: row.aisleType }),
    onSuccess: async () => {
      setEditing(null);
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: number) => deleteRow(id),
    onSuccess: async () => {
      setRemoving(null);
      await refresh();
    },
  });

  return (
    <Box title="Rows" flush className="mt-[15px]">
      <table className="table table-edit">
        <thead>
          <tr>
            <th>Row</th>
            <th style={{ width: 170 }}>Aisle containment</th>
            <th className="num" style={{ width: 90 }}>Racks</th>
            <th style={{ width: 76 }} />
          </tr>
        </thead>
        <tbody>
          {(rows ?? []).map((r) =>
            editing?.id === r.id ? (
              <tr key={r.id}>
                <td>
                  <TextInput aria-label="Row name" value={editing.name} autoFocus onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                </td>
                <td>
                  <Select aria-label="Aisle containment" value={editing.aisleType} onChange={(e) => setEditing({ ...editing, aisleType: e.target.value })}>
                    {AISLES.map((a) => (
                      <option key={a.value} value={a.value}>
                        {a.label}
                      </option>
                    ))}
                  </Select>
                </td>
                <td className="num">{r.cabinetCount}</td>
                <td className="actions">
                  <ToolButton icon={mdiCheck} label="Save row" disabled={!editing.name.trim() || save.isPending} onClick={() => save.mutate(editing)} />
                  <ToolButton icon={mdiClose} label="Cancel" onClick={() => setEditing(null)} />
                </td>
              </tr>
            ) : (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td>{AISLES.find((a) => a.value === r.aisleType)?.label ?? r.aisleType}</td>
                <td className="num">{r.cabinetCount}</td>
                <td className="actions">
                  <ToolButton icon={mdiPencil} label={`Edit row ${r.name}`} onClick={() => setEditing({ id: r.id, name: r.name, aisleType: r.aisleType })} />
                  <ToolButton icon={mdiDeleteOutline} label={`Delete row ${r.name}`} onClick={() => setRemoving(r)} />
                </td>
              </tr>
            ),
          )}
          {rows?.length === 0 ? (
            <tr>
              <td colSpan={4} className="table-empty">
                No rows
              </td>
            </tr>
          ) : null}
          {isLoading ? (
            <tr>
              <td colSpan={4} className="table-empty">
                Loading…
              </td>
            </tr>
          ) : null}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={4}>
              <div className="row-add">
                <label htmlFor={nameId}>New row</label>
                <TextInput
                  id={nameId}
                  placeholder="Row name"
                  maxLength={20}
                  value={name}
                  invalid={nameMissing}
                  onChange={(e) => {
                    setName(e.target.value);
                    setNameMissing(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") addRow();
                  }}
                />
                <Select aria-label="New row aisle containment" value={aisle} onChange={(e) => setAisle(e.target.value)}>
                  {AISLES.map((a) => (
                    <option key={a.value} value={a.value}>
                      {a.label}
                    </option>
                  ))}
                </Select>
                <Button variant="primary" size="sm" icon={mdiPlus} busy={add.isPending} onClick={addRow}>
                  Add row
                </Button>
              </div>
            </td>
          </tr>
        </tfoot>
      </table>
      <ConfirmDialog open={removing !== null} title="Delete row" busy={remove.isPending} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing.id)}>
        <InfoTable>
          <InfoRow label="Row">{removing?.name}</InfoRow>
          <InfoRow label="Racks">{removing?.cabinetCount}</InfoRow>
        </InfoTable>
      </ConfirmDialog>
    </Box>
  );
}

/** How many racks or devices a location holds; a click lists them in Assets. */
function CountLink({ count, kind, location }: { count: number; kind: "racks" | "devices"; location: TreeRow }) {
  const { setLocationId } = useLocationScope();
  if (count === 0) return 0;
  return (
    <Link
      to={`/assets?class=${kind === "racks" ? "cabinet" : DEVICES}`}
      aria-label={`${count} ${kind} in ${location.name}`}
      onClick={(e) => {
        e.stopPropagation();
        setLocationId(location.id);
      }}
    >
      {count.toLocaleString("en-GB")}
    </Link>
  );
}

/** Settings › Locations: the site › building › floor › room tree, each location's details, and the rows of a room. */
export function LocationsPage() {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const { data: tree, isLoading, isError, error } = useLocationTree();
  const all = useMemo(() => treeRows(tree ?? []), [tree]);
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState(false);

  const selectedId = Number(params.get("id")) || all[0]?.id || 0;
  const selected = all.find((l) => l.id === selectedId) ?? null;
  const select = (id: number) => {
    setDraft(null);
    setParams({ id: String(id) }, { replace: true });
  };

  const detailQuery = useQuery({
    queryKey: locationKey(selectedId),
    queryFn: ({ signal }) => getLocation(selectedId, signal),
    enabled: selectedId > 0 && selected !== null && !draft,
  });
  const detail = detailQuery.data ?? null;

  // a saved room may have gained or resized its floor plan, so the plan and the floor map are read again too
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["locations"] }),
      queryClient.invalidateQueries({ queryKey: ["floorplan"] }),
      queryClient.invalidateQueries({ queryKey: ["scene"] }),
    ]);
  const remove = useMutation({
    mutationFn: () => deleteLocation(selectedId),
    onSuccess: async () => {
      toast.success("Location deleted");
      setRemoving(false);
      const parent = selected?.ancestors[selected.ancestors.length - 1];
      setParams(parent ? { id: String(parent) } : {}, { replace: true });
      await refresh();
    },
    onError: () => setRemoving(false),
  });

  const visible = all.filter((l) => !l.ancestors.some((a) => collapsed.has(a)));
  const toggle = (id: number) =>
    setCollapsed((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const choices = addChoices(selected);

  return (
    <SettingsFrame crumbs={[{ label: "Locations" }, ...(selected && !draft ? [{ label: selected.name }] : [])]} fill>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(430px,5fr)_minmax(0,8fr)] gap-[15px]">
        <Box
          title="Locations"
          flush
          className="flex min-h-0 flex-col"
          bodyClassName="min-h-0 flex-1 overflow-auto"
          footer={
            <ul className="tree-legend" aria-label="Level icons">
              {LEVELS.map((l) => (
                <li key={l}>
                  <Icon path={levelIcon(l)} size={16} className="tree-icon" />
                  {LEVEL_NAMES[l]}
                </li>
              ))}
            </ul>
          }
          tools={
            <>
              {choices.map((c) => (
                <Button key={c.level} size="sm" icon={mdiPlus} onClick={() => setDraft(c)}>
                  {levelName(c.level)}
                </Button>
              ))}
              <Button size="sm" icon={mdiDeleteOutline} disabled={!selected || Boolean(draft)} onClick={() => setRemoving(true)}>
                Delete
              </Button>
            </>
          }
        >
          <table className="table table-hover">
            <thead>
              <tr>
                <th>Name</th>
                <th>Level</th>
                <th>Code</th>
                <th>Space</th>
                <th className="num">Racks</th>
                <th className="num">Devices</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((l) => ({ l, count: countsBelow(l) })).map(({ l, count }) => (
                <tr key={l.id} className={`cursor-pointer ${l.id === selectedId && !draft ? "selected" : ""}`} onClick={() => select(l.id)}>
                  <td>
                    <span className="tree-cell" style={{ paddingLeft: l.depth * 18 }}>
                      {l.children.length > 0 ? (
                        <button
                          type="button"
                          className="tree-toggle"
                          aria-label={collapsed.has(l.id) ? `Expand ${l.name}` : `Collapse ${l.name}`}
                          aria-expanded={!collapsed.has(l.id)}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggle(l.id);
                          }}
                        >
                          <Icon path={collapsed.has(l.id) ? mdiChevronRight : mdiChevronDown} size={16} />
                        </button>
                      ) : (
                        <span className="tree-toggle" />
                      )}
                      <Icon path={levelIcon(l.level)} size={16} className="tree-icon" />
                      {l.name}
                      {l.status !== "active" ? <span className="label label-off ml-2">Inactive</span> : null}
                    </span>
                  </td>
                  <td>{levelName(l.level)}</td>
                  <td>{l.code}</td>
                  <td>{l.spaceType === "other" ? "—" : humanize(l.spaceType)}</td>
                  <td className="num">
                    <CountLink count={count.racks} kind="racks" location={l} />
                  </td>
                  <td className="num">
                    <CountLink count={count.devices} kind="devices" location={l} />
                  </td>
                </tr>
              ))}
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={6} className="table-empty" role={isError ? "alert" : undefined}>
                    {isLoading ? "Loading…" : isError ? errorMessage(error) : "No locations"}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Box>

        <div className="min-h-0 overflow-auto">
          {draft ? (
            <LocationForm
              key={`new:${draft.parentId}:${draft.level}`}
              detail={null}
              draft={draft}
              all={all}
              onCancel={() => setDraft(null)}
              onSaved={async (saved, another) => {
                await refresh();
                if (!another) select(saved.id);
              }}
            />
          ) : detail && detail.id === selectedId ? (
            <>
              <LocationForm key={`${detail.id}:${detailQuery.dataUpdatedAt}`} detail={detail} draft={null} all={all} onCancel={() => undefined} onSaved={refresh} />
              {detail.level === "room" ? <RowsBox key={detail.id} roomId={detail.id} /> : null}
            </>
          ) : (
            <Box>
              <div className="table-empty">{detailQuery.isError ? errorMessage(detailQuery.error) : all.length === 0 && tree ? "No location selected" : "Loading…"}</div>
            </Box>
          )}
        </div>
      </div>

      <ConfirmDialog open={removing} title="Delete location" busy={remove.isPending} onClose={() => setRemoving(false)} onConfirm={() => remove.mutate()}>
        <InfoTable>
          <InfoRow label="Location">{selected?.path}</InfoRow>
          <InfoRow label="Level">{levelName(selected?.level)}</InfoRow>
          <InfoRow label="Child locations">{selected?.children.length ?? 0}</InfoRow>
          <InfoRow label="Items">{selected?.itemCount ?? 0}</InfoRow>
        </InfoTable>
      </ConfirmDialog>
    </SettingsFrame>
  );
}
