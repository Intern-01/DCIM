import { classLabel } from "@/shared/itemClasses";
import { Button, ButtonGroup } from "@/shared/ui/Button";
import { Select, TextInput } from "@/shared/ui/Field";
import { NO_SIZE_TEXT, SizeInputs } from "@/shared/ui/SizeInputs";
import type { Size, SizeText } from "@/shared/ui/SizeInputs";

import type { Model, UnplacedItem } from "../api";
import type { PlacementCheck } from "../geometry";

export interface NewAssetDraft {
  name: string;
  modelId: number | null;
  rowName: string;
  status: string;
  customer: string;
  powerLimitKw: string;
  /** Own size; an empty part follows the model. */
  size: SizeText;
}

export const EMPTY_DRAFT: NewAssetDraft = { name: "", modelId: null, rowName: "", status: "planned", customer: "", powerLimitKw: "", size: NO_SIZE_TEXT };

interface PlacePanelProps {
  itemClass: string;
  source: "existing" | "new";
  onSource: (source: "existing" | "new") => void;
  /** Unplaced assets of this class. */
  candidates: ReadonlyArray<UnplacedItem>;
  itemId: number | null;
  onItemId: (id: number | null) => void;
  draft: NewAssetDraft;
  onDraft: (draft: NewAssetDraft) => void;
  /** Models of this class; the first one is used until another is picked. */
  models: ReadonlyArray<Model>;
  /** The model in effect (draft.modelId, or the first of the list). */
  modelId: number | null;
  rotation: number;
  onRotation: (deg: number) => void;
  /** "C5–C6" once a tile is picked. */
  tileLabel: string | null;
  check: PlacementCheck | null;
  /** Field messages from the API, keyed like "newItem.name". */
  fieldErrors: Record<string, string[]>;
  busy: boolean;
  onPlace: () => void;
  onCancel: () => void;
}

const ROTATION_OPTIONS = [
  { value: "0", label: "0°" },
  { value: "90", label: "90°" },
  { value: "180", label: "180°" },
  { value: "270", label: "270°" },
] as const;

/** Right panel while placing: link the outline to an existing asset or describe a new one, then Place. */
export function PlacePanel({
  itemClass, source, onSource, candidates, itemId, onItemId, draft, onDraft, models, modelId, rotation, onRotation, tileLabel, check, fieldErrors, busy, onPlace, onCancel,
}: PlacePanelProps) {
  const err = (key: string) => fieldErrors[key]?.[0] ?? fieldErrors[key.toLowerCase()]?.[0];
  const isRack = itemClass === "cabinet";
  const sizeError = (["widthMm", "depthMm", "heightMm"] as const).map((k) => err(`newItem.size.${k}`)).find(Boolean);
  const ready = tileLabel !== null && (check?.ok ?? false) && (source === "existing" ? itemId !== null : draft.name.trim() !== "" && modelId !== null);
  const set = <K extends keyof NewAssetDraft>(key: K, value: NewAssetDraft[K]) => onDraft({ ...draft, [key]: value });

  return (
    <form
      className="form-horizontal"
      style={{ "--label-width": "78px" } as React.CSSProperties}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) onPlace();
      }}
    >
      <span className="control-label pt-[6px] text-right">Class</span>
      <div className="pt-[6px]">{classLabel(itemClass)}</div>

      <span className="control-label pt-[6px] text-right">Asset</span>
      <div className="flex flex-col gap-1 pt-[5px]">
        <label className="checkbox">
          <input type="radio" name="place-source" checked={source === "existing"} disabled={candidates.length === 0} onChange={() => onSource("existing")} />
          Existing ({candidates.length})
        </label>
        <label className="checkbox">
          <input type="radio" name="place-source" checked={source === "new"} onChange={() => onSource("new")} />
          New
        </label>
      </div>

      {source === "existing" ? (
        <>
          <label htmlFor="place-item" className="required">
            Name
          </label>
          <Select id="place-item" value={itemId ?? ""} onChange={(e) => onItemId(e.target.value ? Number(e.target.value) : null)}>
            {candidates.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </>
      ) : (
        <>
          <label htmlFor="place-name" className="required">
            Name
          </label>
          <div>
            <TextInput id="place-name" value={draft.name} maxLength={100} invalid={Boolean(err("newItem.name"))} onChange={(e) => set("name", e.target.value)} />
            {err("newItem.name") ? <div className="help-error">{err("newItem.name")}</div> : null}
          </div>
          <label htmlFor="place-model" className="required">
            Model
          </label>
          <div>
            <Select id="place-model" value={modelId ?? ""} invalid={Boolean(err("newItem.modelId"))} onChange={(e) => set("modelId", e.target.value ? Number(e.target.value) : null)}>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.makeName} {m.name}
                </option>
              ))}
            </Select>
            {err("newItem.modelId") ? <div className="help-error">{err("newItem.modelId")}</div> : null}
          </div>
          {itemClass !== "sensor" ? (
            <>
              <label htmlFor="place-size">Size (mm)</label>
              <div>
                <SizeInputs
                  id="place-size"
                  value={draft.size}
                  model={models.find((m) => m.id === modelId)}
                  invalid={(k: keyof Size) => Boolean(err(`newItem.size.${k}`))}
                  onChange={(k, value) => set("size", { ...draft.size, [k]: value })}
                />
                {sizeError ? <div className="help-error">{sizeError}</div> : null}
              </div>
            </>
          ) : null}
          {isRack ? (
            <>
              <label htmlFor="place-row">Row</label>
              <TextInput id="place-row" value={draft.rowName} maxLength={20} onChange={(e) => set("rowName", e.target.value)} />
            </>
          ) : null}
          <label htmlFor="place-status">Status</label>
          <Select id="place-status" value={draft.status} onChange={(e) => set("status", e.target.value)}>
            <option value="planned">Planned</option>
            <option value="installed">Installed</option>
          </Select>
          <label htmlFor="place-customer">Customer</label>
          <TextInput id="place-customer" value={draft.customer} maxLength={100} onChange={(e) => set("customer", e.target.value)} />
          {isRack ? (
            <>
              <label htmlFor="place-limit">Limit (kW)</label>
              <div>
                <TextInput id="place-limit" type="number" min="0" step="0.1" value={draft.powerLimitKw} invalid={Boolean(err("newItem.powerLimitKw"))} onChange={(e) => set("powerLimitKw", e.target.value)} />
                {err("newItem.powerLimitKw") ? <div className="help-error">{err("newItem.powerLimitKw")}</div> : null}
              </div>
            </>
          ) : null}
        </>
      )}

      <span className="control-label pt-[6px] text-right">Rotation</span>
      <ButtonGroup size="sm" label="Rotation" value={String(rotation) as "0" | "90" | "180" | "270"} onChange={(v) => onRotation(Number(v))} options={ROTATION_OPTIONS} />

      <span className="control-label pt-[6px] text-right">Tile</span>
      <div className="pt-[6px]">
        {tileLabel ?? "—"}
        {check && !check.ok ? <div className="help-error">{check.reason === "Taken" ? `Overlaps ${check.blocker}` : "Outside the room"}</div> : null}
      </div>

      <span />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={!ready} busy={busy}>
          Place
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
