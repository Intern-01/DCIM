import { mdiChevronDown, mdiChevronLeft, mdiChevronRight, mdiChevronUp, mdiHome, mdiMinus, mdiPlus, mdiRotate360 } from "@mdi/js";
import { Edges } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode, Ref, RefObject } from "react";
import { BufferGeometry, Color, Float32BufferAttribute, SRGBColorSpace, TextureLoader, Vector3 } from "three";
import type { Mesh, MeshBasicMaterial, Texture } from "three";

import { classColor, classLabel } from "@/shared/itemClasses";
import { LEVEL_COLOR, LEVEL_TEXT, levelFor } from "@/shared/thresholds";
import { Button } from "@/shared/ui/Button";
import { Icon } from "@/shared/ui/Icon";

import type { Scene, SceneObject } from "../api";
import { backgroundSizeM } from "../background";
import { alarmLevel, objectLevel, rackValueText } from "../colours";
import type { ColourMode, ModeThresholds } from "../colours";
import { heatmapCanvas } from "../heatmap";
import type { HeatPoint, HeatmapKind } from "../heatmap";
import { fitDistance, floorSize, liveLines, MAX_POLAR_DEG, objectBox, presetAngles, rackRows, sensorPoint, VIEW_PRESETS } from "../scene3d";
import type { Box3, LiveLine } from "../scene3d";
import { edgeLabelsTexture, heatTexture, northTexture, topLabelTexture } from "../three/labels";
import { OrbitRig } from "../three/OrbitRig";
import type { RigApi } from "../three/OrbitRig";

const FOV = 38;
const INK = "#14191e";
const HALF_PI = Math.PI / 2;

function useDisposable<T extends { dispose: () => void } | null>(value: T): T {
  useEffect(() => () => value?.dispose(), [value]);
  return value;
}

/** Room drawing as a texture; null until it has loaded. */
function useDrawing(url: string | null): Texture | null {
  const [loaded, setLoaded] = useState<{ url: string; texture: Texture } | null>(null);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!url) return;
    let live = true;
    let made: Texture | null = null;
    new TextureLoader().load(url, (texture) => {
      texture.colorSpace = SRGBColorSpace;
      made = texture;
      if (!live) return texture.dispose();
      setLoaded({ url, texture });
      invalidate();
    });
    return () => {
      live = false;
      made?.dispose();
    };
  }, [url, invalidate]);
  return loaded && loaded.url === url ? loaded.texture : null;
}

interface FloorProps {
  scene: Scene;
  heatmap: HeatmapKind;
  backgroundUrl: string | null;
  onClear: () => void;
}

