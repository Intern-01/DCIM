import { mdiArrowCollapseVertical, mdiArrowExpandVertical, mdiChevronDown, mdiChevronRight, mdiPlus, mdiRefresh } from "@mdi/js";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { Workspace } from "@/app/layout/AppLayout";
import { LocationFilter } from "@/app/layout/LocationFilter";
import { useLocationScope } from "@/app/layout/locations";
import { useSystemThresholds } from "@/modules/visualization/useSystemThresholds";
import { useCan } from "@/shared/api/session";
import { formatNumber } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { levelFor } from "@/shared/thresholds";
import { Box } from "@/shared/ui/Box";
import { Button, ToolButton } from "@/shared/ui/Button";
import { Icon } from "@/shared/ui/Icon";
import { TextInput } from "@/shared/ui/Field";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { PageHeader } from "@/shared/ui/PageHeader";
import { Led, StatusBadge } from "@/shared/ui/Status";

import { POWER_KEY, WARNING_LABEL, getTree, getWarnings, isSource } from "../api";
import type { TreeNode } from "../api";
import { LinkDialog } from "../components/LinkDialog";
import { DownstreamTables, PortsTable, TraceTable } from "../components/PowerPanels";

export interface TreeRow {
  key: string;
  node: TreeNode;
  depth: number;
  hasChildren: boolean;
  open: boolean;
  match: boolean;
}

/** Keys of the nodes open by default: generators, UPSs and floor PDUs (rack PDUs closed). */
export function defaultOpen(roots: TreeNode[]): Set<string> {
  const open = new Set<string>();
  const walk = (n: TreeNode, key: string) => {
    if (n.children.length > 0 && n.itemClass !== "rack_pdu") open.add(key);
    n.children.forEach((c) => walk(c, `${key}/${c.itemId}`));
  };
  roots.forEach((r) => walk(r, String(r.itemId)));
  return open;
}

/**
 * Visible rows of the tree. With a search text, only matches and their parents show, opened.
 * Keys are paths (a server fed A and B appears under both rack PDUs).
 */
export function treeRows(roots: TreeNode[], open: ReadonlySet<string>, search = ""): TreeRow[] {
  const q = search.trim().toLowerCase();
  const rows: TreeRow[] = [];
  const hits = (n: TreeNode): boolean => n.name.toLowerCase().includes(q) || n.children.some(hits);
  const walk = (n: TreeNode, key: string, depth: number) => {
    if (q && !hits(n)) return;
    const isOpen = q ? n.children.some(hits) : open.has(key);
    rows.push({ key, node: n, depth, hasChildren: n.children.length > 0, open: isOpen, match: q !== "" && n.name.toLowerCase().includes(q) });
    if (isOpen) n.children.forEach((c) => walk(c, `${key}/${c.itemId}`, depth + 1));
  };
  roots.forEach((r) => walk(r, String(r.itemId), 0));
  return rows;
}

function allKeys(roots: TreeNode[]): Set<string> {
  const keys = new Set<string>();
  const walk = (n: TreeNode, key: string) => {
    if (n.children.length > 0) keys.add(key);
    n.children.forEach((c) => walk(c, `${key}/${c.itemId}`));
  };
  roots.forEach((r) => walk(r, String(r.itemId)));
  return keys;
}

type PanelTab = "trace" | "feeds" | "ports";

