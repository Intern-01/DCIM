import { useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";

import { classColor, classLabel } from "@/shared/itemClasses";
import { LEVEL_COLOR } from "@/shared/thresholds";
import { DEPTH_FILL, DepthPattern } from "@/shared/ui/DepthPattern";

import { modelImageUrl } from "../api";
import type { RackElevation as Elevation, RackItem, Reservation } from "../api";
import type { DeviceArt } from "./devicePictures";

export const U_PX = 14;
const NUM = 22;
const STRIP = 14;
const RAIL = 8;
const SLOT = 190;
const TOP = 6;
/** x of the slot's left edge. */
const SLOT_X = NUM + 2 + STRIP + RAIL;
export const ELEVATION_WIDTH = SLOT_X + SLOT + RAIL + STRIP + 2 + NUM;

const PRIMARY = "#2b78b0";
/** An item that has its place but is not there yet. Red is for alarms and conflicts. */
const PLANNED = { fill: "#e4eff8", ink: "#174a72", dash: "4 3" };

/** Faces an item blocks: "both" rails or a full-depth model block front and back. */
export function blockedFaces(i: Pick<RackItem, "face" | "rails" | "fullDepth">): Array<"front" | "back"> {
  return i.fullDepth || i.rails === "both" ? ["front", "back"] : [i.face ?? "front"];
}

export const facesItem = (i: RackItem, face: "front" | "back") => blockedFaces(i).includes(face);
/** On this face the item is seen from behind: it is mounted on the other one and reaches through the rack. */
export const throughRack = (i: Pick<RackItem, "face" | "rails" | "fullDepth">, face: "front" | "back") =>
  Boolean(i.fullDepth) && i.rails !== "both" && (i.face ?? "front") !== face;
export const canDrag = (i: RackItem) => i.uPosition !== null && (i.mounting === "rackable" || i.mounting === "shelf");

/** y of the top edge of U `u` (U1 is at the bottom). */
export const uTop = (totalU: number, u: number) => TOP + (totalU - u) * U_PX;

/** U position (lowest U) for an item of height `h` whose top edge is at `y`, kept inside the rack. */
export function uAt(totalU: number, y: number, h: number): number {
  const topU = totalU - Math.round((y - TOP) / U_PX);
  return Math.min(Math.max(topU - h + 1, 1), totalU - h + 1);
}

/** What the position checks need to know about an item. */
export type Placeable = Pick<RackItem, "id" | "ruHeight" | "mounting" | "face" | "rails" | "fullDepth">;

/** What a move of `item` to `u` would hit, as the server checks it: another rackable item on a shared face, or a live reservation. */
export function conflictAt(data: Elevation, item: Placeable, u: number): string | null {
  const top = u + item.ruHeight - 1;
  if (top > data.totalU) return `Reaches U${top}`;
  const faces = blockedFaces(item);
  if (item.mounting === "rackable") {
    for (const o of data.items) {
      if (o.id === item.id || o.uPosition === null || o.mounting !== "rackable") continue;
      const oTop = o.uPosition + o.ruHeight - 1;
      if (o.uPosition <= top && oTop >= u && blockedFaces(o).some((f) => faces.includes(f))) return o.name;
    }
  }
  const r = data.reservations.find((x) => !x.expired && x.uFrom <= top && x.uTo >= u && faces.includes(x.face));
  return r ? `Reserved U${r.uFrom}–${r.uTo}` : null;
}

/** Lowest U where the item fits, or null when the rack has no gap tall enough. Shelves look for an empty space too. */
export function firstFreeU(data: Elevation, item: Placeable): number | null {
  for (let u = 1; u + item.ruHeight - 1 <= data.totalU; u++) if (!conflictAt(data, { ...item, mounting: "rackable" }, u)) return u;
  return null;
}

/** Position for a click on row `row`: up from that row, or lower when only that makes the item fit. */
export function placeAt(data: Elevation, item: Placeable, row: number): { u: number; conflict: string | null } {
  const highest = Math.max(1, Math.min(row, data.totalU - item.ruHeight + 1));
  for (let u = highest; u >= 1 && u + item.ruHeight - 1 >= row; u--) if (!conflictAt(data, item, u)) return { u, conflict: null };
  return { u: highest, conflict: conflictAt(data, item, highest) };
}

/** An item being placed from its form: drawn at `u`, follows the pointer, and a click puts it there. */
export interface Placing extends Placeable {
  name: string;
  itemClass: string;
  modelName?: string | null;
  status?: string;
  u: number | null;
  onPlace: (u: number, face: "front" | "back") => void;
}

interface RackElevationProps {
  data: Elevation;
  face: "front" | "back";
  /** Outlined in blue (the item whose page this is). */
  highlightId?: number | null;
  /** Draws every item but the outlined one pale. */
  paleOthers?: boolean;
  /** Item pointed at, here or in the 3D view. */
  activeId?: number | null;
  onActive?: (id: number | null) => void;
  /** Model pictures where the model has one for this face. */
  images?: boolean;
  /** Draws the devices as they look, with their name on a label. */
  art?: DeviceArt | null;
  /** Items can be dragged (or moved with ↑ ↓) to another U. */
  editable?: boolean;
  onMove?: (item: RackItem, u: number) => void;
  onOpen?: (item: RackItem) => void;
  /** Click on a free U (editable only). */
  onFreeU?: (u: number) => void;
  placing?: Placing | null;
  /** A sensor on the front or back of the rack, at its position ("front_top" … "rear_bottom"). */
  sensor?: { name: string; position: string } | null;
  /** Size of the drawing; 1 is 14 px for each U. */
  scale?: number;
}

/** Height of the drawing at scale 1. */
export const elevationHeight = (totalU: number) => totalU * U_PX + TOP * 2;

/** Height of a sensor on the door, as a share of the rack from the top. */
const SENSOR_AT: Record<string, number> = { top: 0.1, mid: 0.5, bottom: 0.9 };

const shortName = (name: string) => (name.length > 20 ? `${name.slice(0, 19)}…` : name);

/** Name of the chosen vertical PDU, beside its strip, where the strip is too narrow to carry it. */
function StripLabel({ name, side, y }: { name: string; side: "left" | "right"; y: number }) {
  const w = SLOT - 40;
  const x = side === "left" ? SLOT_X : SLOT_X + SLOT - w;
  const edge = side === "left" ? x : x + w;
  const out = side === "left" ? -RAIL - 2 : RAIL + 2;
  return (
    <g pointerEvents="none" data-slot="strip-label">
      <path d={`M${edge + out} ${y} L${edge} ${y - 6} L${edge} ${y + 6} Z`} fill={PRIMARY} />
      <rect x={x} y={y - 12} width={w} height={24} fill="#ffffff" stroke={PRIMARY} strokeWidth={2} />
      <text x={x + w / 2} y={y + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#1f262d">
        {shortName(name)}
      </text>
    </g>
  );
}

/** Name of a device on its picture. */
function NameLabel({ name, y }: { name: string; y: number }) {
  const shown = name.length > 24 ? `${name.slice(0, 23)}…` : name;
  return (
    <g pointerEvents="none" data-slot="name-label">
      <rect x={SLOT_X + 3} y={y + 1.5} width={shown.length * 5.7 + 8} height={U_PX - 3} fill="#0b0d0f" />
      <text x={SLOT_X + 7} y={y + U_PX / 2 + 3.3} fontSize={9.5} fontWeight={600} fill="#ffffff">
        {shown}
      </text>
    </g>
  );
}

function SensorMark({ name, position, height }: { name: string; position: string; height: number }) {
  const y = TOP + height * (SENSOR_AT[position.split("_")[1] ?? ""] ?? 0.5);
  const x = SLOT_X + 22;
  return (
    <g pointerEvents="none" role="img" aria-label={`${name}, ${position.replace("_", " ")}`}>
      <rect x={x - 14} y={y - 12} width={SLOT - 16} height={24} fill="#ffffff" stroke={PRIMARY} strokeWidth={2} />
      <circle cx={x} cy={y} r={6} fill={classColor("sensor")} stroke={PRIMARY} strokeWidth={2} />
      <text x={x + 14} y={y + 4} fontSize={11} fontWeight={700} fill="#1f262d">
        {shortName(name)}
      </text>
    </g>
  );
}

interface Drag {
  item: RackItem;
  grab: number;
  startY: number;
  u: number;
  moved: boolean;
}

function Hatch() {
  return (
    <defs>
      <pattern id="rack-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="8" height="8" fill="#fff4cc" />
        <line x1="0" y1="0" x2="0" y2="8" stroke="#e5ac1b" strokeWidth="1.6" />
      </pattern>
    </defs>
  );
}

function ReservationBlock({ r, totalU }: { r: Reservation; totalU: number }) {
  const y = uTop(totalU, r.uTo);
  const h = (r.uTo - r.uFrom + 1) * U_PX;
  return (
    <g opacity={r.expired ? 0.45 : 1}>
      <title>{`Reserved U${r.uFrom}–${r.uTo}${r.reservedFor ? `  ${r.reservedFor}` : ""}${r.expired ? "  expired" : ""}`}</title>
      <rect x={SLOT_X + 1} y={y + 0.5} width={SLOT - 2} height={h - 1} fill="url(#rack-hatch)" stroke="#dba011" />
      {h >= 12 ? (
        <text x={SLOT_X + SLOT / 2} y={y + Math.min(h, U_PX) / 2 + 3.5} textAnchor="middle" fontSize={9.5} fontWeight={600} fill="#1f262d" stroke="#fff4cc" strokeWidth={3} paintOrder="stroke" pointerEvents="none">
          {r.reservedFor ? `Reserved  ${r.reservedFor}` : "Reserved"}
        </text>
      ) : null}
    </g>
  );
}

/** Rack elevation (one face): U numbers, items by class colour, full-depth items striped on the face behind them, planned items pale with a dashed outline, zero-U strips, hatched reservations. */
export function RackElevation({ data, face, highlightId, paleOthers, activeId, onActive, images, art, editable, onMove, onOpen, onFreeU, placing, sensor, scale = 1 }: RackElevationProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const pale = (id: number) => paleOthers && id !== highlightId && id !== activeId;
  const hoverOn = (id: number) => (onActive ? { onPointerEnter: () => onActive(id), onPointerLeave: () => onActive(null) } : undefined);
  const [hoverRow, setHoverRow] = useState<number | null>(null);
  const totalU = data.totalU;
  const height = totalU * U_PX;

  const localY = (e: { clientY: number }) => (e.clientY - (svgRef.current?.getBoundingClientRect().top ?? 0)) / scale;
  const rowAt = (e: { clientY: number }) => Math.min(Math.max(totalU - Math.floor((localY(e) - TOP) / U_PX), 1), totalU);

  // the item being placed, as it would sit on the face in view
  const candidate = placing ? { ...placing, face: placing.rails === "both" ? placing.face : face } : null;
  const hover = candidate && hoverRow !== null ? placeAt(data, candidate, hoverRow) : null;
  const placedU = placing?.u && blockedFaces(placing).includes(face) ? placing.u : null;
  const placedConflict = placing && placedU ? conflictAt(data, placing, placedU) : null;

  const startDrag = (e: PointerEvent<SVGGElement>, item: RackItem) => {
    if (e.button !== 0) return;
    const y = localY(e);
    const top = uTop(totalU, item.uPosition! + item.ruHeight - 1);
    try {
      svgRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // the pointer is already gone (or not a real one): the drag still follows the svg's own events
    }
    setDrag({ item, grab: y - top, startY: y, u: item.uPosition!, moved: false });
  };

  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const y = localY(e);
    const moved = drag.moved || Math.abs(y - drag.startY) > 3;
    if (!moved || !editable || !canDrag(drag.item)) return;
    setDrag({ ...drag, moved, u: uAt(totalU, y - drag.grab, drag.item.ruHeight) });
  };

  const onPointerUp = () => {
    if (!drag) return;
    if (!drag.moved) onOpen?.(drag.item);
    else if (drag.u !== drag.item.uPosition) onMove?.(drag.item, drag.u);
    setDrag(null);
  };

  const onKey = (e: KeyboardEvent, item: RackItem) => {
    if (e.key === "Enter") onOpen?.(item);
    if (!editable || !canDrag(item) || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const u = item.uPosition! + (e.key === "ArrowUp" ? 1 : -1);
    if (u >= 1 && u + item.ruHeight - 1 <= totalU) onMove?.(item, u);
  };

  // zero-U strips: left/right as seen from the front; mirrored on the back
  const side = (i: RackItem) => {
    const s = i.zeroUSide ?? "left";
    return face === "front" ? s : s === "left" ? "right" : "left";
  };
  const strips = (["left", "right"] as const).map((s) => ({ s, items: data.zeroU.filter((i) => side(i) === s) }));

  const ghost = drag?.moved && editable && canDrag(drag.item) ? { u: drag.u, conflict: conflictAt(data, drag.item, drag.u) } : null;

  return (
    <svg
      ref={svgRef}
      width={ELEVATION_WIDTH * scale}
      height={elevationHeight(totalU) * scale}
      viewBox={`0 0 ${ELEVATION_WIDTH} ${elevationHeight(totalU)}`}
      role="group"
      aria-label={`${data.name} ${face} elevation`}
      className="block select-none"
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setDrag(null)}
    >
      <Hatch />
      <DepthPattern />
      {/* frame, rails and slots */}
      <rect x={NUM + 2} y={TOP - 3} width={ELEVATION_WIDTH - (NUM + 2) * 2} height={height + 6} fill="#1d2124" rx={1} />
      <g fill="#33393e" pointerEvents="none">
        <rect x={SLOT_X - RAIL} y={TOP} width={RAIL - 1} height={height} />
        <rect x={SLOT_X + SLOT + 1} y={TOP} width={RAIL - 1} height={height} />
      </g>
      <rect
        x={SLOT_X}
        y={TOP}
        width={SLOT}
        height={height}
        fill="#f3f4f6"
        data-slot="free"
        onClick={(e) => {
          if (candidate) {
            const spot = placeAt(data, candidate, rowAt(e));
            if (!spot.conflict) candidate.onPlace(spot.u, face);
          } else if (editable) onFreeU?.(rowAt(e));
        }}
        onPointerMove={candidate ? (e) => setHoverRow(rowAt(e)) : undefined}
        onPointerLeave={candidate ? () => setHoverRow(null) : undefined}
        style={candidate ? { cursor: "pointer" } : editable && onFreeU ? { cursor: "copy" } : undefined}
      />
      <g stroke="#ccd4dd" shapeRendering="crispEdges" pointerEvents="none">
        {Array.from({ length: totalU - 1 }, (_, i) => (
          <line key={i} x1={SLOT_X} x2={SLOT_X + SLOT} y1={TOP + (i + 1) * U_PX} y2={TOP + (i + 1) * U_PX} />
        ))}
      </g>
      <g fill="#f1f3f5" stroke="#0b0d0f" strokeWidth={0.6} pointerEvents="none">
        {Array.from({ length: totalU }, (_, i) => (
          <g key={i}>
            <rect x={SLOT_X - RAIL + 1.9} y={TOP + i * U_PX + U_PX / 2 - 1.6} width={3.2} height={3.2} />
            <rect x={SLOT_X + SLOT + RAIL - 5.1} y={TOP + i * U_PX + U_PX / 2 - 1.6} width={3.2} height={3.2} />
          </g>
        ))}
      </g>
      <g fontSize={9} fill="#646b72" pointerEvents="none">
        {Array.from({ length: totalU }, (_, i) => totalU - i).map((u) => (
          <g key={u}>
            <text x={NUM - 2} y={uTop(totalU, u) + U_PX / 2 + 3} textAnchor="end">
              {u}
            </text>
            <text x={ELEVATION_WIDTH - NUM + 2} y={uTop(totalU, u) + U_PX / 2 + 3}>
              {u}
            </text>
          </g>
        ))}
      </g>

      {data.reservations.filter((r) => r.face === face).map((r) => (
        <ReservationBlock key={r.id} r={r} totalU={totalU} />
      ))}

      {/* items on the other face first, faded, then this face's items */}
      {[...data.items]
        .filter((i) => i.uPosition !== null)
        .sort((a, b) => Number(facesItem(a, face)) - Number(facesItem(b, face)))
        .map((i) => {
          const facing = facesItem(i, face);
          const striped = throughRack(i, face);
          const dragging = drag?.moved && drag.item.id === i.id;
          const y = uTop(totalU, i.uPosition! + i.ruHeight - 1);
          const h = i.ruHeight * U_PX;
          const image = images && facing && i.modelId !== null && (face === "front" ? i.hasFrontImage : i.hasRearImage);
          const look = !image && facing && art ? art.platePicture(i, face !== (i.face ?? "front"), SLOT - 2, h - 1) : null;
          const highlighted = i.id === highlightId || i.id === activeId;
          const planned = i.status === "planned";
          const ink = !facing || (striped && !look) ? "#333a41" : planned ? PLANNED.ink : "#ffffff";
          const draggable = editable && facing && canDrag(i);
          return (
            <g
              key={i.id}
              role="link"
              tabIndex={facing ? 0 : -1}
              aria-label={`${i.name}, U${i.uPosition}${i.ruHeight > 1 ? `–${i.uPosition! + i.ruHeight - 1}` : ""}`}
              opacity={dragging || (placing?.id === i.id && placing.u !== i.uPosition) ? 0.35 : !facing ? 0.28 : pale(i.id) ? 0.4 : 1}
              pointerEvents={placing && !facing ? "none" : undefined}
              style={{ cursor: draggable ? "grab" : facing ? "pointer" : "default" }}
              {...hoverOn(i.id)}
              onPointerDown={facing ? (e) => startDrag(e, i) : undefined}
              onKeyDown={(e) => onKey(e, i)}
            >
              <title>{`${i.name}  ${classLabel(i.itemClass)}  U${i.uPosition}${i.ruHeight > 1 ? `–${i.uPosition! + i.ruHeight - 1}` : ""}  ${[i.makeName, i.modelName].filter(Boolean).join(" ")}  ${i.status}`}</title>
              {image ? (
                <image href={modelImageUrl(i.modelId!, face)} x={SLOT_X + 1} y={y + 0.5} width={SLOT - 2} height={h - 1} preserveAspectRatio="none" />
              ) : (
                <rect x={SLOT_X + 1} y={y + 0.5} width={SLOT - 2} height={h - 1} fill={striped ? DEPTH_FILL : planned ? PLANNED.fill : classColor(i.itemClass)} />
              )}
              {look ? <image href={look} x={SLOT_X + 1} y={y + 0.5} width={SLOT - 2} height={h - 1} preserveAspectRatio="none" /> : null}
              <rect
                x={SLOT_X + (planned || highlighted ? 2 : 1)}
                y={y + (planned || highlighted ? 1.5 : 0.5)}
                width={SLOT - (planned || highlighted ? 4 : 2)}
                height={h - (planned || highlighted ? 3 : 1)}
                fill="none"
                stroke={highlighted || planned ? PRIMARY : "rgb(0 0 0 / 0.35)"}
                strokeWidth={highlighted ? 3 : planned ? 2 : 1}
                strokeDasharray={planned && !highlighted ? PLANNED.dash : undefined}
              />
              {/* beside the name, where that leaves room */}
              {planned && facing && !image && i.name.length <= 20 ? (
                <text x={SLOT_X + SLOT - 8} y={y + Math.min(h, U_PX) / 2 + 3.5} textAnchor="end" fontSize={9} fontWeight={look ? 600 : undefined} fill={ink} pointerEvents="none">
                  Planned
                </text>
              ) : null}
              {look ? <NameLabel name={i.name} y={y} /> : null}
              {!image && !look ? (
                <text x={SLOT_X + 8} y={y + Math.min(h, U_PX) / 2 + 3.5} fontSize={10} fill={ink} pointerEvents="none">
                  {i.name}
                </text>
              ) : null}
              {!image && !look && h >= U_PX * 2 && i.modelName ? (
                <text x={SLOT_X + 8} y={y + U_PX + 9} fontSize={9} fill={ink} fillOpacity={0.8} pointerEvents="none">
                  {i.modelName}
                </text>
              ) : null}
            </g>
          );
        })}

      {placing && placedU && (placedConflict || !data.items.some((i) => i.id === placing.id && i.uPosition === placedU)) ? (
        <g pointerEvents="none" data-slot="placed">
          <rect
            x={SLOT_X + 2}
            y={uTop(totalU, placedU + placing.ruHeight - 1) + 1.5}
            width={SLOT - 4}
            height={placing.ruHeight * U_PX - 3}
            fill={placedConflict ? "#fbe3e0" : throughRack(placing, face) ? DEPTH_FILL : classColor(placing.itemClass)}
            stroke={placedConflict ? LEVEL_COLOR.crit : PRIMARY}
            strokeWidth={3}
          />
          {art && !placedConflict ? (
            <>
              <image
                href={art.platePicture(placing, face !== (placing.face ?? "front"), SLOT - 2, placing.ruHeight * U_PX - 1)}
                x={SLOT_X + 3.5}
                y={uTop(totalU, placedU + placing.ruHeight - 1) + 3}
                width={SLOT - 7}
                height={placing.ruHeight * U_PX - 6}
                preserveAspectRatio="none"
              />
              <NameLabel name={placing.name} y={uTop(totalU, placedU + placing.ruHeight - 1)} />
            </>
          ) : (
            <text x={SLOT_X + 8} y={uTop(totalU, placedU + placing.ruHeight - 1) + U_PX / 2 + 3.5} fontSize={10} fill={placedConflict ? "#8f1f12" : throughRack(placing, face) ? "#333a41" : "#ffffff"}>
              {placing.name}
            </text>
          )}
        </g>
      ) : null}

      {hover && placing && hover.u !== placedU ? (
        <g pointerEvents="none">
          <rect
            x={SLOT_X + 1}
            y={uTop(totalU, hover.u + placing.ruHeight - 1) + 0.5}
            width={SLOT - 2}
            height={placing.ruHeight * U_PX - 1}
            fill={hover.conflict ? "rgb(211 55 36 / 0.25)" : "rgb(0 128 74 / 0.22)"}
            stroke={hover.conflict ? LEVEL_COLOR.crit : LEVEL_COLOR.ok}
            strokeWidth={2}
            strokeDasharray="4 3"
          />
          <text x={SLOT_X + 8} y={uTop(totalU, hover.u + placing.ruHeight - 1) + U_PX / 2 + 3.5} fontSize={10} fontWeight={700} fill={hover.conflict ? "#8f1f12" : "#00502e"}>
            {hover.conflict ?? (placing.ruHeight > 1 ? `U${hover.u}–${hover.u + placing.ruHeight - 1}` : `U${hover.u}`)}
          </text>
        </g>
      ) : null}

      {ghost ? (
        <g pointerEvents="none">
          <rect
            x={SLOT_X + 1}
            y={uTop(totalU, ghost.u + drag!.item.ruHeight - 1) + 0.5}
            width={SLOT - 2}
            height={drag!.item.ruHeight * U_PX - 1}
            fill={ghost.conflict ? "rgb(211 55 36 / 0.25)" : "rgb(0 128 74 / 0.22)"}
            stroke={ghost.conflict ? LEVEL_COLOR.crit : LEVEL_COLOR.ok}
            strokeWidth={2}
            strokeDasharray="4 3"
          />
          <text x={SLOT_X + 8} y={uTop(totalU, ghost.u + drag!.item.ruHeight - 1) + U_PX / 2 + 3.5} fontSize={10} fontWeight={700} fill={ghost.conflict ? "#8f1f12" : "#00502e"}>
            {`U${ghost.u}  ${drag!.item.name}`}
          </text>
        </g>
      ) : null}

      {strips.map(({ s, items }) => {
        const x0 = s === "left" ? NUM + 2 : ELEVATION_WIDTH - NUM - 2 - STRIP;
        const w = items.length ? STRIP / items.length : STRIP;
        return items.map((i, n) => (
          <g key={i.id} role="link" tabIndex={0} aria-label={`${i.name}, zero-U ${i.zeroUSide ?? "left"}`} opacity={pale(i.id) ? 0.4 : 1} {...hoverOn(i.id)} style={{ cursor: "pointer" }} onClick={() => onOpen?.(i)} onKeyDown={(e) => e.key === "Enter" && onOpen?.(i)}>
            <title>{`${i.name}  ${classLabel(i.itemClass)}  zero-U ${i.zeroUSide ?? "left"}`}</title>
            <rect
              x={x0 + n * w + 1}
              y={TOP + 2}
              width={w - 2}
              height={height - 4}
              fill={i.id === highlightId ? (w < 10 ? PRIMARY : classColor(i.itemClass)) : i.status === "planned" ? PLANNED.fill : classColor(i.itemClass)}
              stroke={i.id === highlightId || i.status === "planned" ? PRIMARY : "rgb(0 0 0 / 0.35)"}
              strokeDasharray={i.id !== highlightId && i.status === "planned" ? PLANNED.dash : undefined}
              strokeWidth={i.id === highlightId ? 2.5 : i.status === "planned" ? 2 : 1}
            />
            {art ? <image href={art.powerStripPicture(w - 2, height - 4)} x={x0 + n * w + 1} y={TOP + 2} width={w - 2} height={height - 4} preserveAspectRatio="none" opacity={i.status === "planned" ? 0.45 : 1} pointerEvents="none" /> : null}
            {art && w >= 10 ? (
              <rect x={x0 + n * w + 2} y={TOP + height / 2 - (i.name.length * 5.2 + 8) / 2} width={w - 4} height={i.name.length * 5.2 + 8} fill="#0b0d0f" pointerEvents="none" />
            ) : null}
            {w >= 10 ? (
              <text
                transform={`translate(${x0 + n * w + w / 2 + 3}, ${TOP + height / 2}) rotate(-90)`}
                textAnchor="middle"
                fontSize={9}
                fill={!art && i.id !== highlightId && i.status === "planned" ? PLANNED.ink : "#ffffff"}
                pointerEvents="none"
              >
                {i.name}
              </text>
            ) : null}
          </g>
        ));
      })}
      {strips.map(({ s, items }) => {
        const chosen = items.length > 1 ? items.find((i) => i.id === highlightId) : undefined;
        return chosen ? <StripLabel key={s} name={chosen.name} side={s} y={TOP + height / 2} /> : null;
      })}
      {sensor && sensor.position.startsWith("rear") === (face === "back") ? <SensorMark {...sensor} height={height} /> : null}
    </svg>
  );
}
