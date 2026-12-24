import type { Level } from "@/shared/thresholds";

/** A share of a limit: the text on a bar filled to `pct`, green, orange or red by level. */
export function UsageBar({ text, pct, level }: { text: string; pct: number; level: Level }) {
  return (
    <div className={`usage usage-${level}`}>
      <i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
      <span>{text}</span>
    </div>
  );
}