/** Floor slab, tile lines, room drawing, heatmap, edge labels and the north arrow. */
function Floor({ scene, heatmap, backgroundUrl, onClear }: FloorProps) {
  const { grid } = scene;
  const { width, depth } = floorSize(grid);
  const tile = grid.tileSizeM;

  const lines = useDisposable(
    useMemo(() => {
      const points: number[] = [];
      for (let c = 0; c <= grid.cols; c++) points.push(c * tile - width / 2, 0, -depth / 2, c * tile - width / 2, 0, depth / 2);
      for (let r = 0; r <= grid.rows; r++) points.push(-width / 2, 0, r * tile - depth / 2, width / 2, 0, r * tile - depth / 2);
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
      return geometry;
    }, [grid.cols, grid.rows, tile, width, depth]),
  );

  const heat = useDisposable(
    useMemo(() => {
      if (heatmap === "off") return null;
      const points: HeatPoint[] = [];
      for (const o of scene.objects) {
        if (!o.sensor) continue;
        const value = heatmap === "temperature" ? o.sensor.temperatureC : o.sensor.humidityPct;
        if (value !== null && value !== undefined) points.push({ x: o.sensor.x, y: o.sensor.y, value });
      }
      const canvas = heatmapCanvas(points, grid.cols, grid.rows, heatmap);
      return canvas ? heatTexture(canvas) : null;
    }, [heatmap, scene.objects, grid.cols, grid.rows]),
  );

  const drawing = useDrawing(backgroundUrl);
  const drawingSize = drawing ? backgroundSizeM(grid, scene.background, { width: (drawing.image as HTMLImageElement).width, height: (drawing.image as HTMLImageElement).height }) : null;

  const columns = useDisposable(useMemo(() => edgeLabelsTexture(grid.columnLabels, "columns"), [grid.columnLabels]));
  const rows = useDisposable(useMemo(() => edgeLabelsTexture(grid.rowLabels, "rows"), [grid.rowLabels]));
  const north = useDisposable(useMemo(() => northTexture(), []));

  return (
    <group>
      <mesh position={[0, -0.04, 0]} receiveShadow>
        <boxGeometry args={[width + 0.3, 0.08, depth + 0.3]} />
        <meshStandardMaterial color="#c6ccd3" roughness={0.9} />
      </mesh>
      <mesh rotation={[-HALF_PI, 0, 0]} position={[0, 0.001, 0]} receiveShadow onClick={(e) => e.delta < 5 && onClear()}>
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial color="#f4f5f7" roughness={0.95} />
      </mesh>
      {drawing && drawingSize ? (
        <mesh rotation={[-HALF_PI, 0, 0]} position={[-width / 2 + drawingSize.widthM / 2, 0.003, -depth / 2 + drawingSize.heightM / 2]}>
          <planeGeometry args={[drawingSize.widthM, drawingSize.heightM]} />
          <meshBasicMaterial map={drawing} transparent opacity={scene.background?.opacity ?? 0.5} depthWrite={false} toneMapped={false} />
        </mesh>
      ) : null}
      {heat ? (
        <mesh rotation={[-HALF_PI, 0, 0]} position={[0, 0.005, 0]}>
          <planeGeometry args={[width, depth]} />
          <meshBasicMaterial map={heat} transparent opacity={0.78} depthWrite={false} toneMapped={false} />
        </mesh>
      ) : null}
      <lineSegments geometry={lines} position={[0, 0.007, 0]}>
        <lineBasicMaterial color={heat ? "#ffffff" : "#c3c9d0"} transparent opacity={heat ? 0.55 : 1} />
      </lineSegments>

      <mesh rotation={[-HALF_PI, 0, 0]} position={[0, 0.002, -depth / 2 - 0.45]}>
        <planeGeometry args={[width, tile]} />
        <meshBasicMaterial map={columns} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh rotation={[-HALF_PI, 0, 0]} position={[-width / 2 - 0.45, 0.002, 0]}>
        <planeGeometry args={[tile, depth]} />
        <meshBasicMaterial map={rows} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh rotation={[-HALF_PI, 0, 0]} position={[-width / 2 - 1.3, 0.002, -depth / 2 - 1.3]}>
        <planeGeometry args={[0.9, 0.9]} />
        <meshBasicMaterial map={north} transparent depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

interface EquipmentProps {
  o: SceneObject;
  box: Box3;
  color: string;
  ink: string;
  value: string;
  /** Not in the isolated row: drawn as a faint outline. */
  faded: boolean;
  selected: boolean;
  hovered: boolean;
  onHover: (id: number | null) => void;
  onPick: (o: SceneObject) => void;
}

/** A rack or a piece of floor equipment: a box of the model's size with its front marked and its name on top. */
const Equipment = memo(function Equipment({ o, box, color, ink, value, faded, selected, hovered, onHover, onPick }: EquipmentProps) {
  const turned = o.rotationDeg === 90 || o.rotationDeg === 270;
  const across = (turned ? box.depth : box.width) - 0.06;
  const deep = (turned ? box.width : box.depth) - 0.06;
  const planned = o.status !== "installed";
  const alarm = alarmLevel(o);
  const front = useMemo(() => `#${new Color(color).multiplyScalar(0.62).getHexString()}`, [color]);
  const edge = useMemo(() => `#${new Color(color).multiplyScalar(0.4).getHexString()}`, [color]);
  const label = useDisposable(useMemo(() => (faded ? null : topLabelTexture(o.name, value, across, deep, ink)), [faded, o.name, value, across, deep, ink]));
  // A faded rack keeps only its outline: see-through faces would pile up into a solid block along a row.
  const opacity = faded ? 0 : planned ? 0.45 : 1;

  return (
    <group
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        onHover(o.id);
      }}
      onPointerOut={() => onHover(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        if (e.delta < 5) onPick(o);
      }}
    >
      <group position={[box.x, 0, box.z]} rotation={[0, box.rotationY, 0]}>
        <mesh position={[0, box.height / 2, 0]} castShadow={opacity === 1} receiveShadow={opacity === 1}>
          <boxGeometry args={[box.width - 0.02, box.height, box.depth - 0.02]} />
          {/* keyed: three.js compiles "opaque" into the shader, so a material cannot change to see-through in place */}
          <meshStandardMaterial key={opacity < 1 ? "clear" : "solid"} color={color} roughness={0.78} metalness={0.05} transparent={opacity < 1} opacity={opacity} depthWrite={opacity === 1} />
          <Edges threshold={15} color={selected || hovered ? INK : edge} lineWidth={selected ? 2.6 : hovered ? 1.8 : 1} transparent={faded} opacity={faded ? 0.3 : 1} />
        </mesh>
        {alarm && !faded ? <AlarmHalo box={box} color={LEVEL_COLOR[alarm]} /> : null}
        {opacity === 1 ? (
          <mesh position={[0, box.height * 0.5, box.depth / 2 - 0.004]}>
            <planeGeometry args={[box.width * 0.84, box.height * 0.9]} />
            <meshStandardMaterial color={front} roughness={0.9} />
          </mesh>
        ) : null}
      </group>
      {label ? (
        <mesh rotation={[-HALF_PI, 0, 0]} position={[box.x, box.height + 0.004, box.z]}>
          <planeGeometry args={[across, deep]} />
          <meshBasicMaterial map={label} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      ) : null}
      {selected ? (
        <mesh rotation={[-HALF_PI, 0, 0]} position={[box.x, 0.009, box.z]}>
          <planeGeometry args={[across + 0.24, deep + 0.24]} />
          <meshBasicMaterial color={INK} toneMapped={false} />
        </mesh>
      ) : null}
    </group>
  );
});

