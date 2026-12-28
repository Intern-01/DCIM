import { mdiFormatListBulleted } from "@mdi/js";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { useDeferredValue, useMemo, useState } from "react";
import { Link } from "react-router";

import { useLocationTree } from "@/app/layout/locations";
import { placedItems } from "@/modules/assets/api";
import { assetTree } from "@/modules/assets/assetTree";
import type { AssetNode } from "@/modules/assets/assetTree";
import { AssetTree, AssetTreeLegend } from "@/modules/assets/components/AssetTree";
import { useTreeFolds } from "@/modules/assets/useTreeFolds";
import { errorMessage } from "@/shared/api/apiFetch";
import { Box } from "@/shared/ui/Box";
import { TextInput } from "@/shared/ui/Field";
import { Icon } from "@/shared/ui/Icon";
import { Led } from "@/shared/ui/Status";

import type { DeviceRow } from "../api";
import { levelsOf, matches } from "../deviceState";

const STATE_NAMES: Record<string, string> = { ok: "Online", warn: "Reading failed", crit: "Offline", off: "Not read" };
const pathOf = (node: AssetNode) => (node.kind === "rack" ? `/monitoring?rack=${node.cabinetId}` : `/monitoring?item=${node.item!.id}`);

/** Always at the left: the tree of the Assets page with only what is monitored, and a light on every rack and device. */
export function DeviceTree({ devices, error, itemId, rackId }: { devices: DeviceRow[] | undefined; error: unknown; itemId: number | null; rackId: number | null }) {
  const [search, setSearch] = useState("");
  const q = useDeferredValue(search.trim());
  const locations = useLocationTree();
  const placed = useQuery(placedItems());

  const { tree, count } = useMemo(() => {
    const items = placed.data?.items ?? [];
    const byId = new Map(items.map((i) => [i.id, i]));
    const shown = new Set<number>();
    for (const d of devices ?? []) {
      const item = byId.get(d.itemId);
      if (!item || (q !== "" && !matches(d, item.cabinetName, q))) continue;
      shown.add(item.id);
      if (item.cabinetId !== null) shown.add(item.cabinetId);
    }
    return { tree: assetTree(items.filter((i) => shown.has(i.id)), locations.data ?? [], true), count: shown.size };
  }, [placed.data, devices, locations.data, q]);
  const levels = useMemo(() => levelsOf(tree, devices ?? []), [tree, devices]);

  const ready = Boolean(placed.data && locations.data && devices);
  const isRack = itemId !== null && placed.data?.items.find((i) => i.id === itemId)?.itemClass === "cabinet";
  const selectedKey = rackId !== null ? `rack-${rackId}` : itemId === null ? null : isRack ? `rack-${itemId}` : `item-${itemId}`;
  const { lines, toggle } = useTreeFolds({ tree, found: q, count, selectedKey, ready });

  const light = (node: AssetNode) => {
    const level = levels.get(node.key);
    // a location or a row only speaks up when something in it is wrong
    if (!level || ((node.kind === "location" || node.kind === "group") && level !== "crit" && level !== "warn")) return null;
    return <Led level={level} label={STATE_NAMES[level]} />;
  };
  const problem = error ?? placed.error ?? locations.error;
  const empty = !ready ? (problem ? errorMessage(problem) : "Loading…") : lines.length > 0 ? null : q ? "Nothing found" : "No devices";
  const total = placed.data?.total ?? 0;
  const first = placed.data?.items.length ?? 0;
  const overview = itemId === null && rackId === null;

  return (
    <Box
      flush
      className="asset-side power-side"
      bodyClassName="flex min-h-0 flex-1 flex-col"
      footer={
        <>
          {first < total ? <div className="mb-[6px] text-muted">{`First ${first.toLocaleString("en-GB")} of ${total.toLocaleString("en-GB")} assets`}</div> : null}
          <AssetTreeLegend />
        </>
      }
    >
      <div className="p-[10px]">
        <TextInput type="search" aria-label="Find device" placeholder="Find device" title="Name, rack, class or IP address" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <ul className="asset-tree power-all">
        <li className={clsx("loc-line loc-asset", overview && "selected")} style={{ paddingLeft: 6 }}>
          <span className="tree-toggle" />
          <Link className="loc-name" to="/monitoring" aria-current={overview ? "true" : undefined}>
            <Icon path={mdiFormatListBulleted} size={16} className="tree-icon" />
            <span className="truncate">Overview</span>
          </Link>
        </li>
      </ul>
      <div className="asset-tree-scroll min-h-0 flex-1 overflow-auto">
        {empty ? <div className="table-empty">{empty}</div> : <AssetTree lines={lines} selectedKey={selectedKey} onToggle={toggle} pathOf={pathOf} tail={light} />}
      </div>
    </Box>
  );
}
