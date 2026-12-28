import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { CSSProperties } from "react";

import { getItemPoints, placedItems } from "@/modules/assets/api";
import { allDevices } from "@/modules/monitoring/api";
import { byRack } from "@/modules/monitoring/connectChoices";
import { errorMessage } from "@/shared/api/apiFetch";
import { Button } from "@/shared/ui/Button";
import { Field, Select } from "@/shared/ui/Field";
import { Modal } from "@/shared/ui/Modal";

const LABELS = { "--label-width": "80px" } as CSSProperties;

/** One more line in the chart: the device, then one of its readings that is not there yet. */
export function AddReadingDialog({ startItemId, chosen, onAdd, onClose }: { startItemId: number | null; chosen: ReadonlyArray<number>; onAdd: (pointId: number, itemId: number) => void; onClose: () => void }) {
  const placed = useQuery(placedItems());
  const devices = useQuery(allDevices);
  const [itemId, setItemId] = useState(startItemId ?? 0);
  const [pointId, setPointId] = useState(0);
  const points = useQuery({ queryKey: ["points", "item", itemId], queryFn: ({ signal }) => getItemPoints(itemId, signal), enabled: itemId > 0, meta: { silent: true } });

  const groups = useMemo(() => {
    if (!placed.data || !devices.data) return null;
    const read = new Set(devices.data.filter((d) => d.pointCount > 0).map((d) => d.itemId));
    return byRack(placed.data.items.filter((i) => read.has(i.id)));
  }, [placed.data, devices.data]);
  const open = (points.data ?? []).filter((p) => !chosen.includes(p.id));
  const reading = open.find((p) => p.id === pointId) ?? open[0];
  const problem = placed.error ?? devices.error ?? points.error;

  const add = () => {
    if (!reading) return;
    onAdd(reading.id, itemId);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Add reading"
      width={480}
      footer={
        <>
          {problem ? <span className="help-error mr-auto">{errorMessage(problem)}</span> : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!reading} onClick={add}>
            Add
          </Button>
        </>
      }
    >
      <form
        className="form-horizontal"
        style={LABELS}
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <Field label="Device" required>
          {(id) => (
            <Select id={id} value={groups ? itemId || "" : ""} disabled={!groups} onChange={(e) => setItemId(Number(e.target.value))}>
              <option value="">{groups ? "Select…" : "Loading…"}</option>
              {groups?.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Reading" required>
          {(id) => (
            <Select id={id} value={reading?.id ?? ""} disabled={!reading} onChange={(e) => setPointId(Number(e.target.value))}>
              {reading ? null : <option value="">{!itemId ? "Select the device first" : !points.data ? "Loading…" : points.data.length > 0 ? "All are in the chart" : "No readings"}</option>}
              {open.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
