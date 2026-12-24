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

/** Every path from the item up to the top of the chain, one block per feed. */
export function TraceTable({ itemId }: { itemId: number }) {
  const trace = useQuery({ queryKey: [...POWER_KEY, "trace", itemId], queryFn: ({ signal }) => getTrace(itemId, signal) });
  const paths = trace.data?.paths ?? [];
  return (
    <table className="table table-bordered">
      <thead>
        <tr>
          <th className="w-[52px]">Feed</th>
          <th>Item</th>
          <th>Class</th>
          <th>Outlet → inlet</th>
        </tr>
      </thead>
      <tbody>
        {paths.length === 0 ? (
          <tr>
            <td colSpan={4} className="table-empty">
              {trace.isPending ? "Loading…" : "No upstream link"}
            </td>
          </tr>
        ) : null}
        {paths.map((p, pi) => (
          <Fragment key={pi}>
            {p.hops.slice(1).map((h, hi) => (
              <tr key={`${pi}-${hi}`}>
                {hi === 0 ? (
                  <td rowSpan={p.hops.length - 1} className="align-top font-semibold">
                    {p.feed}
                    {p.planned ? (
                      <div className="mt-1">
                        <StatusBadge status="planned" />
                      </div>
                    ) : null}
                  </td>
                ) : null}
                <td>
                  <ItemLink id={h.itemId} name={h.name} />
                </td>
                <td>{classLabel(h.itemClass)}</td>
                <td>{h.sourcePortName || h.loadPortName ? `${h.sourcePortName ?? "—"} → ${h.loadPortName ?? "—"}` : "—"}</td>
              </tr>
            ))}
          </Fragment>
        ))}
      </tbody>
    </table>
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

/** What a source feeds: totals and the racks, with the racks that lose every feed if it fails. */
export function DownstreamTables({ itemId, onRoom, compact, currentRoomId }: {
  itemId: number;
  onRoom?: (locationId: number) => void;
  /** Narrow panel: rooms as a short list above the racks, no Room and Items columns. */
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
  const loads = d?.items.filter((i) => i.budgetW !== null).length ?? 0;
  return (
    <>
      <InfoTable>
        <InfoRow label="Loads">{d ? loads : "—"}</InfoRow>
        <InfoRow label="Budget">{d ? kw(d.budgetW) : "—"}</InfoRow>
        <InfoRow label="Lost if it fails">{d ? `${lost} loads, ${kw(d.budgetLostW)}` : "—"}</InfoRow>
      </InfoTable>
      {compact && rooms.length > 0 ? (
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
            <th>Feed</th>
            {compact ? null : <th className="num">Items</th>}
            <th>If it fails</th>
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
              <td>{r.feeds.join(" + ")}</td>
              {compact ? null : <td className="num">{r.items}</td>}
              <td>{r.losesPower ? <StatusBadge level="crit">Down</StatusBadge> : <StatusBadge level="ok">Other feed</StatusBadge>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
