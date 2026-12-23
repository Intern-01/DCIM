import { useNavigate } from "react-router";

import { classColor, classLabel } from "@/shared/itemClasses";

import type { Elevation, ElevationItem } from "../api";

const RAIL = 22;
const WIDTH = 236;

interface ElevationDrawingProps {
  data: Elevation;
  face: "front" | "back";
  /** Height of one U in px (default 9). */
  uPx?: number;
  /** Item to outline, e.g. the one pointed at in a list beside the drawing. */
  activeId?: number | null;
  onActive?: (id: number | null) => void;
}

/** Flat elevation of a rack: one block per mounted item at its U position. Items on the other face are drawn pale. */
export function ElevationDrawing({ data, face, uPx = 9, activeId = null, onActive }: ElevationDrawingProps) {
  const navigate = useNavigate();
  const open = (id: number) => void navigate(`/assets/${id}`);
  const height = data.totalU * uPx;
  const shown = (i: ElevationItem) => i.face === face || i.face === "both" || i.face === null;
  return (
    <svg width={WIDTH} height={height + 2} role="group" aria-label={`${data.name} ${face} elevation`} style={{ display: "block" }}>
      <rect x={RAIL} y={1} width={WIDTH - RAIL * 2} height={height} fill="#f3f4f6" stroke="#8a939c" />
      <g stroke="#dfe3e8" shapeRendering="crispEdges">
        {Array.from({ length: data.totalU - 1 }, (_, i) => (
          <line key={i} x1={RAIL} x2={WIDTH - RAIL} y1={1 + (i + 1) * uPx} y2={1 + (i + 1) * uPx} />
        ))}
      </g>
      <g fontSize={8} fill="#646b72" textAnchor="end">
        {Array.from({ length: data.totalU }, (_, i) => i + 1)
          .filter((u) => u === 1 || u % 5 === 0 || u === data.totalU)
          .map((u) => (
            <text key={u} x={RAIL - 4} y={1 + height - (u - 1) * uPx - 2}>
              {u}
            </text>
          ))}
      </g>
      {data.items
        .filter((i) => i.uPosition !== null)
        .map((i) => {
          const h = i.ruHeight * uPx;
          const y = 1 + height - (i.uPosition! - 1) * uPx - h;
          const facing = shown(i);
          const active = i.id === activeId;
          return (
            <g
              key={i.id}
              style={{ cursor: "pointer" }}
              role="link"
              tabIndex={0}
              aria-label={`${i.name}, U${i.uPosition}`}
              onClick={() => open(i.id)}
              onKeyDown={(e) => e.key === "Enter" && open(i.id)}
              onMouseEnter={() => onActive?.(i.id)}
              onMouseLeave={() => onActive?.(null)}
            >
              <title>{`${i.name}  ${classLabel(i.itemClass)}  U${i.uPosition}${i.ruHeight > 1 ? `–${i.uPosition! + i.ruHeight - 1}` : ""}  ${i.modelName ?? ""}`}</title>
              <rect
                x={RAIL + 1}
                y={y + 0.5}
                width={WIDTH - RAIL * 2 - 2}
                height={h - 1}
                fill={classColor(i.itemClass)}
                fillOpacity={facing ? 1 : 0.3}
                stroke={active ? "#14191e" : "rgb(0 0 0 / 0.3)"}
                strokeWidth={active ? 2 : 1}
              />
              <text x={WIDTH / 2} y={y + h / 2 + 3} textAnchor="middle" fontSize={Math.min(8.5, h - 1)} fill={facing ? "#ffffff" : "#333333"} pointerEvents="none">
                {i.name}
              </text>
            </g>
          );
        })}
    </svg>
  );
}
