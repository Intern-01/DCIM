import { DEFAULT_THRESHOLDS, LEVEL_COLOR } from "@/shared/thresholds";
import type { Thresholds } from "@/shared/thresholds";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { Checkbox, Select, TextInput } from "@/shared/ui/Field";
import { Legend, TemperatureScale, ThresholdLegend } from "@/shared/ui/ThresholdLegend";

import type { SceneObject } from "../api";
import { classLabel } from "@/shared/itemClasses";

import { COLOUR_MODES, rackValue } from "../colours";
import type { ColourMode, ModeThresholds } from "../colours";
import type { HeatmapKind } from "../heatmap";
import { liveLines } from "../scene3d";

export const INITIAL_THRESHOLDS: ModeThresholds = {
  temperature: DEFAULT_THRESHOLDS.inletTempC,
  power: DEFAULT_THRESHOLDS.powerPct,
  space: DEFAULT_THRESHOLDS.uUsedPct,
};

interface DisplayPanelProps {
  mode: ColourMode;
  onMode: (mode: ColourMode) => void;
  thresholds: ModeThresholds;
  onThresholds: (t: ModeThresholds) => void;
  /** Back to the limits from Settings › System; absent while those are already in use. */
  onResetThresholds?: () => void;
  heatmap: HeatmapKind;
  onHeatmap: (h: HeatmapKind) => void;
  showSensors: boolean;
  onShowSensors: (on: boolean) => void;
  hasBackground: boolean;
  showBackground: boolean;
  onShowBackground: (on: boolean) => void;
  racks: ReadonlyArray<SceneObject>;
  /** Floor equipment other than racks; listed instead of the racks in rooms that have none (UPS room, generator yard). */
  equipment?: ReadonlyArray<SceneObject>;
  selectedId: number | null;
  onSelect: (o: SceneObject) => void;
}

/** Left panel of the floor map: colour mode with its thresholds and legend, heatmap and layers, and the per-rack table. */
export function DisplayPanel({
  mode, onMode, thresholds, onThresholds, onResetThresholds, heatmap, onHeatmap, showSensors, onShowSensors, hasBackground, showBackground, onShowBackground,
  racks, equipment = [], selectedId, onSelect,
}: DisplayPanelProps) {
  const info = COLOUR_MODES.find((m) => m.value === mode)!;
  const current: Thresholds | null = mode === "status" ? null : thresholds[mode];
  const setLimit = (key: keyof Thresholds, text: string) => {
    if (mode === "status" || text === "") return;
    const n = Number(text);
    if (Number.isFinite(n)) onThresholds({ ...thresholds, [mode]: { ...thresholds[mode], [key]: n } });
  };

  const rows = [...racks].sort((a, b) => (mode === "status" ? a.name.localeCompare(b.name) : (rackValue(b, mode) ?? -Infinity) - (rackValue(a, mode) ?? -Infinity)));
  const column = mode === "temperature" ? "Inlet °C" : mode === "power" ? "Power %" : mode === "space" ? "U used %" : "kW";

  return (
    <div className="flex min-h-0 w-[250px] flex-none flex-col gap-[15px]">
      <Box title="Display">
        <div className="grid grid-cols-[70px_minmax(0,1fr)] items-center gap-x-2 gap-y-2">
          <label htmlFor="viz-mode" className="control-label">
            Colour
          </label>
          <Select id="viz-mode" value={mode} onChange={(e) => onMode(e.target.value as ColourMode)}>
            {COLOUR_MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
          {current ? (
            <>
              <label htmlFor="viz-warn" className="control-label">
                Warning
              </label>
              <div className="flex items-center gap-2">
                <TextInput id="viz-warn" type="number" step="any" className="w-[74px]" value={current.warn} onChange={(e) => setLimit("warn", e.target.value)} />
                {info.unit}
              </div>
              <label htmlFor="viz-crit" className="control-label">
                Critical
              </label>
              <div className="flex items-center gap-2">
                <TextInput id="viz-crit" type="number" step="any" className="w-[74px]" value={current.crit} onChange={(e) => setLimit("crit", e.target.value)} />
                {info.unit}
              </div>
              {onResetThresholds ? (
                <>
                  <span />
                  <div>
                    <Button size="sm" onClick={onResetThresholds}>
                      System limits
                    </Button>
                  </div>
                </>
              ) : null}
            </>
          ) : null}
          <label htmlFor="viz-heat" className="control-label">
            Heatmap
          </label>
          <Select id="viz-heat" value={heatmap} onChange={(e) => onHeatmap(e.target.value as HeatmapKind)}>
            <option value="off">Off</option>
            <option value="temperature">Temperature</option>
            <option value="humidity">Humidity</option>
          </Select>
          <span className="control-label">Layers</span>
          <div className="flex flex-col gap-1">
            <Checkbox label="Sensors" checked={showSensors} onChange={(e) => onShowSensors(e.target.checked)} />
            {hasBackground ? <Checkbox label="Drawing" checked={showBackground} onChange={(e) => onShowBackground(e.target.checked)} /> : null}
          </div>
        </div>
        <div className="mt-3 border-t border-[var(--color-line-soft)] pt-3">
          {current ? (
            <ThresholdLegend label={info.label} thresholds={current} unit={info.unit} />
          ) : (
            <Legend
              label="Status"
              items={[
                { color: LEVEL_COLOR.ok, label: "Normal" },
                { color: LEVEL_COLOR.warn, label: "Warning" },
                { color: LEVEL_COLOR.crit, label: "Critical" },
                { color: LEVEL_COLOR.off, label: "Offline" },
              ]}
            />
          )}
          {heatmap === "temperature" ? (
            <div className="mt-3">
              <TemperatureScale />
            </div>
          ) : null}
        </div>
      </Box>

      {racks.length === 0 && equipment.length > 0 ? (
        <Box title="Equipment" flush className="flex min-h-[120px] flex-1 flex-col" bodyClassName="min-h-0 flex-1 overflow-auto">
          <table className="table table-hover">
            <thead>
              <tr>
                <th>Name</th>
                <th>Class</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {equipment.map((o) => {
                const first = liveLines(o)[0];
                return (
                  <tr key={o.id} className={o.id === selectedId ? "selected cursor-pointer" : "cursor-pointer"} onClick={() => onSelect(o)}>
                    <td>
                      <strong>{o.name}</strong>
                    </td>
                    <td>{classLabel(o.itemClass)}</td>
                    <td className={first?.bad ? "font-bold text-[var(--color-crit)]" : undefined}>{first?.value ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Box>
      ) : (
      <Box title="Racks" flush className="flex min-h-[120px] flex-1 flex-col" bodyClassName="min-h-0 flex-1 overflow-auto">
        <table className="table table-hover">
          <thead>
            <tr>
              <th>Rack</th>
              <th>Tile</th>
              <th className="num">{column}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={3} className="table-empty">
                  No racks
                </td>
              </tr>
            ) : (
              rows.map((o) => {
                const v = mode === "status" ? (o.rack?.measuredKw ?? null) : rackValue(o, mode);
                return (
                  <tr key={o.id} className={o.id === selectedId ? "selected cursor-pointer" : "cursor-pointer"} onClick={() => onSelect(o)}>
                    <td>
                      <strong>{o.name}</strong>
                    </td>
                    <td>{o.tiles}</td>
                    <td className="num">{v === null ? "—" : mode === "temperature" || mode === "status" ? v.toFixed(mode === "status" ? 2 : 1) : Math.round(v)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </Box>
      )}
    </div>
  );
}
