import { useMemo } from "react";
import type { MouseEvent } from "react";

import { classColor } from "@/shared/itemClasses";
import { LEVEL_COLOR, LEVEL_TEXT, levelFor } from "@/shared/thresholds";
import { useElementSize } from "@/shared/useElementSize";

import type { Scene, SceneObject } from "../api";
import { backgroundSizeM, useImageSize } from "../background";
import { liveLines } from "../scene3d";
import { alarmLevel, objectLevel, rackValueText } from "../colours";
import type { ColourMode, ModeThresholds } from "../colours";
import { frontEdge, rectOf } from "../geometry";
import type { PlacementCheck, TileRect } from "../geometry";
import { heatmapCanvas } from "../heatmap";
import type { HeatPoint, HeatmapKind } from "../heatmap";

export interface Tile {
  col: number;
  row: number;
}

export interface Ghost {
  rect: TileRect;
  rotationDeg: number;
  label: string;
  check: PlacementCheck;
}

interface FloorMap2DProps {
  scene: Scene;
  mode: ColourMode;
  thresholds: ModeThresholds;
  heatmap: HeatmapKind;
  showSensors: boolean;
  /** URL of the room drawing, or null to hide it. */
  backgroundUrl: string | null;
  zoom: number;
  selectedId: number | null;
  onSelect: (object: SceneObject | null) => void;
  /** Edit mode: outline of the object being placed or moved. */
  ghost?: Ghost | null;
  /** Object drawn faint while it is being moved. */
  movingId?: number | null;
  /** Set while a tool is active: tiles react instead of objects. */
  onTileHover?: (tile: Tile | null) => void;
  onTileClick?: (tile: Tile) => void;
  /** Calibration: clicks report a point in metres from the room's top-left corner. */
  onPointClick?: (xM: number, yM: number) => void;
  /** Calibration points (metres), drawn as markers joined by a line. */
  marks?: ReadonlyArray<{ xM: number; yM: number }>;
  /** Racks fed by the selected power source: outlined; other racks faint. */
  fed?: ReadonlySet<number> | null;
}

const LABEL_MARGIN = 24;
const GRID_LINE = "#dfe3e8";
const INK = "#1d2327";
const FED = "#2b78b0";

