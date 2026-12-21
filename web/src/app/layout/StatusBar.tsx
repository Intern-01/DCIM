import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useEffect, useState } from "react";

import { apiFetch } from "@/shared/api/apiFetch";
import { appVersion } from "@/shared/api/config";
import { LIVE_REFETCH_MS } from "@/shared/api/queryClient";
import { utcOffsetLabel } from "@/shared/format";
import type { Level } from "@/shared/thresholds";
import { Led } from "@/shared/ui/Status";

interface Health {
  status: "Healthy" | "Degraded" | "Unhealthy";
  checks: Array<{ name: string; status: string }>;
}

interface DeviceRow {
  enabled: boolean;
  commStatus: "online" | "offline" | "unknown";
}

const HEALTH_LEVEL: Record<Health["status"], Level> = { Healthy: "ok", Degraded: "warn", Unhealthy: "crit" };
const HEALTH_TEXT: Record<Health["status"], string> = { Healthy: "Online", Degraded: "Degraded", Unhealthy: "Fault" };

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  // Browser time until the site timezone setting exists (phase 9).
  return (
    <span className="tabular-nums">
      {dayjs(now).format("DD-MMM-YYYY HH:mm:ss")} {utcOffsetLabel(now)}
    </span>
  );
}

/** Bottom bar: API state, devices online, site time, version. */
export function StatusBar() {
  const health = useQuery({
    queryKey: ["health"],
    // /api/health answers 503 with the same body when a check fails.
    queryFn: async ({ signal }) => {
      try {
        return await apiFetch<Health>("/api/health", { signal });
      } catch (error) {
        const body = (error as { problem?: unknown }).problem as Health | null;
        if (body && typeof body === "object" && "checks" in body) return body;
        throw error;
      }
    },
    refetchInterval: 10_000,
    retry: false,
    meta: { silent: true },
  });
  const devices = useQuery({
    queryKey: ["devices", "status-bar"],
    queryFn: ({ signal }) => apiFetch<DeviceRow[]>("/api/devices", { signal }),
    refetchInterval: LIVE_REFETCH_MS * 3,
    retry: false,
    meta: { silent: true },
  });

  const apiLevel: Level = health.isError ? "crit" : health.data ? HEALTH_LEVEL[health.data.status] : "off";
  const apiText = health.isError ? "Offline" : health.data ? HEALTH_TEXT[health.data.status] : "…";

  const enabled = (devices.data ?? []).filter((d) => d.enabled);
  const online = enabled.filter((d) => d.commStatus === "online").length;
  const deviceLevel: Level = devices.isError || !devices.data ? "off" : online === enabled.length ? "ok" : online === 0 ? "crit" : "warn";

  return (
    <footer className="statusbar">
      <span>
        <Led level={apiLevel} />
        API {apiText}
      </span>
      {(health.data?.checks ?? []).map((c) => (
        <span key={c.name}>
          <Led level={c.status === "Healthy" ? "ok" : c.status === "Degraded" ? "warn" : "crit"} />
          {c.name === "postgres" ? "PostgreSQL" : c.name === "questdb" ? "QuestDB" : c.name}
        </span>
      ))}
      <span>
        <Led level={deviceLevel} />
        Devices {devices.data && !devices.isError ? `${online} / ${enabled.length} online` : "—"}
      </span>
      <span className="ml-auto">
        <Clock />
      </span>
      <span className="text-muted">v{appVersion}</span>
    </footer>
  );
}
