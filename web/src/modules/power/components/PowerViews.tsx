import { useQuery } from "@tanstack/react-query";
import { Fragment } from "react";
import { Link } from "react-router";

import { formatNumber } from "@/shared/format";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { classLabel } from "@/shared/itemClasses";
import { StatusBadge } from "@/shared/ui/Status";

import { POWER_KEY, getDownstream, getTrace } from "../api";

const kw = (w: number | null | undefined) => (w === null || w === undefined ? "—" : `${formatNumber(w / 1000, 2)} kW`);

export function ItemLink({ id, name }: { id: number; name: string }) {
  return (
    <Link className="link" to={`/assets/${id}`}>
      {name}
    </Link>
  );
}

/** The way the power comes, one line per feed: the nearest source first, the top of the chain last. */
export function TraceLines({ itemId }: { itemId: number }) {
  const trace = useQuery({ queryKey: [...POWER_KEY, "trace", itemId], queryFn: ({ signal }) => getTrace(itemId, signal) });
  const paths = trace.data?.paths ?? [];
  return (
    <table className="table" aria-label="Trace">
      <tbody>
        {paths.length === 0 ? (
          <tr>
            <td className="table-empty">{trace.isPending ? "Loading…" : "No upstream link"}</td>
          </tr>
        ) : null}
        {paths.map((p, pi) => (
          <tr key={pi}>
            <th scope="row">Feed {p.feed}</th>
            <td>
              <span className="trace-line">
                {p.hops.slice(1).map((h, hi) => (
                  <Fragment key={hi}>
                    {hi > 0 ? <span className="text-muted">←</span> : null}
                    <span title={[classLabel(h.itemClass), h.sourcePortName || h.loadPortName ? `${h.sourcePortName ?? "—"} → ${h.loadPortName ?? "—"}` : null].filter(Boolean).join("  ")}>
                      <ItemLink id={h.itemId} name={h.name} />
                    </span>
                  </Fragment>
                ))}
                {p.planned ? <StatusBadge status="planned" /> : null}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What the last column asks, by the class of the source. */
const IF_IT_FAILS: Record<string, string> = { ups: "If UPS fails", floor_pdu: "If floor PDU fails", rack_pdu: "If rack PDU fails" };

/**
 * What a source feeds: totals and the racks, with the racks that lose every feed if it fails.
 * A generator stands by for the mains and feeds both sides, so every rack would say the same: only the racks are listed.
 */
export function DownstreamTables({ itemId, onRoom, compact, currentRoomId }: {
  itemId: number;
  onRoom?: (locationId: number) => void;
  /** Narrow panel: only how many devices are affected and the racks; the rooms as a short list when there is another one than the room on screen. */
  compact?: boolean;
  /** The room on screen (compact): its row is not a link. */
  currentRoomId?: number;
}) {
  const down = useQuery({ queryKey: [...POWER_KEY, "downstream", itemId], queryFn: ({ signal }) => getDownstream(itemId, signal) });
  const d = down.data;
  const rooms = [...new Map((d?.racks ?? []).map((r) => [r.locationId, r.locationName])).entries()].map(([id, name]) => ({
    id,
    name,
    racks: d!.racks.filter((r) => r.locationId === id).length,
  }));
  const lost = d?.items.filter((i) => i.losesPower && i.budgetW !== null).length ?? 0;
  const standby = d?.itemClass === "generator";
  const devices = d?.items.filter((i) => i.budgetW !== null).length ?? 0;
  return (
    <>
      {compact && standby ? null : (
        <InfoTable head={!compact}>
          {compact ? null : <InfoRow label="Devices">{d ? devices : "—"}</InfoRow>}
          {compact ? null : <InfoRow label="Budget">{d ? kw(d.budgetW) : "—"}</InfoRow>}
          {standby ? null : <InfoRow label="Devices affected">{d ? (compact || lost === 0 ? lost : `${lost} (${kw(d.budgetLostW)})`) : "—"}</InfoRow>}
        </InfoTable>
      )}
      {compact && rooms.some((r) => r.id !== currentRoomId) ? (
        <table className="table">
          <thead>
            <tr>
              <th>Room</th>
              <th className="num">Racks</th>
            </tr>
          </thead>
          <tbody>
            {rooms.map((r) => (
              <tr key={r.id}>
                <td>
                  {onRoom && r.id !== currentRoomId ? (
                    <button type="button" className="link" onClick={() => onRoom(r.id)}>
                      {r.name}
                    </button>
                  ) : (
                    r.name
                  )}
                </td>
                <td className="num">{r.racks}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <table className="table table-hover">
        <thead>
          <tr>
            <th>Rack</th>
            {compact ? null : <th>Room</th>}
            {standby ? null : <th>Feed</th>}
            {compact && !standby ? null : <th className="num">Items</th>}
            {standby ? null : <th>{IF_IT_FAILS[d?.itemClass ?? ""] ?? "If it fails"}</th>}
          </tr>
        </thead>
        <tbody>
          {d && d.racks.length === 0 ? (
            <tr>
              <td colSpan={compact ? 3 : 5} className="table-empty">
                No racks
              </td>
            </tr>
          ) : null}
          {d?.racks.map((r) => (
            <tr key={r.cabinetId}>
              <td>
                <ItemLink id={r.cabinetId} name={r.name} />
              </td>
              {compact ? null : (
                <td>
                  {onRoom ? (
                    <button type="button" className="link" onClick={() => onRoom(r.locationId)}>
                      {r.locationName}
                    </button>
                  ) : (
                    r.locationName
                  )}
                </td>
              )}
              {standby ? null : <td>{r.feeds.join(", ")}</td>}
              {compact && !standby ? null : <td className="num">{r.items}</td>}
              {standby ? null : <td>{r.losesPower ? <StatusBadge level="crit">Power off</StatusBadge> : <StatusBadge level="ok">Power on</StatusBadge>}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