/** 2D floor map: tile grid with column letters and row numbers, room drawing, heatmap, objects, sensor pins and the edit ghost. */
export function FloorMap2D({
  scene, mode, thresholds, heatmap, showSensors, backgroundUrl, zoom, selectedId, onSelect, ghost, movingId, onTileHover, onTileClick, onPointClick, marks, fed,
}: FloorMap2DProps) {
  const [boxRef, box] = useElementSize<HTMLDivElement>();
  const { grid } = scene;
  const fit = Math.min((box.width - LABEL_MARGIN - 12) / grid.cols, (box.height - LABEL_MARGIN - 12) / grid.rows);
  const tile = Math.max(14, Math.floor((Number.isFinite(fit) && fit > 0 ? fit : 36) * zoom));
  const width = grid.cols * tile;
  const height = grid.rows * tile;
  const toolActive = Boolean(onTileClick || onPointClick);

  const placed = useMemo(() => scene.objects.filter((o) => o.itemClass !== "sensor" && rectOf(o)), [scene.objects]);
  const sensors = useMemo(() => scene.objects.filter((o) => o.sensor), [scene.objects]);

  const heatUrl = useMemo(() => {
    if (heatmap === "off") return null;
    const points: HeatPoint[] = [];
    for (const o of sensors) {
      const value = heatmap === "temperature" ? o.sensor!.temperatureC : o.sensor!.humidityPct;
      if (value !== null && value !== undefined) points.push({ x: o.sensor!.x, y: o.sensor!.y, value });
    }
    return heatmapCanvas(points, grid.cols, grid.rows, heatmap)?.toDataURL() ?? null;
  }, [heatmap, sensors, grid.cols, grid.rows]);

  const bgSize = useImageSize(backgroundUrl);
  const pxPerM = tile / grid.tileSizeM;
  const bgBox = useMemo(() => {
    const size = backgroundSizeM(grid, scene.background, bgSize);
    return { width: size.widthM * pxPerM, height: size.heightM * pxPerM };
  }, [pxPerM, grid, scene.background, bgSize]);

  const tileAt = (e: MouseEvent<SVGSVGElement>): Tile | null => {
    const bounds = e.currentTarget.getBoundingClientRect();
    const col = Math.floor((e.clientX - bounds.left - LABEL_MARGIN) / tile);
    const row = Math.floor((e.clientY - bounds.top - LABEL_MARGIN) / tile);
    return col >= 0 && row >= 0 && col < grid.cols && row < grid.rows ? { col, row } : null;
  };

  return (
    <div ref={boxRef} className="h-full w-full overflow-auto bg-[#f7f8fa]">
      <svg
        width={width + LABEL_MARGIN + 12}
        height={height + LABEL_MARGIN + 12}
        role="group"
        aria-label={`${scene.roomName} floor map`}
        style={{ display: "block", margin: "0 auto", cursor: toolActive ? "crosshair" : "default", userSelect: "none" }}
        onMouseMove={onTileHover ? (e) => onTileHover(tileAt(e)) : undefined}
        onMouseLeave={onTileHover ? () => onTileHover(null) : undefined}
        onClick={(e) => {
          const t = tileAt(e);
          if (onPointClick) {
            const bounds = e.currentTarget.getBoundingClientRect();
            onPointClick((e.clientX - bounds.left - LABEL_MARGIN) / pxPerM, (e.clientY - bounds.top - LABEL_MARGIN) / pxPerM);
          } else if (toolActive) {
            if (t) onTileClick?.(t);
          } else if (e.target === e.currentTarget || (e.target as Element).getAttribute("data-floor") === "1") onSelect(null);
        }}
      >
        <g fontSize={10.5} fill="#646b72" textAnchor="middle">
          {grid.columnLabels.map((label, c) => (
            <text key={`c${c}`} x={LABEL_MARGIN + (c + 0.5) * tile} y={LABEL_MARGIN - 8}>
              {label}
            </text>
          ))}
          {grid.rowLabels.map((label, r) => (
            <text key={`r${r}`} x={LABEL_MARGIN - 11} y={LABEL_MARGIN + (r + 0.5) * tile + 3.5}>
              {label}
            </text>
          ))}
        </g>

        <g transform={`translate(${LABEL_MARGIN} ${LABEL_MARGIN})`}>
          <rect data-floor="1" width={width} height={height} fill="#ffffff" />
          {backgroundUrl ? (
            <svg width={width} height={height} overflow="hidden" pointerEvents="none">
              <image href={backgroundUrl} width={bgBox.width} height={bgBox.height} preserveAspectRatio="none" opacity={scene.background?.opacity ?? 0.5} />
            </svg>
          ) : null}
          {heatUrl ? <image href={heatUrl} width={width} height={height} preserveAspectRatio="none" opacity={0.62} pointerEvents="none" /> : null}

          <g stroke={GRID_LINE} strokeWidth={1} shapeRendering="crispEdges" pointerEvents="none">
            {Array.from({ length: grid.cols + 1 }, (_, c) => (
              <line key={`v${c}`} x1={c * tile} y1={0} x2={c * tile} y2={height} />
            ))}
            {Array.from({ length: grid.rows + 1 }, (_, r) => (
              <line key={`h${r}`} x1={0} y1={r * tile} x2={width} y2={r * tile} />
            ))}
          </g>
          <rect width={width} height={height} fill="none" stroke="#8a939c" strokeWidth={1.5} pointerEvents="none" />

          {placed.map((o) => {
            const r = rectOf(o)!;
            const x = r.col * tile;
            const y = r.row * tile;
            const w = r.cols * tile;
            const h = r.rows * tile;
            const level = objectLevel(o, mode, thresholds);
            const alarm = alarmLevel(o);
            const fill = level ? LEVEL_COLOR[level] : classColor(o.itemClass);
            const ink = level ? LEVEL_TEXT[level] : "#ffffff";
            const selected = o.id === selectedId;
            const fedRack = Boolean(fed?.has(o.id));
            const faint = Boolean(fed && o.rack && !fedRack);
            const planned = o.status !== "installed";
            const edge = frontEdge(o.rotationDeg);
            const value = rackValueText(o, mode);
            const upright = w < 40 && h >= 56;
            const showValue = Boolean(value) && (upright ? w >= 26 : h >= 34 && w >= 34);
            // Racks show the colour mode's value; other equipment shows its live values, as many as fit.
            const extra = o.rack
              ? showValue
                ? [{ text: value, bad: false }]
                : []
              : w >= 58
                ? liveLines(o)
                    .slice(0, Math.max(0, Math.floor((h - 24) / 12)))
                    .map((l) => ({ text: w >= 120 ? `${l.label} ${l.value}` : l.short, bad: Boolean(l.bad) }))
                : [];
            const cx = x + w / 2;
            const cy = y + h / 2;
            const top = cy - extra.length * 6 + 4;
            return (
              <g
                key={o.id}
                opacity={o.id === movingId ? 0.3 : faint ? 0.28 : 1}
                style={{ cursor: toolActive ? "crosshair" : "pointer" }}
                pointerEvents={toolActive ? "none" : undefined}
                role="button"
                tabIndex={toolActive ? -1 : 0}
                aria-label={`${o.name}${o.tiles ? `, ${o.tiles}` : ""}`}
                aria-pressed={selected}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(o);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelect(o);
                  }
                }}
              >
                <title>{[o.name, o.modelName, o.tiles, value, alarm ? `${o.alarm.count} active alarm${o.alarm.count === 1 ? "" : "s"}` : null].filter(Boolean).join("  ")}</title>
                {alarm ? <rect className="alarm-ring" x={x - 1} y={y - 1} width={w + 2} height={h + 2} fill="none" stroke={LEVEL_COLOR[alarm]} strokeWidth={2} pointerEvents="none" /> : null}
                <rect
                  x={x + 1.5}
                  y={y + 1.5}
                  width={w - 3}
                  height={h - 3}
                  fill={fill}
                  fillOpacity={planned ? 0.45 : 1}
                  stroke={selected ? INK : fedRack ? FED : alarm && mode !== "status" ? LEVEL_COLOR[alarm] : "rgb(0 0 0 / 0.35)"}
                  strokeWidth={selected || fedRack ? 3 : alarm && mode !== "status" ? 3 : 1}
                  strokeDasharray={planned && !selected ? "4 3" : undefined}
                />
                <line
                  x1={edge === "right" ? x + w - 4 : x + 4}
                  y1={edge === "bottom" ? y + h - 4 : y + 4}
                  x2={edge === "left" ? x + 4 : x + w - 4}
                  y2={edge === "top" ? y + 4 : y + h - 4}
                  stroke={planned ? INK : ink}
                  strokeOpacity={0.75}
                  strokeWidth={2}
                  pointerEvents="none"
                />
                {w >= 22 && h >= 22 ? (
                  <g transform={upright ? `rotate(-90 ${cx} ${cy})` : undefined} fill={planned ? INK : ink} textAnchor="middle" pointerEvents="none">
                    <text x={cx} y={top} fontSize={11} fontWeight={700}>
                      {o.name}
                    </text>
                    {extra.map((line, i) => (
                      <text key={i} x={cx} y={top + (i + 1) * 12 + 1} fontSize={10.5} fontWeight={line.bad ? 700 : 400}>
                        {line.text}
                      </text>
                    ))}
                  </g>
                ) : null}
              </g>
            );
          })}

          {showSensors
            ? sensors.map((o) => {
                const s = o.sensor!;
                const alarm = alarmLevel(o);
                const level = alarm ?? levelFor(s.temperatureC, thresholds.temperature);
                const selected = o.id === selectedId;
                return (
                  <g
                    key={o.id}
                    pointerEvents={toolActive ? "none" : undefined}
                    style={{ cursor: "pointer" }}
                    role="button"
                    tabIndex={toolActive ? -1 : 0}
                    aria-label={`${o.name} sensor`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(o);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelect(o);
                      }
                    }}
                  >
                    <title>
                      {[o.name, s.temperatureC !== null ? `${s.temperatureC.toFixed(1)} °C` : null, s.humidityPct !== null ? `${s.humidityPct.toFixed(0)} %` : null]
                        .filter(Boolean)
                        .join("  ")}
                    </title>
                    {alarm ? <circle className="alarm-ring" cx={s.x * tile} cy={s.y * tile} r={5} fill="none" stroke={LEVEL_COLOR[alarm]} strokeWidth={2} /> : null}
                    <circle cx={s.x * tile} cy={s.y * tile} r={selected ? 6 : 4.5} fill={LEVEL_COLOR[level]} stroke={selected ? INK : "#ffffff"} strokeWidth={selected ? 2 : 1.5} />
                  </g>
                );
              })
            : null}

          {marks && marks.length > 0 ? (
            <g pointerEvents="none" stroke="#c2185b" fill="none" strokeWidth={2}>
              {marks.length === 2 ? <line x1={marks[0]!.xM * pxPerM} y1={marks[0]!.yM * pxPerM} x2={marks[1]!.xM * pxPerM} y2={marks[1]!.yM * pxPerM} strokeDasharray="5 4" /> : null}
              {marks.map((m, i) => (
                <g key={i} transform={`translate(${m.xM * pxPerM} ${m.yM * pxPerM})`}>
                  <circle r={6} fill="#ffffff" />
                  <line x1={-10} x2={10} />
                  <line y1={-10} y2={10} />
                </g>
              ))}
            </g>
          ) : null}

          {ghost ? (
            <g pointerEvents="none">
              <rect
                x={ghost.rect.col * tile + 1}
                y={ghost.rect.row * tile + 1}
                width={ghost.rect.cols * tile - 2}
                height={ghost.rect.rows * tile - 2}
                fill={ghost.check.ok ? "rgb(43 120 176 / 0.18)" : "rgb(211 55 36 / 0.14)"}
                stroke={ghost.check.ok ? "#2b78b0" : "#d33724"}
                strokeWidth={2}
                strokeDasharray="6 4"
              />
              {(() => {
                const edge = frontEdge(ghost.rotationDeg);
                const x = ghost.rect.col * tile;
                const y = ghost.rect.row * tile;
                const w = ghost.rect.cols * tile;
                const h = ghost.rect.rows * tile;
                return (
                  <line
                    x1={edge === "right" ? x + w - 4 : x + 4}
                    y1={edge === "bottom" ? y + h - 4 : y + 4}
                    x2={edge === "left" ? x + 4 : x + w - 4}
                    y2={edge === "top" ? y + 4 : y + h - 4}
                    stroke={ghost.check.ok ? "#2b78b0" : "#d33724"}
                    strokeWidth={3}
                  />
                );
              })()}
              <text
                x={(ghost.rect.col + ghost.rect.cols / 2) * tile}
                y={ghost.rect.row * tile - 5}
                textAnchor="middle"
                fontSize={11.5}
                fontWeight={700}
                fill={ghost.check.ok ? "#236492" : "#b52d1d"}
                stroke="#ffffff"
                strokeWidth={3}
                paintOrder="stroke"
              >
                {ghost.check.ok ? ghost.label : ghost.check.reason}
              </text>
            </g>
          ) : null}
        </g>
      </svg>
    </div>
  );
}
