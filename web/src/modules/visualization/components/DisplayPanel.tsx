import { mdiMinus, mdiPlus } from "@mdi/js";
import type { ReactNode } from "react";

import { useStoredState } from "@/shared/useStoredState";
import { DEFAULT_THRESHOLDS, LEVEL_COLOR } from "@/shared/thresholds";
import type { Thresholds } from "@/shared/thresholds";
import { Box } from "@/shared/ui/Box";
import { Button, ToolButton } from "@/shared/ui/Button";
import { Checkbox, Select, TextInput } from "@/shared/ui/Field";
import { Legend, ThresholdLegend } from "@/shared/ui/ThresholdLegend";

import { AISLE_COLOR, COLOUR_MODES } from "../colours";
import type { ColourMode, ModeThresholds } from "../colours";
import type { HeatmapKind, HeatStops } from "../heatmap";

import { HeatKey } from "./HeatKey";

export const INITIAL_THRESHOLDS: ModeThresholds = {
  temperature: DEFAULT_THRESHOLDS.inletTempC,
  power: DEFAULT_THRESHOLDS.powerPct,
  space: DEFAULT_THRESHOLDS.uUsedPct,
};

/** Three slots, as a vent is drawn on the map. */
const VENT_SIGN = "repeating-linear-gradient(to bottom, #ffffff 0 2px, #2b78b0 2px 4px)";

interface DisplayPanelProps {
  /** Boxes shown under the display options, e.g. the room summary. */
  children?: ReactNode;
  /** The room has floor vents: their sign joins the legend. */
  hasVents: boolean;
  /** The aisle colours are drawn: on the 2D map, unless a heat map covers them. */
  hasAisles: boolean;
  mode: ColourMode;
  onMode: (mode: ColourMode) => void;
  thresholds: ModeThresholds;
  onThresholds: (t: ModeThresholds) => void;
  /** Back to the limits from Settings › System; absent while those are already in use. */
  onResetThresholds?: () => void;
  heatmap: HeatmapKind;
  onHeatmap: (h: HeatmapKind) => void;
  /** Colour scale of the heat map that is on, for its key; null when the room has no readings. */
  heatKey: HeatStops | null;
  showSensors: boolean;
  onShowSensors: (on: boolean) => void;
  hasBackground: boolean;
  showBackground: boolean;
  onShowBackground: (on: boolean) => void;
}

/** Left panel of the floor map: colour mode with its thresholds and legend, heatmap and layers, and the per-rack table. */
export function DisplayPanel({
  mode, onMode, thresholds, onThresholds, onResetThresholds, heatmap, onHeatmap, heatKey, showSensors, onShowSensors, hasBackground, showBackground, onShowBackground, hasVents, hasAisles, children,
}: DisplayPanelProps) {
  const info = COLOUR_MODES.find((m) => m.value === mode)!;
  const current: Thresholds | null = mode === "status" ? null : thresholds[mode];
  const [shown, setShown] = useStoredState("viz.settings", true);
  const setLimit = (key: keyof Thresholds, text: string) => {
    if (mode === "status" || text === "") return;
    const n = Number(text);
    if (Number.isFinite(n)) onThresholds({ ...thresholds, [mode]: { ...thresholds[mode], [key]: n } });
  };

  return (
    <div className="side-panel w-[300px]">
      <Box
        title="Display settings"
        className={shown ? undefined : "box-closed"}
        tools={<ToolButton icon={shown ? mdiMinus : mdiPlus} label={shown ? "Hide display settings" : "Show display settings"} aria-expanded={shown} onClick={() => setShown(!shown)} />}
      >
        <div className="grid grid-cols-[76px_minmax(0,1fr)] items-center gap-x-2 gap-y-2">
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
          <span className="control-label">Sensors</span>
          <Checkbox label="Sensors" checked={showSensors} onChange={(e) => onShowSensors(e.target.checked)} />
          {hasBackground ? (
            <>
              <span className="control-label">Drawing</span>
              <Checkbox label="Drawing" checked={showBackground} onChange={(e) => onShowBackground(e.target.checked)} />
            </>
          ) : null}
        </div>
        <div className="mt-3 border-t border-[var(--color-line-soft)] pt-3">
          {current ? (
            <ThresholdLegend label={info.label} thresholds={current} unit={info.unit} />
          ) : (
            <Legend
              label="Status"
              columns
              items={[
                { color: LEVEL_COLOR.ok, label: "Normal" },
                { color: LEVEL_COLOR.warn, label: "Warning" },
                { color: LEVEL_COLOR.crit, label: "Critical" },
                { color: LEVEL_COLOR.off, label: "Offline" },
              ]}
            />
          )}
          {hasVents ? (
            <div className="mt-[6px]">
              <Legend
                label="Floor"
                items={[
                  { color: VENT_SIGN, label: "Floor vent" },
                  ...(hasAisles
                    ? [
                        { color: AISLE_COLOR.cold, label: "Cold aisle", range: "rack fronts" },
                        { color: AISLE_COLOR.hot, label: "Hot aisle", range: "rack backs" },
                      ]
                    : []),
                ]}
              />
            </div>
          ) : null}
          {heatmap !== "off" && heatKey ? (
            <div className="mt-3">
              <HeatKey kind={heatmap} stops={heatKey} />
            </div>
          ) : null}
        </div>
      </Box>
      {children}
    </div>
  );
}
