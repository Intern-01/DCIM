import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Link } from "react-router";

import { getItemPoints, placedItems } from "@/modules/assets/api";
import { errorMessage } from "@/shared/api/apiFetch";
import { formatDateTime } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { Box } from "@/shared/ui/Box";

import { MONITORING_KEY, getRackPoints, pointValue } from "../api";
import type { DeviceRow, PointRow } from "../api";
import { DeviceStatus } from "./DeviceStatus";

const FRESH = { refetchInterval: 15_000, meta: { silent: true } } as const;

/** A rack: every connected device in it with what it reads now, from the top down. */
export function RackDevices({ rackId, devices }: { rackId: number; devices: DeviceRow[] | undefined }) {
  const placed = useQuery(placedItems());
  const inside = useQuery({ queryKey: [...MONITORING_KEY, "points", "rack", rackId], queryFn: ({ signal }) => getRackPoints(rackId, signal), ...FRESH });
  const byId = useMemo(() => new Map((placed.data?.items ?? []).map((i) => [i.id, i])), [placed.data]);
  const rows = useMemo(
    () =>
      (devices ?? [])
        .filter((d) => d.itemId === rackId || byId.get(d.itemId)?.cabinetId === rackId)
        .sort((a, b) => (byId.get(b.itemId)?.uPosition ?? 0) - (byId.get(a.itemId)?.uPosition ?? 0) || a.itemName.localeCompare(b.itemName, "en", { numeric: true })),
    [devices, byId, rackId],
  );
  // a rack with a door contact is a device itself
  const own = useQuery({ queryKey: [...MONITORING_KEY, "points", "item", rackId], queryFn: ({ signal }) => getItemPoints(rackId, signal), enabled: rows.some((d) => d.itemId === rackId), ...FRESH });
  const points: PointRow[] = [...(inside.data ?? []), ...(own.data ?? [])];
  const name = byId.get(rackId)?.name;
  const error = placed.error ?? inside.error;

  return (
    <Box
      primary
      flush
      className="power-fill"
      bodyClassName="min-h-0 flex-1 overflow-auto"
      title={
        <Link className="link" to={`/assets/${rackId}`}>
          {name ?? "Rack"}
        </Link>
      }
    >
      <table className="table table-hover power-table" aria-label="Devices in the rack">
        <thead>
          <tr>
            <th>Device</th>
            <th>Class</th>
            <th>Status</th>
            <th>Readings</th>
            <th>Last read</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={5} className="table-empty">
                {error ? errorMessage(error) : devices && placed.data ? "None connected" : "Loading…"}
              </td>
            </tr>
          ) : null}
          {rows.map((d) => (
            <tr key={d.id}>
              <td className="whitespace-nowrap">
                <Link className="link" to={`/monitoring?item=${d.itemId}`}>
                  {d.itemName}
                </Link>
              </td>
              <td className="whitespace-nowrap">{classLabel(d.itemClass)}</td>
              <td className="whitespace-nowrap">
                <DeviceStatus device={d} />
              </td>
              <td>
                <span className="rack-readings">
                  {points
                    .filter((p) => p.deviceConnectionId === d.id && p.enabled)
                    .map((p) => (
                      <span key={p.id}>
                        <span className="text-muted">{p.name}</span> {pointValue(p)}
                      </span>
                    ))}
                </span>
              </td>
              <td className="whitespace-nowrap">{formatDateTime(d.lastSuccessAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Box>
  );
}
