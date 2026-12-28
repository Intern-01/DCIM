import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { MONITORING_KEY, testDevice } from "./api";
import type { DeviceTest } from "./api";

/** Everything that shows a device or its values reads again. */
export function useDeviceRefresh() {
  const queryClient = useQueryClient();
  return () => {
    for (const queryKey of [MONITORING_KEY, ["devices"], ["points"]]) void queryClient.invalidateQueries({ queryKey });
  };
}

/** Reads a device once, now. The answer stays until another device is read. */
export function useDeviceTest() {
  const [done, setDone] = useState<{ deviceId: number; test: DeviceTest } | null>(null);
  const read = useMutation({
    mutationFn: (deviceId: number) => testDevice(deviceId),
    onSuccess: (test, deviceId) => {
      setDone({ deviceId, test });
      const bad = test.points.filter((p) => p.error).length;
      if (!test.reached) toast.error(test.error ?? "Device not reached");
      else if (bad > 0) toast.warning(`${test.points.length - bad} of ${test.points.length} readings read`);
      else toast.success(`${test.points.length} readings read in ${test.durationMs} ms`);
    },
  });
  return { run: (deviceId: number) => read.mutate(deviceId), busy: read.isPending, of: (deviceId: number) => (done?.deviceId === deviceId ? done.test : null) };
}
