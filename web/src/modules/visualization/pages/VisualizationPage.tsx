import { mdiFullscreen, mdiRefresh } from "@mdi/js";
import { useState } from "react";

import { Workspace } from "@/app/layout/AppLayout";
import { flattenLocations, useLocationScope, useLocationTree } from "@/app/layout/locations";
import { DEFAULT_THRESHOLDS, LEVEL_COLOR } from "@/shared/thresholds";
import { Box } from "@/shared/ui/Box";
import { ButtonGroup, ToolButton } from "@/shared/ui/Button";
import { Select } from "@/shared/ui/Field";
import { PageHeader } from "@/shared/ui/PageHeader";
import { Legend, TemperatureScale, ThresholdLegend } from "@/shared/ui/ThresholdLegend";

type ColourMode = "status" | "temperature" | "power" | "space";
type View = "3d" | "2d";

const COLOUR_MODES: ReadonlyArray<{ value: ColourMode; label: string }> = [
  { value: "status", label: "Status" },
  { value: "temperature", label: "Temperature" },
  { value: "power", label: "Power" },
  { value: "space", label: "U used" },
];

/** Floor map frame: legend at the left, the scene in the middle, the selected rack at the right. Phases 7 and 8 fill it. */
export function VisualizationPage() {
  const { data: tree } = useLocationTree();
  const { locationId } = useLocationScope();
  const all = flattenLocations(tree ?? []);
  const scope = all.find((l) => l.id === locationId);
  const rooms = all.filter((l) => l.level === "room" && (!scope || l.path.startsWith(scope.path)));

  const [chosenRoom, setChosenRoom] = useState<number | null>(null);
  const [view, setView] = useState<View>("3d");
  const [mode, setMode] = useState<ColourMode>("temperature");
  const room = rooms.find((r) => r.id === chosenRoom) ?? rooms[0];

  return (
    <>
      <PageHeader title="Floor map" breadcrumb={room ? room.path.split(" › ").map((label) => ({ label })) : undefined}>
        <label htmlFor="viz-room">Room</label>
        <Select id="viz-room" className="auto min-w-[170px]" value={room?.id ?? ""} onChange={(e) => setChosenRoom(Number(e.target.value))} disabled={rooms.length === 0}>
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
        <ButtonGroup label="View" value={view} onChange={setView} options={[{ value: "3d", label: "3D" }, { value: "2d", label: "2D" }]} />
      </PageHeader>
      <Workspace className="flex gap-[15px]">
        <div className="flex w-[250px] flex-none flex-col gap-[15px]">
          <Box title="Colour">
            <Select aria-label="Colour mode" value={mode} onChange={(e) => setMode(e.target.value as ColourMode)}>
              {COLOUR_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
            <div className="mt-3">
              {mode === "temperature" ? (
                <>
                  <ThresholdLegend label="Inlet temperature" thresholds={DEFAULT_THRESHOLDS.inletTempC} unit="°C" />
                  <div className="mt-3">
                    <TemperatureScale />
                  </div>
                </>
              ) : mode === "power" ? (
                <ThresholdLegend label="Power used" thresholds={DEFAULT_THRESHOLDS.powerPct} unit="%" />
              ) : mode === "space" ? (
                <ThresholdLegend label="U used" thresholds={DEFAULT_THRESHOLDS.uUsedPct} unit="%" />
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
            </div>
          </Box>
        </div>
        <Box
          primary
          flush
          className="flex min-w-0 flex-1 flex-col"
          bodyClassName="min-h-[420px] flex-1"
          title={room?.name ?? "Floor map"}
          tools={
            <>
              <ToolButton icon={mdiRefresh} label="Refresh" />
              <ToolButton icon={mdiFullscreen} label="Full screen" />
            </>
          }
        />
        <div className="w-[280px] flex-none">
          <Box title="Rack" bodyClassName="min-h-[200px]" />
        </div>
      </Workspace>
    </>
  );
}
