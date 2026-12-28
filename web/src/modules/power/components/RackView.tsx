import { mdiPencil } from "@mdi/js";
import { useQuery } from "@tanstack/react-query";
import { Fragment } from "react";
import { Link } from "react-router";

import { errorMessage } from "@/shared/api/apiFetch";
import { useCan } from "@/shared/api/session";
import { formatNumber } from "@/shared/format";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { StatusBadge } from "@/shared/ui/Status";

import { FEEDS, POWER_KEY, getRackPower } from "../api";
import type { RackFeed } from "../api";
import { outletText, supplyKey } from "../rackEdit";
import { ItemLink } from "./PowerViews";

/** The way down to one rack PDU. A UPS that both feeds hang on is red. */
function Path({ feed, shared }: { feed: RackFeed; shared: string[] }) {
  if (feed.paths.length === 0) return <span className="text-muted">Not connected</span>;
  return feed.paths.map((path, i) => (
    <div key={i} className="power-path">
      {path.map((h) => (
        <Fragment key={h.itemId}>
          <Link className={shared.includes(h.name) ? "link text-crit font-semibold" : "link"} to={`/power?item=${h.itemId}`}>
            {h.name}
          </Link>
          {h === path.at(-1) && h.port ? <span>{h.port}</span> : null}
          <span className="text-muted">›</span>
        </Fragment>
      ))}
      <ItemLink id={feed.pduId} name={feed.pduName} />
    </div>
  ));
}

/** A rack: how the power comes on feed A and feed B, and the outlet of every device. Edit opens the pop-up. */
export function RackView({ rackId, onEdit }: { rackId: number; onEdit: () => void }) {
  const canEdit = useCan("editor");
  const { data: rack, error } = useQuery({ queryKey: [...POWER_KEY, "rack", rackId], queryFn: ({ signal }) => getRackPower(rackId, signal), refetchInterval: 30_000 });
  if (!rack) {
    return (
      <Box flush className="power-fill">
        <div className="table-empty">{error ? errorMessage(error) : "Loading…"}</div>
      </Box>
    );
  }
  const pdus = (feed: string) => rack.feeds.filter((f) => f.feed === feed);
  return (
    <Box
      primary
      flush
      className="power-fill"
      bodyClassName="min-h-0 flex-1 overflow-auto"
      title={
        <span className="power-title">
          <Link className="link" to={`/assets/${rack.id}`}>
            {rack.name}
          </Link>
          {rack.sharedUps.length > 0 ? <StatusBadge level="crit">{`A and B both on ${rack.sharedUps.join(", ")}`}</StatusBadge> : null}
        </span>
      }
      tools={
        canEdit ? (
          <Button variant="primary" icon={mdiPencil} onClick={onEdit}>
            Edit
          </Button>
        ) : null
      }
    >
      <table className="table power-table" aria-label="Feeds">
        <thead>
          <tr>
            <th className="w-[70px]">Feed</th>
            <th>Path</th>
            <th className="num w-[110px]">Load</th>
          </tr>
        </thead>
        <tbody>
          {FEEDS.map((feed) =>
            pdus(feed).length === 0 ? (
              <tr key={feed}>
                <td>{feed}</td>
                <td className="text-muted">No rack PDU</td>
                <td className="num">—</td>
              </tr>
            ) : (
              pdus(feed).map((f) => (
                <tr key={f.pduId}>
                  <td>{feed}</td>
                  <td>
                    <Path feed={f} shared={rack.sharedUps} />
                  </td>
                  <td className="num">{f.measuredKw === null ? "—" : `${formatNumber(f.measuredKw, 2)} kW`}</td>
                </tr>
              ))
            ),
          )}
        </tbody>
      </table>
      <table className="table table-hover power-table power-devices" aria-label="Devices">
        <thead>
          <tr>
            <th>Device</th>
            {FEEDS.map((feed) => (
              <th key={feed}>
                {`Feed ${feed}`}
                {pdus(feed).length === 1 ? <span className="power-from">{pdus(feed)[0]!.pduName}</span> : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rack.devices.length === 0 ? (
            <tr>
              <td colSpan={3} className="table-empty">
                No devices
              </td>
            </tr>
          ) : null}
          {rack.devices.map((d) => (
            <tr key={d.id}>
              <td>
                <ItemLink id={d.id} name={d.name} />
              </td>
              {FEEDS.map((feed) => {
                const supplies = d.supplies.filter((s) => s.feed === feed);
                return (
                  <td key={feed}>
                    {supplies.length === 0
                      ? "—"
                      : supplies.map((s) => <div key={supplyKey(d, s)}>{s.linkId === null ? <span className="text-muted">Not connected</span> : outletText(rack, s)}</div>)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </Box>
  );
}
