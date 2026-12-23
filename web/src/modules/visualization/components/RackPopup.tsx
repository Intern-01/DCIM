import { useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router";

import { errorMessage } from "@/shared/api/apiFetch";
import { formatNumber } from "@/shared/format";
import { classColor, classLabel } from "@/shared/itemClasses";
import { levelFor } from "@/shared/thresholds";
import { ButtonGroup } from "@/shared/ui/Button";
import { Modal } from "@/shared/ui/Modal";

import { getElevation } from "../api";
import type { ElevationItem, SceneObject } from "../api";
import type { ModeThresholds } from "../colours";
import type { RigApi } from "../three/OrbitRig";

import { ElevationDrawing } from "./ElevationDrawing";
import { Kpi } from "./Kpi";
import { Rack3D } from "./Rack3D";

function uText(i: ElevationItem): string {
  if (i.uPosition === null) return i.zeroUSide ? `0U ${i.zeroUSide}` : "—";
  return i.ruHeight > 1 ? `${i.uPosition}–${i.uPosition + i.ruHeight - 1}` : String(i.uPosition);
}

interface RackPopupProps {
  rack: SceneObject;
  thresholds: ModeThresholds;
  onClose: () => void;
}

/** Rack pop-up: the rack's values and item list on the left, the rack in 3D in the middle, its flat elevation at the side. */
export default function RackPopup({ rack, thresholds, onClose }: RackPopupProps) {
  const rig = useRef<RigApi>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [face, setFace] = useState<"front" | "back">("front");
  const { data, isLoading, error } = useQuery({
    queryKey: ["elevation", rack.id],
    queryFn: ({ signal }) => getElevation(rack.id, signal),
    refetchInterval: 30_000,
    meta: { silent: true },
  });

  const items = useMemo(() => {
    if (!data) return [];
    const mounted = [...data.items].sort((a, b) => (b.uPosition ?? 0) - (a.uPosition ?? 0));
    return [...mounted, ...data.zeroU, ...data.unpositioned];
  }, [data]);

  const s = data?.summary;
  const r = rack.rack;
  const inlet = s?.maxInletC ?? r?.maxInletTempC ?? null;
  const kw = s?.measuredKw ?? r?.measuredKw ?? null;
  const limit = s?.powerLimitKw ?? r?.powerLimitKw ?? null;
  const powerPct = r?.measuredPct ?? s?.budgetPct ?? r?.budgetPct ?? null;
  const usedPct = s?.usedPct ?? r?.usedPct ?? null;
  const usedU = s?.usedU ?? r?.usedU ?? null;
  const totalU = s?.totalU ?? r?.totalU ?? null;

  // The elevation and the 3D rack show the same face.
  const turnTo = (to: "front" | "back") => {
    setFace(to);
    rig.current?.goTo(to === "front" ? 0 : 180, 84);
  };
  const uPx = data ? Math.max(7, Math.min(12, Math.floor(500 / data.totalU))) : 9;
  const place = [r?.rowName ? `Row ${r.rowName}` : null, rack.tiles].filter(Boolean).join(" · ");

  return (
    <Modal
      open
      onClose={onClose}
      title={`${classLabel(rack.itemClass)} ${rack.name}`}
      subtitle={place || undefined}
      width={1340}
      side={
        <>
          <div className="flex items-center justify-between">
            <h3 className="section-title">Elevation</h3>
            <ButtonGroup
              size="sm"
              label="Face"
              value={face}
              onChange={turnTo}
              options={[
                { value: "front", label: "Front" },
                { value: "back", label: "Back" },
              ]}
            />
          </div>
          <div className="mt-3">
            {data ? (
              <ElevationDrawing data={data} face={face} uPx={uPx} activeId={activeId} onActive={setActiveId} />
            ) : (
              <div className="text-muted py-4 text-center">{isLoading ? "Loading…" : error ? errorMessage(error) : ""}</div>
            )}
          </div>
          {data && data.zeroU.length > 0 ? (
            <table className="table mt-3">
              <thead>
                <tr>
                  <th>Zero-U</th>
                  <th>Side</th>
                </tr>
              </thead>
              <tbody>
                {data.zeroU.map((i) => (
                  <tr key={i.id} className={i.id === activeId ? "selected" : undefined} onMouseEnter={() => setActiveId(i.id)} onMouseLeave={() => setActiveId(null)}>
                    <td>
                      <Link to={`/assets/${i.id}`}>{i.name}</Link>
                    </td>
                    <td>{i.zeroUSide ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </>
      }
    >
      <div className="grid h-[610px] grid-cols-[400px_minmax(0,1fr)] gap-[15px]">
        <div className="flex min-h-0 flex-col">
          <div className="kpi-grid">
            <Kpi
              label="U used"
              value={usedU !== null && totalU !== null ? `${usedU} / ${totalU} U${usedPct !== null ? ` (${Math.round(usedPct)}%)` : ""}` : "—"}
              note={s ? `Free: ${s.freeU} U` : undefined}
              pct={usedPct}
              level={usedPct !== null ? levelFor(usedPct, thresholds.space) : undefined}
            />
            <Kpi label="Current" value={s?.measuredAmps != null ? `${formatNumber(s.measuredAmps, 1)} A` : "—"} />
            <Kpi
              label="Power"
              value={kw !== null ? `${formatNumber(kw, 2)}${limit ? ` / ${formatNumber(limit, 1)}` : ""} kW` : s ? `${formatNumber(s.budgetedW / 1000, 2)}${limit ? ` / ${formatNumber(limit, 1)}` : ""} kW` : "—"}
              note={kw === null && s ? "Budget" : undefined}
              pct={powerPct}
              level={powerPct !== null ? levelFor(powerPct, thresholds.power) : undefined}
            />
            <Kpi label="Heat" value={s?.measuredBtu != null ? `${formatNumber(s.measuredBtu, 0)} BTU/h` : "—"} />
            <Kpi label="Inlet temperature" value={inlet !== null ? `${formatNumber(inlet, 1)} °C` : "—"} led={inlet !== null ? levelFor(inlet, thresholds.temperature) : undefined} />
            <Kpi label="Largest gap" value={s ? `${s.largestFreeBlockU} U` : "—"} />
            <Kpi label="Weight" wide value={s?.weightKg != null ? `${formatNumber(s.weightKg, 0)}${s.maxWeightKg ? ` / ${formatNumber(s.maxWeightKg, 0)}` : ""} kg` : "—"} />
          </div>

          <div className="section-head">
            <h3 className="section-title">Installed equipment</h3>
            {data ? <span className="section-count">{`${items.length} item${items.length === 1 ? "" : "s"}`}</span> : null}
          </div>
          <div className="min-h-0 flex-1 overflow-auto border border-[var(--color-line-soft)]">
            <table className="table table-hover">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Type</th>
                  <th className="num">U</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="table-empty">
                      {isLoading ? "Loading…" : error ? errorMessage(error) : "Empty"}
                    </td>
                  </tr>
                ) : (
                  items.map((i) => (
                    <tr key={i.id} className={i.id === activeId ? "selected" : undefined} onMouseEnter={() => setActiveId(i.id)} onMouseLeave={() => setActiveId(null)}>
                      <td>
                        <i className="mr-2 inline-block h-[9px] w-[9px] align-baseline" style={{ background: classColor(i.itemClass) }} />
                        <Link to={`/assets/${i.id}`}>{i.name}</Link>
                      </td>
                      <td>{classLabel(i.itemClass)}</td>
                      <td className="num">{uText(i)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {data ? (
          <Rack3D
            ref={rig}
            data={data}
            widthMm={rack.widthMm}
            depthMm={rack.depthMm}
            activeId={activeId}
            onActive={setActiveId}
            onTurn={turnTo}
          />
        ) : (
          <div className="view3d view3d-slate" />
        )}
      </div>
    </Modal>
  );
}
