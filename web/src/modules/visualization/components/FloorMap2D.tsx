import { useImperativeHandle, useMemo, useRef } from "react";
import type { MouseEvent, PointerEvent, Ref } from "react";

import { classColor } from "@/shared/itemClasses";
import { LEVEL_COLOR, LEVEL_TEXT } from "@/shared/thresholds";
import { useElementSize } from "@/shared/useElementSize";

import { aislesOf } from "../aisles";
import type { Scene, SceneObject, Tile } from "../api";
import { backgroundSizeM, useImageSize } from "../background";
import { liveLines } from "../scene3d";
import { alarmLevel, objectLevel, rackValueText, sensorLevel } from "../colours";
import type { ColourMode, ModeThresholds } from "../colours";
import { AISLE_COLOR } from "../colours";
import { frontEdge, rectOf } from "../geometry";
import type { PlacementCheck, TileRect } from "../geometry";
import { areaNameSpot, areaWalls, doorLeaves, wallsOf } from "../areas";
import type { DoorGap } from "../areas";
import { heatmapCanvas, heatPoints, heatZones } from "../heatmap";
import type { HeatmapKind } from "../heatmap";

/** Outline of a drag with the Floor vent or the Area tool. */
export interface BoxDraft {
  rect: TileRect;
  label: string;
  /** Drawn red: the drag takes something away. */
  remove: boolean;
}

/** An area of the plan, or one of its doors (its place in the area's list). */
export interface AreaPart {
  areaId: number;
  door: number | null;
}

export interface Ghost {
  rect: TileRect;
  rotationDeg: number;
  label: string;
  check: PlacementCheck;
}

/** Lets a drag that started outside the map find the point of the grid under the pointer. */
export interface FloorMapApi {
  /** Point of the grid under a point of the browser window; null outside the visible grid. */
  tileAt: (clientX: number, clientY: number) => Tile | null;
}

interface FloorMap2DProps {
  ref?: Ref<FloorMapApi>;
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
  /** Edit mode: a press on a placed object, which may become a drag. */
  onGrab?: (object: SceneObject, e: PointerEvent) => void;
  /** Object drawn faint while it is being moved. */
  movingId?: number | null;
  /** Set while a tool is active: tiles react instead of objects. */
  onTileHover?: (tile: Tile | null) => void;
  onTileClick?: (tile: Tile) => void;
  /** Floor vent and Area tools: a press on the floor, which may become a drag. */
  onFloorPress?: (e: PointerEvent) => void;
  boxDraft?: BoxDraft | null;
  /** Edit mode: areas and doors can be chosen and dragged. */
  onPickPart?: (part: AreaPart) => void;
  onGrabPart?: (part: AreaPart, e: PointerEvent) => void;
  selectedPart?: AreaPart | null;
  /** Door tool: the door under the pointer. */
  doorDraft?: { gap: DoorGap; ok: boolean } | null;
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
const AISLE = { cold: { fill: AISLE_COLOR.cold, ink: "#174a72", label: "Cold aisle" }, hot: { fill: AISLE_COLOR.hot, ink: "#8c2a20", label: "Hot aisle" } } as const;
const FED = "#2b78b0";
const WALL_INK = "#3d464e";
const PICKED = "#0b6fc6";

/** A door on the plan: its leaf standing open and the way it swings. */
function DoorMark({ gap, pxPerM, ink }: { gap: DoorGap; pxPerM: number; ink: string }) {
  const at = ([x, y]: [number, number]) => `${(x * pxPerM).toFixed(1)} ${(y * pxPerM).toFixed(1)}`;
  return doorLeaves(gap).map((leaf, i) => {
    const r = (leaf.radius * pxPerM).toFixed(1);
    return (
      <g key={i} fill="none" stroke={ink}>
        <path d={`M${at(leaf.open)}A${r} ${r} 0 0 ${leaf.sweep} ${at(leaf.shut)}`} strokeWidth={1} strokeDasharray="3 2" />
        <path d={`M${at(leaf.hinge)}L${at(leaf.open)}`} strokeWidth={gap.kind === "wall" ? 3 : 2} />
      </g>
    );
  });
}

/** 2D floor map: tile grid with column letters and row numbers, room drawing, heatmap, objects, sensor pins and the edit ghost. */
export function FloorMap2D({
  ref, scene, mode, thresholds, heatmap, showSensors, backgroundUrl, zoom, selectedId, onSelect, ghost, onGrab, movingId, onTileHover, onTileClick, onFloorPress, boxDraft, onPickPart, onGrabPart, selectedPart, doorDraft, onPointClick, marks, fed,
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
    return heatmapCanvas(heatPoints(scene.objects, heatmap), grid.cols, grid.rows, heatmap, heatZones({ areas: scene.areas, grid }))?.toDataURL() ?? null;
  }, [heatmap, scene.objects, scene.areas, grid]);
  const walls = useMemo(() => areaWalls(scene.areas ?? []), [scene.areas]);
  // small areas last: one inside another stays within reach
  const areasBySize = useMemo(() => [...(scene.areas ?? [])].sort((a, b) => b.lengthM * b.widthM - a.lengthM * a.widthM), [scene.areas]);
  const pickedArea = scene.areas?.find((a) => a.id === selectedPart?.areaId);
  // The heat map has its own colours, so the aisles are left out while it is on.
  const aisles = useMemo(() => (heatmap === "off" ? aislesOf({ objects: scene.objects, areas: scene.areas, grid, vents: scene.vents }) : []), [heatmap, scene.objects, scene.areas, grid, scene.vents]);
  const ventPath = useMemo(() => {
    const at = (v: number) => (v * tile).toFixed(1);
    const inset = 0.12;
    return (scene.vents ?? [])
      .map(({ col, row }) => {
        const slots = [0.3, 0.5, 0.7].map((y) => `M${at(col + 0.24)} ${at(row + y)}H${at(col + 0.76)}`).join("");
        return `M${at(col + inset)} ${at(row + inset)}H${at(col + 1 - inset)}V${at(row + 1 - inset)}H${at(col + inset)}Z${slots}`;
      })
      .join("");
  }, [scene.vents, tile]);
  // small tiles have room for every second letter and number only
  const every = tile < 20 ? 2 : 1;

