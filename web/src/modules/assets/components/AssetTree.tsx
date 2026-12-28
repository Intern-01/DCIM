import {
  mdiBatteryChargingHigh, mdiChevronDown, mdiChevronRight, mdiChevronUp, mdiDatabaseOutline, mdiEngineOutline, mdiFileCabinet, mdiMapMarkerMultipleOutline, mdiPowerSocketUk, mdiServer,
  mdiSnowflake, mdiSwitch, mdiThermometer, mdiViewStreamOutline,
} from "@mdi/js";
import clsx from "clsx";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { LEVEL_NAMES, levelIcon } from "@/shared/locationLevels";
import { Icon } from "@/shared/ui/Icon";
import { useStoredState } from "@/shared/useStoredState";

import type { AssetNode, VisibleNode } from "../assetTree";
import { useAssetPath } from "../useAssetPath";
import { uRange } from "./AssetTable";

const CLASS_ICONS: Record<string, string> = {
  cabinet: mdiFileCabinet, server: mdiServer, network: mdiSwitch, storage: mdiDatabaseOutline, passive: mdiViewStreamOutline, rack_pdu: mdiPowerSocketUk,
  floor_pdu: mdiPowerSocketUk, ups: mdiBatteryChargingHigh, crac: mdiSnowflake, generator: mdiEngineOutline, sensor: mdiThermometer,
};

const iconOf = (node: AssetNode) =>
  node.kind === "location" ? levelIcon(node.level ?? "") : node.kind === "group" ? null : (CLASS_ICONS[node.item?.itemClass ?? "cabinet"] ?? mdiServer);

const LEGEND: ReadonlyArray<readonly [label: string, icon: string]> = [
  ...Object.entries(LEVEL_NAMES).map(([level, name]) => [name, levelIcon(level)] as const),
  ["Rack", CLASS_ICONS.cabinet!],
  ["Server", CLASS_ICONS.server!],
  ["Network", CLASS_ICONS.network!],
  ["Storage", CLASS_ICONS.storage!],
  ["Passive", CLASS_ICONS.passive!],
  ["PDU", CLASS_ICONS.rack_pdu!],
  ["UPS", CLASS_ICONS.ups!],
  ["CRAC", CLASS_ICONS.crac!],
  ["Generator", CLASS_ICONS.generator!],
  ["Sensor", CLASS_ICONS.sensor!],
];

/** What the icons in the tree stand for: the same under the trees of Assets, Power and Monitoring. Hidden on one, it stays hidden on all, also after a refresh. */
export function AssetTreeLegend() {
  const [open, setOpen] = useStoredState("tree-legend", true);
  return (
    <>
      <button type="button" className="legend-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Hide legend" : "Show legend"}
        <Icon path={open ? mdiChevronDown : mdiChevronUp} size={16} />
      </button>
      {open ? (
        <ul className="tree-legend asset-legend" aria-label="Legend">
          {LEGEND.map(([label, icon]) => (
            <li key={label}>
              <Icon path={icon} size={16} className="tree-icon" />
              {label}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** The line above the tree that brings the table of all assets back. It stays in sight when the tree is scrolled. */
export function AllLocations({ to, count, selected, onOpen }: { to: string; count: number | null; selected: boolean; onOpen: () => void }) {
  return (
    <div className={clsx("loc-line loc-asset loc-all", selected && "selected")}>
      <Link
        className="loc-name"
        to={to}
        aria-current={selected ? "true" : undefined}
        onClick={(e) => {
          if (!e.ctrlKey && !e.metaKey && !e.shiftKey) onOpen();
        }}
      >
        <Icon path={mdiMapMarkerMultipleOutline} size={16} className="tree-icon" />
        <span className="truncate">All locations</span>
        <span className="loc-count">{count === null ? "" : count.toLocaleString("en-GB")}</span>
      </Link>
    </div>
  );
}

interface AssetTreeProps {
  lines: ReadonlyArray<VisibleNode>;
  selectedKey: string | null;
  onToggle: (node: AssetNode, open: boolean) => void;
  /** Where a rack or a device leads; its asset page without it. */
  pathOf?: (node: AssetNode) => string;
  /** What stands at the end of a line; the count or the U without it. */
  tail?: (node: AssetNode) => ReactNode;
}

/** Locations, rows, racks and devices in one tree. Locations and rows only open and close; a rack or a device is shown at the right. */
export function AssetTree({ lines, selectedKey, onToggle, pathOf, tail }: AssetTreeProps) {
  const assetPath = useAssetPath();
  // a device chosen in the rack's picture may be out of sight in the tree
  const selectedLine = useRef<HTMLLIElement>(null);
  const selectedShown = lines.some((l) => l.node.key === selectedKey);
  useEffect(() => {
    selectedLine.current?.scrollIntoView?.({ block: "nearest" });
  }, [selectedKey, selectedShown]);

  return (
    <ul className="asset-tree" aria-label="Assets by location">
      {lines.map(({ node, depth, open }) => {
        const selected = node.key === selectedKey;
        const icon = iconOf(node);
        const branch = node.children.length > 0;
        const text = (
          <>
            {icon ? <Icon path={icon} size={16} className="tree-icon" /> : null}
            <span className="truncate">{node.label}</span>
            <span className="loc-count">{tail ? tail(node) : node.kind === "item" ? uRange(node.item!) : node.count > 0 ? node.count.toLocaleString("en-GB") : ""}</span>
          </>
        );
        const arrow = branch ? <Icon path={open ? mdiChevronDown : mdiChevronRight} size={16} /> : null;
        const style = { paddingLeft: 6 + depth * 13 };
        if (node.kind === "location" || node.kind === "group") {
          return (
            <li key={node.key} className="loc-line">
              <button type="button" className="loc-name" style={style} aria-expanded={branch ? open : undefined} disabled={!branch} title={node.label} onClick={() => onToggle(node, !open)}>
                <span className="tree-toggle">{arrow}</span>
                {text}
              </button>
            </li>
          );
        }
        return (
          <li key={node.key} ref={selected ? selectedLine : undefined} className={clsx("loc-line loc-asset", selected && "selected")} style={style}>
            {branch ? (
              <button type="button" className="tree-toggle" aria-label={`${open ? "Collapse" : "Expand"} ${node.label}`} aria-expanded={open} onClick={() => onToggle(node, !open)}>
                {arrow}
              </button>
            ) : (
              <span className="tree-toggle" />
            )}
            <Link
              className="loc-name"
              to={pathOf ? pathOf(node) : assetPath(node.item?.id ?? node.cabinetId!)}
              aria-current={selected ? "true" : undefined}
              title={node.label}
              onClick={(e) => {
                // Ctrl, Shift or Cmd: the browser opens it in a tab
                if (!selected || e.ctrlKey || e.metaKey || e.shiftKey) return;
                e.preventDefault();
                if (branch) onToggle(node, !open);
              }}
            >
              {text}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
