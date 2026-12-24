import { mdiDeleteOutline } from "@mdi/js";
import { useRef, useState } from "react";

import { formatTime, formatValue } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { Button } from "@/shared/ui/Button";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { NO_SIZE, parseSize, SizeInputs, sizeText } from "@/shared/ui/SizeInputs";
import type { Size } from "@/shared/ui/SizeInputs";
import { StatusBadge } from "@/shared/ui/Status";

import type { SceneObject } from "../api";
import { RotationPick } from "./RotationPick";

interface ObjectPanelProps {
  object: SceneObject;
  /** Edit mode: shows the choice of rotation and Remove. */
  editing: boolean;
  busy?: boolean;
  onRotate?: (deg: number) => void;
  onRemove?: () => void;
  /** Saves a new own size; false when it was refused. */
  onResize?: (size: Size) => Promise<boolean>;
}

/** The size line of a placed object: saved with Enter or on leaving the line, put back when it does not fit. */
function SizeEditor({ own, model, onResize }: { own: Size; model: Size; onResize: (size: Size) => Promise<boolean> }) {
  const [text, setText] = useState(() => sizeText(own));
  // Enter and leaving the line can follow each other before the first answer: the same size is sent once.
  const sent = useRef(own);
  const commit = async () => {
    const next = parseSize(text);
    if (next.widthMm === sent.current.widthMm && next.depthMm === sent.current.depthMm && next.heightMm === sent.current.heightMm) return;
    sent.current = next;
    if (!(await onResize(next))) {
      sent.current = own;
      setText(sizeText(own));
    }
  };
  return <SizeInputs id="object-size" value={text} model={model} onChange={(key, value) => setText((t) => ({ ...t, [key]: value }))} onCommit={() => void commit()} />;
}

/** Right panel for a selected object that is not shown as a rack elevation: identity, live values and, in edit mode, the layout actions. */
export function ObjectPanel({ object: o, editing, busy, onRotate, onRemove, onResize }: ObjectPanelProps) {
  const placed = o.gridCol !== null;
  const own = o.size ?? NO_SIZE;
  return (
    <>
      <InfoTable>
        <InfoRow label="Class">{classLabel(o.itemClass)}</InfoRow>
        <InfoRow label="Status">
          <StatusBadge status={o.status} />
        </InfoRow>
        <InfoRow label="Model">{[o.makeName, o.modelName].filter(Boolean).join(" ") || "—"}</InfoRow>
        {o.sensor?.cabinetName ? (
          <InfoRow label="Rack">
          {o.sensor.cabinetName} {o.sensor.sensorPosition?.replace("_", " ") ?? ""}
          </InfoRow>
        ) : (
          <>
            <InfoRow label="Tile">{o.tiles ?? "—"}</InfoRow>
            <InfoRow label="Rotation">{editing && placed && onRotate ? <RotationPick value={o.rotationDeg} onChange={onRotate} /> : `${o.rotationDeg}°`}</InfoRow>
          </>
        )}
        {editing && placed && !o.sensor && onResize ? (
          <InfoRow label={<label htmlFor="object-size">Size (mm)</label>}>
          <SizeEditor key={`${o.id}:${own.widthMm}:${own.depthMm}:${own.heightMm}`} own={own} model={o.modelSize ?? NO_SIZE} onResize={onResize} />
          </InfoRow>
        ) : null}
        {o.customer ? <InfoRow label="Customer">{o.customer}</InfoRow> : null}
        {o.commStatus !== "none" ? (
          <InfoRow label="Device">
          <StatusBadge status={o.commStatus} />
          </InfoRow>
        ) : null}
      </InfoTable>

      {editing && placed ? (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--color-line-soft)] pt-3">
          <Button icon={mdiDeleteOutline} disabled={busy} onClick={onRemove}>
            Remove from plan
          </Button>
        </div>
      ) : null}

      {!editing && o.values && o.values.length > 0 ? (
        <table className="table mt-3">
          <thead>
            <tr>
              <th>Point</th>
              <th className="num">Value</th>
              <th className="num">Time</th>
            </tr>
          </thead>
          <tbody>
            {o.values.map((v) => (
              <tr key={v.pointId}>
                <td>{v.name}</td>
                <td className="num">{v.text ?? formatValue(v.value, v.unit, v.unit === "kWh" || v.unit === "h" ? 0 : 1)}</td>
                <td className="num text-muted">{formatTime(v.ts)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </>
  );
}
