import { useState } from "react";
import type { ReactNode } from "react";

import { Button } from "@/shared/ui/Button";

import type { DataColumn } from "./DataTable";

interface Row {
  id: number;
}

/** Tick boxes of a list. Only the ticked rows that are shown count. `can` = false: the row has no box. */
export function useTicks<T extends Row>(shown: ReadonlyArray<T>, nameOf: (row: T) => string, can: (row: T) => boolean = () => true) {
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  const open = shown.filter(can);
  const picked = open.filter((r) => ticked.has(r.id));
  const all = open.length > 0 && picked.length === open.length;
  const set = (rows: ReadonlyArray<T>, on: boolean) => {
    const next = new Set(ticked);
    for (const r of rows) {
      if (on) next.add(r.id);
      else next.delete(r.id);
    }
    setTicked(next);
  };
  const toggle = (row: T) => {
    if (can(row)) set([row], !ticked.has(row.id));
  };
  const head = <input type="checkbox" aria-label="Tick all" disabled={open.length === 0} checked={all} onChange={() => set(open, !all)} />;
  const box = (row: T): ReactNode =>
    can(row) ? <input type="checkbox" aria-label={`Tick ${nameOf(row)}`} checked={ticked.has(row.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(row)} /> : null;
  const column: DataColumn<T> = { id: "tick", label: "Tick", width: 40, hideable: false, header: head, cell: box };
  return { picked, toggle, clear: () => setTicked(new Set()), head, box, column };
}

interface TickButtonsProps<T extends Row> {
  picked: ReadonlyArray<T>;
  onEdit: (row: T) => void;
  onDelete: (rows: ReadonlyArray<T>) => void;
  onClear: () => void;
  /** Buttons before Edit. */
  before?: ReactNode;
  /** The search box, after Clear. */
  children?: ReactNode;
}

/** At the right above a list: how many are ticked, Edit (one), Delete (any number), Clear. */
export function TickButtons<T extends Row>({ picked, onEdit, onDelete, onClear, before, children }: TickButtonsProps<T>) {
  const [first] = picked;
  return (
    <span className="ml-auto flex items-center gap-2">
      <span className="whitespace-nowrap">{picked.length} ticked</span>
      {before}
      <Button disabled={picked.length !== 1} onClick={() => first && onEdit(first)}>
        Edit
      </Button>
      <Button disabled={picked.length === 0} onClick={() => onDelete(picked)}>
        Delete
      </Button>
      <Button disabled={picked.length === 0} onClick={onClear}>
        Clear
      </Button>
      {children}
    </span>
  );
}
