import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { errorMessage } from "@/shared/api/apiFetch";
import { useCan } from "@/shared/api/session";
import { formatNumber } from "@/shared/format";
import { Filter } from "@/shared/table/Filter";
import { useTicks } from "@/shared/table/useTicks";
import { Button } from "@/shared/ui/Button";
import { DeleteDialog, someNames } from "@/shared/ui/DeleteDialog";
import { TextInput } from "@/shared/ui/Field";
import { InfoRow } from "@/shared/ui/InfoTable";
import { StatusBadge } from "@/shared/ui/Status";

import { POWER_KEY, deleteLink, getLinks, getPorts, isSource } from "../api";
import type { PortUse } from "../api";
import { connectFrom } from "../chain";
import { LinkDialog } from "./LinkDialog";
import type { LinkItem } from "./LinkDialog";
import { ItemLink } from "./PowerViews";
import { RackDialog } from "./RackDialog";
import type { RackStart } from "./RackDialog";

/** A port, or a link that was made without a port record (its id is then minus that of the link). */
interface PortRow {
  id: number;
  name: string;
  kind: "inlet" | "outlet";
  connector: string | null;
  linkId: number | null;
  other: { id: number; name: string; port: string | null } | null;
  feed: string | null;
  loadKw: number | null;
  status: string | null;
  port?: PortUse;
}

const NO_ROWS: PortRow[] = [];
const STATES = [{ value: "connected", label: "Connected" }, { value: "free", label: "Free" }];
const DISCONNECT = { label: "Disconnect", done: "disconnected" };

interface PortsViewProps {
  item: LinkItem & { cabinetId: number | null };
  tools?: ReactNode;
  /** On the Power page: only the outlets, by breaker and rack for a floor PDU, and the names stay on that page. */
  power?: { locationId: number | null };
}

/**
 * The power ports of one asset and what each is plugged into. Tick one to connect it (or to change what it is connected to), any number to disconnect them.
 * An asset that feeds others has many ports: it can be filtered, and says what is drawn from each.
 */
