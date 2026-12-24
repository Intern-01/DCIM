import { mdiDeleteOutline, mdiPencil, mdiPowerPlugOutline } from "@mdi/js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { formatNumber } from "@/shared/format";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { StatusBadge } from "@/shared/ui/Status";
import { ToolButton } from "@/shared/ui/Button";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";

import { POWER_KEY, deleteLink, getLinks, getPorts } from "../api";
import type { PortUse } from "../api";
import { LinkDialog } from "./LinkDialog";
import type { LinkDraft } from "./LinkDialog";
import { ItemLink } from "./PowerViews";

export { DownstreamTables, TraceLines, TraceTable } from "./PowerViews";

/** The item's power ports, what each is plugged into, and add / edit / remove for each link. */
export function PortsTable({ itemId, itemName, canFeed }: { itemId: number; itemName: string; canFeed: boolean }) {
  const queryClient = useQueryClient();
  const ports = useQuery({ queryKey: [...POWER_KEY, "ports", itemId], queryFn: ({ signal }) => getPorts(itemId, signal) });
  const links = useQuery({ queryKey: [...POWER_KEY, "links", itemId], queryFn: ({ signal }) => getLinks(itemId, signal) });
  const [dialog, setDialog] = useState<{ linkId?: number; draft?: LinkDraft; fixedLoad?: boolean } | null>(null);
  const [removing, setRemoving] = useState<PortUse | null>(null);
  const remove = useMutation({
    mutationFn: (id: number) => deleteLink(id),
    onSuccess: async () => {
      toast.success("Link removed");
      setRemoving(null);
      await queryClient.invalidateQueries({ queryKey: POWER_KEY });
    },
  });

  const rows = ports.data ?? [];
  // links made without port records still count
  const portless = (links.data ?? []).filter((l) => (l.loadItemId === itemId ? l.loadPortId === null : l.sourcePortId === null));
  const editing = dialog?.linkId ? (links.data ?? []).find((l) => l.id === dialog.linkId) : null;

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
                    <ToolButton icon={mdiPencil} label={`Edit link on ${p.name}`} onClick={() => setDialog({ linkId: p.linkId! })} />
                    <ToolButton icon={mdiDeleteOutline} label={`Remove link on ${p.name}`} onClick={() => setRemoving(p)} />
                  </>
                ) : p.kind === "inlet" ? (
                  <ToolButton
                    icon={mdiPowerPlugOutline}
                    label={`Connect ${p.name}`}
                    onClick={() => setDialog({ draft: { loadItemId: itemId, loadItemName: itemName, loadPortId: p.id }, fixedLoad: true })}
                  />
                ) : canFeed ? (
                  <ToolButton icon={mdiPowerPlugOutline} label={`Connect ${p.name}`} onClick={() => setDialog({ draft: { sourceItemId: itemId, sourcePortId: p.id } })} />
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
                  <ToolButton icon={mdiPencil} label="Edit link" onClick={() => setDialog({ linkId: l.id })} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {dialog ? <LinkDialog link={editing ?? null} draft={dialog.draft} fixedLoad={dialog.fixedLoad} onClose={() => setDialog(null)} /> : null}
      <ConfirmDialog
        open={removing !== null}
        title="Remove power link"
        busy={remove.isPending}
        onConfirm={() => removing?.linkId && remove.mutate(removing.linkId)}
        onClose={() => setRemoving(null)}
      >
        {removing ? (
          <InfoTable>
            <InfoRow label={removing.kind === "inlet" ? "From" : "To"}>{`${removing.otherItemName ?? ""}  ${removing.otherPortName ?? ""}`}</InfoRow>
            <InfoRow label={removing.kind === "inlet" ? "Inlet" : "Outlet"}>{`${itemName}  ${removing.name}`}</InfoRow>
            <InfoRow label="Feed">{removing.feed}</InfoRow>
          </InfoTable>
        ) : null}
      </ConfirmDialog>
    </>
  );
}
