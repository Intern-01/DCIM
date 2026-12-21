import clsx from "clsx";
import type { ReactNode } from "react";

import { humanize } from "@/shared/format";
import type { Level } from "@/shared/thresholds";

/** Level for the status codes the API uses (comm status, item status, point quality, alarm severity). */
const STATUS_LEVEL: Record<string, Level> = {
  online: "ok",
  offline: "crit",
  unknown: "off",
  good: "ok",
  bad: "crit",
  stale: "warn",
  installed: "ok",
  planned: "info",
  powered_off: "warn",
  storage: "off",
  archived: "off",
  critical: "crit",
  warning: "warn",
  info: "info",
  normal: "ok",
  healthy: "ok",
  degraded: "warn",
  unhealthy: "crit",
};

export function statusLevel(status: string | null | undefined): Level {
  return STATUS_LEVEL[(status ?? "").toLowerCase()] ?? "off";
}

/** Solid status label. Give `status` (an API code) or `level` with your own text. */
export function StatusBadge({ status, level, children }: { status?: string | null; level?: Level; children?: ReactNode }) {
  const resolved = level ?? statusLevel(status);
  return <span className={clsx("label", `label-${resolved}`)}>{children ?? humanize(status)}</span>;
}

/** Round status light; `label` is read by screen readers and shown as a tooltip. */
export function Led({ level, label }: { level: Level; label?: string }) {
  return <i className={clsx("led", `led-${level}`)} role={label ? "img" : undefined} aria-label={label} title={label} />;
}
