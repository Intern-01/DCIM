import { mdiCheck } from "@mdi/js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { CSSProperties } from "react";
import { toast } from "sonner";

import { ApiError, errorMessage } from "@/shared/api/apiFetch";
import { useCan } from "@/shared/api/session";
import { formatDateTime, formatValue } from "@/shared/format";
import { Button } from "@/shared/ui/Button";
import { Field, TextArea } from "@/shared/ui/Field";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { Modal } from "@/shared/ui/Modal";
import { StatusBadge } from "@/shared/ui/Status";

import { ALARMS_KEY, SEVERITY_LEVEL, ackAlarm, commentAlarm, kindLabel } from "../api";
import type { Alarm } from "../api";

const LABELS = { "--label-width": "110px" } as CSSProperties;
/** Alarms acknowledged at the same time: one device that is lost can raise hundreds. */
const AT_ONCE = 6;

export const alarmsText = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "alarm" : "alarms"}`;

/** Measured value; enum and flag points (no unit, whole number) without decimals. */
export const alarmValue = (a: Pick<Alarm, "value" | "unit">) =>
  a.value === null ? "—" : !a.unit && Number.isInteger(a.value) ? String(a.value) : formatValue(a.value, a.unit);

export function SeverityBadge({ alarm }: { alarm: Pick<Alarm, "severity" | "state"> }) {
  // A cleared alarm keeps its severity in grey; the Cleared column says when.
  return <StatusBadge level={alarm.state === "cleared" ? "off" : SEVERITY_LEVEL[alarm.severity]}>{alarm.severity === "critical" ? "Critical" : "Warning"}</StatusBadge>;
}

/** Acknowledges every alarm; one that somebody else acknowledged meanwhile is done too. Throws the first other failure at the end. */
async function ackAll(alarms: ReadonlyArray<Alarm>, comment: string) {
  const failed: unknown[] = [];
  for (let i = 0; i < alarms.length; i += AT_ONCE) {
    const answers = await Promise.allSettled(alarms.slice(i, i + AT_ONCE).map((a) => ackAlarm(a.id, comment)));
    for (const a of answers) if (a.status === "rejected" && !(a.reason instanceof ApiError && a.reason.status === 409)) failed.push(a.reason);
  }
  if (failed.length > 0) throw failed[0];
}

function useRefreshAlarms() {
  const queryClient = useQueryClient();
  return () => Promise.all([queryClient.invalidateQueries({ queryKey: ALARMS_KEY }), queryClient.invalidateQueries({ queryKey: ["dashboard"] })]);
}

/** Acknowledges the ticked alarms with one comment; the server records the time and the user. */
export function AckDialog({ alarms, onClose, onDone }: { alarms: ReadonlyArray<Alarm>; onClose: () => void; onDone: () => void }) {
  const refresh = useRefreshAlarms();
  const [comment, setComment] = useState("");
  const save = useMutation({
    mutationFn: () => ackAll(alarms, comment),
    onSuccess: () => {
      toast.success(`${alarmsText(alarms.length)} acknowledged`);
      onDone();
    },
    onError: (error) => toast.error(errorMessage(error), { id: "ack-alarms" }),
    onSettled: refresh,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Acknowledge ${alarmsText(alarms.length)}`}
      width={480}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={mdiCheck} busy={save.isPending} onClick={() => save.mutate()}>
            Acknowledge
          </Button>
        </>
      }
    >
      <div className="form-horizontal" style={LABELS}>
        <Field label="Comment">{(id) => <TextArea id={id} rows={3} maxLength={1000} autoFocus value={comment} onChange={(e) => setComment(e.target.value)} />}</Field>
      </div>
    </Modal>
  );
}

/** Everything about one alarm, and its comment. */
export function AlarmDialog({ alarm, onClose }: { alarm: Alarm; onClose: () => void }) {
  const canEdit = useCan("editor");
  const refresh = useRefreshAlarms();
  const [comment, setComment] = useState(alarm.comment ?? "");
  const save = useMutation({
    mutationFn: () => commentAlarm(alarm.id, comment),
    onSuccess: async () => {
      toast.success("Comment saved");
      await refresh();
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Alarm"
      width={560}
      footer={
        canEdit ? (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" busy={save.isPending} disabled={comment.trim() === (alarm.comment ?? "")} onClick={() => save.mutate()}>
              Save
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Close</Button>
        )
      }
    >
      <InfoTable label="Alarm">
        <InfoRow label="Alarm">{alarm.message}</InfoRow>
        <InfoRow label="Severity">
          <SeverityBadge alarm={alarm} />
        </InfoRow>
        <InfoRow label="Type">{kindLabel(alarm.kind)}</InfoRow>
        <InfoRow label="Asset">{alarm.itemName ?? "—"}</InfoRow>
        <InfoRow label="Location">{alarm.locationPath ?? "—"}</InfoRow>
        <InfoRow label="Reading">{alarm.pointName ?? "—"}</InfoRow>
        <InfoRow label="Value">{alarmValue(alarm)}</InfoRow>
        <InfoRow label="Raised">{formatDateTime(alarm.raisedAt)}</InfoRow>
        <InfoRow label="Cleared">{alarm.clearedAt ? formatDateTime(alarm.clearedAt) : "—"}</InfoRow>
        <InfoRow label="Acknowledged">{alarm.acknowledgedAt ? `${formatDateTime(alarm.acknowledgedAt)} ${alarm.acknowledgedBy ?? ""}` : "—"}</InfoRow>
        {canEdit ? null : <InfoRow label="Comment">{alarm.comment ?? "—"}</InfoRow>}
      </InfoTable>
      {canEdit ? (
        <div className="form-horizontal mt-[12px]" style={LABELS}>
          <Field label="Comment">{(id) => <TextArea id={id} rows={2} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />}</Field>
        </div>
      ) : null}
    </Modal>
  );
}
