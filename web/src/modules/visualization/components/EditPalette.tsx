import { mdiDragVertical, mdiPlus } from "@mdi/js";
import type { PointerEvent } from "react";
import clsx from "clsx";

import { classLabel } from "@/shared/itemClasses";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { Icon } from "@/shared/ui/Icon";

import type { UnplacedItem } from "../api";

/** Classes that can be put on the floor plan, in palette order. */
export const PALETTE: ReadonlyArray<{ itemClass: string; label: string }> = [
  { itemClass: "cabinet", label: "Rack" },
  { itemClass: "ups", label: "UPS" },
  { itemClass: "floor_pdu", label: "Floor PDU" },
  { itemClass: "crac", label: "CRAC" },
  { itemClass: "sensor", label: "Sensor" },
  { itemClass: "generator", label: "Generator" },
];

/** Tools that change the floor itself, not the assets on it. */
export type FloorTool = "vents" | "area" | "door";
const FLOOR_TOOLS: ReadonlyArray<{ tool: FloorTool; label: string }> = [
  { tool: "vents", label: "Floor vent" },
  { tool: "area", label: "Area" },
  { tool: "door", label: "Door" },
];

interface EditPaletteProps {
  activeClass: string | null;
  activeItemId: number | null;
  unplaced: ReadonlyArray<UnplacedItem>;
  loading: boolean;
  disabled: boolean;
  /** The floor tool that is on. */
  floorTool: FloorTool | null;
  onFloorTool: (tool: FloorTool) => void;
  onPickClass: (itemClass: string) => void;
  onPickItem: (item: UnplacedItem) => void;
  /** A press on a line of the list, which may become a drag onto the map. */
  onGrabItem: (item: UnplacedItem, e: PointerEvent) => void;
}

/** Left panel in edit mode: palette of new objects and the assets of this room that are not on the plan yet. */
export function EditPalette({ activeClass, activeItemId, unplaced, loading, disabled, floorTool, onFloorTool, onPickClass, onPickItem, onGrabItem }: EditPaletteProps) {
  return (
    <div className="flex min-h-0 w-[250px] flex-none flex-col gap-[15px]">
      <Box title="Add">
        <div className="grid grid-cols-3 gap-2">
          {PALETTE.map((p) => (
            <button
              type="button"
              key={p.itemClass}
              className="btn-tile !w-auto"
              aria-pressed={activeClass === p.itemClass && activeItemId === null}
              style={activeClass === p.itemClass && activeItemId === null ? { borderColor: "var(--color-primary)", background: "var(--color-primary-tint)" } : undefined}
              disabled={disabled}
              onClick={() => onPickClass(p.itemClass)}
            >
              <Icon path={mdiPlus} size={20} />
              {p.label}
            </button>
          ))}
          {FLOOR_TOOLS.map((t) => (
            <button
              type="button"
              key={t.tool}
              className="btn-tile !w-auto"
              aria-pressed={floorTool === t.tool}
              style={floorTool === t.tool ? { borderColor: "var(--color-primary)", background: "var(--color-primary-tint)" } : undefined}
              disabled={disabled}
              onClick={() => onFloorTool(t.tool)}
            >
              <Icon path={mdiPlus} size={20} />
              {t.label}
            </button>
          ))}
        </div>
      </Box>

      <Box title={`Not on the plan (${unplaced.length})`} flush className="flex min-h-[120px] flex-1 flex-col" bodyClassName="min-h-0 flex-1 overflow-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Asset</th>
              <th>Class</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {unplaced.length === 0 ? (
              <tr>
                <td colSpan={3} className="table-empty">
                  {loading ? "Loading…" : "None"}
                </td>
              </tr>
            ) : (
              unplaced.map((u) => (
                <tr
                  key={u.id}
                  className={clsx("drag-row", u.id === activeItemId && "selected")}
                  onPointerDown={(e) => {
                    if (!disabled && !(e.target as Element).closest("button")) onGrabItem(u, e);
                  }}
                >
                  <td>
                    <span className="inline-flex items-center gap-1">
                      <Icon path={mdiDragVertical} size={16} className="-ml-1 text-muted" />
                      <strong>{u.name}</strong>
                    </span>
                  </td>
                  <td>{classLabel(u.itemClass)}</td>
                  <td className="num">
                    <Button size="sm" disabled={disabled} onClick={() => onPickItem(u)}>
                      Place
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Box>
    </div>
  );
}
