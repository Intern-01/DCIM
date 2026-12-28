import type { DownstreamItem } from "@/modules/power/api";

/** Litres a diesel generator burns per kWh when its asset does not say. */
export const FUEL_USE_L_PER_KWH = 0.27;

/** What one thing right below the generator takes now: measured on a UPS or PDU, budgeted for a plain load. Null when not known. */
export function loadKw(i: Pick<DownstreamItem, "measuredKw" | "budgetW">): number | null {
  return i.measuredKw ?? (i.budgetW === null ? null : i.budgetW / 1000);
}

/** All of it together; null as soon as one is not known, so the figure is never too low. */
export function loadToCarryKw(items: ReadonlyArray<Pick<DownstreamItem, "measuredKw" | "budgetW">>): number | null {
  if (items.length === 0) return null;
  let sum = 0;
  for (const i of items) {
    const kw = loadKw(i);
    if (kw === null) return null;
    sum += kw;
  }
  return sum;
}

/** Hours the fuel in the tank lasts at this load. */
export function fuelHours(fuelPct: number | null | undefined, tankL: number | null | undefined, kw: number | null, litresPerKwh: number | null | undefined): number | null {
  if (fuelPct === null || fuelPct === undefined || !tankL || !kw || kw <= 0) return null;
  return ((fuelPct / 100) * tankL) / (kw * (litresPerKwh || FUEL_USE_L_PER_KWH));
}

export function fuelText(hours: number | null): string {
  if (hours === null) return "—";
  return hours < 1 ? `About ${Math.round(hours * 60)} min` : `About ${Math.round(hours)} h`;
}
