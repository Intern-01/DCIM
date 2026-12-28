import { mdiBatteryChargingHigh, mdiChevronDown, mdiChevronRight, mdiEngineOutline, mdiFileCabinet, mdiFormatListBulleted, mdiPowerSocketUk, mdiServer } from "@mdi/js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Fragment, useDeferredValue, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { getItems } from "@/modules/assets/api";
import { AssetTreeLegend } from "@/modules/assets/components/AssetTree";
import { useCan } from "@/shared/api/session";
import { formatNumber } from "@/shared/format";
import { Box } from "@/shared/ui/Box";
import { TextInput } from "@/shared/ui/Field";
import { Icon } from "@/shared/ui/Icon";

import { POWER_KEY, getPorts } from "../api";
import type { ChainNode, PortUse } from "../api";
import { connectFrom, loadPct, visibleChain } from "../chain";
import type { ConnectStart } from "../chain";

const ICONS: Record<string, string> = { generator: mdiEngineOutline, ups: mdiBatteryChargingHigh, floor_pdu: mdiPowerSocketUk, rack_pdu: mdiPowerSocketUk, cabinet: mdiFileCabinet };

interface LineProps {
  /** Without `to` and `onClick`: a line that opens nothing. */
  to?: string;
  onClick?: () => void;
  icon?: string;
  label: string;
  count?: ReactNode;
  selected: boolean;
  depth?: number;
  muted?: boolean;
  /** Set on a line with lines under it. */
  open?: boolean;
  onToggle?: () => void;
}

function Line({ to, onClick, icon, label, count, selected, depth = 0, muted, open, onToggle }: LineProps) {
  const style = { paddingLeft: 6 + depth * 13 };
  if (!to) {
    const text = (
      <>
        <span className={clsx("truncate", muted && "text-muted")}>{label}</span>
        <span className="loc-count">{count}</span>
      </>
    );
    return (
      <li className={clsx("loc-line", onClick && "loc-asset")} style={style}>
        <span className="tree-toggle" />
        {onClick ? (
          <button type="button" className="loc-name" onClick={onClick}>
            {text}
          </button>
        ) : (
          <span className="loc-name">{text}</span>
        )}
      </li>
    );
  }
  return (
    <li className={clsx("loc-line loc-asset", selected && "selected")} style={style}>
      {onToggle ? (
        <button type="button" className="tree-toggle" aria-label={`${open ? "Collapse" : "Expand"} ${label}`} aria-expanded={open} onClick={onToggle}>
          <Icon path={open ? mdiChevronDown : mdiChevronRight} size={16} />
        </button>
      ) : (
        <span className="tree-toggle" />
      )}
      <Link
        className="loc-name"
        to={to}
        aria-current={selected ? "true" : undefined}
        onClick={(e) => {
          // the open one clicked again: it folds, as in the asset tree
          if (!selected || !onToggle || e.ctrlKey || e.metaKey || e.shiftKey) return;
          e.preventDefault();
          onToggle();
        }}
      >
        {icon ? <Icon path={icon} size={16} className="tree-icon" /> : null}
        <span className={clsx("truncate", muted && "text-muted")}>{label}</span>
        <span className="loc-count">{count}</span>
      </Link>
    </li>
  );
}

/** The breakers of an open floor PDU: a used one leads to its rack, a free one connects a rack. */
function Breakers({ node, rackId, onConnect }: { node: ChainNode; rackId: number | null; onConnect: (start: ConnectStart) => void }) {
  const canEdit = useCan("editor");
  const { data } = useQuery({ queryKey: [...POWER_KEY, "ports", node.itemId], queryFn: ({ signal }) => getPorts(node.itemId, signal), meta: { silent: true } });
  const outlets = (data ?? []).filter((p) => p.kind === "outlet");
  const to = (p: PortUse) => {
    if (p.otherCabinetId) return `/power?rack=${p.otherCabinetId}`;
    return p.linkId ? `/assets/${p.otherItemId}` : undefined;
  };
  if (!data) return <Line label="Loading…" depth={node.depth + 1} selected={false} muted />;
  return outlets.map((p) => (
    <Line
      key={p.id}
      to={to(p)}
      onClick={canEdit && !p.linkId ? () => onConnect(connectFrom(node.itemId, outlets, p.id)) : undefined}
      label={p.name}
      count={p.linkId ? (p.otherCabinetName ?? p.otherItemName) : "Free"}
      depth={node.depth + 1}
      muted={!p.linkId}
      selected={rackId !== null && p.otherCabinetId === rackId}
    />
  ));
}

