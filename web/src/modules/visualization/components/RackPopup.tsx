import { Edges } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import { useQuery } from "@tanstack/react-query";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { Ref } from "react";
import { Link } from "react-router";

import { errorMessage } from "@/shared/api/apiFetch";
import { formatNumber } from "@/shared/format";
import { classColor, classLabel } from "@/shared/itemClasses";
import { levelFor } from "@/shared/thresholds";
import { Button } from "@/shared/ui/Button";
import { Modal } from "@/shared/ui/Modal";
import { Led } from "@/shared/ui/Status";

import { getElevation } from "../api";
import type { Elevation, ElevationItem, SceneObject } from "../api";
import type { ModeThresholds } from "../colours";
import { fitDistance, U_HEIGHT_M } from "../scene3d";
import { slabLabelTexture } from "../three/labels";
import { OrbitRig } from "../three/OrbitRig";
import type { RigApi } from "../three/OrbitRig";

const FOV = 32;
const FRAME = "#2a3036";
/** Height of the plinth below U1 and of the roof above the top U. */
const BASE = 0.09;
const RAIL_WIDTH = 0.4826;
const SLAB_DEPTH: Record<string, number> = { server: 0.72, storage: 0.78, network: 0.38, passive: 0.05, rack_pdu: 0.14, ups: 0.7 };

interface SlabProps {
  item: ElevationItem;
  depth: number;
  active: boolean;
  onActive: (id: number | null) => void;
}

/** One rack-mounted item: a slab at its U, as deep as its class usually is, with its name on the mounting face. */
const Slab = memo(function Slab({ item, depth, active, onActive }: SlabProps) {
  const height = item.ruHeight * U_HEIGHT_M - 0.004;
  const usable = depth - 0.14;
  const deep = item.face === "both" ? usable : Math.min(SLAB_DEPTH[item.itemClass] ?? 0.5, usable);
  const back = item.face === "back";
  const z = item.face === "both" ? 0 : back ? -usable / 2 + deep / 2 : usable / 2 - deep / 2;
  const y = BASE + (item.uPosition! - 1) * U_HEIGHT_M + (item.ruHeight * U_HEIGHT_M) / 2;
  const planned = item.status !== "installed";
  const color = classColor(item.itemClass);
  const label = useMemo(() => slabLabelTexture(item.name, RAIL_WIDTH * 0.9, height * 0.82), [item.name, height]);
  useEffect(() => () => label.dispose(), [label]);

  return (
    <group
      position={[0, y, z]}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        onActive(item.id);
      }}
      onPointerOut={() => onActive(null)}
    >
      <mesh>
        <boxGeometry args={[RAIL_WIDTH - 0.03, height, deep]} />
        <meshStandardMaterial color={color} roughness={0.7} metalness={0.1} emissive={active ? "#ffffff" : "#000000"} emissiveIntensity={active ? 0.22 : 0} transparent={planned} opacity={planned ? 0.45 : 1} />
        <Edges threshold={15} color={active ? "#ffffff" : "#1b2126"} lineWidth={active ? 2 : 1} />
      </mesh>
      <mesh position={[0, 0, back ? -deep / 2 - 0.002 : deep / 2 + 0.002]} rotation={[0, back ? Math.PI : 0, 0]}>
        <planeGeometry args={[RAIL_WIDTH * 0.9, height * 0.82]} />
        <meshBasicMaterial map={label} transparent depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
});

interface RackModelProps {
  ref: Ref<RigApi>;
  data: Elevation;
  width: number;
  depth: number;
  activeId: number | null;
  onActive: (id: number | null) => void;
}