interface PinProps {
  o: SceneObject;
  point: { x: number; y: number; z: number };
  color: string;
  selected: boolean;
  hovered: boolean;
  onHover: (id: number | null) => void;
  onPick: (o: SceneObject) => void;
}

/** The scene renders on demand; an alarm asks for about 15 frames a second while it is shown, so its pulse moves. */
function usePulseFrames() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const t = window.setInterval(() => invalidate(), 66);
    return () => window.clearInterval(t);
  }, [invalidate]);
}

/** Red (or amber) glow around equipment with an active alarm: a see-through shell that pulses, and coloured edges. */
function AlarmHalo({ box, color }: { box: Box3; color: string }) {
  usePulseFrames();
  const material = useRef<MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    if (material.current) material.current.opacity = 0.14 + 0.24 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 2 * Math.PI * 0.9));
  });
  return (
    <mesh position={[0, box.height / 2 + 0.01, 0]} renderOrder={2}>
      <boxGeometry args={[box.width + 0.07, box.height + 0.05, box.depth + 0.07]} />
      <meshBasicMaterial ref={material} color={color} transparent opacity={0.3} depthWrite={false} toneMapped={false} />
      <Edges threshold={15} color={color} lineWidth={2.4} />
    </mesh>
  );
}

/** Ring that grows and fades around an alarming sensor ball. */
function PinPulse({ y, color }: { y: number; color: string }) {
  usePulseFrames();
  const mesh = useRef<Mesh>(null);
  useFrame(({ clock }) => {
    const m = mesh.current;
    if (!m) return;
    const t = (clock.elapsedTime * 0.9) % 1;
    m.scale.setScalar(1 + 1.6 * t);
    (m.material as MeshBasicMaterial).opacity = 0.65 * (1 - t);
  });
  return (
    <mesh ref={mesh} position={[0, y, 0]}>
      <sphereGeometry args={[0.08, 20, 14]} />
      <meshBasicMaterial color={color} transparent opacity={0.6} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/** A sensor: a ball at its mounting height. Room sensors stand on a stem and carry their reading. An alarming sensor pulses. */
const SensorPin = memo(function SensorPin({ o, point, color: valueColor, selected, hovered, onHover, onPick }: PinProps) {
  const free = o.sensor?.cabinetId === null || o.sensor?.cabinetId === undefined;
  const alarm = alarmLevel(o);
  const color = alarm ? LEVEL_COLOR[alarm] : valueColor;
  return (
    <group
      position={[point.x, 0, point.z]}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        onHover(o.id);
      }}
      onPointerOut={() => onHover(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        if (e.delta < 5) onPick(o);
      }}
    >
      {free ? (
        <mesh position={[0, point.y / 2, 0]}>
          <cylinderGeometry args={[0.012, 0.012, point.y, 8]} />
          <meshStandardMaterial color="#59636d" roughness={0.6} />
        </mesh>
      ) : null}
      <mesh position={[0, point.y, 0]} scale={selected || hovered ? 1.35 : 1}>
        <sphereGeometry args={[0.075, 20, 14]} />
        <meshStandardMaterial color={color} roughness={0.45} emissive={color} emissiveIntensity={0.25} />
      </mesh>
      <mesh position={[0, point.y, 0]} scale={selected || hovered ? 1.35 : 1}>
        <sphereGeometry args={[0.092, 20, 14]} />
        <meshBasicMaterial color={selected ? INK : "#ffffff"} side={1} toneMapped={false} />
      </mesh>
      {alarm ? <PinPulse y={point.y} color={LEVEL_COLOR[alarm]} /> : null}
    </group>
  );
});

