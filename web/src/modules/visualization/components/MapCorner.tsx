import { useMemo, useState } from "react";
import type { CSSProperties } from "react";

import { LEVEL_COLOR } from "@/shared/thresholds";
import type { Thresholds } from "@/shared/thresholds";
import { Button } from "@/shared/ui/Button";
import { Field, TextInput } from "@/shared/ui/Field";
import { Modal } from "@/shared/ui/Modal";

import { AIR_COLOR } from "../airflow";
import type { SceneObject } from "../api";
import { COLOUR_MODES, isUsedMode, LEVELS, roomFacts } from "../colours";
import type { ColourMode, ModeThresholds, RackLevel } from "../colours";
import type { HeatmapKind, HeatStops } from "../heatmap";

import { HeatKey } from "./HeatKey";

const LEVEL_NAME: Record<RackLevel, string> = { ok: "Normal", warn: "Warning", crit: "Critical", off: "No data" };

const AIR_LINES = [
  { color: AIR_COLOR.cold, label: "Cold air, expected" },
  { color: AIR_COLOR.hot, label: "Hot air, expected" },
] as const;

interface MapCornerProps {
  objects: ReadonlyArray<SceneObject>;
  /** What the racks are coloured by. */
  mode: ColourMode;
  thresholds: ModeThresholds;
  /** Opens the limits of that colour. */
  onLimits: () => void;
  /** The heat map that is on, and its colour scale; the scale is null when the room has no readings. */
  heatmap: HeatmapKind;
  heatKey: HeatStops | null;
  /** The expected airflow is on the map: its two colours are the legend. */
  airflow: boolean;
  /** In 3D the racks are not coloured by level under a heat map, so the levels are left out there. */
  in3d: boolean;
  /** Racks at each level of the colour mode. */
  counts: Record<RackLevel, number>;
  /** The level whose racks are picked out; a click on its line again shows all racks. */
  group: RackLevel | null;
  onGroup: (level: RackLevel | null) => void;
}

/**
 * The boxes at the top right of the floor map, 2D and 3D alike, one under the other, that say what its colours mean: the
 * two colours of the airflow, the scale of the heat map, the levels with the racks at each (a click picks those out), and
 * the room's racks added up in Power, Space and Weight.
 */
export function MapCorner({ objects, mode, thresholds, onLimits, heatmap, heatKey, airflow, in3d, counts, group, onGroup }: MapCornerProps) {
  const info = COLOUR_MODES.find((m) => m.value === mode)!;
  const current: Thresholds | null = mode === "status" ? null : thresholds[mode];
  const used = isUsedMode(mode) ? current : null;
  const levels = !airflow && !(in3d && heatmap !== "off");
  const roomTotal = useMemo(() => roomFacts(objects, mode), [objects, mode]);
  const unit = info.unit === "%" ? " %" : ` ${info.unit}`;
  const range: Record<RackLevel, string> = current ? { ok: `< ${current.warn}${unit}`, warn: `≥ ${current.warn}${unit}`, crit: `≥ ${current.crit}${unit}`, off: "" } : { ok: "", warn: "", crit: "", off: "" };

  return (
    <>
      {airflow ? (
        <div className="tip3d map-legend" role="group" aria-label="Airflow">
          <b>Airflow</b>
          <div>
            {AIR_LINES.map((line) => (
              <p key={line.label} className="map-legend-line">
                <samp style={{ background: line.color }} />
                <small>{line.label}</small>
              </p>
            ))}
          </div>
        </div>
      ) : null}
      {heatmap !== "off" && heatKey ? <HeatKey kind={heatmap} stops={heatKey} overlay /> : null}
      {levels ? (
        <div className="tip3d map-legend" role="group" aria-label={info.label} style={used ? ({ "--warn": `${used.warn}%`, "--crit": `${used.crit}%` } as CSSProperties) : undefined}>
          <b>
            {used ? "Used %" : info.label}
            {current ? (
              <button type="button" className="map-legend-limits" onClick={onLimits}>
                Limits
              </button>
            ) : null}
          </b>
          <div>
            {used ? (
              <>
                <span className="level-scale-marks" aria-hidden="true">
                  <i>0</i>
                  <i>{used.warn}</i>
                  <i>{used.crit}</i>
                </span>
                <span className="level-scale-bar" />
              </>
            ) : null}
            {LEVELS.map((level) => (
              <button key={level} type="button" className="map-legend-line" aria-pressed={group === level} disabled={counts[level] === 0} onClick={() => onGroup(group === level ? null : level)}>
                <samp style={{ background: LEVEL_COLOR[level] }} />
                <small>{level === "off" && mode === "status" ? "Offline" : LEVEL_NAME[level]}</small>
                <small>{range[level]}</small>
                <strong>{counts[level]}</strong>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {levels && roomTotal ? (
        <div className="tip3d room-total" role="group" aria-label="Room total">
          <b>Room {mode}</b>
          <div>
            {roomTotal.map((f) => (
              <span key={f.label}>
                <i>{f.label}</i>
                {f.value}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}

/** Warning and critical limit of one colour, for this browser. */
export function LimitsDialog({ title, unit, limits, onSave, onReset, onClose }: { title: string; unit: string; limits: Thresholds; onSave: (t: Thresholds) => void; onReset?: () => void; onClose: () => void }) {
  const [warn, setWarn] = useState(String(limits.warn));
  const [crit, setCrit] = useState(String(limits.crit));
  const next = { warn: Number(warn), crit: Number(crit) };
  const valid = warn !== "" && crit !== "" && Number.isFinite(next.warn) && Number.isFinite(next.crit) && next.warn < next.crit;
  return (
    <Modal
      open
      onClose={onClose}
      title="Limits"
      subtitle={title}
      width={380}
      footer={
        <>
          {onReset ? (
            <Button className="mr-auto" onClick={onReset}>
              System limits
            </Button>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} onClick={() => onSave(next)}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="form-horizontal"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) onSave(next);
        }}
      >
        <button type="submit" hidden />
        <Field label="Warning">
          {(id) => (
            <div className="flex items-center gap-2">
              <TextInput id={id} type="number" step="any" className="w-[90px]" data-autofocus value={warn} onChange={(e) => setWarn(e.target.value)} />
              {unit}
            </div>
          )}
        </Field>
        <Field label="Critical">
          {(id) => (
            <div className="flex items-center gap-2">
              <TextInput id={id} type="number" step="any" className="w-[90px]" invalid={warn !== "" && crit !== "" && next.warn >= next.crit} value={crit} onChange={(e) => setCrit(e.target.value)} />
              {unit}
            </div>
          )}
        </Field>
      </form>
    </Modal>
  );
}
