import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { apiFetch } from "@/shared/api/apiFetch";
import { DEFAULT_THRESHOLDS } from "@/shared/thresholds";
import type { Thresholds } from "@/shared/thresholds";

import type { ModeThresholds } from "./colours";

interface DisplaySettings {
  inletTempC: Thresholds;
  powerPct: Thresholds;
  uUsedPct: Thresholds;
}

/** The warning and critical limits from Settings › System; the built-in defaults until they load. */
export function useSystemThresholds(): ModeThresholds {
  const { data } = useQuery({
    queryKey: ["settings", "display"],
    queryFn: ({ signal }) => apiFetch<DisplaySettings>("/api/settings/display", { signal }),
    staleTime: 60_000,
    meta: { silent: true },
  });
  return useMemo(
    () => ({
      temperature: data?.inletTempC ?? DEFAULT_THRESHOLDS.inletTempC,
      power: data?.powerPct ?? DEFAULT_THRESHOLDS.powerPct,
      space: data?.uUsedPct ?? DEFAULT_THRESHOLDS.uUsedPct,
      weight: DEFAULT_THRESHOLDS.weightPct,
    }),
    [data],
  );
}
