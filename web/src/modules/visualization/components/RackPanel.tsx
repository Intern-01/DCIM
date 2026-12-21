import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";

import { errorMessage } from "@/shared/api/apiFetch";
import { formatNumber } from "@/shared/format";
import { classColor, classLabel } from "@/shared/itemClasses";
import { levelFor } from "@/shared/thresholds";
import { ButtonGroup } from "@/shared/ui/Button";
import { Led, StatusBadge } from "@/shared/ui/Status";

import { getElevation } from "../api";
import type { Elevation, ElevationItem, SceneObject } from "../api";
import type { ModeThresholds } from "../colours";

const U_PX = 9;
const RAIL = 22;
const WIDTH = 236;

function ElevationDrawing({ data, face }: { data: Elevation; face: "front" | "back" }) {
  const navigate = useNavigate();
  const height = data.totalU * U_PX;
  const shown = (i: ElevationItem) => i.face === face || i.face === "both" || i.face === null;
  return (
    <svg width={WIDTH} height={height + 2} role="group" aria-label={`${data.name} ${face} elevation`} style={{ display: "block" }}>
      <rect x={RAIL} y={1} width={WIDTH - RAIL * 2} height={height} fill="#f3f4f6" stroke="#8a939c" />
      <g stroke="#dfe3e8" shapeRendering="crispEdges">
        {Array.from({ length: data.totalU - 1 }, (_, i) => (
          <line key={i} x1={RAIL} x2={WIDTH - RAIL} y1={1 + (i + 1) * U_PX} y2={1 + (i + 1) * U_PX} />
        ))}
      </g>
      <g fontSize={8} fill="#646b72" textAnchor="end">
        {Array.from({ length: data.totalU }, (_, i) => i + 1)
          .filter((u) => u === 1 || u % 5 === 0 || u === data.totalU)
          .map((u) => (
            <text key={u} x={RAIL - 4} y={1 + height - (u - 1) * U_PX - 2}>
              {u}
            </text>
          ))}
      </g>
      {data.items
        .filter((i) => i.uPosition !== null)
        .map((i) => {
          const h = i.ruHeight * U_PX;
          const y = 1 + height - (i.uPosition! - 1) * U_PX - h;
          const facing = shown(i);
          return (
            <g key={i.id} style={{ cursor: "pointer" }} role="link" tabIndex={0} aria-label={`${i.name}, U${i.uPosition}`} onClick={() => void navigate(`/assets/${i.id}`)} onKeyDown={(e) => e.key === "Enter" && void navigate(`/assets/${i.id}`)}>
              <title>{`${i.name}  ${classLabel(i.itemClass)}  U${i.uPosition}${i.ruHeight > 1 ? `–${i.uPosition! + i.ruHeight - 1}` : ""}  ${i.modelName ?? ""}`}</title>
              <rect x={RAIL + 1} y={y + 0.5} width={WIDTH - RAIL * 2 - 2} height={h - 1} fill={classColor(i.itemClass)} fillOpacity={facing ? 1 : 0.3} stroke="rgb(0 0 0 / 0.3)" />
              <text x={WIDTH / 2} y={y + h / 2 + 3} textAnchor="middle" fontSize={8.5} fill={facing ? "#ffffff" : "#333333"} pointerEvents="none">
                {i.name}
              </text>
            </g>
          );
        })}
    </svg>
  );
}

/** Right panel for a selected rack: summary values and the front / back elevation. */
export function RackPanel({ rack, thresholds }: { rack: SceneObject; thresholds: ModeThresholds }) {
  const [face, setFace] = useState<"front" | "back">("front");
  const { data, isLoading, error } = useQuery({
    queryKey: ["elevation", rack.id],
    queryFn: ({ signal }) => getElevation(rack.id, signal),
    refetchInterval: 30_000,
    meta: { silent: true },
  });
  const s = data?.summary;
  const r = rack.rack;
  const inlet = s?.maxInletC ?? r?.maxInletTempC ?? null;
  const powerPct = r?.measuredPct ?? r?.budgetPct ?? null;

  return (
    <>
      <dl className="props">
        <dt>Status</dt>
        <dd>
          <StatusBadge status={rack.status} />
        </dd>
        <dt>Tile</dt>
        <dd>{rack.tiles ?? "—"}</dd>
        <dt>Row</dt>
        <dd>{r?.rowName ?? "—"}</dd>
        <dt>Model</dt>
        <dd>{rack.modelName ?? "—"}</dd>
        <dt>U used</dt>
        <dd>{r ? `${r.usedU} / ${r.totalU} (${Math.round(r.usedPct)} %)` : "—"}</dd>
        <dt>Power</dt>
        <dd className="flex items-center gap-2">
          {powerPct !== null ? <Led level={levelFor(powerPct, thresholds.power)} /> : null}
          {r?.measuredKw !== null && r?.measuredKw !== undefined ? `${formatNumber(r.measuredKw, 2)} kW` : `${formatNumber(r?.budgetedKw, 2)} kW budget`}
          {r?.powerLimitKw ? ` / ${formatNumber(r.powerLimitKw, 1)} kW` : ""}
        </dd>
        <dt>Inlet</dt>
        <dd className="flex items-center gap-2">
          {inlet !== null ? <Led level={levelFor(inlet, thresholds.temperature)} /> : null}
          {inlet !== null ? `${formatNumber(inlet, 1)} °C` : "—"}
        </dd>
        <dt>Items</dt>
        <dd>{s?.itemCount ?? r?.itemCount ?? "—"}</dd>
        {s?.weightKg ? (
          <>
            <dt>Weight</dt>
            <dd>
              {formatNumber(s.weightKg, 0)}
              {s.maxWeightKg ? ` / ${formatNumber(s.maxWeightKg, 0)}` : ""} kg
            </dd>
          </>
        ) : null}
      </dl>

      <div className="mt-3 flex items-center justify-between border-t border-[var(--color-line-soft)] pt-3">
        <span className="control-label">Elevation</span>
        <ButtonGroup size="sm" label="Face" value={face} onChange={setFace} options={[{ value: "front", label: "Front" }, { value: "back", label: "Back" }]} />
      </div>
      <div className="mt-2">
        {data ? <ElevationDrawing data={data} face={face} /> : <div className="text-muted py-4 text-center">{isLoading ? "Loading…" : error ? errorMessage(error) : ""}</div>}
      </div>
      {data && data.zeroU.length > 0 ? (
        <table className="table mt-2">
          <thead>
            <tr>
              <th>Zero-U</th>
              <th>Side</th>
            </tr>
          </thead>
          <tbody>
            {data.zeroU.map((i) => (
              <tr key={i.id}>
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
  );
}
