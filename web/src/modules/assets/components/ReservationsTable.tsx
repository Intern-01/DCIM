import { mdiDeleteOutline, mdiPlus } from "@mdi/js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useCan } from "@/shared/api/session";
import { formatDateTime, humanize } from "@/shared/format";
import { Button, ToolButton } from "@/shared/ui/Button";
import { Select, TextInput } from "@/shared/ui/Field";

import { createReservation, deleteReservation, elevationKey } from "../api";
import type { RackElevation } from "../api";
import type { Face } from "./RackDrawing";

/** Reserved U of a rack: list, add on the face in view, remove. */
export function ReservationsTable({ data, face, onFace }: { data: RackElevation; face: Face; onFace: (face: Face) => void }) {
  const canEdit = useCan("editor");
  const queryClient = useQueryClient();
  const [reserve, setReserve] = useState<{ uFrom: string; uTo: string; reservedFor: string } | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: elevationKey(data.cabinetId) });
  const add = useMutation({
    mutationFn: () => createReservation(data.cabinetId, { uFrom: Number(reserve?.uFrom), uTo: Number(reserve?.uTo || reserve?.uFrom), face, reservedFor: reserve?.reservedFor.trim() || null }),
    onSuccess: async () => {
      setReserve(null);
      await refresh();
    },
  });
  const remove = useMutation({ mutationFn: deleteReservation, onSuccess: refresh });

  return (
    <table className="table table-edit">
      <thead>
        <tr>
          <th>Reserved U</th>
          <th>Face</th>
          <th>For</th>
          <th className="actions">
            {canEdit ? <ToolButton icon={mdiPlus} label="Reserve U" onClick={() => setReserve({ uFrom: "", uTo: "", reservedFor: "" })} /> : null}
          </th>
        </tr>
      </thead>
      <tbody>
        {data.reservations.length === 0 && !reserve ? (
          <tr>
            <td colSpan={4} className="table-empty">
              No reservations
            </td>
          </tr>
        ) : null}
        {data.reservations.map((r) => (
          <tr key={r.id} className={r.expired ? "text-muted" : undefined}>
            <td title={r.expiresAt ? `Expires ${formatDateTime(r.expiresAt, false)}` : undefined}>
              {r.uFrom === r.uTo ? `U${r.uFrom}` : `U${r.uFrom}–${r.uTo}`}
              {r.expired ? " (expired)" : ""}
            </td>
            <td>{humanize(r.face)}</td>
            <td>{r.reservedFor ?? "—"}</td>
            <td className="actions">
              {canEdit ? <ToolButton icon={mdiDeleteOutline} label={`Remove reservation U${r.uFrom}`} onClick={() => remove.mutate(r.id)} /> : null}
            </td>
          </tr>
        ))}
      </tbody>
      {reserve ? (
        <tfoot>
          <tr>
            <td>
              <div className="flex items-center gap-1">
                <TextInput type="number" min={1} max={data.totalU} className="num !w-[52px]" aria-label="From U" placeholder="From" value={reserve.uFrom} onChange={(e) => setReserve({ ...reserve, uFrom: e.target.value })} />
                <TextInput type="number" min={1} max={data.totalU} className="num !w-[52px]" aria-label="To U" placeholder="To" value={reserve.uTo} onChange={(e) => setReserve({ ...reserve, uTo: e.target.value })} />
              </div>
            </td>
            <td>
              <Select aria-label="Reservation face" value={face} onChange={(e) => onFace(e.target.value as Face)}>
                <option value="front">Front</option>
                <option value="back">Back</option>
              </Select>
            </td>
            <td>
              <TextInput aria-label="Reserved for" placeholder="For" value={reserve.reservedFor} onChange={(e) => setReserve({ ...reserve, reservedFor: e.target.value })} />
            </td>
            <td className="actions">
              <Button size="sm" variant="primary" disabled={!reserve.uFrom} busy={add.isPending} onClick={() => add.mutate()}>
                Add
              </Button>
            </td>
          </tr>
        </tfoot>
      ) : null}
    </table>
  );
}