export function PortsView({ item, tools, power }: PortsViewProps) {
  const canEdit = useCan("editor");
  const itemId = item.id;
  const source = isSource(item.itemClass);
  const ports = useQuery({ queryKey: [...POWER_KEY, "ports", itemId], queryFn: ({ signal }) => getPorts(itemId, signal), refetchInterval: 30_000 });
  const links = useQuery({ queryKey: [...POWER_KEY, "links", itemId], queryFn: ({ signal }) => getLinks(itemId, signal) });
  const [state, setState] = useState("");
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<{ side: "feeds" | "fed"; linkId?: number; portId?: number } | null>(null);
  const [rack, setRack] = useState<RackStart | null>(null);
  const [leaving, setLeaving] = useState<ReadonlyArray<PortRow> | null>(null);

  const all: PortRow[] = !ports.data
    ? NO_ROWS
    : [
        ...ports.data.map((p) => ({
          id: p.id, name: p.name, kind: p.kind, connector: p.connector, linkId: p.linkId, feed: p.feed, status: p.linkStatus, port: p,
          other: p.otherItemId ? { id: p.otherItemId, name: p.otherItemName ?? "", port: p.otherPortName } : null,
          loadKw: p.kind === "outlet" ? p.otherMeasuredKw : null,
        })),
        // links made without port records still count
        ...(links.data ?? [])
          .filter((l) => (l.loadItemId === itemId ? l.loadPortId === null : l.sourcePortId === null))
          .map((l) => {
            const inbound = l.loadItemId === itemId;
            return {
              id: -l.id, name: "—", kind: inbound ? ("inlet" as const) : ("outlet" as const), connector: null, linkId: l.id, feed: l.feed, status: l.status, loadKw: null,
              other: inbound ? { id: l.sourceItemId, name: l.sourceItemName, port: null } : { id: l.loadItemId, name: l.loadItemName, port: null },
            };
          }),
      ];
  const rows = power ? all.filter((r) => r.kind === "outlet") : all;
  const breakers = power !== undefined && item.itemClass === "floor_pdu";
  const q = search.trim().toLowerCase();
  const shown = rows.filter((r) => (!state || (state === "connected") === (r.linkId !== null)) && (!q || r.name.toLowerCase().includes(q) || r.other?.name.toLowerCase().includes(q) || r.port?.otherCabinetName?.toLowerCase().includes(q)));
  const ticks = useTicks(shown, (r) => (r.name === "—" ? (r.other?.name ?? "") : r.name));
  const [first] = ticks.picked;
  const linked = ticks.picked.filter((r) => r.linkId !== null);
  const editing = links.data?.find((l) => l.id === dialog?.linkId);

  /** The same pop-up as on the Power page: that of the rack for all that stands in one, else the one of the link. */
  const connect = (r: PortRow) => {
    const pduOutlet = item.itemClass === "floor_pdu" && r.kind === "outlet";
    const inRack = item.cabinetId !== null && !["generator", "ups", "floor_pdu"].includes(item.itemClass);
    const rackId = inRack ? item.cabinetId : pduOutlet ? (r.port?.otherCabinetId ?? null) : null;
    if (rackId !== null) setRack({ rackId });
    else if (pduOutlet && r.linkId === null) setRack(connectFrom(itemId, rows.filter((p) => p.kind === "outlet"), r.id));
    else setDialog({ side: r.kind === "inlet" ? "fed" : "feeds", linkId: r.linkId ?? undefined, portId: r.port?.id });
  };

  const cols = (breakers ? 4 : power ? 3 : source ? 7 : 6) + (canEdit ? 1 : 0);
  const free = <span className="text-muted">Free</span>;
  /** A link in a line: following it does not tick the line. */
  const own = (link: ReactNode) => <span onClick={(e) => e.stopPropagation()}>{link}</span>;
  const load = (r: PortRow) => <td className="num">{r.loadKw === null ? "—" : `${formatNumber(r.loadKw, 2)} kW`}</td>;
  const onPower = (to: string, name: string) => own(<Link className="link" to={to}>{name}</Link>);

  const head = breakers ? (
    <>
      <th>Breaker</th>
      <th>Rack</th>
      <th>Rack PDU</th>
      <th className="num">Load</th>
    </>
  ) : power ? (
    <>
      <th>Outlet</th>
      <th>Feeds</th>
      <th className="num">Load</th>
    </>
  ) : (
    <>
      <th>Port</th>
      <th>Connector</th>
      <th>Connected to</th>
      <th>Port there</th>
      <th>Feed</th>
      {source ? <th className="num">Load</th> : null}
      <th>Link</th>
    </>
  );
  const cells = (r: PortRow) =>
    breakers ? (
      <>
        <td>{r.name.replace(/^breaker\s+/i, "")}</td>
        <td>{r.port?.otherCabinetId ? onPower(`/power?rack=${r.port.otherCabinetId}`, r.port.otherCabinetName ?? "") : r.other ? "—" : free}</td>
        <td>{r.other ? own(<ItemLink quiet={Boolean(r.port?.otherCabinetId)} id={r.other.id} name={r.other.name} />) : "—"}</td>
        {load(r)}
      </>
    ) : power ? (
      <>
        <td>{r.name}</td>
        <td>{r.other ? onPower(`/power?item=${r.other.id}`, r.other.name) : free}</td>
        {load(r)}
      </>
    ) : (
      <>
        <td>{r.name}</td>
        <td>{r.connector ?? "—"}</td>
        <td>{r.other ? own(<ItemLink id={r.other.id} name={r.other.name} />) : free}</td>
        <td>{r.other?.port ?? "—"}</td>
        <td>{r.feed ?? "—"}</td>
        {source ? load(r) : null}
        <td>{r.status ? <StatusBadge status={r.status} /> : "—"}</td>
      </>
    );
  return (
    <>
      {source || canEdit ? (
        <div className="flex flex-none flex-wrap items-center gap-2 px-[16px] py-[12px]">
          {tools}
          {source ? <Filter id="ports-show" label="Show" value={state} options={STATES} onChange={setState} /> : null}
          <span className="ml-auto flex items-center gap-2">
            {canEdit ? (
              <>
                <span className="whitespace-nowrap">{ticks.picked.length} ticked</span>
                <Button disabled={ticks.picked.length !== 1} onClick={() => first && connect(first)}>
                  Connect
                </Button>
                <Button disabled={linked.length === 0} onClick={() => setLeaving(linked)}>
                  Disconnect
                </Button>
                <Button disabled={ticks.picked.length === 0} onClick={ticks.clear}>
                  Clear
                </Button>
              </>
            ) : null}
            {source ? <TextInput type="search" className="auto !w-[170px]" aria-label="Search" placeholder={breakers ? "Breaker or rack" : power ? "Outlet or asset" : "Port or asset"} value={search} onChange={(e) => setSearch(e.target.value)} /> : null}
          </span>
        </div>
      ) : null}
      <div className="table-scroll">
        <table className="table table-hover table-sticky" aria-label={breakers ? "Breakers" : power ? "Outlets" : "Ports"}>
          <thead>
            <tr>
              {canEdit ? <th style={{ width: 40 }}>{ticks.head}</th> : null}
              {head}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={cols} className="table-empty" role={ports.isError ? "alert" : undefined}>
                  {ports.isPending ? "Loading…" : ports.isError ? errorMessage(ports.error) : rows.length > 0 ? "No match" : power ? "No outlets" : "No power ports"}
                </td>
              </tr>
            ) : null}
            {shown.map((r) => (
              <tr key={r.id} className={canEdit ? (ticks.picked.includes(r) ? "selected cursor-pointer" : "cursor-pointer") : undefined} onClick={canEdit ? () => ticks.toggle(r) : undefined}>
                {canEdit ? <td>{ticks.box(r)}</td> : null}
                {cells(r)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dialog && (dialog.linkId === undefined || editing) ? <LinkDialog item={item} side={dialog.side} link={editing} portId={dialog.portId} onClose={() => setDialog(null)} /> : null}
      {rack ? <RackDialog start={rack} locationId={power?.locationId} onClose={() => setRack(null)} /> : null}
      {leaving ? (
        <DeleteDialog
          one="port"
          many="ports"
          nameLabel="Port"
          verb={DISCONNECT}
          rows={leaving.map((r) => ({ id: r.linkId!, name: r.name }))}
          remove={deleteLink}
          queryKey={POWER_KEY}
          onDone={ticks.clear}
          onClose={() => setLeaving(null)}
        >
          <InfoRow label="Connected to">{someNames(leaving.map((r) => r.other?.name ?? "—"))}</InfoRow>
        </DeleteDialog>
      ) : null}
    </>
  );
}
