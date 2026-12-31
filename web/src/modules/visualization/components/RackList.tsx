import clsx from "clsx";
import { useState } from "react";

import { classLabel } from "@/shared/itemClasses";
import { SortIcon } from "@/shared/table/SortIcon";
import { Box } from "@/shared/ui/Box";
import { TextInput } from "@/shared/ui/Field";

import type { RackFound, SceneObject } from "../api";
import { rackValue } from "../colours";
import type { ColourMode } from "../colours";
import { stateLine } from "../scene3d";

interface RackListProps {
  racks: ReadonlyArray<SceneObject>;
  /** Floor equipment other than racks; listed instead of the racks in rooms that have none (UPS room, generator yard). */
  equipment?: ReadonlyArray<SceneObject>;
  /** The colour mode picks the value column and the first order: by name in Status mode, highest value first otherwise. */
  mode: ColourMode;
  selectedId: number | null;
  onSelect: (o: SceneObject) => void;
  /** What is typed in the search box; the page keeps it, as the map marks the racks found. */
  search: string;
  onSearch: (text: string) => void;
  /** Racks that hold an asset name, make or model with the search text in it, by rack id. */
  found?: ReadonlyMap<number, RackFound>;
  /** Only racks at the level picked in the legend are listed (null = all). */
  only?: ReadonlySet<number> | null;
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

const VALUE_LABEL: Record<ColourMode, string> = { status: "kW", temperature: "Inlet °C", power: "Power %", space: "U used %", weight: "Weight %" };
const DECIMALS: Record<ColourMode, number> = { status: 2, temperature: 1, power: 0, space: 0, weight: 0 };
const NAME: Omit<Column, "label"> = { id: "name", by: (o) => o.name, text: (o) => o.name };

/** What the search box of the racks looks through, as its tooltip. */
const SEARCHED = "Rack, asset name, make, model, serial number, asset tag, IP address, host name, customer";

/** While makes or models are found, the last column counts them in place of the colour mode's value. */
function rackColumns(mode: ColourMode, found: ReadonlyMap<number, RackFound> | null): Column[] {
  const value = (o: SceneObject) => (mode === "status" ? (o.rack?.measuredKw ?? null) : rackValue(o, mode));
  const count = (o: SceneObject) => found?.get(o.id)?.count ?? null;
  return [
    { ...NAME, label: "Rack" },
    { id: "tile", label: "Tile", by: (o) => o.tiles, text: (o) => o.tiles ?? "—" },
    found
      ? { id: "value", label: "Found", numeric: true, by: count, text: (o) => count(o)?.toString() ?? "—" }
      : { id: "value", label: VALUE_LABEL[mode], numeric: true, by: value, text: (o) => value(o)?.toFixed(DECIMALS[mode]) ?? "—" },
  ];
}

const EQUIPMENT_COLUMNS: Column[] = [
  { ...NAME, label: "Name" },
  { id: "class", label: "Class", by: (o) => classLabel(o.itemClass), text: (o) => classLabel(o.itemClass) },
  { id: "state", label: "State", by: (o) => stateLine(o).value, text: (o) => stateLine(o).value, bad: (o) => stateLine(o).bad ?? false },
];

/** Nothing known stands last, whichever way the column is sorted. */
function compare(a: string | number | null, b: string | number | null, desc: boolean): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  const order = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "en", { numeric: true });
  return desc ? -order : order;
}

/** Whether the name has the search text in it. */
export const nameMatches = (o: SceneObject, search: string) => o.name.toLowerCase().includes(search.trim().toLowerCase());

/** The racks of the room as a list beside the floor map, with a search box for rack names and for makes and models inside; a row selects its rack. */
export function RackList({ racks, equipment = [], mode, selectedId, onSelect, search, onSearch, found, only = null }: RackListProps) {
  const others = racks.length === 0 && equipment.length > 0;
  const all = others ? equipment : racks;
  const finding = !others && search.trim() !== "" && found !== undefined && found.size > 0;
  const columns = others ? EQUIPMENT_COLUMNS : rackColumns(mode, finding ? found : null);
  const noun = others ? "equipment" : "racks";
  // a click on a heading holds until the colour mode puts another value in the last column
  const [chosen, setChosen] = useState<{ mode: ColourMode; id: string; desc: boolean } | null>(null);
  const first = finding ? { id: "value", desc: true } : others || mode === "status" ? { id: "name", desc: false } : { id: "value", desc: true };
  const sort = !finding && chosen?.mode === mode && columns.some((c) => c.id === chosen.id) ? chosen : first;
  const by = columns.find((c) => c.id === sort.id)!.by;
  const wanted = search.trim();
  const rows = all
    .filter((o) => (!only || others || only.has(o.id)) && (nameMatches(o, wanted) || Boolean(!others && found?.has(o.id))))
    .sort((a, b) => compare(by(a), by(b), sort.desc) || compare(a.name, b.name, false));

  return (
    <Box title={`${others ? "Equipment" : "Racks"} (${rows.length === all.length ? all.length : `${rows.length} of ${all.length}`})`} flush className="flex min-h-[200px] flex-1 flex-col" bodyClassName="flex min-h-0 flex-1 flex-col">
      <div className="flex-none px-[14px] pb-[8px]">
        <TextInput type="search" placeholder={others ? "Search equipment…" : "Search rack, asset or model…"} title={others ? undefined : SEARCHED} aria-label={`Search ${noun}`} value={search} onChange={(e) => onSearch(e.target.value)} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-[6px]">
        <table className="table table-hover table-sticky table-narrow" aria-label={others ? "Equipment" : "Racks"}>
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
                    <td key={c.id} className={clsx(c.numeric && "num", c.id === "tile" && "whitespace-nowrap", c.bad?.(o) && "font-bold text-[var(--color-crit)]")}>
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
