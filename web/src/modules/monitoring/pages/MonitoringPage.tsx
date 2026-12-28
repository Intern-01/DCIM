import { mdiPlus } from "@mdi/js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { Workspace } from "@/app/layout/AppLayout";
import { errorMessage } from "@/shared/api/apiFetch";
import { useCan } from "@/shared/api/session";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { PageHeader } from "@/shared/ui/PageHeader";

import { allDevices } from "../api";
import { ConnectDialog } from "../components/ConnectDialog";
import type { ConnectStart } from "../components/ConnectDialog";
import { DeviceTree } from "../components/DeviceTree";
import { DeviceView } from "../components/DeviceView";
import { MonitoringOverview } from "../components/MonitoringOverview";
import { RackDevices } from "../components/RackDevices";
import { useDeviceTest } from "../useDeviceActions";

/**
 * Monitoring: the tree of monitored racks and devices at the left never changes; at the right is what was chosen.
 * /monitoring problems and counts, ?item=2 a device with its readings, ?rack=61 everything in a rack.
 * Every change is made in a pop-up, over the page as it is.
 */
export function MonitoringPage() {
  const isAdmin = useCan("admin");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const itemId = Number(params.get("item")) || null;
  const rackId = Number(params.get("rack")) || null;
  const { data: devices, error } = useQuery({ ...allDevices, refetchInterval: 10_000, placeholderData: keepPreviousData });
  const [dialog, setDialog] = useState<ConnectStart | null>(null);
  const test = useDeviceTest();
  const open = itemId === null ? [] : (devices ?? []).filter((d) => d.itemId === itemId);

  return (
    <>
      <PageHeader title="Monitoring" breadcrumb={[{ label: "Monitoring" }]}>
        {isAdmin ? (
          <Button variant="primary" icon={mdiPlus} onClick={() => setDialog(itemId !== null && devices && open.length === 0 ? { itemId } : { rackId })}>
            Connect device
          </Button>
        ) : null}
      </PageHeader>
      <Workspace className="flex gap-[15px]">
        <DeviceTree devices={devices} error={error} itemId={itemId} rackId={rackId} />
        {rackId !== null ? (
          <RackDevices key={rackId} rackId={rackId} devices={devices} />
        ) : itemId === null ? (
          <MonitoringOverview devices={devices} error={error} onEdit={(device) => setDialog({ device })} />
        ) : open.length === 0 ? (
          <Box flush className="power-fill">
            <div className="table-empty">{devices ? "Not connected" : error ? errorMessage(error) : "Loading…"}</div>
          </Box>
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-[15px]">
            {open.map((d) => (
              <DeviceView
                key={d.id}
                device={d}
                test={test.of(d.id)}
                testing={test.busy}
                onTest={() => test.run(d.id)}
                onEdit={() => setDialog({ device: d })}
                onRemoved={() => {
                  if (open.length === 1) void navigate("/monitoring");
                }}
              />
            ))}
          </div>
        )}
      </Workspace>
      {dialog ? (
        <ConnectDialog
          start={dialog}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            if (!("device" in dialog)) void navigate(`/monitoring?item=${saved.itemId}`);
            if (saved.enabled && saved.pointCount > 0) test.run(saved.id);
          }}
        />
      ) : null}
    </>
  );
}