  const bgSize = useImageSize(backgroundUrl);
  const pxPerM = tile / grid.tileSizeM;
  const bgBox = useMemo(() => {
    const size = backgroundSizeM(grid, scene.background, bgSize);
    return { width: size.widthM * pxPerM, height: size.heightM * pxPerM };
  }, [pxPerM, grid, scene.background, bgSize]);

  const svgRef = useRef<SVGSVGElement>(null);
  const tileIn = (bounds: DOMRect, clientX: number, clientY: number): Tile | null => {
    const col = (clientX - bounds.left - LABEL_MARGIN) / tile;
    const row = (clientY - bounds.top - LABEL_MARGIN) / tile;
    return col >= 0 && row >= 0 && col < grid.cols && row < grid.rows ? { col, row } : null;
  };
  const tileAt = (e: MouseEvent<SVGSVGElement>) => tileIn(e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY);
  useImperativeHandle(ref, () => ({
    tileAt: (clientX, clientY) => {
      // A zoomed map is larger than its box: the part scrolled out of sight takes no drops.
      const view = boxRef.current?.getBoundingClientRect();
      if (!svgRef.current || !view || clientX < view.left || clientX > view.right || clientY < view.top || clientY > view.bottom) return null;
      return tileIn(svgRef.current.getBoundingClientRect(), clientX, clientY);
    },
  }));

