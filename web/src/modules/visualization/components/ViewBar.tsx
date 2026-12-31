import { Button } from "@/shared/ui/Button";
import { Checkbox } from "@/shared/ui/Field";

import { isUsedMode, MAP_VIEWS } from "../colours";
import type { MapView, RackLook } from "../colours";
import type { HeatOn } from "../heatmap";

const ONLY_3D = "3D view only";
const HEAT_ON: ReadonlyArray<{ value: HeatOn; label: string }> = [
  { value: "floor", label: "Floor" },
  { value: "flat", label: "Flat slice" },
  { value: "upright", label: "Upright slice" },
];

interface ViewBarProps {
  view: MapView;
  onView: (view: MapView) => void;
  /** The 3D view is shown: bars, slices and airflow are drawn there only. */
  in3d: boolean;
  /** The room has a cooling unit and racks, so there is an airflow to show. */
  canAirflow: boolean;
  /** Where the heat map of the view is drawn. "off": Temperature without a heat map. */
  heat: HeatOn | "off";
  onHeat: (heat: HeatOn | "off") => void;
  rackLook: RackLook;
  onRackLook: (look: RackLook) => void;
  showSensors: boolean;
  onShowSensors: (on: boolean) => void;
  hasBackground: boolean;
  showBackground: boolean;
  onShowBackground: (on: boolean) => void;
}

/** The line over the floor map: what the map shows, and beside it only the choices that view has. */
export function ViewBar({ view, onView, in3d, canAirflow, heat, onHeat, rackLook, onRackLook, showSensors, onShowSensors, hasBackground, showBackground, onShowBackground }: ViewBarProps) {
  const heated = view === "temperature" || view === "humidity";
  const used = view !== "humidity" && view !== "airflow" && isUsedMode(view);
  const bars = used && in3d && rackLook === "bars";
  return (
    <div className="view-bar-box">
      <div className="view-bar">
        <div className="view-bar-set">
          <span className="control-label">Mode</span>
          <div className="btn-group" role="group" aria-label="Mode">
            {MAP_VIEWS.map((v) => {
              const off = v.value === "airflow" && (!in3d || !canAirflow);
              return (
                <Button key={v.value} size="sm" active={view === v.value} disabled={off} title={off ? (in3d ? "No cooling unit on the plan" : ONLY_3D) : undefined} onClick={() => onView(v.value)}>
                  {v.label}
                </Button>
              );
            })}
          </div>
        </div>
        {heated ? (
          <div className="view-bar-set view-bar-more">
            <span className="control-label">Heat map</span>
            <div className="btn-group" role="group" aria-label="Heat map">
              {view === "temperature" ? (
                <Button size="sm" active={heat === "off"} onClick={() => onHeat("off")}>
                  Off
                </Button>
              ) : null}
              {HEAT_ON.map((h) => (
                <Button key={h.value} size="sm" active={heat === h.value} disabled={h.value !== "floor" && !in3d} title={h.value !== "floor" && !in3d ? ONLY_3D : undefined} onClick={() => onHeat(h.value)}>
                  {h.label}
                </Button>
              ))}
            </div>
          </div>
        ) : null}
        {used ? (
          <div className="view-bar-set view-bar-more">
            <span className="control-label">Racks</span>
            <div className="btn-group" role="group" aria-label="Racks" title={in3d ? undefined : ONLY_3D}>
              <Button size="sm" active={!bars} onClick={() => onRackLook("solid")}>
                Solid
              </Button>
              <Button size="sm" active={bars} disabled={!in3d} onClick={() => onRackLook("bars")}>
                Bars
              </Button>
            </div>
          </div>
        ) : null}
        <div className="view-bar-set view-bar-end">
          <Checkbox label="Sensors" checked={showSensors} onChange={(e) => onShowSensors(e.target.checked)} />
          {hasBackground ? <Checkbox label="Drawing" checked={showBackground} onChange={(e) => onShowBackground(e.target.checked)} /> : null}
        </div>
      </div>
    </div>
  );
}
