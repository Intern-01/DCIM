import { mdiDeleteOutline } from "@mdi/js";
import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

import { Button } from "@/shared/ui/Button";
import { Select, TextInput } from "@/shared/ui/Field";

import type { AreaDoor, SceneArea } from "../api";
import { withDoorsInside } from "../areas";
import { RotationPick } from "./RotationPick";

const LABELS = { "--label-width": "86px" } as CSSProperties;

interface PanelProps {
  busy: boolean;
  /** Field messages from the API. */
  fieldErrors: Record<string, string[]>;
  onDelete: () => void;
  /** The area as it would be after Save, for the map to draw; null when nothing is changed. */
  onPreview: (area: SceneArea | null) => void;
}

function usePreview(draft: SceneArea | null, onPreview: (area: SceneArea | null) => void) {
  // by its content: the draft is a new object on every render
  const text = draft && JSON.stringify(draft);
  useEffect(() => {
    onPreview(text ? (JSON.parse(text) as SceneArea) : null);
    return () => onPreview(null);
  }, [text, onPreview]);
}

function Actions({ ready, busy, onDelete }: { ready: boolean; busy: boolean; onDelete: () => void }) {
  return (
    <div className="col-span-2 flex justify-end gap-2">
      <Button type="submit" variant="primary" disabled={!ready} busy={busy}>
        Save
      </Button>
      <Button icon={mdiDeleteOutline} disabled={busy} onClick={onDelete}>
        Delete
      </Button>
    </div>
  );
}

function PanelForm({ ready, busy, onSave, children }: { ready: boolean; busy: boolean; onSave: () => void; children: ReactNode }) {
  return (
    <form
      className="form-horizontal"
      style={LABELS}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) onSave();
      }}
    >
      {children}
    </form>
  );
}

const positive = (text: string) => Number(text) > 0;

/** Right panel for an area of the floor plan. Give it a new key when the area changes. */
export function AreaPanel({ area, busy, fieldErrors, onSave, onDelete, onPreview, onRotate }: PanelProps & { area: SceneArea; onSave: (area: SceneArea) => void; onRotate: (deg: number) => void }) {
  const [name, setName] = useState(area.name);
  const [lengthM, setLength] = useState(String(area.lengthM));
  const [widthM, setWidth] = useState(String(area.widthM));
  const [boundary, setBoundary] = useState(area.boundary);
  const err = (key: string) => (fieldErrors[key]?.[0] ? <div className="help-error">{fieldErrors[key][0]}</div> : null);
  const changed = name.trim() !== area.name || Number(lengthM) !== area.lengthM || Number(widthM) !== area.widthM || boundary !== area.boundary;
  const ready = changed && name.trim() !== "" && positive(lengthM) && positive(widthM);
  const draft = withDoorsInside({ ...area, name: name.trim(), lengthM: Number(lengthM), widthM: Number(widthM), boundary });
  usePreview(ready ? draft : null, onPreview);
  return (
    <PanelForm ready={ready} busy={busy} onSave={() => onSave(draft)}>
      <label htmlFor="area-name" className="required">
        Name
      </label>
      <div>
        <TextInput id="area-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        {err("name")}
      </div>
      <label htmlFor="area-length" className="required">
        Length (m)
      </label>
      <div>
        <TextInput id="area-length" type="number" min="0.5" step="any" value={lengthM} onChange={(e) => setLength(e.target.value)} />
        {err("lengthM")}
      </div>
      <label htmlFor="area-width" className="required">
        Width (m)
      </label>
      <div>
        <TextInput id="area-width" type="number" min="0.5" step="any" value={widthM} onChange={(e) => setWidth(e.target.value)} />
        {err("widthM")}
        {err("doors")}
      </div>
      <label htmlFor="area-border">Border</label>
      <Select id="area-border" value={boundary} onChange={(e) => setBoundary(e.target.value as SceneArea["boundary"])}>
        <option value="wall">Wall</option>
        <option value="fence">Fence</option>
        <option value="none">None</option>
      </Select>
      <span className="control-label pt-[6px] text-right">Rotation</span>
      <RotationPick value={area.rotationDeg} onChange={onRotate} />
      <Actions ready={ready} busy={busy} onDelete={onDelete} />
    </PanelForm>
  );
}

/** Right panel for a door of an area. Give it a new key when the door changes. */
export function DoorPanel({ area, door, busy, fieldErrors, onSave, onDelete, onPreview }: PanelProps & { area: SceneArea; door: AreaDoor; onSave: (area: SceneArea) => void }) {
  const [atM, setAt] = useState(String(door.atM));
  const [widthM, setWidth] = useState(String(door.widthM));
  const [opens, setOpens] = useState(door.opens);
  const changed = Number(atM) !== door.atM || Number(widthM) !== door.widthM || opens !== door.opens;
  const ready = changed && positive(atM) && positive(widthM);
  const draft = { ...area, doors: area.doors.map((d) => (d === door ? { ...door, atM: Number(atM), widthM: Number(widthM), opens } : d)) };
  // a door past the end of its wall is not drawn: Save says what is wrong with it
  const side = door.side === "top" || door.side === "bottom" ? area.lengthM : area.widthM;
  const inside = Number(atM) >= Number(widthM) / 2 && Number(atM) + Number(widthM) / 2 <= side;
  usePreview(ready && inside ? draft : null, onPreview);
  return (
    <PanelForm ready={ready} busy={busy} onSave={() => onSave(draft)}>
      <span className="control-label pt-[6px] text-right">Area</span>
      <div className="pt-[6px]">{area.name}</div>
      <label htmlFor="door-at" className="required">
        Position (m)
      </label>
      <TextInput id="door-at" type="number" min="0" step="any" value={atM} onChange={(e) => setAt(e.target.value)} />
      <label htmlFor="door-width" className="required">
        Width (m)
      </label>
      <div>
        <TextInput id="door-width" type="number" min="0.5" step="any" value={widthM} onChange={(e) => setWidth(e.target.value)} />
        {fieldErrors.doors?.[0] ? <div className="help-error">{fieldErrors.doors[0]}</div> : null}
      </div>
      <label htmlFor="door-opens">Opens</label>
      <Select id="door-opens" value={opens} onChange={(e) => setOpens(e.target.value as AreaDoor["opens"])}>
        <option value="in">Inward</option>
        <option value="out">Outward</option>
      </Select>
      <Actions ready={ready} busy={busy} onDelete={onDelete} />
    </PanelForm>
  );
}
