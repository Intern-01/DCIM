import { mdiDeleteOutline, mdiPencil, mdiPowerPlugOutline } from "@mdi/js";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { formatNumber } from "@/shared/format";
import { StatusBadge } from "@/shared/ui/Status";
import { ToolButton } from "@/shared/ui/Button";

import { POWER_KEY, getLinks, getPorts } from "../api";
import type { PortUse } from "../api";
import { connectFrom } from "../chain";
import { LinkDialog } from "./LinkDialog";
import type { LinkItem } from "./LinkDialog";
import { ItemLink } from "./PowerViews";
import { RackDialog } from "./RackDialog";
import type { RackStart } from "./RackDialog";
import { RemoveLink } from "./RemoveLink";

export { DownstreamTables, TraceLines } from "./PowerViews";

/** The item's power ports, what each is plugged into, and add / edit / remove for each link. */
export function PortsTable({ item, canFeed }: { item: LinkItem & { cabinetId: number | null }; canFeed: boolean }) {
  const itemId = item.id;
  const ports = useQuery({ queryKey: [...POWER_KEY, "ports", itemId], queryFn: ({ signal }) => getPorts(itemId, signal) });
  const links = useQuery({ queryKey: [...POWER_KEY, "links", itemId], queryFn: ({ signal }) => getLinks(itemId, signal) });
  const [dialog, setDialog] = useState<{ side: "feeds" | "fed"; linkId?: number; portId?: number } | null>(null);
  const [rack, setRack] = useState<RackStart | null>(null);
  const [removing, setRemoving] = useState<PortUse | null>(null);

  const rows = ports.data ?? [];
  // links made without port records still count
  const portless = (links.data ?? []).filter((l) => (l.loadItemId === itemId ? l.loadPortId === null : l.sourcePortId === null));
  const editing = (links.data ?? []).find((l) => l.id === dialog?.linkId);

  /** The same pop-up as on the Power page: that of the rack for all that stands in one, else the one of the link. */
  const open = (kind: "inlet" | "outlet", at: { linkId?: number; port?: PortUse }) => {
    const inRack = item.cabinetId !== null && !["generator", "ups", "floor_pdu"].includes(item.itemClass);
    const rackId = inRack ? item.cabinetId : item.itemClass === "floor_pdu" && kind === "outlet" ? (at.port?.otherCabinetId ?? null) : null;
    if (rackId !== null) setRack({ rackId });
    else if (item.itemClass === "floor_pdu" && kind === "outlet" && at.port && !at.linkId) setRack(connectFrom(itemId, rows.filter((p) => p.kind === "outlet"), at.port.id));
    else setDialog({ side: kind === "inlet" ? "fed" : "feeds", linkId: at.linkId, portId: at.port?.id });
  };

  return (
    <>
      <table className="table table-hover">
        <thead>
          <tr>
            <th>Kind</th>
            <th className="num">No.</th>
            <th>Port</th>
            <th>Connector</th>
            <th className="num">Budget</th>
            <th>Connected to</th>
            <th>Feed</th>
            <th>Link</th>
            <th className="actions" />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && portless.length === 0 ? (
            <tr>
              <td colSpan={9} className="table-empty">
                {ports.isPending ? "Loading…" : "No power ports"}
              </td>
            </tr>
          ) : null}
          {rows.map((p) => (
            <tr key={p.id}>
              <td>{p.kind === "inlet" ? "Inlet" : "Outlet"}</td>
              <td className="num">{p.portIndex}</td>
              <td>{p.name}</td>
              <td>{p.connector ?? "—"}</td>
              <td className="num">{p.budgetedW ? `${formatNumber(p.budgetedW, 0)} W` : "—"}</td>
              <td>
                {p.otherItemId ? (
                  <>
                    <ItemLink id={p.otherItemId} name={p.otherItemName ?? ""} />
                    {p.otherPortName ? <span className="text-muted">{`  ${p.otherPortName}`}</span> : null}
                  </>
                ) : (
                  "—"
                )}
              </td>
              <td>{p.feed ?? "—"}</td>
              <td>{p.linkStatus ? <StatusBadge status={p.linkStatus} /> : "—"}</td>
              <td className="actions">
                {p.linkId ? (
                  <>
                    <ToolButton icon={mdiPencil} label={`Edit link on ${p.name}`} onClick={() => open(p.kind, { linkId: p.linkId!, port: p })} />
                    <ToolButton icon={mdiDeleteOutline} label={`Remove link on ${p.name}`} onClick={() => setRemoving(p)} />
                  </>
                ) : p.kind === "inlet" || canFeed ? (
                  <ToolButton icon={mdiPowerPlugOutline} label={`Connect ${p.name}`} onClick={() => open(p.kind, { port: p })} />
                ) : null}
              </td>
            </tr>
          ))}
          {portless.map((l) => {
            const inbound = l.loadItemId === itemId;
            return (
              <tr key={`l${l.id}`}>
                <td>{inbound ? "Inlet" : "Outlet"}</td>
                <td className="num">—</td>
                <td>—</td>
                <td>—</td>
                <td className="num">—</td>
                <td>{inbound ? <ItemLink id={l.sourceItemId} name={l.sourceItemName} /> : <ItemLink id={l.loadItemId} name={l.loadItemName} />}</td>
                <td>{l.feed}</td>
                <td>
                  <StatusBadge status={l.status} />
                </td>
                <td className="actions">
                  <ToolButton icon={mdiPencil} label="Edit link" onClick={() => open(inbound ? "inlet" : "outlet", { linkId: l.id })} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {dialog && (dialog.linkId === undefined || editing) ? <LinkDialog item={item} side={dialog.side} link={editing} portId={dialog.portId} onClose={() => setDialog(null)} /> : null}
      {rack ? <RackDialog start={rack} onClose={() => setRack(null)} /> : null}
      <RemoveLink port={removing} itemName={item.name} onClose={() => setRemoving(null)} />
    </>
  );
}