interface ChainListProps {
  chain: ChainNode[] | undefined;
  locationId: number | null;
  /** The generator, UPS or floor PDU at the right. */
  itemId: number | null;
  rackId: number | null;
  overview: boolean;
  onConnect: (start: ConnectStart) => void;
}

/** Always at the left: generators, UPSs and floor PDUs with their load, and the breakers of an open floor PDU. A search also finds racks and what is in them. */
export function ChainList({ chain, locationId, itemId, rackId, overview, onConnect }: ChainListProps) {
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search.trim());
  const query = { search: q, itemClass: "", status: "", locationId, page: 1, pageSize: 50, sort: "name" };
  const found = useQuery({
    queryKey: ["items", "list", query],
    queryFn: ({ signal }) => getItems(query, signal),
    enabled: q !== "",
    placeholderData: keepPreviousData,
    meta: { silent: true },
  });
  // open down to the floor PDUs; the one shown at the right opens once
  const [opened, setOpened] = useState<Record<number, boolean>>(itemId === null ? {} : { [itemId]: true });
  const [shown, setShown] = useState(itemId);
  if (shown !== itemId) {
    setShown(itemId);
    if (itemId !== null) setOpened({ ...opened, [itemId]: true });
  }
  const isOpen = (n: ChainNode) => opened[n.itemId] ?? n.itemClass !== "floor_pdu";
  const nodes = q === "" ? visibleChain(chain ?? [], isOpen) : (chain ?? []).filter((n) => n.name.toLowerCase().includes(q.toLowerCase()));
  const items = q === "" ? [] : (found.data?.items ?? []).filter((i) => i.itemClass === "cabinet" || i.cabinetId !== null);
  const empty = nodes.length + items.length > 0 ? null : !chain || (q !== "" && found.isFetching) ? "Loading…" : q ? "Nothing found" : "No power sources";

  return (
    <Box flush className="asset-side power-side" bodyClassName="flex min-h-0 flex-1 flex-col" footer={<AssetTreeLegend />}>
      <div className="p-[10px]">
        <TextInput type="search" aria-label="Find" placeholder="Find rack or device" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <ul className="asset-tree power-all">
        <Line to="/power" icon={mdiFormatListBulleted} label="Overview" selected={overview} />
      </ul>
      <div className="min-h-0 flex-1 overflow-auto">
        {empty ? <div className="table-empty">{empty}</div> : null}
        <ul className="asset-tree" aria-label="Power chain">
          {nodes.map((n, i) => {
            const pct = n.itemClass === "generator" ? null : loadPct(n.measuredKw, n);
            const branch = q === "" && n.outlets > 0;
            return (
              <Fragment key={`${n.itemId}-${n.parentId ?? ""}-${i}`}>
                <Line
                  to={`/power?item=${n.itemId}`}
                  icon={ICONS[n.itemClass] ?? mdiPowerSocketUk}
                  label={n.name}
                  depth={q ? 0 : n.depth}
                  muted={n.status === "planned"}
                  count={pct === null ? null : `${formatNumber(pct, 0)} %`}
                  selected={n.itemId === itemId}
                  open={isOpen(n)}
                  onToggle={branch ? () => setOpened({ ...opened, [n.itemId]: !isOpen(n) }) : undefined}
                />
                {branch && n.itemClass === "floor_pdu" && isOpen(n) ? <Breakers node={n} rackId={rackId} onConnect={onConnect} /> : null}
              </Fragment>
            );
          })}
          {items.map((i) => (
            <Line
              key={`i${i.id}`}
              to={`/power?rack=${i.itemClass === "cabinet" ? i.id : i.cabinetId}`}
              icon={ICONS[i.itemClass] ?? mdiServer}
              label={i.name}
              count={i.itemClass === "cabinet" ? null : i.cabinetName}
              selected={i.id === rackId}
            />
          ))}
        </ul>
      </div>
    </Box>
  );
}
