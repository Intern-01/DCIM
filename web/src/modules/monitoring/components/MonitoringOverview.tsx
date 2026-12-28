import { useMemo } from "react";
import { Link } from "react-router";

import { errorMessage } from "@/shared/api/apiFetch";
import { useCan } from "@/shared/api/session";
import { classLabel } from "@/shared/itemClasses";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { StatusBadge } from "@/shared/ui/Status";
import { UsageBar } from "@/shared/ui/UsageBar";

import type { DeviceRow } from "../api";
import { countsByClass, deviceState, problemsOf } from "../deviceState";

/** A lost gateway can take hundreds of devices with it. */
const SHOWN = 100;

/** What does not answer, and how many devices of every class do. */
export function MonitoringOverview({ devices, error, onEdit }: { devices: DeviceRow[] | undefined; error: unknown; onEdit: (device: DeviceRow) => void }) {
  const isAdmin = useCan("admin");
  const problems = useMemo(() => problemsOf(devices ?? []), [devices]);
  const classes = useMemo(() => countsByClass(devices ?? []), [devices]);
  const waiting = error && !devices ? errorMessage(error) : "Loading…";
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-[15px]">
      <Box
        flush
        className="power-warnings"
        bodyClassName="min-h-0 overflow-auto"
        title={
          <span className="inline-flex items-center gap-2">
            Problems
            {problems.length > 0 ? <StatusBadge level={deviceState(problems[0]!).level}>{problems.length}</StatusBadge> : null}
          </span>
        }
      >
        <table className="table table-hover power-table" aria-label="Problems">
          <thead>
            <tr>
              <th className="w-[200px]">Device</th>
              <th className="w-[150px]">Problem</th>
              <th>Last error</th>
              <th className="actions" />
            </tr>
          </thead>
          <tbody>
            {problems.length === 0 ? (
              <tr>
                <td colSpan={4} className="table-empty">
                  {devices ? "No problems" : waiting}
                </td>
              </tr>
            ) : null}
            {problems.slice(0, SHOWN).map((d) => {
              const state = deviceState(d);
              return (
                <tr key={d.id}>
                  <td>
                    <Link className="link" to={`/monitoring?item=${d.itemId}`}>
                      {d.itemName}
                    </Link>
                  </td>
                  <td className={state.level === "crit" ? "text-crit" : undefined}>{state.text}</td>
                  <td>{d.lastError ?? "—"}</td>
                  <td className="actions">
                    {isAdmin ? (
                      <Button size="sm" aria-label={`Edit ${d.itemName}`} onClick={() => onEdit(d)}>
                        Edit
                      </Button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
            {problems.length > SHOWN ? (
              <tr>
                <td colSpan={4} className="table-empty">{`${(problems.length - SHOWN).toLocaleString("en-GB")} more`}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Box>
      <Box flush title="Devices" className="power-fill" bodyClassName="min-h-0 flex-1 overflow-auto">
        <table className="table asset-table power-table power-load" aria-label="Devices">
          <thead>
            <tr>
              <th className="w-[200px]">Class</th>
              <th>Online</th>
            </tr>
          </thead>
          <tbody>
            {classes.length === 0 ? (
              <tr>
                <td colSpan={2} className="table-empty">
                  {devices ? "No devices" : waiting}
                </td>
              </tr>
            ) : null}
            {classes.map((c) => (
              <tr key={c.itemClass}>
                <td>{classLabel(c.itemClass)}</td>
                <td>
                  <UsageBar
                    text={`${c.online.toLocaleString("en-GB")} / ${c.total.toLocaleString("en-GB")}`}
                    pct={(c.online / c.total) * 100}
                    level={c.online === c.total ? "ok" : c.online === 0 ? "crit" : "warn"}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Box>
    </div>
  );
}
