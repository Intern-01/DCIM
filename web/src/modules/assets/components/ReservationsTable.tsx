import { mdiDeleteOutline, mdiPlus } from "@mdi/js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useEffect, useRef, useState } from "react";

import { useCan } from "@/shared/api/session";
import { formatDate, humanize } from "@/shared/format";
import { Button, ToolButton } from "@/shared/ui/Button";
import { Select, TextInput } from "@/shared/ui/Field";

import { createReservation, deleteReservation, elevationKey } from "../api";
import type { RackElevation } from "../api";
import type { Face } from "./RackDrawing";

/** Reserved U of a rack: list, add, remove. */
export function ReservationsTable({ data }: { data: RackElevation }) {
  const [face, setFace] = useState<Face>("front");
  const canEdit = useCan("editor");
  const queryClient = useQueryClient();
  const [reserve, setReserve] = useState<{ uFrom: string; uTo: string; reservedFor: string; until: string } | null>(null);
  // the lines to add one open at the bottom of the column: keep them in view
  const foot = useRef<HTMLTableSectionElement>(null);
  const adding = reserve !== null;
  useEffect(() => {
    if (adding) foot.current?.scrollIntoView?.({ block: "nearest" });
  }, [adding]);
  const refresh = () => queryClient.invalidateQueries({ queryKey: elevationKey(data.cabinetId) });
  const add = useMutation({
    mutationFn: () =>
      createReservation(data.cabinetId, {
        uFrom: Number(reserve?.uFrom), uTo: Number(reserve?.uTo || reserve?.uFrom), face, reservedFor: reserve?.reservedFor.trim() || null,
        // the chosen day is the last one of the reservation
        expiresAt: reserve?.until ? dayjs(reserve.until).endOf("day").toISOString() : null,
      }),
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
          <th>Until</th>
          <th className="actions">
            {canEdit ? <ToolButton icon={mdiPlus} label="Reserve U" onClick={() => setReserve({ uFrom: "", uTo: "", reservedFor: "", until: "" })} /> : null}
          </th>
        </tr>
      </thead>
      <tbody>
        {data.reservations.length === 0 && !reserve ? (
          <tr>
            <td colSpan={5} className="table-empty">
              No reservations
            </td>
          </tr>
        ) : null}
        {data.reservations.map((r) => (
          <tr key={r.id} className={r.expired ? "text-muted" : undefined}>
            <td>{r.uFrom === r.uTo ? `U${r.uFrom}` : `U${r.uFrom}–${r.uTo}`}</td>
            <td>{humanize(r.face)}</td>
            <td>{r.reservedFor ?? "—"}</td>
            <td className="whitespace-nowrap">
              {formatDate(r.expiresAt)}
              {r.expired ? " (expired)" : ""}
            </td>
            <td className="actions">
              {canEdit ? <ToolButton icon={mdiDeleteOutline} label={`Remove reservation U${r.uFrom}`} onClick={() => remove.mutate(r.id)} /> : null}
            </td>
          </tr>
        ))}
      </tbody>
      {reserve ? (
        <tfoot ref={foot}>
          <tr>
            <td>
              <div className="flex items-center gap-1">
                <TextInput type="number" min={1} max={data.totalU} className="num !w-[52px]" aria-label="From U" placeholder="From" value={reserve.uFrom} onChange={(e) => setReserve({ ...reserve, uFrom: e.target.value })} />
                <TextInput type="number" min={1} max={data.totalU} className="num !w-[52px]" aria-label="To U" placeholder="To" value={reserve.uTo} onChange={(e) => setReserve({ ...reserve, uTo: e.target.value })} />
              </div>
            </td>
            <td colSpan={2}>
              <Select aria-label="Reservation face" value={face} onChange={(e) => setFace(e.target.value as Face)}>
                <option value="front">Front</option>
                <option value="back">Back</option>
              </Select>
            </td>
            <td colSpan={2}>
              <TextInput type="date" aria-label="Reserved until" min={dayjs().format("YYYY-MM-DD")} value={reserve.until} onChange={(e) => setReserve({ ...reserve, until: e.target.value })} />
            </td>
          </tr>
          <tr>
            <td colSpan={4}>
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
