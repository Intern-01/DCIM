import { mdiLanConnect, mdiPencil } from "@mdi/js";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { useCan } from "@/shared/api/session";
import { formatDateTime } from "@/shared/format";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { MenuButton } from "@/shared/ui/MenuButton";
import { StatusBadge } from "@/shared/ui/Status";

import { deleteDevice, devicePointsKey, getDevicePoints, protocolLabel } from "../api";
import type { DeviceRow, DeviceTest } from "../api";
import { addressText, deviceState } from "../deviceState";
import { useDeviceRefresh } from "../useDeviceActions";
import { ModelReadingsDialog } from "./ModelReadingsDialog";
import { ReadingsTable } from "./ReadingsTable";

/** One device: how it is reached and what it reads now. Every change opens a pop-up. */
export function DeviceView({ device, test, testing, onTest, onEdit, onRemoved }: {
  device: DeviceRow;
  test: DeviceTest | null;
  testing: boolean;
  onTest: () => void;
  onEdit: () => void;
  onRemoved: () => void;
}) {
  const isAdmin = useCan("admin");
  const refresh = useDeviceRefresh();
  const points = useQuery({ queryKey: devicePointsKey(device.id), queryFn: ({ signal }) => getDevicePoints(device.id, signal), refetchInterval: 10_000, meta: { silent: true } });
  const [dialog, setDialog] = useState<"model" | "remove" | null>(null);
  const remove = useMutation({
    mutationFn: () => deleteDevice(device.id),
    onSuccess: () => {
      toast.success(`${device.itemName} disconnected`);
      setDialog(null);
      onRemoved();
      refresh();
    },
  });
  const state = deviceState(device);

  return (
    <Box
      primary
      flush
      className="power-fill"
      bodyClassName="min-h-0 flex-1 overflow-auto"
      title={
        <span className="power-title">
          <Link className="link" to={`/assets/${device.itemId}`}>
            {device.itemName}
          </Link>
          <StatusBadge level={state.level}>{state.text}</StatusBadge>
          {device.enabled && device.lastError ? <span className="power-from">{device.lastError}</span> : null}
        </span>
      }
      tools={
        isAdmin ? (
          <span className="flex items-center gap-[6px]">
            <Button size="sm" icon={mdiLanConnect} busy={testing} onClick={onTest}>
              Test
            </Button>
            <Button size="sm" variant="primary" icon={mdiPencil} onClick={onEdit}>
              Edit
            </Button>
            <MenuButton label="More">
              {(close) => (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      setDialog("model");
                    }}
                  >
                    Add model readings
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      setDialog("remove");
                    }}
                  >
                    Disconnect
                  </button>
                </>
              )}
            </MenuButton>
          </span>
        ) : null
      }
    >
      <table className="table power-table" aria-label="Connection">
        <thead>
          <tr>
            <th>Protocol</th>
            <th>Address</th>
            <th>Reads every</th>
            <th>Last read</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{protocolLabel(device.protocol)}</td>
            <td>{addressText(device)}</td>
            <td>{`${device.pollIntervalS} s`}</td>
            <td>{formatDateTime(device.lastSuccessAt)}</td>
          </tr>
        </tbody>
      </table>
      <ReadingsTable className="table table-hover power-table power-devices" points={points.data} error={points.error} test={test} />
      {dialog === "model" ? <ModelReadingsDialog device={device} onClose={() => setDialog(null)} /> : null}
      <ConfirmDialog open={dialog === "remove"} title="Disconnect device" confirmLabel="Disconnect" busy={remove.isPending} onConfirm={() => remove.mutate()} onClose={() => setDialog(null)}>
        <InfoTable>
          <InfoRow label="Device">{device.itemName}</InfoRow>
          <InfoRow label="Address">{addressText(device)}</InfoRow>
          <InfoRow label="Readings">{`${device.pointCount} deleted`}</InfoRow>
        </InfoTable>
      </ConfirmDialog>
    </Box>
  );
}