/** The rack as a frame with its items inside; drag turns it to any angle. */
function RackModel({ ref, data, width, depth, activeId, onActive }: RackModelProps) {
  const height = BASE * 2 + data.totalU * U_HEIGHT_M;
  const get = useThree((s) => s.get);
  const distance = useMemo(() => {
    const { size } = get();
    return fitDistance(Math.hypot(height, depth, width) / 2, FOV, size.width / Math.max(size.height, 1)) * 1.02;
  }, [get, height, depth, width]);
  const post = 0.045;
  const corners: Array<[number, number]> = [
    [-width / 2 + post / 2, -depth / 2 + post / 2],
    [width / 2 - post / 2, -depth / 2 + post / 2],
    [-width / 2 + post / 2, depth / 2 - post / 2],
    [width / 2 - post / 2, depth / 2 - post / 2],
  ];
  const strips = data.zeroU.map((item, i) => ({ item, side: item.zeroUSide === "right" || (item.zeroUSide === null && i % 2 === 1) ? 1 : -1 }));

  return (
    <>
      <color attach="background" args={["#f4f5f7"]} />
      <hemisphereLight args={["#ffffff", "#aab2bb", 1.35]} />
      <directionalLight position={[2.5, 4, 3.5]} intensity={1.3} />
      <directionalLight position={[-2.5, 3, -3.5]} intensity={0.7} />
      <OrbitRig ref={ref} target={[0, height / 2, 0]} distance={distance} azimuthDeg={28} polarDeg={76} maxPolarDeg={170} enablePan={false} />

      {corners.map(([x, z]) => (
        <mesh key={`${x}:${z}`} position={[x, height / 2, z]}>
          <boxGeometry args={[post, height, post]} />
          <meshStandardMaterial color={FRAME} roughness={0.6} metalness={0.3} />
        </mesh>
      ))}
      {[BASE / 2, height - BASE / 2].map((y) => (
        <mesh key={y} position={[0, y, 0]}>
          <boxGeometry args={[width, BASE, depth]} />
          <meshStandardMaterial color={FRAME} roughness={0.6} metalness={0.3} />
        </mesh>
      ))}
      {/* mounting rails, front and back */}
      {[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => (
          <mesh key={`${sx}:${sz}`} position={[(sx * (RAIL_WIDTH + 0.02)) / 2, height / 2, sz * (depth / 2 - 0.075)]}>
            <boxGeometry args={[0.02, height - BASE * 2, 0.012]} />
            <meshStandardMaterial color="#8d959d" roughness={0.5} metalness={0.5} />
          </mesh>
        )),
      )}
      {/* side panels, see-through */}
      {[-1, 1].map((sx) => (
        <mesh key={sx} position={[sx * (width / 2 - 0.004), height / 2, 0]}>
          <boxGeometry args={[0.004, height - BASE * 2, depth - post * 2]} />
          <meshStandardMaterial color="#59636d" transparent opacity={0.1} depthWrite={false} />
        </mesh>
      ))}

      {data.items
        .filter((i) => i.uPosition !== null)
        .map((item) => (
          <Slab key={item.id} item={item} depth={depth} active={item.id === activeId} onActive={onActive} />
        ))}

      {strips.map(({ item, side }) => (
        <mesh
          key={item.id}
          position={[side * (width / 2 - 0.085), height / 2, -depth / 2 + 0.12]}
          onPointerOver={(e: ThreeEvent<PointerEvent>) => {
            e.stopPropagation();
            onActive(item.id);
          }}
          onPointerOut={() => onActive(null)}
        >
          <boxGeometry args={[0.055, (height - BASE * 2) * 0.86, 0.05]} />
          <meshStandardMaterial color={classColor(item.itemClass)} roughness={0.7} emissive={item.id === activeId ? "#ffffff" : "#000000"} emissiveIntensity={item.id === activeId ? 0.22 : 0} />
          <Edges threshold={15} color={item.id === activeId ? "#ffffff" : "#1b2126"} lineWidth={item.id === activeId ? 2 : 1} />
        </mesh>
      ))}
    </>
  );
}

function uText(i: ElevationItem): string {
  if (i.uPosition === null) return i.zeroUSide ? `0U ${i.zeroUSide}` : "—";
  return i.ruHeight > 1 ? `${i.uPosition}–${i.uPosition + i.ruHeight - 1}` : String(i.uPosition);
}

interface RackPopupProps {
  rack: SceneObject;
  thresholds: ModeThresholds;
  onClose: () => void;
}

