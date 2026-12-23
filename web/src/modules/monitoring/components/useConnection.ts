import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { fieldError, formLine, numberOrNull } from "@/modules/settings/api";
import { ApiError } from "@/shared/api/apiFetch";

import { DEFAULT_PORT, MONITORING_KEY, createDevice, deviceBody, deviceKey, getDeviceTemplate, protocolLabel, updateDevice } from "../api";
import type { DeviceRow, DeviceWrite } from "../api";

const SHOWN = [
  "itemId", "protocol", "host", "port", "snmpVersion", "community", "v3User", "v3AuthProto", "v3AuthSecret", "v3PrivProto", "v3PrivSecret",
  "modbusUnitId", "bacnetDeviceInstance", "pollIntervalS", "timeoutMs", "retries", "enabled", "index",
];

export const NEW_DEVICE: DeviceWrite = {
  itemId: 0, protocol: "snmp", host: "", port: 161, snmpVersion: "v2c", community: null,
  v3User: null, v3AuthProto: null, v3AuthSecret: null, v3PrivProto: null, v3PrivSecret: null,
  modbusUnitId: 1, bacnetDeviceInstance: null, pollIntervalS: 30, timeoutMs: 3000, retries: 1, enabled: true,
};

/** Everything that shows a device or its values reads again. */
export function useDeviceRefresh() {
  const queryClient = useQueryClient();
  return () => {
    for (const queryKey of [MONITORING_KEY, ["devices"], ["points"]]) void queryClient.invalidateQueries({ queryKey });
  };
}

/**
 * The connection form of the Monitoring page and of an asset: what is typed, and saving it.
 * A new device (deviceId null) gets the readings of the item's model in the same step.
 */
export function useConnection(deviceId: number | null, initial: DeviceWrite | null, onSaved: (saved: DeviceRow) => void) {
  const queryClient = useQueryClient();
  const refresh = useDeviceRefresh();
  const [typed, setDraft] = useState<DeviceWrite | null>(initial);
  const [ownProtocol, setOwnProtocol] = useState(false);
  const [index, setIndex] = useState("");
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const itemId = typed?.itemId ?? 0;
  const template = useQuery({
    queryKey: ["devices", "template", itemId],
    queryFn: ({ signal }) => getDeviceTemplate(itemId, signal),
    enabled: deviceId === null && itemId > 0,
    meta: { silent: true },
  }).data;

  // until a protocol is chosen by hand, the one the model's addresses are written for
  const fits = template?.protocols ?? [];
  const wanted = fits[0];
  const draft =
    typed && wanted && !ownProtocol && !fits.includes(typed.protocol)
      ? { ...typed, protocol: wanted, port: typed.port === DEFAULT_PORT[typed.protocol] ? (DEFAULT_PORT[wanted] ?? typed.port) : typed.port }
      : typed;

  const reset = (to: DeviceWrite | null) => {
    setDraft(to);
    setOwnProtocol(false);
    setIndex("");
    setErrors({});
    setFormError(null);
  };

  const save = useMutation({
    mutationFn: () => (deviceId === null ? createDevice(deviceBody(draft!), numberOrNull(index)) : updateDevice(deviceId, deviceBody(draft!))),
    onSuccess: (saved) => {
      toast.success(`${saved.itemName} ${protocolLabel(saved.protocol)} saved${deviceId === null ? `, ${saved.pointCount} readings` : ""}`);
      queryClient.setQueryData(deviceKey(saved.id), saved);
      refresh();
      reset(null);
      onSaved(saved);
    },
    onError: (error) => {
      setErrors(error instanceof ApiError ? error.fieldErrors : {});
      setFormError(formLine(error, SHOWN));
    },
  });

  return {
    draft,
    start: reset,
    cancel: () => reset(null),
    set: <K extends keyof DeviceWrite>(k: K, v: DeviceWrite[K]) => {
      if (k === "protocol") setOwnProtocol(true);
      setDraft((x) => (x ? { ...x, [k]: v } : x));
    },
    err: (k: string) => fieldError(errors, k),
    formError,
    save,
    template,
    index,
    setIndex,
  };
}

export type Connection = ReturnType<typeof useConnection>;
