import { mdiPlus } from "@mdi/js";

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

interface EditPaletteProps {
  activeClass: string | null;
  activeItemId: number | null;
  unplaced: ReadonlyArray<UnplacedItem>;
  loading: boolean;
  disabled: boolean;
  onPickClass: (itemClass: string) => void;
  onPickItem: (item: UnplacedItem) => void;
}

/** Left panel in edit mode: palette of new objects and the assets of this room that are not on the plan yet. */
export function EditPalette({ activeClass, activeItemId, unplaced, loading, disabled, onPickClass, onPickItem }: EditPaletteProps) {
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
                <tr key={u.id} className={u.id === activeItemId ? "selected" : undefined}>
                  <td>
                    <strong>{u.name}</strong>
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
