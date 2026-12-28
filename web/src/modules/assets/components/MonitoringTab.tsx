import { mdiLanConnect } from "@mdi/js";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { getItemDevices, getRackDevices, getRackPoints, pointValue, protocolLabel } from "@/modules/monitoring/api";
import type { DeviceRow } from "@/modules/monitoring/api";
import { ConnectDialog } from "@/modules/monitoring/components/ConnectDialog";
import type { ConnectStart } from "@/modules/monitoring/components/ConnectDialog";
import { DeviceStatus } from "@/modules/monitoring/components/DeviceStatus";
import { ReadingsTable } from "@/modules/monitoring/components/ReadingsTable";
import { addressText } from "@/modules/monitoring/deviceState";
import { useDeviceTest } from "@/modules/monitoring/useDeviceActions";
import { errorMessage } from "@/shared/api/apiFetch";
import { useCan } from "@/shared/api/session";
import { formatDateTime } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { Button } from "@/shared/ui/Button";

import { elevationKey, getItemPoints, getRackElevation } from "../api";
import type { Item } from "../api";
import { useAssetPath } from "../useAssetPath";
import { RackSummaryTable } from "./RackSummaryTable";
import { SectionCard } from "./SectionCard";

/** The reading that stands for a device in its rack, best first. */
const MAIN_ROLES = ["pdu_kw", "server_power_w", "temperature", "server_inlet_temp", "humidity"];

function Empty({ cols, children }: { cols: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={cols} className="table-empty">
        {children}
      </td>
    </tr>
  );
}

const devicesOf = (item: Item) => ({
  queryKey: ["devices", "item", item.id],
  queryFn: ({ signal }: { signal: AbortSignal }) => getItemDevices(item.id, signal),
  refetchInterval: 30_000,
  meta: { silent: true },
});

/** The connection of an asset and what it reads. An admin connects it here; saving adds the readings of its model. */
function ItemMonitoring({ item }: { item: Item }) {
  const isAdmin = useCan("admin");
  const [dialog, setDialog] = useState<ConnectStart | null>(null);
  const test = useDeviceTest();
  const devices = useQuery(devicesOf(item));
  const points = useQuery({ queryKey: ["points", "item", item.id], queryFn: ({ signal }) => getItemPoints(item.id, signal), refetchInterval: 15_000, meta: { silent: true } });
  const none = devices.data?.length === 0;
  const cols = isAdmin ? 6 : 5;
  return (
    <>
      <SectionCard
        title="Connection"
        tools={
          isAdmin && none ? (
            <Button size="sm" variant="primary" icon={mdiLanConnect} onClick={() => setDialog({ itemId: item.id })}>
              Connect
            </Button>
          ) : null
        }
      >
        <table className="table power-table" aria-label="Connection">
          <thead>
            <tr>
              <th>Protocol</th>
              <th>Address</th>
              <th>Reads every</th>
              <th>Status</th>
              <th>Last read</th>
              {isAdmin ? <th className="actions" /> : null}
            </tr>
          </thead>
          <tbody>
            {devices.isError ? <Empty cols={cols}>{errorMessage(devices.error)}</Empty> : null}
            {none ? <Empty cols={cols}>Not connected</Empty> : null}
            {(devices.data ?? []).map((d) => (
              <tr key={d.id}>
                <td>
                  <Link className="link" to={`/monitoring?item=${item.id}`}>
                    {protocolLabel(d.protocol)}
                  </Link>
                </td>
                <td>{addressText(d)}</td>
                <td>{`${d.pollIntervalS} s`}</td>
                <td>
                  <DeviceStatus device={d} />
                </td>
                <td>{formatDateTime(d.lastSuccessAt)}</td>
                {isAdmin ? (
                  <td className="actions">
                    <Button size="sm" busy={test.busy} onClick={() => test.run(d.id)}>
                      Test
                    </Button>
                    <Button size="sm" onClick={() => setDialog({ device: d })}>
                      Edit connection
                    </Button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </SectionCard>
      <SectionCard title="Readings">
        <ReadingsTable points={points.data} error={points.error} test={devices.data?.map((d) => test.of(d.id)).find((t) => t !== null) ?? null} />
      </SectionCard>
      {dialog ? (
        <ConnectDialog
          start={dialog}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            if (saved.enabled && saved.pointCount > 0) test.run(saved.id);
          }}
        />
      ) : null}
    </>
  );
}

/** A rack is not connected itself: it shows the PDUs, sensors and other connected devices in it. */
function RackMonitoring({ item }: { item: Item }) {
  const assetPath = useAssetPath();
  const elevation = useQuery({ queryKey: elevationKey(item.id), queryFn: ({ signal }) => getRackElevation(item.id, signal), refetchInterval: 30_000, meta: { silent: true } });
  const devices = useQuery({ queryKey: ["devices", "rack", item.id], queryFn: ({ signal }) => getRackDevices(item.id, signal), refetchInterval: 30_000, meta: { silent: true } });
  const points = useQuery({ queryKey: ["points", "rack", item.id], queryFn: ({ signal }) => getRackPoints(item.id, signal), refetchInterval: 15_000, meta: { silent: true } });
  const own = useQuery(devicesOf(item)); // a rack with a door contact unit

  const reading = (d: DeviceRow) => {
    const mine = (points.data ?? []).filter((p) => p.deviceConnectionId === d.id && p.enabled);
    const main = MAIN_ROLES.flatMap((role) => mine.filter((p) => p.role === role));
    return (main.length > 0 ? main : mine.slice(0, 1)).map(pointValue).join(", ") || "—";
  };
  return (
    <>
      {own.data && own.data.length > 0 ? <ItemMonitoring item={item} /> : null}
      <SectionCard title="Rack">
        {elevation.data ? <RackSummaryTable summary={elevation.data.summary} only={["Power actual", "Inlet max"]} /> : <div className="table-empty">{elevation.isError ? errorMessage(elevation.error) : "Loading…"}</div>}
      </SectionCard>
      <SectionCard title="Devices in the rack">
        <table className="table table-hover" aria-label="Devices in the rack">
          <thead>
            <tr>
              <th>Asset</th>
              <th>Class</th>
              <th>Comm</th>
              <th className="num">Reading</th>
              <th>Last good read</th>
            </tr>
          </thead>
          <tbody>
            {devices.isError ? <Empty cols={5}>{errorMessage(devices.error)}</Empty> : null}
            {devices.data?.length === 0 ? <Empty cols={5}>None connected</Empty> : null}
            {(devices.data ?? []).map((d) => (
              <tr key={d.id}>
                <td>
                  <Link className="link" to={assetPath(d.itemId)}>
                    {d.itemName}
                  </Link>
                </td>
                <td>{classLabel(d.itemClass)}</td>
                <td>
                  <DeviceStatus device={d} />
                </td>
                <td className="num">{reading(d)}</td>
                <td>{formatDateTime(d.lastSuccessAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </SectionCard>
    </>
  );
}

export function MonitoringTab({ item }: { item: Item }) {
  if (item.itemClass === "passive") return <div className="table-empty">Nothing to monitor</div>;
  return <div className="card-stack">{item.itemClass === "cabinet" ? <RackMonitoring item={item} /> : <ItemMonitoring item={item} />}</div>;
}
