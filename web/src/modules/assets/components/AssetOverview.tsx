import { keepPreviousData, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

import { Rack3D } from "@/modules/visualization/components/Rack3D";
import { Unit3D } from "@/modules/visualization/components/Unit3D";
import { FLOOR_UNITS } from "@/modules/visualization/scene3d";
import { stripSide } from "@/modules/visualization/scene3d";
import type { RigApi } from "@/modules/visualization/three/OrbitRig";
import { useSystemThresholds } from "@/modules/visualization/useSystemThresholds";
import { errorMessage } from "@/shared/api/apiFetch";
import { formatNumber, formatValue, humanize } from "@/shared/format";
import { ButtonGroup } from "@/shared/ui/Button";
import { StatusBadge } from "@/shared/ui/Status";

import { elevationKey, getItemPoints, getRackElevation } from "../api";
import type { Item, RackSummary } from "../api";
import { useAssetPath } from "../useAssetPath";
import { uRange } from "./AssetTable";
import { FactsTable } from "./FactsTable";
import type { Fact } from "./FactsTable";
import { PicturesButton } from "./devicePictures";
import { RackDrawing } from "./RackDrawing";
import type { Face } from "./RackDrawing";
import { summaryRows } from "./RackSummaryTable";
import { ReservationsTable } from "./ReservationsTable";

const FACES: readonly Face[] = ["front", "back"];

type View = Face | "side" | "angle";
const VIEWS: ReadonlyArray<{ value: View; label: string }> = [
  { value: "front", label: "Front" },
  { value: "back", label: "Back" },
  { value: "side", label: "Side" },
  { value: "angle", label: "Angle" },
];

const unit = (value: number | null | undefined, suffix: string) => (value === null || value === undefined ? null : `${formatNumber(value, value % 1 ? 1 : 0)} ${suffix}`);

/** The readings worth a line in the summary, by the role of the point. */
const READINGS: Record<string, string> = {
  pdu_kw: "Power now", ups_output_kw: "Power now", gen_output_kw: "Power now", ups_load_pct: "Load", ups_battery_pct: "Battery", ups_battery_temp: "Battery temp", gen_fuel_pct: "Fuel", gen_engine_temp: "Engine temp",
  server_power_w: "Power now", server_inlet_temp: "Inlet temp", server_cpu_temp: "CPU temp",
  temperature: "Temperature", humidity: "Humidity", crac_supply_temp: "Supply air", crac_return_temp: "Return air",
};
/** Figures of a rack in its summary, and what they are called there; the others are under Power. */
const RACK_FIGURES: Record<string, string> = { "U used": "U used", Free: "Free", "Power actual": "Power", "Inlet max": "Temperature", Weight: "Weight" };

function Summary({ item, rack }: { item: Item; rack: RackSummary | undefined }) {
  const thresholds = useSystemThresholds();
  const isRack = item.itemClass === "cabinet";
  const points = useQuery({ queryKey: ["points", "item", item.id], queryFn: ({ signal }) => getItemPoints(item.id, signal), enabled: !isRack, refetchInterval: 15_000, meta: { silent: true } });
  const readings = (points.data ?? []).filter((p) => p.enabled && READINGS[p.role] && p.lastValue !== null);
  const p = item.power;
  const spot = uRange(item) || (item.zeroUSide ? `${humanize(item.zeroUSide)} side` : item.sensorPosition && item.cabinetId ? humanize(item.sensorPosition) : "");
  const rows: Fact[] = [
    ...(isRack && rack ? summaryRows(rack, thresholds).filter((r) => RACK_FIGURES[r.label]).map((r) => ({ ...r, label: RACK_FIGURES[r.label]! })) : []),
    { label: "Status", value: <StatusBadge status={item.status} /> },
    { label: "Model", value: [item.makeName, item.modelName].filter(Boolean).join(" ") },
    { label: "Position", value: item.cabinetId ? [item.cabinetName, spot].filter(Boolean).join(", ") : null },
    { label: "Rating", value: [unit(p?.ratingKva, "kVA"), unit(p?.ratingKw, "kW"), unit(p?.ratingA, "A")].filter(Boolean).join(" / ") },
    ...readings.map((r) => ({ label: READINGS[r.role]!, value: formatValue(r.lastValue, r.unit, r.unit === "%" || r.unit === "W" ? 0 : 1) })),
    { label: "Budgeted power", value: isRack || readings.some((r) => READINGS[r.role] === "Power now") ? null : unit(item.budgetedW, "W") },
    { label: "Serial number", value: item.serialNo },
  ];
  return <FactsTable label="Summary" rows={rows} />;
}

function Part({ title, tools, children }: { title: string; tools?: ReactNode; children: ReactNode }) {
  return (
    <section className="asset-part">
      <header>
        <h3>{title}</h3>
        {tools}
      </header>
      {children}
    </section>
  );
}

/** The asset in 3D, the front and back of its rack side by side and a short summary. A rack shows everything in it; an asset in a rack shows alone in its cabinet. */
export default function AssetOverview({ item }: { item: Item }) {
  const navigate = useNavigate();
  const assetPath = useAssetPath();
  const rig = useRef<RigApi>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const isRack = item.itemClass === "cabinet";
  const rackId = isRack ? item.id : item.cabinetId;
  const pickedId = isRack ? null : item.id;
  const elevation = useQuery({
    queryKey: elevationKey(rackId ?? 0),
    queryFn: ({ signal }) => getRackElevation(rackId!, signal),
    enabled: rackId !== null,
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
    meta: { silent: true },
  });
  const data = rackId === null ? undefined : elevation.data;

  // Drawn on the front, on the back (vertical PDUs hang there), or not drawn at all (sensors).
  const mounted = data?.items.find((i) => i.id === pickedId);
  const stripIndex = data?.zeroU.findIndex((i) => i.id === pickedId) ?? -1;
  const strip = data?.zeroU[stripIndex];
  const wanted: Face = strip || mounted?.face === "back" ? "back" : "front";
  // a vertical PDU is seen from the other rear corner: the post beside it would hide it
  const backDeg = strip && stripSide(strip, stripIndex) === -1 ? 152 : 208;
  const startDeg = wanted === "back" ? backDeg : 28;
  const [face, setFace] = useState<Face>(wanted);
  const [view, setView] = useState<View>("angle");
  const shownKey = `${item.id}/${wanted}`;
  const [followed, setFollowed] = useState(shownKey);
  if (followed !== shownKey) {
    setFollowed(shownKey);
    setFace(wanted);
    setView("angle");
  }
  useEffect(() => {
    rig.current?.goTo(startDeg, 76);
  }, [item.id, startDeg]);
  const turnTo = (to: View) => {
    setView(to);
    if (to === "side") rig.current?.goTo(90, 84);
    else if (to === "angle") rig.current?.goTo(face === "back" ? backDeg : 28, 76);
    else {
      setFace(to);
      rig.current?.goTo(to === "front" ? 0 : 180, 84);
    }
  };
  const open = (id: number) => void navigate(assetPath(id));

  if (rackId === null) {
    const drawn = FLOOR_UNITS.includes(item.itemClass);
    return (
      <div className={clsx("asset-views", drawn ? "asset-views-unit" : "asset-views-none")}>
        {drawn ? (
          <Part title="3D">
            <div className="asset-3d">
              <Unit3D key={item.id} itemClass={item.itemClass} make={item.makeName} widthMm={item.widthMm} heightMm={item.heightMm} depthMm={item.depthMm} />
            </div>
          </Part>
        ) : null}
        <Part title="Summary">
          <Summary item={item} rack={undefined} />
        </Part>
      </div>
    );
  }
  if (!data) return <div className="table-empty">{elevation.isError ? errorMessage(elevation.error) : "Loading…"}</div>;
  const in3d = isRack || Boolean(mounted ?? strip);
  return (
    <div className={clsx("asset-views", !in3d && "asset-views-flat")}>
      {in3d ? (
        <Part title="3D" tools={<ButtonGroup size="sm" label="View" value={view} onChange={turnTo} options={VIEWS} />}>
          <div className="asset-3d">
            <Rack3D ref={rig} data={data} widthMm={data.widthMm} depthMm={data.depthMm} activeId={activeId ?? pickedId} onActive={setActiveId} onlyId={pickedId} onPick={open} startDeg={startDeg} />
          </div>
        </Part>
      ) : null}
      {FACES.map((f) => (
        <Part key={f} title={humanize(f)} tools={f === "back" ? <PicturesButton /> : null}>
          <RackDrawing
            data={data}
            face={f}
            pickedId={pickedId}
            activeId={activeId}
            onActive={setActiveId}
            onOpen={open}
            onFreeU={(u) => void navigate(assetPath("new", { cabinetId: rackId, u, face: f }))}
          />
        </Part>
      ))}
      <div className="asset-details">
        <Part title="Summary">
          <Summary item={item} rack={data.summary} />
        </Part>
        {isRack ? (
          <Part title="Reserved U">
            <ReservationsTable data={data} />
          </Part>
        ) : null}
      </div>
    </div>
  );
}
