import { mdiCursorMove, mdiDeleteOutline, mdiRotateRight } from "@mdi/js";

import { formatTime, formatValue } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { Button } from "@/shared/ui/Button";
import { StatusBadge } from "@/shared/ui/Status";

import type { SceneObject } from "../api";

interface ObjectPanelProps {
  object: SceneObject;
  /** Edit mode: shows Move, Rotate and Remove. */
  editing: boolean;
  busy?: boolean;
  moving?: boolean;
  onMove?: () => void;
  onRotate?: () => void;
  onRemove?: () => void;
}

/** Right panel for a selected object that is not shown as a rack elevation: identity, live values and, in edit mode, the layout actions. */
export function ObjectPanel({ object: o, editing, busy, moving, onMove, onRotate, onRemove }: ObjectPanelProps) {
  const placed = o.gridCol !== null;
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
          <Button icon={mdiCursorMove} active={moving} disabled={busy} onClick={onMove}>
            Move
          </Button>
          <Button icon={mdiRotateRight} disabled={busy || moving} onClick={onRotate}>
            Rotate
          </Button>
          <Button icon={mdiDeleteOutline} disabled={busy || moving} onClick={onRemove}>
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