/** Power › power chain: tree from the generators down, wiring warnings, and trace / feeds / ports of the selected item. */
export function PowerPage() {
  const canEdit = useCan("editor");
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { locationId } = useLocationScope();
  const thresholds = useSystemThresholds();
  const [openKeys, setOpenKeys] = useState<Set<string> | null>(null);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<PanelTab | null>(null);
  const [adding, setAdding] = useState(false);

  const tree = useQuery({ queryKey: [...POWER_KEY, "tree", locationId], queryFn: ({ signal }) => getTree(locationId, signal), refetchInterval: 30_000 });
  const warnings = useQuery({ queryKey: [...POWER_KEY, "warnings", locationId], queryFn: ({ signal }) => getWarnings(locationId, signal) });
  const roots = useMemo(() => tree.data?.roots ?? [], [tree.data]);
  const open = useMemo(() => openKeys ?? defaultOpen(roots), [openKeys, roots]);
  const rows = useMemo(() => treeRows(roots, open, search), [roots, open, search]);

  const selectedId = Number(params.get("item")) || null;
  const selected = useMemo(() => {
    const find = (nodes: TreeNode[]): TreeNode | null => {
      for (const n of nodes) {
        if (n.itemId === selectedId) return n;
        const c = find(n.children);
        if (c) return c;
      }
      return null;
    };
    return selectedId ? find(roots) : null;
  }, [roots, selectedId]);
  const selectedIsSource = selected ? isSource(selected.itemClass) : false;
  const panelTab: PanelTab = tab ?? (selectedIsSource ? "feeds" : "trace");

  const select = (id: number) => {
    setParams(
      (p) => {
        p.set("item", String(id));
        return p;
      },
      { replace: true },
    );
    setTab(null);
  };
  const toggle = (key: string) => {
    const next = new Set(open);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setOpenKeys(next);
  };

  const warningList = warnings.data ?? [];
  const critical = warningList.filter((w) => w.severity === "critical").length;

  return (
    <>
      <PageHeader title="Power" breadcrumb={[{ label: "Power chain" }]}>
        <LocationFilter />
      </PageHeader>
      <Workspace>
        <div className="flex items-start gap-[15px]">
          <div className="flex min-w-0 flex-1 flex-col gap-[15px]">
            <Box
              title={
                <span className="inline-flex items-center gap-2">
                  Warnings
                  {warningList.length > 0 ? <StatusBadge level={critical > 0 ? "crit" : "warn"}>{warningList.length}</StatusBadge> : null}
                </span>
              }
              flush
            >
              <table className="table table-hover">
                <thead>
                  <tr>
                    <th>Severity</th>
                    <th>Problem</th>
                    <th>Item</th>
                    <th>Class</th>
                    <th>Location</th>
                    <th>Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {warningList.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="table-empty">
                        {warnings.isPending ? "Loading…" : "No warnings"}
                      </td>
                    </tr>
                  ) : null}
                  {warningList.map((w) => (
                    <tr key={`${w.kind}-${w.itemId}`} className={w.itemId === selectedId ? "selected" : undefined}>
                      <td>
                        <StatusBadge level={w.severity === "critical" ? "crit" : "warn"}>{w.severity === "critical" ? "Critical" : "Warning"}</StatusBadge>
                      </td>
                      <td>{WARNING_LABEL[w.kind]}</td>
                      <td>
                        <Link className="link" to={`/assets/${w.itemId}`}>
                          {w.itemName}
                        </Link>
                      </td>
                      <td>{classLabel(w.itemClass)}</td>
                      <td>{w.locationPath.split(" › ").at(-1)}</td>
                      <td>{w.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Box>

            <Box
              primary
              flush
              title="Power chain"
              tools={
                <div className="flex items-center gap-1">
                  <TextInput aria-label="Find in tree" placeholder="Find" className="!w-[180px]" value={search} onChange={(e) => setSearch(e.target.value)} />
                  <ToolButton icon={mdiArrowExpandVertical} label="Expand all" onClick={() => setOpenKeys(allKeys(roots))} />
                  <ToolButton icon={mdiArrowCollapseVertical} label="Collapse all" onClick={() => setOpenKeys(new Set())} />
                  <ToolButton icon={mdiRefresh} label="Refresh" onClick={() => void tree.refetch()} />
                  {canEdit ? (
                    <Button size="sm" variant="primary" icon={mdiPlus} onClick={() => setAdding(true)}>
                      Link
                    </Button>
                  ) : null}
                </div>
              }
            >
              <table className="table table-hover tree-table" aria-label="Power chain">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Class</th>
                    <th>Feed</th>
                    <th>Outlet → inlet</th>
                    <th className="num">Loads</th>
                    <th className="num">Budget</th>
                    <th className="num">Capacity</th>
                    <th className="num">Budget %</th>
                    <th className="num">Measured</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="table-empty">
                        {tree.isPending ? "Loading…" : search ? "No match" : "No power sources"}
                      </td>
                    </tr>
                  ) : null}
                  {rows.map((r) => {
                    const n = r.node;
                    const source = isSource(n.itemClass);
                    const pct = n.budgetW !== null && n.capacityKw ? n.budgetW / 10 / n.capacityKw : null;
                    return (
                      <tr
                        key={r.key}
                        className={clsx(n.itemId === selectedId && "selected", n.status === "planned" && "text-muted")}
                        onClick={() => select(n.itemId)}
                      >
                        <td>
                          <div className="flex items-center" style={{ paddingLeft: r.depth * 18 }}>
                            {r.hasChildren && !search ? (
                              <button
                                type="button"
                                className="tree-toggle"
                                aria-label={r.open ? `Collapse ${n.name}` : `Expand ${n.name}`}
                                aria-expanded={r.open}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggle(r.key);
                                }}
                              >
                                <Icon path={r.open ? mdiChevronDown : mdiChevronRight} size={16} />
                              </button>
                            ) : (
                              <span className="tree-toggle" />
                            )}
                            <button
                              type="button"
                              className={clsx("link text-left", source && "font-semibold", r.match && "bg-[#fff3c4]")}
                              onClick={(e) => {
                                e.stopPropagation();
                                select(n.itemId);
                              }}
                            >
                              {n.name}
                            </button>
                          </div>
                        </td>
                        <td>{classLabel(n.itemClass)}</td>
                        <td>{n.feed ?? "—"}</td>
                        <td className="text-muted">{n.sourcePortName || n.loadPortName ? `${n.sourcePortName ?? "—"} → ${n.loadPortName ?? "—"}` : "—"}</td>
                        <td className="num">{source ? n.loads : ""}</td>
                        <td className="num">{n.budgetW !== null ? `${formatNumber(n.budgetW / 1000, 2)} kW` : "—"}</td>
                        <td className="num">{n.capacityKw !== null ? `${formatNumber(n.capacityKw, 1)} kW` : source ? "—" : ""}</td>
                        <td className="num">
                          {pct !== null ? (
                            <span className="inline-flex items-center gap-[6px]">
                              <Led level={levelFor(pct, thresholds.power)} />
                              {`${formatNumber(pct, 0)} %`}
                            </span>
                          ) : source ? (
                            "—"
                          ) : (
                            ""
                          )}
                        </td>
                        <td className="num">{n.measuredKw !== null ? `${formatNumber(n.measuredKw, 2)} kW` : source ? "—" : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Box>
          </div>

          <div className="w-[440px] flex-none">
            {selected ? (
              <Box
                primary
                flush
                title={
                  <span className="inline-flex items-center gap-2">
                    <Link className="link" to={`/assets/${selected.itemId}`}>
                      {selected.name}
                    </Link>
                    <span className="text-muted text-[15px] font-normal">{classLabel(selected.itemClass)}</span>
                  </span>
                }
              >
                <div className="nav-tabs" role="tablist" aria-label="Selected item">
                  {(
                    [
                      { key: "trace", label: "Trace" },
                      ...(selectedIsSource ? [{ key: "feeds", label: "Feeds" }] : []),
                      { key: "ports", label: "Ports" },
                    ] as Array<{ key: PanelTab; label: string }>
                  ).map((t) => (
                    <button key={t.key} type="button" role="tab" aria-selected={panelTab === t.key} className={panelTab === t.key ? "active" : undefined} onClick={() => setTab(t.key)}>
                      {t.label}
                    </button>
                  ))}
                </div>
                <div role="tabpanel">
                  {panelTab === "trace" ? <TraceTable itemId={selected.itemId} /> : null}
                  {panelTab === "feeds" && selectedIsSource ? (
                    <DownstreamTables itemId={selected.itemId} onRoom={(room) => void navigate(`/visualization?room=${room}&feeds=${selected.itemId}`)} />
                  ) : null}
                  {panelTab === "ports" ? <PortsTable itemId={selected.itemId} itemName={selected.name} canFeed={selectedIsSource} /> : null}
                </div>
              </Box>
            ) : (
              <Box title="Chain">
                <InfoTable head={false}>
                  <InfoRow label="Sources">{tree.data ? roots.length : "—"}</InfoRow>
                  <InfoRow label="Links">{tree.data?.links ?? "—"}</InfoRow>
                  <InfoRow label="Loads">{tree.data ? roots.reduce((s, r) => s + r.loads, 0) : "—"}</InfoRow>
                  <InfoRow label="Warnings">{warnings.data ? warningList.length : "—"}</InfoRow>
                </InfoTable>
              </Box>
            )}
          </div>
        </div>
      </Workspace>
      {adding ? <LinkDialog locationId={locationId} onClose={() => setAdding(false)} /> : null}
    </>
  );
}
