import type { ReactNode } from "react";

import { LEVEL_LABEL } from "@/shared/thresholds";
import type { Level } from "@/shared/thresholds";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { Led } from "@/shared/ui/Status";
import { UsageBar } from "@/shared/ui/UsageBar";

export interface Fact {
  label: string;
  value: ReactNode;
  /** Dot after the value. */
  level?: Level | null;
  /** Share of the limit: the value stands on a bar in the colour of the level, in place of the dot. */
  pct?: number | null;
}

function Value({ fact: { value, level, pct } }: { fact: Fact }) {
  if (typeof pct === "number" && typeof value === "string") return <UsageBar text={value} pct={pct} level={level ?? "ok"} />;
  if (!level) return value;
  return (
    <span className="with-led">
      {value}
      <Led level={level} label={LEVEL_LABEL[level]} />
    </span>
  );
}

/** Label and value, with a dot where there is a limit; what is not known is left out. */
export function FactsTable({ label, rows }: { label: string; rows: ReadonlyArray<Fact> }) {
  const shown = rows.filter((r) => r.value !== null && r.value !== undefined && r.value !== "");
  return (
    <InfoTable label={label}>
      {shown.map((r) => (
        <InfoRow key={r.label} label={r.label}>
          <Value fact={r} />
        </InfoRow>
      ))}
    </InfoTable>
  );
}
