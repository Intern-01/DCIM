import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { CSSProperties } from "react";
import { toast } from "sonner";

import { numberOrNull } from "@/modules/settings/api";
import { errorMessage } from "@/shared/api/apiFetch";
import { Button } from "@/shared/ui/Button";
import { Field, TextInput } from "@/shared/ui/Field";
import { Modal } from "@/shared/ui/Modal";

import { applyTemplate, deviceTemplate } from "../api";
import type { DeviceRow } from "../api";
import { useDeviceRefresh } from "../useDeviceActions";

/** Adds the readings of the device's model; the ones it has already are kept. */
export function ModelReadingsDialog({ device, onClose }: { device: DeviceRow; onClose: () => void }) {
  const refresh = useDeviceRefresh();
  const template = useQuery(deviceTemplate(device.itemId));
  const [index, setIndex] = useState("");
  const add = useMutation({
    mutationFn: () => applyTemplate(device.id, numberOrNull(index)),
    onSuccess: (r) => {
      toast.success(`${r.created} readings added${r.skipped ? `, ${r.skipped} already there` : ""}`);
      refresh();
      onClose();
    },
  });
  const error = add.error ?? template.error;
  const readings = template.data?.readings ?? [];
  return (
    <Modal
      open
      onClose={onClose}
      title="Add model readings"
      width={480}
      footer={
        <>
          {error ? (
            <span className="help-error mr-auto !mt-0" role="alert">
              {errorMessage(error)}
            </span>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={add.isPending} disabled={readings.length === 0 || (template.data?.needsIndex && index.trim() === "")} onClick={() => add.mutate()}>
            Add
          </Button>
        </>
      }
    >
      <div className="form-horizontal" style={{ "--label-width": "120px" } as CSSProperties}>
        <span className="control-label">Device</span>
        <div className="pt-[7px]">{device.itemName}</div>
        <span className="control-label">Readings</span>
        <div className="pt-[7px]">{!template.data ? "Loading…" : readings.join(", ") || "None in this model"}</div>
        {template.data?.needsIndex ? (
          <Field label="Device number" required>
            {(id) => <TextInput id={id} type="number" min={0} className="!w-[120px]" value={index} onChange={(e) => setIndex(e.target.value)} />}
          </Field>
        ) : null}
      </div>
    </Modal>
  );
}
