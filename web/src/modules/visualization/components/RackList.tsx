import { classLabel } from "@/shared/itemClasses";
import { Box } from "@/shared/ui/Box";

import type { SceneObject } from "../api";
import { rackValue } from "../colours";
import type { ColourMode } from "../colours";
import { liveLines } from "../scene3d";

interface RackListProps {
  racks: ReadonlyArray<SceneObject>;
  /** Floor equipment other than racks; listed instead of the racks in rooms that have none (UPS room, generator yard). */
  equipment?: ReadonlyArray<SceneObject>;
  /** The colour mode picks the value column and the order: by name in Status mode, highest value first otherwise. */
  mode: ColourMode;
  selectedId: number | null;
  onSelect: (o: SceneObject) => void;
}

/** The racks of the room as a list beside the floor map; a row selects its rack. */
export function RackList({ racks, equipment = [], mode, selectedId, onSelect }: RackListProps) {
  const rows = [...racks].sort((a, b) => (mode === "status" ? a.name.localeCompare(b.name) : (rackValue(b, mode) ?? -Infinity) - (rackValue(a, mode) ?? -Infinity)));
  const column = mode === "temperature" ? "Inlet °C" : mode === "power" ? "Power %" : mode === "space" ? "U used %" : "kW";

  if (racks.length === 0 && equipment.length > 0) {
    return (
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
    );
  }

  return (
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
  );
}
