import { keepPreviousData, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { useNavigate } from "react-router";

import { errorMessage } from "@/shared/api/apiFetch";
import { formatNumber, humanize } from "@/shared/format";
import { classColor, classLabel } from "@/shared/itemClasses";
import { ButtonGroup } from "@/shared/ui/Button";
import { StatusBadge } from "@/shared/ui/Status";

import { getRackRow, rackRowKey } from "../api";
import type { Item, RackElevation, RackItem } from "../api";
import { useAssetPath } from "../useAssetPath";
import type { Face } from "./RackDrawing";
import { facesItem, throughRack } from "./RackElevation";

const names = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Place of `size` U from U `from` in a rack, as a share of its height. */
const place = (totalU: number, from: number, size: number): CSSProperties => ({ top: `${((totalU - from - size + 1) / totalU) * 100}%`, height: `${(size / totalU) * 100}%` });

function RackFace({ rack, face }: { rack: RackElevation; face: Face }) {
  const mounted = rack.items.filter((i) => i.uPosition !== null).sort((a, b) => Number(facesItem(a, face)) - Number(facesItem(b, face)));
  // left and right are as seen from the front
  const strips = face === "back" ? rack.zeroU : [];
  return (
    <span className={clsx("row-slot", face)}>
      {strips.map((i) => (
        <span key={i.id} data-item={i.id} className={clsx("row-strip", i.zeroUSide === "right" ? "at-left" : "at-right")} style={{ background: classColor(i.itemClass) }} />
      ))}
      <span className="row-units" style={{ backgroundSize: `100% ${100 / rack.totalU}%` }}>
        {rack.reservations.filter((r) => r.face === face && !r.expired).map((r) => (
          <span key={`r${r.id}`} className="row-reserved" style={place(rack.totalU, r.uFrom, r.uTo - r.uFrom + 1)} />
        ))}
        {mounted.map((i) => {
          const striped = throughRack(i, face);
          const planned = i.status === "planned";
          return (
            <span
              key={i.id}
              data-item={i.id}
              className={clsx("row-device", striped && "striped", planned && "planned", !facesItem(i, face) && "behind")}
              style={{ ...place(rack.totalU, i.uPosition!, i.ruHeight), background: striped || planned ? undefined : classColor(i.itemClass) }}
            >
              <span>{i.name}</span>
            </span>
          );
        })}
      </span>
    </span>
  );
}

/** U numbers beside the first rack, and the name of the line under the racks. It stays when a long row is scrolled. */
function Scale({ units }: { units: number }) {
  const marks = [units, ...Array.from({ length: units }, (_, i) => units - i).filter((u) => u % 5 === 0 && units - u >= 3), 1];
  return (
    <div className="row-rack row-scale" aria-hidden="true">
      <span className="row-name">&nbsp;</span>
      <span className="row-body">
        <span className="row-frame">
          {marks.map((u) => (
            <span key={u} style={{ top: `${((units - u + 0.5) / units) * 100}%` }}>{`${u}U`}</span>
          ))}
        </span>
      </span>
      <span className="row-free">Free</span>
    </div>
  );
}

const KEY = ["server", "network", "storage", "passive", "ups", "rack_pdu"];

/** What the colours and patterns stand for; always the same list. */
function Legend() {
  return (
    <ul className="row-legend" aria-label="Legend">
      {KEY.map((c) => (
        <li key={c}>
          <i style={{ background: classColor(c) }} />
          {classLabel(c)}
        </li>
      ))}
      <li>
        <i className="row-device striped" />
        Full depth
      </li>
      <li>
        <i className="row-device planned" />
        Planned
      </li>
      <li>
        <i className="row-reserved" />
        Reserved
      </li>
    </ul>
  );
}

const position = (i: RackItem) =>
  i.uPosition === null ? (i.zeroUSide ? `${humanize(i.zeroUSide)} side` : "—") : i.ruHeight > 1 ? `U${i.uPosition}–${i.uPosition + i.ruHeight - 1}` : `U${i.uPosition}`;

/** The device pointed at, then its rack; the rack alone where there is no device. The lines are always the same, so the box keeps its size. */
function RackCard({ rack, item, style }: { rack: RackElevation; item: RackItem | undefined; style: CSSProperties }) {
  const s = rack.summary;
  return (
    <div className="row-card" style={style} role="tooltip">
      <table className="table">
        <thead>
          <tr>
            <th colSpan={2}>{item?.name ?? rack.name}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Position</th>
            <td>{item ? position(item) : "—"}</td>
          </tr>
          <tr>
            <th scope="row">Status</th>
            <td>
              <StatusBadge status={item?.status ?? rack.status} />
            </td>
          </tr>
          <tr>
            <th scope="row">Rack</th>
            <td>{rack.name}</td>
          </tr>
          <tr>
            <th scope="row">U used</th>
            <td>{`${s.usedU} / ${s.totalU}`}</td>
          </tr>
          <tr>
            <th scope="row">Largest free</th>
            <td>{`${s.largestFreeBlockU} U`}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

interface Pointed {
  rackId: number;
  itemId: number | null;
  style: CSSProperties;
}

/** All racks of the row this rack stands in, side by side on one floor line. A click opens a rack. */
export function RowView({ item, onOpen }: { item: Item; onOpen: () => void }) {
  const navigate = useNavigate();
  const assetPath = useAssetPath();
  const [face, setFace] = useState<Face>("front");
  const [pointed, setPointed] = useState<Pointed | null>(null);
  const row = useQuery({
    queryKey: rackRowKey(item.id),
    queryFn: ({ signal }) => getRackRow(item.id, signal),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
    meta: { silent: true },
  });
  const racks = useMemo(() => [...(row.data?.racks ?? [])].sort((a, b) => names.compare(a.name, b.name)), [row.data]);
  if (!row.data) return <div className="table-empty">{row.isError ? errorMessage(row.error) : "Loading…"}</div>;

  const tallest = Math.max(...racks.map((r) => r.totalU));
  const lowest = Math.min(...racks.map((r) => r.totalU));
  const pointAt = (rackId: number, itemId: number | null, cell: HTMLElement) => {
    const view = cell.closest<HTMLElement>(".row-view")!.getBoundingClientRect();
    const box = cell.getBoundingClientRect();
    const beside = box.left + box.width / 2 < view.left + view.width / 2 ? { left: box.right - view.left + 6 } : { right: view.right - box.left + 6 };
    setPointed((old) => (old?.rackId === rackId && old.itemId === itemId ? old : { rackId, itemId, style: beside }));
  };
  const shown = pointed && racks.find((r) => r.cabinetId === pointed.rackId);
  return (
    <div className="row-view" onPointerLeave={() => setPointed(null)}>
      <header>
        <h3>{row.data.rowName ? `Row ${row.data.rowName}` : "Racks without a row"}</h3>
        <span className="text-muted">{`${formatNumber(racks.length, 0)} ${racks.length === 1 ? "rack" : "racks"}`}</span>
        <span className="text-muted">{lowest === tallest ? `${tallest}U` : `${lowest}–${tallest}U`}</span>
        <ButtonGroup size="sm" label="Face" value={face} onChange={setFace} options={[{ value: "front", label: "Front" }, { value: "back", label: "Back" }]} />
      </header>
      <div className="row-racks" onScroll={() => setPointed(null)}>
        <Scale units={tallest} />
        {racks.map((r) => (
          <button
            key={r.cabinetId}
            type="button"
            className={clsx("row-rack", r.cabinetId === item.id && "current")}
            aria-label={`${r.name}, ${r.summary.freeU} U free`}
            aria-current={r.cabinetId === item.id ? "true" : undefined}
            onPointerMove={(e) => pointAt(r.cabinetId, Number((e.target as HTMLElement).closest<HTMLElement>("[data-item]")?.dataset.item) || null, e.currentTarget)}
            onFocus={(e) => pointAt(r.cabinetId, null, e.currentTarget)}
            onBlur={() => setPointed(null)}
            onClick={() => {
              onOpen();
              void navigate(assetPath(r.cabinetId));
            }}
          >
            <span className="row-name">{r.name}</span>
            <span className="row-body">
              <span className="row-frame" style={{ height: `${(r.totalU / tallest) * 100}%` }}>
                <RackFace rack={r} face={face} />
              </span>
            </span>
            <span className="row-free">{`${r.summary.freeU}U`}</span>
          </button>
        ))}
      </div>
      <Legend />
      {shown ? <RackCard rack={shown} item={[...shown.items, ...shown.zeroU].find((i) => i.id === pointed.itemId)} style={pointed.style} /> : null}
    </div>
  );
}
