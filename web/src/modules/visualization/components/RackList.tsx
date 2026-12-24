import clsx from "clsx";
import { useState } from "react";

import { classLabel } from "@/shared/itemClasses";
import { SortIcon } from "@/shared/table/SortIcon";
import { Box } from "@/shared/ui/Box";
import { TextInput } from "@/shared/ui/Field";

import type { SceneObject } from "../api";
import { rackValue } from "../colours";
import type { ColourMode } from "../colours";
import { liveLines } from "../scene3d";

interface RackListProps {
  racks: ReadonlyArray<SceneObject>;
  /** Floor equipment other than racks; listed instead of the racks in rooms that have none (UPS room, generator yard). */
  equipment?: ReadonlyArray<SceneObject>;
  /** The colour mode picks the value column and the first order: by name in Status mode, highest value first otherwise. */
  mode: ColourMode;
  selectedId: number | null;
  onSelect: (o: SceneObject) => void;
}

interface Column {
  id: string;
  label: string;
  numeric?: boolean;
  /** What the column is sorted by. */
  by: (o: SceneObject) => string | number | null;
  text: (o: SceneObject) => string;
  bad?: (o: SceneObject) => boolean;
}

const VALUE_LABEL: Record<ColourMode, string> = { status: "kW", temperature: "Inlet °C", power: "Power %", space: "U used %" };
const DECIMALS: Record<ColourMode, number> = { status: 2, temperature: 1, power: 0, space: 0 };
const NAME: Omit<Column, "label"> = { id: "name", by: (o) => o.name, text: (o) => o.name };

function rackColumns(mode: ColourMode): Column[] {
  const value = (o: SceneObject) => (mode === "status" ? (o.rack?.measuredKw ?? null) : rackValue(o, mode));
  return [
    { ...NAME, label: "Rack" },
    { id: "tile", label: "Tile", by: (o) => o.tiles, text: (o) => o.tiles ?? "—" },
    { id: "value", label: VALUE_LABEL[mode], numeric: true, by: value, text: (o) => value(o)?.toFixed(DECIMALS[mode]) ?? "—" },
  ];
}

const EQUIPMENT_COLUMNS: Column[] = [
  { ...NAME, label: "Name" },
  { id: "class", label: "Class", by: (o) => classLabel(o.itemClass), text: (o) => classLabel(o.itemClass) },
  { id: "state", label: "State", by: (o) => liveLines(o)[0]?.value ?? null, text: (o) => liveLines(o)[0]?.value ?? "—", bad: (o) => liveLines(o)[0]?.bad ?? false },
];

/** Nothing known stands last, whichever way the column is sorted. */
function compare(a: string | number | null, b: string | number | null, desc: boolean): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  const order = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "en", { numeric: true });
  return desc ? -order : order;
}

/** The racks of the room as a list beside the floor map, with a search box; a row selects its rack. */
export function RackList({ racks, equipment = [], mode, selectedId, onSelect }: RackListProps) {
  const others = racks.length === 0 && equipment.length > 0;
  const all = others ? equipment : racks;
  const columns = others ? EQUIPMENT_COLUMNS : rackColumns(mode);
  const noun = others ? "equipment" : "racks";
  const [search, setSearch] = useState("");
  // a click on a heading holds until the colour mode puts another value in the last column
  const [chosen, setChosen] = useState<{ mode: ColourMode; id: string; desc: boolean } | null>(null);
  const first = others || mode === "status" ? { id: "name", desc: false } : { id: "value", desc: true };
  const sort = chosen?.mode === mode && columns.some((c) => c.id === chosen.id) ? chosen : first;
  const by = columns.find((c) => c.id === sort.id)!.by;
  const wanted = search.trim().toLowerCase();
  const rows = all.filter((o) => o.name.toLowerCase().includes(wanted)).sort((a, b) => compare(by(a), by(b), sort.desc) || compare(a.name, b.name, false));

  return (
    <Box title={`${others ? "Equipment" : "Racks"} (${all.length})`} flush className="flex min-h-[200px] flex-1 flex-col" bodyClassName="flex min-h-0 flex-1 flex-col">
      <div className="flex-none px-[14px] pb-[8px]">
        <TextInput type="search" placeholder={`Search ${noun}…`} aria-label={`Search ${noun}`} value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-[6px]">
        <table className="table table-hover table-sticky" aria-label={others ? "Equipment" : "Racks"}>
          <thead>
            <tr>
              {columns.map((c) => {
                const on = sort.id === c.id;
                return (
                  <th key={c.id} className={clsx("sortable", c.numeric && "num")} aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined}>
                    <button type="button" className="inline-flex items-center font-bold" onClick={() => setChosen({ mode, id: c.id, desc: on ? !sort.desc : Boolean(c.numeric) })}>
                      {c.label}
                      <SortIcon sorted={!on ? false : sort.desc ? "desc" : "asc"} />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="table-empty">
                  {wanted ? "No match" : "No racks"}
                </td>
              </tr>
            ) : (
              rows.map((o) => (
                <tr key={o.id} className={clsx("cursor-pointer", o.id === selectedId && "selected")} onClick={() => onSelect(o)}>
                  {columns.map((c) => (
                    <td key={c.id} className={clsx(c.numeric && "num", c.bad?.(o) && "font-bold text-[var(--color-crit)]")}>
                      {c.id === "name" ? (
                        <button type="button" className="link">
                          {o.name}
                        </button>
                      ) : (
                        c.text(o)
                      )}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Box>
  );
}
