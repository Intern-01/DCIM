import { Link, useNavigate } from "react-router";

import { useSystemThresholds } from "@/modules/visualization/useSystemThresholds";
import { useCan } from "@/shared/api/session";
import { formatNumber } from "@/shared/format";
import { useTicks } from "@/shared/table/useTicks";
import { levelFor } from "@/shared/thresholds";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { StatusBadge } from "@/shared/ui/Status";
import { UsageBar } from "@/shared/ui/UsageBar";

import type { ChainNode, PowerWarning } from "../api";
import { loadPct } from "../chain";

function Load({ kw, node }: { kw: number | null; node: ChainNode }) {
  const thresholds = useSystemThresholds();
  if (kw === null) return <>—</>;
  const pct = loadPct(kw, node);
  if (pct === null) return <>{`${formatNumber(kw, 0)} kW`}</>;
  return <UsageBar text={`${formatNumber(kw, 0)} / ${formatNumber(node.limit, 0)} ${node.limitUnit}`} pct={pct} level={levelFor(pct, thresholds.power)} />;
}

/** The rack where a problem is seen and solved; what stands in no rack has only its asset page. */
const rackOf = (w: PowerWarning) => (w.itemClass === "cabinet" ? w.itemId : w.cabinetId);
const placeOf = (w: PowerWarning) => (rackOf(w) === null ? `/assets/${w.itemId}` : `/power?rack=${rackOf(w)}`);
const KINDS: PowerWarning["kind"][] = ["same_ups", "single_feed", "no_feed", "no_upstream", "not_connected"];
const NONE: Array<PowerWarning & { id: number }> = [];

/** What is wrong, and what every UPS and floor PDU carries now and when the other one of its pair is off. */
export function PowerOverview({ chain, warnings, onEdit }: { chain: ChainNode[] | undefined; warnings: PowerWarning[] | undefined; onEdit: (rackId: number) => void }) {
  const canEdit = useCan("editor");
  const navigate = useNavigate();
  // one item can have a warning of each kind
  const rows = warnings?.map((w) => ({ ...w, id: w.itemId * 10 + KINDS.indexOf(w.kind) })) ?? NONE;
  const ticks = useTicks(rows, (w) => w.itemName);
  const [first] = ticks.picked;
  const connect = (w: PowerWarning) => {
    const rack = rackOf(w);
    if (rack === null) void navigate(placeOf(w));
    else onEdit(rack);
  };
  const cols = canEdit ? 3 : 2;
  // a unit fed from two sides is in the chain twice
  const loads = [...new Map((chain ?? []).filter((n) => n.itemClass !== "generator").map((n) => [n.itemId, n])).values()];
  const critical = warnings?.some((w) => w.severity === "critical");
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-[15px]">
      <Box
        flush
        className="power-warnings"
        bodyClassName="min-h-0 overflow-auto"
        title={
          <span className="inline-flex items-center gap-2">
            Warnings
            {warnings?.length ? <StatusBadge level={critical ? "crit" : "warn"}>{warnings.length}</StatusBadge> : null}
          </span>
        }
        tools={
          canEdit ? (
            <span className="flex items-center gap-2">
              <span className="whitespace-nowrap">{ticks.picked.length} ticked</span>
              <Button disabled={ticks.picked.length !== 1} onClick={() => first && connect(first)}>
                Connect
              </Button>
              <Button disabled={ticks.picked.length === 0} onClick={ticks.clear}>
                Clear
              </Button>
            </span>
          ) : null
        }
      >
        <table className="table table-hover table-sticky power-table" aria-label="Warnings">
          <thead>
            <tr>
              {canEdit ? <th style={{ width: 40 }}>{ticks.head}</th> : null}
              <th className="w-[200px]">Item</th>
              <th>Problem</th>
            </tr>
          </thead>
          <tbody>
            {!warnings?.length ? (
              <tr>
                <td colSpan={cols} className="table-empty">
                  {warnings ? "No warnings" : "Loading…"}
                </td>
              </tr>
            ) : null}
            {rows.map((w) => (
              <tr key={w.id} className={canEdit ? (ticks.picked.includes(w) ? "selected cursor-pointer" : "cursor-pointer") : undefined} onClick={canEdit ? () => ticks.toggle(w) : undefined}>
                {canEdit ? <td>{ticks.box(w)}</td> : null}
                <td>
                  <Link className="link" to={placeOf(w)} onClick={(e) => e.stopPropagation()}>
                    {w.itemName}
                  </Link>
                </td>
                <td className={w.severity === "critical" ? "text-crit" : undefined}>{w.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Box>
      <Box flush title="Load" className="power-fill" bodyClassName="min-h-0 flex-1 overflow-auto">
        <table className="table table-hover asset-table power-table power-load" aria-label="Load">
          <thead>
            <tr>
              <th className="w-[200px]">Name</th>
              <th>Load now</th>
              <th>If the other fails</th>
            </tr>
          </thead>
          <tbody>
            {loads.length === 0 ? (
              <tr>
                <td colSpan={3} className="table-empty">
                  {chain ? "No UPS or floor PDU" : "Loading…"}
                </td>
              </tr>
            ) : null}
            {loads.map((n) => (
              <tr key={n.itemId}>
                <td>
                  <Link className="link" to={`/power?item=${n.itemId}`}>
                    {n.name}
                  </Link>
                </td>
                <td>
                  <Load kw={n.measuredKw} node={n} />
                </td>
                <td>
                  <Load kw={n.otherFailsKw} node={n} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Box>
    </div>
  );
}