/** Rack pop-up: item list and summary on the left, the rack in 3D on the right. */
export default function RackPopup({ rack, thresholds, onClose }: RackPopupProps) {
  const rig = useRef<RigApi>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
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

  return (
    <Modal open onClose={onClose} title={`${rack.name}${r?.rowName ? `  Row ${r.rowName}` : ""}${rack.tiles ? `  ${rack.tiles}` : ""}`} width={1060}>
      <div className="grid h-[610px] grid-cols-[410px_minmax(0,1fr)] gap-[15px]">
        <div className="flex min-h-0 flex-col gap-3">
          <table className="table table-bordered">
            <tbody>
              <tr>
                <th className="w-[120px]">U used</th>
                <td>
                  <span className="flex items-center gap-2">
                    {usedPct !== null ? <Led level={levelFor(usedPct, thresholds.space)} /> : null}
                    {s ? `${s.usedU} of ${s.totalU} (${Math.round(s.usedPct)} %)` : r ? `${r.usedU} of ${r.totalU}` : "—"}
                  </span>
                </td>
                <th className="w-[84px]">Free</th>
                <td className="num">{s ? `${s.freeU} U` : "—"}</td>
              </tr>
              <tr>
                <th>Power</th>
                <td>
                  <span className="flex items-center gap-2">
                    {powerPct !== null ? <Led level={levelFor(powerPct, thresholds.power)} /> : null}
                    {kw !== null ? `Actual ${formatNumber(kw, 2)}` : s ? `Budget ${formatNumber(s.budgetedW / 1000, 2)}` : "—"}
                    {limit ? ` of ${formatNumber(limit, 1)} kW` : kw !== null || s ? " kW" : ""}
                  </span>
                </td>
                <th>Current</th>
                <td className="num">{s?.measuredAmps != null ? `${formatNumber(s.measuredAmps, 1)} A` : "—"}</td>
              </tr>
              <tr>
                <th>Inlet</th>
                <td>
                  <span className="flex items-center gap-2">
                    {inlet !== null ? <Led level={levelFor(inlet, thresholds.temperature)} /> : null}
                    {inlet !== null ? `${formatNumber(inlet, 1)} °C` : "—"}
                  </span>
                </td>
                <th>Heat</th>
                <td className="num">{s?.measuredBtu != null ? `${formatNumber(s.measuredBtu, 0)} BTU/h` : "—"}</td>
              </tr>
              <tr>
                <th>Weight</th>
                <td>{s?.weightKg != null ? `${formatNumber(s.weightKg, 0)}${s.maxWeightKg ? ` of ${formatNumber(s.maxWeightKg, 0)}` : ""} kg` : "—"}</td>
                <th>Largest gap</th>
                <td className="num">{s ? `${s.largestFreeBlockU} U` : "—"}</td>
              </tr>
            </tbody>
          </table>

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

        <div className="view3d border border-[var(--color-line-soft)]" style={{ cursor: "grab", background: "#f4f5f7" }}>
          {data ? (
            <Canvas flat frameloop="demand" dpr={[1, 2]} camera={{ fov: FOV, near: 0.05, far: 100 }} gl={{ antialias: true, preserveDrawingBuffer: true }}>
              <RackModel ref={rig} data={data} width={rack.widthMm > 0 ? rack.widthMm / 1000 : 0.6} depth={rack.depthMm > 0 ? rack.depthMm / 1000 : 1.2} activeId={activeId} onActive={setActiveId} />
            </Canvas>
          ) : null}
          <div className="view3d-bar">
            <div className="btn-group" role="group" aria-label="Rack view">
              <Button size="sm" onClick={() => rig.current?.goTo(0, 84)}>
                Front
              </Button>
              <Button size="sm" onClick={() => rig.current?.goTo(180, 84)}>
                Back
              </Button>
              <Button size="sm" onClick={() => rig.current?.goTo(90, 84)}>
                Side
              </Button>
              <Button size="sm" onClick={() => rig.current?.goTo(28, 76)}>
                Angle
              </Button>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
