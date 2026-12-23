import { mdiViewColumn } from "@mdi/js";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "@/shared/ui/Button";

export interface ColumnChoice {
  id: string;
  label: ReactNode;
  visible: boolean;
  onToggle: () => void;
}

/** "Columns" button with a tick list of the columns a table can show. */
export function ColumnChooser({ columns }: { columns: ReadonlyArray<ColumnChoice> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <Button icon={mdiViewColumn} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Columns
      </Button>
      {open ? (
        <div className="dropdown-menu right-0">
          {columns.map((c) => (
            <label key={c.id}>
              <input type="checkbox" checked={c.visible} onChange={c.onToggle} />
              {c.label}
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}
