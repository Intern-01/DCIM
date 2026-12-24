import { mdiContentSave, mdiLanConnect, mdiPencil } from "@mdi/js";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Suspense, lazy, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { getItemDevices, getRackDevices, getRackPoints, pointValue, protocolLabel, testDevice, toDeviceWrite } from "@/modules/monitoring/api";
import type { DeviceRow, DeviceTest } from "@/modules/monitoring/api";
import { ConnectionForm } from "@/modules/monitoring/components/ConnectionForm";
import { NEW_DEVICE, useConnection } from "@/modules/monitoring/components/useConnection";
import { errorMessage } from "@/shared/api/apiFetch";
import { useCan } from "@/shared/api/session";
import { formatDateTime, humanize } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { Button } from "@/shared/ui/Button";
import { Led, StatusBadge, statusLevel } from "@/shared/ui/Status";

import { elevationKey, getItemPoints, getRackElevation } from "../api";
import type { Item, ItemPoint } from "../api";
import { useAssetPath } from "../useAssetPath";
import { RackSummaryTable } from "./RackSummaryTable";
import { SectionCard } from "./SectionCard";

const PointTrendModal = lazy(async () => ({ default: (await import("./PointTrendModal")).PointTrendModal }));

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

function Comm({ device }: { device: DeviceRow }) {
  return (
    <span className="inline-flex items-center gap-2" title={device.lastError ?? undefined}>
      <Led level={device.enabled ? statusLevel(device.commStatus) : "off"} />
      {device.enabled ? humanize(device.commStatus) : "Disabled"}
    </span>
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
  const [trend, setTrend] = useState<ItemPoint | null>(null);
  /** The device whose settings are open; null while a new one is typed or none is open. */
  const [open, setOpen] = useState<DeviceRow | null>(null);
  const [test, setTest] = useState<DeviceTest | null>(null);
  const devices = useQuery(devicesOf(item));
  const points = useQuery({ queryKey: ["points", "item", item.id], queryFn: ({ signal }) => getItemPoints(item.id, signal), refetchInterval: 15_000, meta: { silent: true } });

  const runTest = useMutation({
    mutationFn: (id: number) => testDevice(id),
    onSuccess: (r) => {
      setTest(r);
      const bad = r.points.filter((p) => p.error).length;
      if (!r.reached) toast.error(r.error ?? "Device not reached");
      else if (bad > 0) toast.warning(`${r.points.length - bad} of ${r.points.length} readings read`);
      else toast.success(`${r.points.length} readings read in ${r.durationMs} ms`);
    },
  });
  const connection = useConnection(open?.id ?? null, null, (saved) => {
    setOpen(null);
    setTest(null);
    if (saved.enabled && saved.pointCount > 0) runTest.mutate(saved.id);
  });

  if (connection.draft) {
    return (
      <SectionCard
        title="Connection"
        tools={
          <>
            {connection.formError ? (
              <span className="help-error !mt-0" role="alert">
                {connection.formError}
              </span>
            ) : null}
            <Button size="sm" variant="primary" icon={mdiContentSave} busy={connection.save.isPending} onClick={() => connection.save.mutate()}>
              Save
            </Button>
            <Button
              size="sm"
              onClick={() => {
                connection.cancel();
                setOpen(null);
              }}
            >
              Cancel
            </Button>
          </>
        }
      >
        <ConnectionForm connection={connection} device={open} itemName={item.name} />
      </SectionCard>
    );
  }

  const none = devices.data?.length === 0;
  return (
    <>
      <SectionCard
        title="Connection"
        tools={
          isAdmin && none ? (
            <Button size="sm" variant="primary" icon={mdiLanConnect} onClick={() => connection.start({ ...NEW_DEVICE, itemId: item.id })}>
              Connect
            </Button>
          ) : null
        }
      >
        <table className="table" aria-label="Connection">
          <thead>
            <tr>
              <th>Device</th>
              <th>Protocol</th>
              <th>Address</th>
              <th>Poll</th>
              <th>Comm</th>
              <th>Last good read</th>
              {isAdmin ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {devices.isError ? <Empty cols={7}>{errorMessage(devices.error)}</Empty> : null}
            {none ? <Empty cols={7}>Not connected</Empty> : null}
            {(devices.data ?? []).map((d) => (
              <tr key={d.id}>
                <td>
                  <Link className="link" to={`/monitoring/devices/${d.id}`}>
                    #{d.id}
                  </Link>
                </td>
                <td>{protocolLabel(d.protocol)}</td>
                <td>
                  {d.host}:{d.port}
                </td>
                <td>{d.pollIntervalS} s</td>
                <td>
                  <Comm device={d} />
                </td>
                <td>{formatDateTime(d.lastSuccessAt)}</td>
                {isAdmin ? (
                  <td>
                    <span className="flex justify-end gap-1">
                      <Button size="sm" icon={mdiLanConnect} busy={runTest.isPending} onClick={() => runTest.mutate(d.id)}>
                        Test read
                      </Button>
                      <Button
                        size="sm"
                        icon={mdiPencil}
                        aria-label={`Edit connection #${d.id}`}
                        onClick={() => {
                          setOpen(d);
                          connection.start(toDeviceWrite(d));
                        }}
                      >
                        Edit
                      </Button>
                    </span>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </SectionCard>
      <SectionCard title="Readings">
        <table className="table table-hover" aria-label="Readings">
          <thead>
            <tr>
              <th>Reading</th>
              <th className="num">Value</th>
              {test ? <th className="num">Test read</th> : null}
              <th>Quality</th>
              <th>Updated</th>
            </tr>
          </thead>
          <tbody>
            {points.isError ? <Empty cols={5}>{errorMessage(points.error)}</Empty> : null}
            {points.data?.length === 0 ? <Empty cols={5}>No readings</Empty> : null}
            {(points.data ?? []).map((p) => {
              const t = test?.points.find((x) => x.pointId === p.id);
              return (
                <tr key={p.id} className="cursor-pointer" onClick={() => setTrend(p)}>
                  <td>
                    <button type="button" className="link" onClick={() => setTrend(p)}>
                      {p.name}
                    </button>
                  </td>
                  <td className="num">{pointValue(p)}</td>
                  {test ? (
                    <td className="num" title={t?.error ?? undefined}>
                      {t ? (t.error ? <span className="text-[var(--color-crit)]">Error</span> : pointValue({ lastValue: t.value, lastText: t.text, unit: t.unit })) : "—"}
                    </td>
                  ) : null}
                  <td>
                    <StatusBadge status={p.enabled && p.lastTs ? p.quality : "unknown"}>{!p.enabled ? "Disabled" : p.lastTs ? humanize(p.quality) : "Not read yet"}</StatusBadge>
                  </td>
                  <td>{formatDateTime(p.lastTs)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </SectionCard>
      {trend ? (
        <Suspense fallback={null}>
          <PointTrendModal point={trend} itemName={item.name} onClose={() => setTrend(null)} />
        </Suspense>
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
                  <Comm device={d} />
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