interface TagSpot {
  id: number;
  x: number;
  y: number;
  z: number;
  content: ReactNode;
}

/** Keeps the value tags (ordinary page elements over the canvas) on their objects as the camera moves. */
function TagProjector({ spots, nodes }: { spots: ReadonlyArray<TagSpot>; nodes: RefObject<Map<number, HTMLElement>> }) {
  const invalidate = useThree((s) => s.invalidate);
  const point = useMemo(() => new Vector3(), []);
  useEffect(() => invalidate(), [spots, invalidate]);
  useFrame(({ camera, size }) => {
    for (const spot of spots) {
      const el = nodes.current.get(spot.id);
      if (!el) continue;
      point.set(spot.x, spot.y, spot.z).project(camera);
      const visible = point.z < 1 && Math.abs(point.x) < 1.15 && Math.abs(point.y) < 1.15;
      el.style.display = visible ? "flex" : "none";
      if (visible) el.style.transform = `translate3d(${(((point.x + 1) / 2) * size.width).toFixed(1)}px, ${(((1 - point.y) / 2) * size.height).toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
  });
  return null;
}

function TagLines({ name, lines }: { name: string; lines: ReadonlyArray<LiveLine> }) {
  return (
    <>
      <b>{name}</b>
      {lines.map((l) => (
        <span key={l.label} className={l.bad ? "bad" : undefined}>
          <i>{l.label}</i>
          {l.value}
        </span>
      ))}
    </>
  );
}

/** Camera rig sized to the room: the default distance shows the whole floor. */
function RoomRig({ ref, width, depth, spin }: { ref: Ref<RigApi>; width: number; depth: number; spin: boolean }) {
  const get = useThree((s) => s.get);
  const distance = useMemo(() => {
    const { size } = get();
    return fitDistance(Math.hypot(width, depth) / 2 + 0.6, FOV, size.width / Math.max(size.height, 1)) * 0.85;
  }, [get, width, depth]);
  const home = presetAngles("iso");
  return <OrbitRig ref={ref} target={[0, 0.5, 0]} distance={distance} azimuthDeg={home.azimuthDeg} polarDeg={home.polarDeg} maxPolarDeg={MAX_POLAR_DEG} spin={spin} />;
}

export interface Floor3DProps {
  ref?: Ref<RigApi>;
  scene: Scene;
  mode: ColourMode;
  thresholds: ModeThresholds;
  heatmap: HeatmapKind;
  showSensors: boolean;
  backgroundUrl: string | null;
  selectedId: number | null;
  onSelect: (o: SceneObject | null) => void;
  /** Click on a rack or a sensor: the page opens the rack pop-up or the trend. */
  onOpen: (o: SceneObject) => void;
  /** Racks fed by the selected power source: outlined; other racks faint. */
  fed?: ReadonlySet<number> | null;
}

/** 3D view of a room. Left-drag turns it, right-drag or Shift-drag pans, the wheel zooms; the pad and the view buttons do the same. */
export default function Floor3D({ ref, scene, mode, thresholds, heatmap, showSensors, backgroundUrl, selectedId, onSelect, onOpen, fed = null }: Floor3DProps) {
  const { grid } = scene;
  const { width, depth } = floorSize(grid);
  const rig = useRef<RigApi>(null);
  const tip = useRef<HTMLDivElement>(null);
  const tagNodes = useRef(new Map<number, HTMLElement>());
  const [hoverId, setHoverId] = useState<number | null>(null);
  const [spin, setSpin] = useState(false);
  const [row, setRow] = useState("");

  useImperativeHandle(ref, () => ({
    goTo: (...a) => rig.current?.goTo(...a),
    orbit: (...a) => rig.current?.orbit(...a),
    zoom: (...a) => rig.current?.zoom(...a),
  }));

  const rows = useMemo(() => rackRows(scene.objects), [scene.objects]);
  const activeRow = rows.includes(row) ? row : "";
  const placed = useMemo(() => scene.objects.flatMap((o) => (o.itemClass === "sensor" ? [] : [{ o, box: objectBox(o, grid) }])).filter((p): p is { o: SceneObject; box: Box3 } => p.box !== null), [scene.objects, grid]);
  const pins = useMemo(() => scene.objects.flatMap((o) => (o.sensor ? [{ o, point: sensorPoint(o, grid)! }] : [])), [scene.objects, grid]);
  // Value tags: live values above floor equipment, the reading above room sensors.
  const tags = useMemo(() => {
    const out: TagSpot[] = [];
    for (const { o, box } of placed) {
      if (o.rack) continue;
      const lines = liveLines(o).slice(0, 4);
      if (lines.length > 0) out.push({ id: o.id, x: box.x, y: box.height + 0.1, z: box.z, content: <TagLines name={o.name} lines={lines} /> });
    }
    if (showSensors) {
      for (const { o, point } of pins) {
        const reading = o.sensor?.temperatureC;
        if (o.sensor?.cabinetId == null && reading != null) out.push({ id: o.id, x: point.x, y: point.y + 0.14, z: point.z, content: `${reading.toFixed(1)}°` });
      }
    }
    return out;
  }, [placed, pins, showSensors]);
  const hovered = hoverId === null ? null : (scene.objects.find((o) => o.id === hoverId) ?? null);

  const pick = useCallback(
    (o: SceneObject) => {
      onSelect(o);
      if (o.rack || o.sensor) onOpen(o);
    },
    [onSelect, onOpen],
  );
  const clear = useCallback(() => onSelect(null), [onSelect]);
  const view = (preset: (typeof VIEW_PRESETS)[number]["value"]) => {
    setSpin(false);
    const a = presetAngles(preset);
    rig.current?.goTo(a.azimuthDeg, a.polarDeg);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const r = rig.current;
    if (!r || e.target !== e.currentTarget) return;
    const action: Record<string, () => void> = {
      ArrowLeft: () => r.orbit(-15, 0),
      ArrowRight: () => r.orbit(15, 0),
      ArrowUp: () => r.orbit(0, -10),
      ArrowDown: () => r.orbit(0, 10),
      "+": () => r.zoom(0.8),
      "=": () => r.zoom(0.8),
      "-": () => r.zoom(1.25),
      Home: () => view("iso"),
    };
    const run = action[e.key];
    if (run) {
      e.preventDefault();
      run();
    }
  };

  const tipLines = hovered ? liveLines(hovered) : [];

  return (
    <div
      className="view3d"
      tabIndex={0}
      role="application"
      aria-label={`${scene.roomName} 3D view`}
      style={{ cursor: hovered ? "pointer" : "grab" }}
      onKeyDown={onKeyDown}
      onPointerMove={(e) => {
        const el = tip.current;
        if (!el) return;
        const bounds = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - bounds.left;
        const y = e.clientY - bounds.top;
        el.style.left = `${x > bounds.width - 230 ? x - 14 - el.offsetWidth : x + 14}px`;
        el.style.top = `${y > bounds.height - 150 ? y - 10 - el.offsetHeight : y + 14}px`;
      }}
    >
      <Canvas shadows flat frameloop="demand" dpr={[1, 2]} camera={{ fov: FOV, near: 0.1, far: 600 }} gl={{ antialias: true, preserveDrawingBuffer: true }} onPointerMissed={clear}>
        <color attach="background" args={["#eef1f5"]} />
        <hemisphereLight args={["#ffffff", "#d5dae0", 1.5]} />
        <directionalLight position={[width * 0.9 + 4, 7, -depth * 0.4]} intensity={0.55} />
        <directionalLight position={[-width * 0.3, 5, -depth * 0.9 - 4]} intensity={0.35} />
        <directionalLight
          position={[-width * 0.45, Math.max(width, depth) * 1.1 + 6, depth * 0.8 + 4]}
          intensity={1.25}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-bias={-0.0005}
          shadow-camera-left={-(Math.max(width, depth) / 2 + 3)}
          shadow-camera-right={Math.max(width, depth) / 2 + 3}
          shadow-camera-top={Math.max(width, depth) / 2 + 3}
          shadow-camera-bottom={-(Math.max(width, depth) / 2 + 3)}
          shadow-camera-far={Math.max(width, depth) * 4 + 30}
        />
        <RoomRig ref={rig} width={width} depth={depth} spin={spin} />
        <Floor scene={scene} heatmap={heatmap} backgroundUrl={backgroundUrl} onClear={clear} />
        {placed.map(({ o, box }) => {
          const level = objectLevel(o, mode, thresholds);
          return (
            <Equipment
              key={o.id}
              o={o}
              box={box}
              color={level ? LEVEL_COLOR[level] : classColor(o.itemClass)}
              ink={level ? LEVEL_TEXT[level] : "#ffffff"}
              value={rackValueText(o, mode)}
              faded={(activeRow !== "" && Boolean(o.rack) && o.rack?.rowName !== activeRow) || (fed !== null && Boolean(o.rack) && !fed.has(o.id))}
              selected={o.id === selectedId}
              hovered={o.id === hoverId || Boolean(fed?.has(o.id))}
              onHover={setHoverId}
              onPick={pick}
            />
          );
        })}
        {showSensors
          ? pins.map(({ o, point }) => (
              <SensorPin
                key={o.id}
                o={o}
                point={point}
                color={LEVEL_COLOR[levelFor(o.sensor!.temperatureC, thresholds.temperature)]}
                selected={o.id === selectedId}
                hovered={o.id === hoverId}
                onHover={setHoverId}
                onPick={pick}
              />
            ))
          : null}
        <TagProjector spots={tags} nodes={tagNodes} />
      </Canvas>

      <div className="tags3d">
        {tags.map((t) => (
          <div
            key={t.id}
            className={typeof t.content === "string" ? "tag3d tag3d-pin" : "tag3d"}
            style={{ display: "none" }}
            ref={(el) => {
              if (el) tagNodes.current.set(t.id, el);
              else tagNodes.current.delete(t.id);
            }}
          >
            {t.content}
          </div>
        ))}
      </div>

      <div className="view3d-bar">
        <div className="btn-group" role="group" aria-label="View">
          {VIEW_PRESETS.map((p) => (
            <Button key={p.value} size="sm" onClick={() => view(p.value)}>
              {p.label}
            </Button>
          ))}
        </div>
        <Button size="sm" icon={mdiRotate360} active={spin} onClick={() => setSpin((s) => !s)}>
          360°
        </Button>
        {rows.length > 1 ? (
          <label className="view3d-row">
            Row
            <select className="form-control auto" value={activeRow} onChange={(e) => setRow(e.target.value)}>
              <option value="">All</option>
              {rows.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div className="navpad" role="group" aria-label="Camera">
        <span />
        <button type="button" className="btn btn-sm" title="Tilt up" aria-label="Tilt up" onClick={() => rig.current?.orbit(0, -10)}>
          <Icon path={mdiChevronUp} size={16} />
        </button>
        <button type="button" className="btn btn-sm" title="Zoom in" aria-label="Zoom in" onClick={() => rig.current?.zoom(0.8)}>
          <Icon path={mdiPlus} size={16} />
        </button>
        <button type="button" className="btn btn-sm" title="Turn left" aria-label="Turn left" onClick={() => rig.current?.orbit(-15, 0)}>
          <Icon path={mdiChevronLeft} size={16} />
        </button>
        <button type="button" className="btn btn-sm" title="Home" aria-label="Home" onClick={() => view("iso")}>
          <Icon path={mdiHome} size={16} />
        </button>
        <button type="button" className="btn btn-sm" title="Turn right" aria-label="Turn right" onClick={() => rig.current?.orbit(15, 0)}>
          <Icon path={mdiChevronRight} size={16} />
        </button>
        <span />
        <button type="button" className="btn btn-sm" title="Tilt down" aria-label="Tilt down" onClick={() => rig.current?.orbit(0, 10)}>
          <Icon path={mdiChevronDown} size={16} />
        </button>
        <button type="button" className="btn btn-sm" title="Zoom out" aria-label="Zoom out" onClick={() => rig.current?.zoom(1.25)}>
          <Icon path={mdiMinus} size={16} />
        </button>
      </div>

      <div ref={tip} className="tip3d" hidden={!hovered}>
        {hovered ? (
          <>
            <b>{hovered.name}</b>
            <span>
              <i>{classLabel(hovered.itemClass)}</i>
              {[hovered.makeName, hovered.modelName].filter(Boolean).join(" ")}
            </span>
            {hovered.tiles ? (
              <span>
                <i>Tile</i>
                {hovered.tiles}
              </span>
            ) : hovered.sensor?.cabinetName ? (
              <span>
                <i>Rack</i>
                {hovered.sensor.cabinetName}
              </span>
            ) : null}
            {tipLines.map((l) => (
              <span key={l.label} className={l.bad ? "bad" : undefined}>
                <i>{l.label}</i>
                {l.value}
              </span>
            ))}
          </>
        ) : null}
      </div>
    </div>
  );
}
