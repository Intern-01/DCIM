import { mdiDeleteOutline, mdiPlus } from "@mdi/js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";

import { errorMessage } from "@/shared/api/apiFetch";
import { formatDateTime, humanize } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { useStoredState } from "@/shared/useStoredState";
import { Box } from "@/shared/ui/Box";
import { Button, ButtonGroup, ToolButton } from "@/shared/ui/Button";
import { Select, TextInput } from "@/shared/ui/Field";

import { createReservation, deleteReservation, elevationKey, getRackElevation, setRackPosition } from "../api";
import type { RackItem } from "../api";
import { ELEVATION_WIDTH, RackElevation } from "./RackElevation";
import { RackSummaryTable } from "./RackSummaryTable";

interface RackBoxProps {
  cabinetId: number;
  /** The item to outline (the page's own item). */
  highlightId?: number | null;
  /** Click on a free U; default opens a new item at that U. */
  onFreeU?: (u: number, face: "front" | "back") => void;
}

/** Elevation of a cabinet with front / back and blocks / pictures, drag to move, summary, zero-U, unmounted items and reservations. */
export function RackBox({ cabinetId, highlightId, onFreeU }: RackBoxProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [face, setFace] = useState<"front" | "back">("front");
  const [view, setView] = useStoredState<"blocks" | "images">("assets.rackView", "blocks");
  const [reserve, setReserve] = useState<{ uFrom: string; uTo: string; reservedFor: string } | null>(null);

  const elevation = useQuery({ queryKey: elevationKey(cabinetId), queryFn: ({ signal }) => getRackElevation(cabinetId, signal), refetchInterval: 30_000, meta: { silent: true } });
  const data = elevation.data;

  const refresh = async (itemId?: number) => {
    await queryClient.invalidateQueries({ queryKey: elevationKey(cabinetId) });
    await queryClient.invalidateQueries({ queryKey: ["items"] });
    if (itemId) await queryClient.invalidateQueries({ queryKey: ["history", itemId] });
  };

  const move = useMutation({
    mutationFn: ({ item, u }: { item: RackItem; u: number }) =>
      setRackPosition(item.id, { cabinetId, uPosition: u, face: item.rails === "both" ? "front" : (item.face ?? face), rails: item.rails }),
    onSuccess: async (saved, { item, u }) => {
      toast.success(`${item.name} moved to U${u}`);
      await refresh(saved.id);
    },
    onError: async () => {
      await queryClient.invalidateQueries({ queryKey: elevationKey(cabinetId) });
    },
  });

  const addReservation = useMutation({
    mutationFn: () => createReservation(cabinetId, { uFrom: Number(reserve?.uFrom), uTo: Number(reserve?.uTo || reserve?.uFrom), face, reservedFor: reserve?.reservedFor.trim() || null }),
    onSuccess: async () => {
      setReserve(null);
      await refresh();
    },
  });
  const removeReservation = useMutation({ mutationFn: deleteReservation, onSuccess: () => refresh() });

  return (
    <Box
      primary
      flush
      title={data ? <Link to={`/assets/${cabinetId}`}>{data.name}</Link> : "Rack"}
      tools={data?.rowName ? <span className="text-muted">Row {data.rowName}</span> : null}
      className="flex-none"
    >
      <div style={{ width: ELEVATION_WIDTH + 20 }}>
        <div className="flex items-center justify-between gap-2 px-[10px] py-2">
          <ButtonGroup size="sm" label="Face" value={face} onChange={setFace} options={[{ value: "front", label: "Front" }, { value: "back", label: "Back" }]} />
          <ButtonGroup size="sm" label="View" value={view} onChange={setView} options={[{ value: "blocks", label: "Blocks" }, { value: "images", label: "Pictures" }]} />
        </div>
        <div className="px-[10px] pb-2">
          {data ? (
            <RackElevation
              data={data}
              face={face}
              highlightId={highlightId}
              images={view === "images"}
              editable={!move.isPending}
              onMove={(item, u) => move.mutate({ item, u })}
              onOpen={(item) => void navigate(`/assets/${item.id}`)}
              onFreeU={(u) => (onFreeU ? onFreeU(u, face) : void navigate(`/assets/new?cabinetId=${cabinetId}&u=${u}&face=${face}`))}
            />
          ) : (
            <div className="table-empty">{elevation.isError ? errorMessage(elevation.error) : "Loading…"}</div>
          )}
        </div>

        {data ? (
          <>
            <div className="border-t border-[var(--color-line-soft)]">
              <RackSummaryTable summary={data.summary} />
            </div>

            {data.zeroU.length + data.unpositioned.length > 0 ? (
              <table className="table border-t border-[var(--color-line-soft)]">
                <thead>
                  <tr>
                    <th>Zero-U / unmounted</th>
                    <th>Class</th>
                    <th>Side</th>
                  </tr>
                </thead>
                <tbody>
                  {[...data.zeroU, ...data.unpositioned].map((i) => (
                    <tr key={i.id} className={i.id === highlightId ? "selected" : undefined}>
                      <td>
                        <Link to={`/assets/${i.id}`}>{i.name}</Link>
                      </td>
                      <td>{classLabel(i.itemClass)}</td>
                      <td>{i.mounting === "zero_u" ? humanize(i.zeroUSide ?? "left") : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}

            <table className="table table-edit border-t border-[var(--color-line-soft)]">
              <thead>
                <tr>
                  <th>Reserved U</th>
                  <th>Face</th>
                  <th>For</th>
                  <th className="actions">
                    <ToolButton icon={mdiPlus} label="Reserve U" onClick={() => setReserve({ uFrom: "", uTo: "", reservedFor: "" })} />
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
                      <ToolButton icon={mdiDeleteOutline} label={`Remove reservation U${r.uFrom}`} onClick={() => removeReservation.mutate(r.id)} />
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
                      <Select aria-label="Reservation face" value={face} onChange={(e) => setFace(e.target.value as "front" | "back")}>
                        <option value="front">Front</option>
                        <option value="back">Back</option>
                      </Select>
                    </td>
                    <td>
                      <TextInput aria-label="Reserved for" placeholder="For" value={reserve.reservedFor} onChange={(e) => setReserve({ ...reserve, reservedFor: e.target.value })} />
                    </td>
                    <td className="actions">
                      <Button size="sm" variant="primary" disabled={!reserve.uFrom} busy={addReservation.isPending} onClick={() => addReservation.mutate()}>
                        Add
                      </Button>
                    </td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </>
        ) : null}
      </div>
    </Box>
  );
}
