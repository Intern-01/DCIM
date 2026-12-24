import { mdiClose } from "@mdi/js";
import clsx from "clsx";
import type { ReactNode } from "react";

import { Icon } from "./Icon";

/** A drop-down with a × before its arrow while something is chosen. */
export function Clearable({ label, on, onClear, children }: { label: string; on: boolean; onClear: () => void; children: ReactNode }) {
  return (
    <div className={clsx("clearable", on && "clearable-on")}>
      {children}
      {on ? (
        <button
          type="button"
          className="loc-picker-clear"
          aria-label={label}
          title="Clear"
          onClick={(e) => {
            // the × goes away with the choice: the focus stays with the box
            e.currentTarget.parentElement?.querySelector("select")?.focus();
            onClear();
          }}
        >
          <Icon path={mdiClose} size={14} />
        </button>
      ) : null}
    </div>
  );
}
