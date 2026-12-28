import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";

import { useCan } from "@/shared/api/session";
import { formatNumber } from "@/shared/format";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";

import { POWER_KEY, getLinks, getPorts } from "../api";
import type { ChainNode, PortUse } from "../api";
import { connectFrom } from "../chain";
import { LinkDialog } from "./LinkDialog";
import type { RackStart } from "./RackDialog";
import { RemoveLink } from "./RemoveLink";
import { ItemLink } from "./PowerViews";

const kwText = (kw: number | null) => (kw === null ? "—" : `${formatNumber(kw, 2)} kW`);

/** A generator, UPS or floor PDU: every outlet, what hangs on it, and the free ones. */
export function SourceView({ node, parents, onRack }: {
  node: ChainNode;
  /** What feeds it. */
  parents: ReadonlyArray<{ id: number; name: string }>;
  onRack: (start: RackStart) => void;
}) {
  const canEdit = useCan("editor");
  const isPdu = node.itemClass === "floor_pdu";
  const ports = useQuery({ queryKey: [...POWER_KEY, "ports", node.itemId], queryFn: ({ signal }) => getPorts(node.itemId, signal), refetchInterval: 30_000 });
  const links = useQuery({ queryKey: [...POWER_KEY, "links", node.itemId], queryFn: ({ signal }) => getLinks(node.itemId, signal) });
  const [dialog, setDialog] = useState<{ linkId?: number; portId?: number } | null>(null);
  const [removing, setRemoving] = useState<PortUse | null>(null);

  const outlets = (ports.data ?? []).filter((p) => p.kind === "outlet");
  // links made without port records still count
  const portless = (links.data ?? []).filter((l) => l.sourceItemId === node.itemId && l.sourcePortId === null);
  const editing = links.data?.find((l) => l.id === dialog?.linkId);
  const cols = isPdu ? 5 : 4;

  return (
    <Box
      primary
      flush
      className="power-fill"
      bodyClassName="min-h-0 flex-1 overflow-auto"
      title={
        <span className="power-title">
          <Link className="link" to={`/assets/${node.itemId}`}>
            {node.name}
          </Link>
          {parents.length > 0 ? (
            <span className="power-from">
              Fed from{" "}
              {parents.map((p, i) => (
                <span key={p.id}>
                  {i > 0 ? ", " : null}
                  <Link className="link" to={`/power?item=${p.id}`}>
                    {p.name}
                  </Link>
                </span>
              ))}
            </span>
          ) : null}
        </span>
      }
    >
      <table className="table table-hover asset-table power-table" aria-label={isPdu ? "Breakers" : "Outlets"}>
        <thead>
          <tr>
            <th>{isPdu ? "Breaker" : "Outlet"}</th>
            {isPdu ? <th>Rack</th> : null}
            <th>{isPdu ? "Rack PDU" : "Feeds"}</th>
            <th className="num">Load</th>
            <th className="actions" />
          </tr>
        </thead>
        <tbody>
          {outlets.length + portless.length === 0 ? (
            <tr>
              <td colSpan={cols} className="table-empty">
                {ports.isPending ? "Loading…" : "No outlets"}
              </td>
            </tr>
          ) : null}
          {outlets.map((p) => (
            <tr key={p.id}>
              <td>{isPdu ? p.name.replace(/^breaker\s+/i, "") : p.name}</td>
              {isPdu ? (
                <td>
                  {p.otherCabinetId ? (
                    <Link className="link" to={`/power?rack=${p.otherCabinetId}`}>
                      {p.otherCabinetName}
                    </Link>
                  ) : p.linkId ? (
                    "—"
                  ) : (
                    <span className="text-muted">Free</span>
                  )}
                </td>
              ) : null}
              <td>
                {p.otherItemId ? (
                  isPdu ? (
                    <ItemLink id={p.otherItemId} name={p.otherItemName ?? ""} />
                  ) : (
                    <Link className="link" to={`/power?item=${p.otherItemId}`}>
                      {p.otherItemName}
                    </Link>
                  )
                ) : isPdu ? null : (
                  <span className="text-muted">Free</span>
                )}
              </td>
              <td className="num">{p.linkId ? kwText(p.otherMeasuredKw) : null}</td>
              <td className="actions">
                {!canEdit ? null : p.linkId ? (
                  <>
                    <Button size="sm" aria-label={`Edit ${p.name}`} onClick={() => (p.otherCabinetId && isPdu ? onRack({ rackId: p.otherCabinetId }) : setDialog({ linkId: p.linkId! }))}>
                      Edit
                    </Button>
                    <Button size="sm" aria-label={`Remove ${p.name}`} onClick={() => setRemoving(p)}>
                      Remove
                    </Button>
                  </>
                ) : (
                  <Button size="sm" aria-label={`Connect ${p.name}`} onClick={() => (isPdu ? onRack(connectFrom(node.itemId, outlets, p.id)) : setDialog({ portId: p.id }))}>
                    Connect
                  </Button>
                )}
              </td>
            </tr>
          ))}
          {portless.map((l) => (
            <tr key={`l${l.id}`}>
              <td>—</td>
              {isPdu ? <td>—</td> : null}
              <td>
                <ItemLink id={l.loadItemId} name={l.loadItemName} />
              </td>
              <td className="num">—</td>
              <td className="actions">
                {canEdit ? (
                  <Button size="sm" aria-label={`Edit ${l.loadItemName}`} onClick={() => setDialog({ linkId: l.id })}>
                    Edit
                  </Button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {dialog && (dialog.linkId === undefined || editing) ? (
        <LinkDialog item={{ id: node.itemId, name: node.name, itemClass: node.itemClass, status: node.status }} side="feeds" link={editing} portId={dialog.portId} onClose={() => setDialog(null)} />
      ) : null}
      <RemoveLink port={removing} itemName={node.name} onClose={() => setRemoving(null)} />
    </Box>
  );
}
