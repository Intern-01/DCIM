import { useSystemThresholds } from "@/modules/visualization/useSystemThresholds";
import { formatNumber } from "@/shared/format";
import { levelFor } from "@/shared/thresholds";
import type { Level } from "@/shared/thresholds";
import { Led } from "@/shared/ui/Status";

import type { RackSummary } from "../api";

const pct = (value: number | null | undefined, of: number | null | undefined) => (value === null || value === undefined || !of ? null : (100 * value) / of);

interface Row {
  label: string;
  value: string;
  level: Level | null;
}

/** Rack summary rows: value, and an LED where there is a limit to compare with (limits from Settings › System). */
export function summaryRows(s: RackSummary, t: ReturnType<typeof useSystemThresholds>): Row[] {
  const limitW = s.powerLimitKw ? s.powerLimitKw * 1000 : null;
  const actualW = s.measuredKw === null ? null : s.measuredKw * 1000;
  return [
    { label: "U used", value: `${s.usedU} / ${s.totalU} U  (${formatNumber(s.usedPct, 0)} %)`, level: levelFor(s.usedPct, t.space) },
    { label: "Free", value: `${s.freeU} U, largest block ${s.largestFreeBlockU} U`, level: null },
    { label: "Reserved", value: `${s.reservedU} U`, level: null },
    {
      label: "Power actual",
      value: actualW === null ? "—" : `${formatNumber(actualW / 1000, 2)}${limitW ? ` of ${formatNumber(limitW / 1000, 1)}` : ""} kW`,
      level: actualW === null ? null : levelFor(pct(actualW, limitW), t.power),
    },
    {
      label: "Power budget",
      value: `${formatNumber(s.budgetedW / 1000, 2)}${limitW ? ` of ${formatNumber(limitW / 1000, 1)}` : ""} kW`,
      level: limitW ? levelFor(s.budgetPct, t.power) : null,
    },
    {
      label: "Current",
      value: `${formatNumber(s.measuredAmps ?? s.budgetedAmps, 1)}${s.ampsCapacity ? ` of ${formatNumber(s.ampsCapacity, 1)}` : ""} A`,
      level: null,
    },
    { label: "Heat", value: `${formatNumber(s.measuredBtu ?? s.budgetedBtu, 0)} BTU/h`, level: null },
    {
      label: "Weight",
      value: `${formatNumber(s.weightKg, 0)}${s.maxWeightKg ? ` of ${formatNumber(s.maxWeightKg, 0)}` : ""} kg`,
      level: s.maxWeightKg ? levelFor(pct(s.weightKg, s.maxWeightKg), t.power) : null,
    },
    { label: "Inlet max", value: s.maxInletC === null ? "—" : `${formatNumber(s.maxInletC, 1)} °C`, level: s.maxInletC === null ? null : levelFor(s.maxInletC, t.temperature) },
    { label: "Items", value: `${s.itemCount}  (${s.deviceCount} devices)`, level: null },
  ];
}

export function RackSummaryTable({ summary }: { summary: RackSummary }) {
  const thresholds = useSystemThresholds();
  return (
    <table className="table">
      <tbody>
        {summaryRows(summary, thresholds).map((r) => (
          <tr key={r.label}>
            <th className="w-[110px] font-bold">{r.label}</th>
            <td className="w-[18px] !px-0">{r.level ? <Led level={r.level} /> : null}</td>
            <td>{r.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
