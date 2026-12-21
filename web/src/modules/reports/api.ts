import { apiUrl } from "@/shared/api/apiFetch";

export interface AssetReportFilter {
  search: string;
  itemClass: string;
  status: string;
  locationId: number | null;
}

/** Asset report download (plan §4: GET /reports/assets.xlsx | .csv) with the items-list filters. */
export const assetReportUrl = (f: AssetReportFilter, format: "xlsx" | "csv") =>
  apiUrl(`/api/reports/assets.${format}`, {
    search: f.search.trim() || undefined,
    class: f.itemClass || undefined,
    status: f.status || undefined,
    locationId: f.locationId ?? undefined,
  });

export const TREND_RANGES = [
  { value: "1h", label: "1 h", hours: 1 },
  { value: "6h", label: "6 h", hours: 6 },
  { value: "24h", label: "24 h", hours: 24 },
  { value: "7d", label: "7 d", hours: 168 },
  { value: "30d", label: "30 d", hours: 720 },
] as const;
export type TrendRange = (typeof TREND_RANGES)[number]["value"];
export const MAX_TREND_POINTS = 20;
