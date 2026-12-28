import { useQueries, useQuery } from "@tanstack/react-query";
import { Fragment } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { errorMessage } from "@/shared/api/apiFetch";
import { formatNumber } from "@/shared/format";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { classLabel } from "@/shared/itemClasses";
import { StatusBadge } from "@/shared/ui/Status";

import { POWER_KEY, getDownstream, getTrace } from "../api";
import type { Downstream } from "../api";

const kw = (w: number | null | undefined) => (w === null || w === undefined ? "—" : `${formatNumber(w / 1000, 2)} kW`);

/** `quiet`: not the main name of its line, so black. */
export function ItemLink({ id, name, quiet }: { id: number; name: string; quiet?: boolean }) {
  return (
    <Link className={quiet ? "link link-quiet" : "link"} to={`/assets/${id}`}>
      {name}
    </Link>
  );
}

interface Line {
  key: string;
  feed: string | null;
  planned: boolean;
  /** In place of the way when there is none. */
  open: string | null;
  hops: Array<{ itemId: number; name: string; title?: string }>;
}

interface FedFromProps {
  units: ReadonlyArray<{ id: number; name: string }>;
  rack?: boolean;
  /** Where a name leads; its asset page when not given. */
  to?: (id: number) => string;
}

/** The way the power comes, one line per feed, from the top of the chain down. For a rack: that of each rack PDU in it, which ends the line. */
export function FedFrom({ units, rack, to = (id) => `/assets/${id}` }: FedFromProps) {
  const traces = useQueries({ queries: units.map((u) => ({ queryKey: [...POWER_KEY, "trace", u.id], queryFn: ({ signal }: { signal: AbortSignal }) => getTrace(u.id, signal) })) });
  const lines = units.flatMap((unit, i): Line[] => {
    const trace = traces[i];
    const own: Line["hops"] = rack ? [{ itemId: unit.id, name: unit.name }] : [];
    const paths = trace?.data?.paths ?? [];
    if (paths.length === 0) return [{ key: String(unit.id), feed: null, planned: false, open: trace?.isPending ? "Loading…" : trace?.isError ? errorMessage(trace.error) : "Not connected", hops: own }];
    return paths.map((p, pi) => ({
      key: `${unit.id}-${pi}`,
      feed: p.feed,
      planned: p.planned,
      open: null,
      hops: [
        ...p.hops
          .slice(1)
          .reverse()
          .map((h) => ({
            itemId: h.itemId,
            name: h.name,
            title: [classLabel(h.itemClass), h.sourcePortName || h.loadPortName ? `${h.sourcePortName ?? "—"} → ${h.loadPortName ?? "—"}` : null].filter(Boolean).join("  "),
          })),
        ...own,
      ],
    }));
  });
  return (
    <table className="table info fed-from" aria-label="Fed from">
      <tbody>
        {lines.length === 0 ? (
          <tr>
            <th scope="row">Fed from</th>
            <td className="text-muted">No rack PDU</td>
          </tr>
        ) : null}
        {lines.map((line) => (
          <tr key={line.key}>
            <th scope="row">{line.feed ? `Fed from, feed ${line.feed}` : "Fed from"}</th>
            <td>
              <span className="power-path">
                {line.open ? <span className="text-muted">{line.open}</span> : null}
                {line.hops.map((h, i) => (
                  <Fragment key={i}>
                    {i > 0 || line.open ? <span className="text-muted">›</span> : null}
                    <span title={h.title}>
                      <Link className="link" to={to(h.itemId)}>
                        {h.name}
                      </Link>
                    </span>
                  </Fragment>
                ))}
                {line.planned ? <StatusBadge status="planned" /> : null}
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

const useDownstream = (itemId: number) => useQuery({ queryKey: [...POWER_KEY, "downstream", itemId], queryFn: ({ signal }) => getDownstream(itemId, signal) });
const lostOf = (d: Downstream) => d.items.filter((i) => i.losesPower && i.budgetW !== null).length;

/**
 * The racks a source feeds, and which of them lose every feed if it fails.
 * A generator stands by for the mains and feeds both sides, so every rack would say the same: only the racks are listed.
 */
function RacksTable({ down, message, compact }: { down: Downstream | undefined; message: string; compact?: boolean }) {
  const standby = down?.itemClass === "generator";
  const items = !compact || standby;
  const racks = down?.racks ?? [];
  return (
    <table className={compact ? "table table-hover" : "table table-hover table-sticky"} aria-label="Racks fed">
      <thead>
        <tr>
          <th>Rack</th>
          {compact ? null : <th>Room</th>}
          {standby ? null : <th>Feed</th>}
          {items ? <th className="num">Items</th> : null}
          {standby ? null : <th>{IF_IT_FAILS[down?.itemClass ?? ""] ?? "If it fails"}</th>}
        </tr>
      </thead>
      <tbody>
        {racks.length === 0 ? (
          <tr>
            <td colSpan={5} className="table-empty">
              {down ? "No racks" : message}
            </td>
          </tr>
        ) : null}
        {racks.map((r) => (
          <tr key={r.cabinetId}>
            <td>
              <ItemLink id={r.cabinetId} name={r.name} />
            </td>
            {compact ? null : <td>{r.locationName}</td>}
            {standby ? null : <td>{r.feeds.join(", ")}</td>}
            {items ? <td className="num">{r.items}</td> : null}
            {standby ? null : <td>{r.losesPower ? <StatusBadge level="crit">Power off</StatusBadge> : <StatusBadge level="ok">Power on</StatusBadge>}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** "Racks fed" of the asset's Power tab: the totals beside the switch, the racks below. */
export function RacksFed({ itemId, tools }: { itemId: number; tools: ReactNode }) {
  const down = useDownstream(itemId);
  const d = down.data;
  const lost = d ? lostOf(d) : 0;
  return (
    <>
      <div className="flex flex-none flex-wrap items-center gap-2 px-[16px] py-[12px]">
        {tools}
        {d ? (
          <span className="ml-auto flex gap-6">
            <span>
              Devices <b>{d.items.filter((i) => i.budgetW !== null).length}</b>
            </span>
            <span>
              Budget <b>{kw(d.budgetW)}</b>
            </span>
            {d.itemClass === "generator" ? null : (
              <span>
                Devices affected <b className={lost > 0 ? "text-crit" : undefined}>{lost === 0 ? 0 : `${lost} (${kw(d.budgetLostW)})`}</b>
              </span>
            )}
          </span>
        ) : null}
      </div>
      <div className="table-scroll">
        <RacksTable down={d} message={down.isError ? errorMessage(down.error) : "Loading…"} />
      </div>
    </>
  );
}

/** Narrow panel of the floor map: how many devices are affected and the racks; the rooms as a short list when there is another one than the room on screen. */
export function DownstreamTables({ itemId, onRoom, currentRoomId }: {
  itemId: number;
  onRoom?: (locationId: number) => void;
  /** The room on screen: its row is not a link. */
  currentRoomId?: number;
}) {
  const down = useDownstream(itemId);
  const d = down.data;
  const rooms = [...new Map((d?.racks ?? []).map((r) => [r.locationId, r.locationName])).entries()].map(([id, name]) => ({
    id,
    name,
    racks: d!.racks.filter((r) => r.locationId === id).length,
  }));
  return (
    <>
      {d?.itemClass === "generator" ? null : (
        <InfoTable head={false}>
          <InfoRow label="Devices affected">{d ? lostOf(d) : "—"}</InfoRow>
        </InfoTable>
      )}
      {rooms.some((r) => r.id !== currentRoomId) ? (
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
      <RacksTable compact down={d} message={down.isError ? errorMessage(down.error) : "Loading…"} />
    </>
  );
}
