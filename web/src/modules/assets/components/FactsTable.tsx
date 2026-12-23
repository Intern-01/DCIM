import type { ReactNode } from "react";

import type { Level } from "@/shared/thresholds";
import { Led } from "@/shared/ui/Status";

export interface Fact {
  label: string;
  value: ReactNode;
  /** Lamp before the value. */
  level?: Level | null;
}

/** Label and value, with a lamp where there is a limit; what is not known is left out. */
export function FactsTable({ label, rows }: { label: string; rows: ReadonlyArray<Fact> }) {
  const shown = rows.filter((r) => r.value !== null && r.value !== undefined && r.value !== "");
  const lamps = shown.some((r) => r.level);
  return (
    <table className="table facts" aria-label={label}>
      <tbody>
        {shown.map((r) => (
          <tr key={r.label}>
            <th>{r.label}</th>
            {lamps ? <td className="w-[18px] !px-0">{r.level ? <Led level={r.level} /> : null}</td> : null}
            <td>{r.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