  return (
    <div ref={boxRef} className="h-full w-full overflow-auto bg-[#f7f8fa]">
      <svg
        ref={svgRef}
        width={width + LABEL_MARGIN + 12}
        height={height + LABEL_MARGIN + 12}
        role="group"
        aria-label={`${scene.roomName} floor map`}
        onPointerDown={onFloorPress}
        style={{ display: "block", margin: "0 auto", touchAction: onFloorPress ? "none" : undefined, cursor: toolActive ? "crosshair" : "default", userSelect: "none" }}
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
          {grid.columnLabels.map((label, c) => c % every ? null : (
            <text key={`c${c}`} x={LABEL_MARGIN + (c + 0.5) * tile} y={LABEL_MARGIN - 8}>
              {label}
            </text>
          ))}
          {grid.rowLabels.map((label, r) => r % every ? null : (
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
          {aisles.map((a) => (
            <path key={`${a.kind}${a.box.col},${a.box.row}`} d={a.tiles.map((t) => `M${t.col * tile} ${t.row * tile}h${tile}v${tile}h${-tile}z`).join("")} fill={AISLE[a.kind].fill} fillOpacity={0.42} pointerEvents="none" />
          ))}
          {heatUrl ? <image href={heatUrl} width={width} height={height} preserveAspectRatio="none" opacity={0.62} pointerEvents="none" /> : null}

          <g stroke={GRID_LINE} strokeWidth={1} shapeRendering="crispEdges" pointerEvents="none">
            {Array.from({ length: grid.cols + 1 }, (_, c) => (
              <line key={`v${c}`} x1={c * tile} y1={0} x2={c * tile} y2={height} />
            ))}
            {Array.from({ length: grid.rows + 1 }, (_, r) => (
              <line key={`h${r}`} x1={0} y1={r * tile} x2={width} y2={r * tile} />
            ))}
          </g>
          <path d={ventPath} fill="#ffffff" fillOpacity={0.55} stroke="#2b78b0" strokeWidth={1} pointerEvents="none" />
          {onPickPart
            ? areasBySize.map((a) => {
                const picked = pickedArea === a && selectedPart?.door === null;
                const pick = () => onPickPart({ areaId: a.id, door: null });
                return (
                  <rect
                    key={a.id}
                    x={a.leftM * pxPerM}
                    y={a.topM * pxPerM}
                    width={a.lengthM * pxPerM}
                    height={a.widthM * pxPerM}
                    className="map-part"
                    fill={picked ? "rgb(11 111 198 / 0.09)" : "transparent"}
                    role="button"
                    tabIndex={0}
                    aria-label={`${a.name} area`}
                    aria-pressed={picked}
                    style={{ cursor: picked ? "move" : "pointer", touchAction: picked ? "none" : undefined }}
                    onPointerDown={picked && onGrabPart ? (e) => onGrabPart({ areaId: a.id, door: null }, e) : undefined}
                    onClick={(e) => {
                      e.stopPropagation();
                      pick();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        pick();
                      }
                    }}
                  />
                );
              })
            : null}
          <g fontSize={11} fontWeight={700} textAnchor="middle" dominantBaseline="central" stroke="#ffffff" strokeWidth={3} paintOrder="stroke" pointerEvents="none">
            {aisles.map((a) => {
              const upright = a.box.rows > a.box.cols;
              if (Math.max(a.box.cols, a.box.rows) * tile < 80 || Math.min(a.box.cols, a.box.rows) * tile < 14) return null;
              const x = (a.box.col + a.box.cols / 2) * tile;
              const middle = (a.box.row + a.box.rows / 2) * tile;
              // over the name of the area where that stands on the same spot
              const named = (scene.areas ?? []).some((area) => {
                const spot = areaNameSpot(area);
                return Math.abs(spot.x * pxPerM - x) < 70 && Math.abs(spot.y * pxPerM - middle) < 13;
              });
              const y = named ? middle - 13 : middle;
              return (
                <text key={`${a.kind}${a.box.col},${a.box.row}`} x={x} y={y} transform={upright ? `rotate(-90 ${x} ${y})` : undefined} fill={AISLE[a.kind].ink}>
                  {AISLE[a.kind].label}
                </text>
              );
            })}
          </g>
          <rect width={width} height={height} fill="none" stroke="#8a939c" strokeWidth={1.5} pointerEvents="none" />
          <g pointerEvents="none">
            {(scene.areas ?? []).map((a) => {
              const spot = areaNameSpot(a);
              const x = spot.x * pxPerM;
              const y = spot.y * pxPerM;
              return (
                <text key={a.id} x={x} y={y} transform={spot.upright ? `rotate(-90 ${x} ${y})` : undefined} fontSize={Math.max(11, Math.min(20, tile * 0.75))} fontWeight={700} fill="#4b545c" textAnchor="middle" dominantBaseline="central">
                  {a.name}
                </text>
              );
            })}
            {walls.pieces.map((p) => (
              <line
                key={`${p.across}${p.at}${p.from}`}
                x1={(p.across ? p.from : p.at) * pxPerM}
                y1={(p.across ? p.at : p.from) * pxPerM}
                x2={(p.across ? p.to : p.at) * pxPerM}
                y2={(p.across ? p.at : p.to) * pxPerM}
                stroke={WALL_INK}
                strokeWidth={p.kind === "wall" ? 4 : 1.5}
                strokeDasharray={p.kind === "fence" ? "7 4" : undefined}
                strokeLinecap={p.kind === "wall" ? "square" : undefined}
              />
            ))}
            {walls.doors.map((d) => (
              <DoorMark key={`${d.areaId}-${d.index}`} gap={d} pxPerM={pxPerM} ink={selectedPart?.areaId === d.areaId && selectedPart.door === d.index ? PICKED : WALL_INK} />
            ))}
            {pickedArea && selectedPart?.door === null && pickedArea.boundary !== "none"
              ? wallsOf(pickedArea, walls.pieces).map((p) => (
                  <line
                    key={`${p.across}${p.at}${p.from}`}
                    x1={(p.across ? p.from : p.at) * pxPerM}
                    y1={(p.across ? p.at : p.from) * pxPerM}
                    x2={(p.across ? p.to : p.at) * pxPerM}
                    y2={(p.across ? p.at : p.to) * pxPerM}
                    stroke={PICKED}
                    strokeWidth={4}
                    strokeLinecap="square"
                  />
                ))
              : null}
            {pickedArea && selectedPart?.door === null && pickedArea.boundary === "none" ? (
              <rect x={pickedArea.leftM * pxPerM} y={pickedArea.topM * pxPerM} width={pickedArea.lengthM * pxPerM} height={pickedArea.widthM * pxPerM} fill="none" stroke={PICKED} strokeWidth={2.5} />
            ) : null}
          </g>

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
                style={{ cursor: toolActive ? "crosshair" : onGrab ? "grab" : "pointer", touchAction: onGrab ? "none" : undefined }}
                onPointerDown={onGrab ? (e) => onGrab(o, e) : undefined}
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
                  width={Math.max(1, w - 3)}
                  height={Math.max(1, h - 3)}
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
                const level = alarm ?? sensorLevel(o, thresholds.temperature, scene);
                const selected = o.id === selectedId;
                return (
                  <g
                    key={o.id}
                    pointerEvents={toolActive ? "none" : undefined}
                    style={{ cursor: onGrab && o.gridCol !== null ? "grab" : "pointer", touchAction: onGrab ? "none" : undefined }}
                    onPointerDown={onGrab ? (e) => onGrab(o, e) : undefined}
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

          {onPickPart
            ? walls.doors.map((d) => {
                const part = { areaId: d.areaId, door: d.index };
                const size = (d.to - d.from) * pxPerM;
                const [x, y] = d.across ? [d.from * pxPerM, d.at * pxPerM - 8] : [d.at * pxPerM - 8, d.from * pxPerM];
                const at = ([mx, my]: [number, number]) => `${mx * pxPerM} ${my * pxPerM}`;
                return (
                  <g
                    key={`${d.areaId}-${d.index}`}
                    className="map-part"
                    fill="transparent"
                    role="button"
                    tabIndex={0}
                    aria-label={`${scene.areas!.find((a) => a.id === d.areaId)!.name} door ${d.index + 1}`}
                    aria-pressed={selectedPart?.areaId === d.areaId && selectedPart.door === d.index}
                    style={{ cursor: d.across ? "ew-resize" : "ns-resize", touchAction: "none" }}
                    onPointerDown={onGrabPart ? (e) => onGrabPart(part, e) : undefined}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPickPart(part);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onPickPart(part);
                      }
                    }}
                  >
                    {/* the opening in the wall, and the open leaf with the floor it swings over */}
                    <rect x={x} y={y} width={d.across ? size : 16} height={d.across ? 16 : size} />
                    {doorLeaves(d).map((leaf, i) => (
                      <path
                        key={i}
                        d={`M${at(leaf.hinge)}L${at(leaf.open)}A${leaf.radius * pxPerM} ${leaf.radius * pxPerM} 0 0 ${leaf.sweep} ${at(leaf.shut)}Z`}
                        stroke="transparent"
                        strokeWidth={10}
                      />
                    ))}
                  </g>
                );
              })
            : null}

          {doorDraft ? (
            <g pointerEvents="none">
              <line
                x1={(doorDraft.gap.across ? doorDraft.gap.from : doorDraft.gap.at) * pxPerM}
                y1={(doorDraft.gap.across ? doorDraft.gap.at : doorDraft.gap.from) * pxPerM}
                x2={(doorDraft.gap.across ? doorDraft.gap.to : doorDraft.gap.at) * pxPerM}
                y2={(doorDraft.gap.across ? doorDraft.gap.at : doorDraft.gap.to) * pxPerM}
                stroke={doorDraft.ok ? PICKED : "#d33724"}
                strokeWidth={6}
              />
              <DoorMark gap={doorDraft.gap} pxPerM={pxPerM} ink={doorDraft.ok ? PICKED : "#d33724"} />
            </g>
          ) : null}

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

          {boxDraft ? (
            <g pointerEvents="none">
              <rect
                x={boxDraft.rect.col * tile + 1}
                y={boxDraft.rect.row * tile + 1}
                width={boxDraft.rect.cols * tile - 2}
                height={boxDraft.rect.rows * tile - 2}
                fill={boxDraft.remove ? "rgb(211 55 36 / 0.14)" : "rgb(43 120 176 / 0.22)"}
                stroke={boxDraft.remove ? "#d33724" : "#2b78b0"}
                strokeWidth={2}
                strokeDasharray="6 4"
              />
              <text
                x={(boxDraft.rect.col + boxDraft.rect.cols / 2) * tile}
                y={boxDraft.rect.row * tile - 5}
                textAnchor="middle"
                fontSize={11.5}
                fontWeight={700}
                fill={boxDraft.remove ? "#b52d1d" : "#236492"}
                stroke="#ffffff"
                strokeWidth={3}
                paintOrder="stroke"
              >
                {boxDraft.label}
              </text>
            </g>
          ) : null}

          {ghost ? (
            <g pointerEvents="none">
              <rect
                x={ghost.rect.col * tile + 1}
                y={ghost.rect.row * tile + 1}
                width={Math.max(1, ghost.rect.cols * tile - 2)}
                height={Math.max(1, ghost.rect.rows * tile - 2)}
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
