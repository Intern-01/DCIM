import { mdiDeleteOutline, mdiRotateRight } from "@mdi/js";
import { useRef, useState } from "react";

import { formatTime, formatValue } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { Button } from "@/shared/ui/Button";
import { NO_SIZE, parseSize, SizeInputs, sizeText } from "@/shared/ui/SizeInputs";
import type { Size } from "@/shared/ui/SizeInputs";
import { StatusBadge } from "@/shared/ui/Status";

import type { SceneObject } from "../api";

interface ObjectPanelProps {
  object: SceneObject;
  /** Edit mode: shows Rotate and Remove. */
  editing: boolean;
  busy?: boolean;
  onRotate?: () => void;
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
      <dl className="props">
        <dt>Class</dt>
        <dd>{classLabel(o.itemClass)}</dd>
        <dt>Status</dt>
        <dd>
          <StatusBadge status={o.status} />
        </dd>
        <dt>Model</dt>
        <dd>{[o.makeName, o.modelName].filter(Boolean).join(" ") || "—"}</dd>
        {o.sensor?.cabinetName ? (
          <>
            <dt>Rack</dt>
            <dd>
              {o.sensor.cabinetName} {o.sensor.sensorPosition?.replace("_", " ") ?? ""}
            </dd>
          </>
        ) : (
          <>
            <dt>Tile</dt>
            <dd>{o.tiles ?? "—"}</dd>
            <dt>Rotation</dt>
            <dd>{o.rotationDeg}°</dd>
          </>
        )}
        {editing && placed && !o.sensor && onResize ? (
          <>
            <dt className="pt-[4px]">
              <label htmlFor="object-size">Size (mm)</label>
            </dt>
            <dd>
              <SizeEditor key={`${o.id}:${own.widthMm}:${own.depthMm}:${own.heightMm}`} own={own} model={o.modelSize ?? NO_SIZE} onResize={onResize} />
            </dd>
          </>
        ) : null}
        {o.customer ? (
          <>
            <dt>Customer</dt>
            <dd>{o.customer}</dd>
          </>
        ) : null}
        {o.commStatus !== "none" ? (
          <>
            <dt>Device</dt>
            <dd>
              <StatusBadge status={o.commStatus} />
            </dd>
          </>
        ) : null}
      </dl>

      {editing && placed ? (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--color-line-soft)] pt-3">
          <Button icon={mdiRotateRight} disabled={busy} onClick={onRotate}>
            Rotate
          </Button>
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
