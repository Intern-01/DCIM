import { Led } from "@/shared/ui/Status";

import type { DeviceRow } from "../api";
import { deviceState } from "../deviceState";

/** Light and word for how a device is doing; the last error is its tooltip. */
export function DeviceStatus({ device }: { device: Pick<DeviceRow, "enabled" | "commStatus" | "lastError"> }) {
  const state = deviceState(device);
  return (
    <span className="inline-flex items-center gap-2" title={device.lastError ?? undefined}>
      <Led level={state.level} />
      {state.text}
    </span>
  );
}
