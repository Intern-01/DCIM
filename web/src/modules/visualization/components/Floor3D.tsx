import { mdiChevronDown, mdiChevronLeft, mdiChevronRight, mdiChevronUp, mdiHome, mdiMinus, mdiPlus, mdiRotate360, mdiThermometer } from "@mdi/js";
import { useFrame, useThree } from "@react-three/fiber";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode, Ref, RefObject } from "react";
import { BufferGeometry, Float32BufferAttribute, SRGBColorSpace, TextureLoader, Vector3 } from "three";
import type { ShaderMaterial, Texture } from "three";

import { classLabel } from "@/shared/itemClasses";
import { LEVEL_COLOR, LEVEL_TEXT, stopColor } from "@/shared/thresholds";
import { Button } from "@/shared/ui/Button";
import { Icon } from "@/shared/ui/Icon";

import { getRackFronts } from "../api";
import type { Scene, SceneObject } from "../api";
import { backgroundSizeM } from "../background";
import { objectLevel, rackValueText, sensorLevel, statusLevel } from "../colours";
import type { ColourMode, ModeThresholds } from "../colours";
import { heatAt, heatmapCanvas, heatPoints, heatStops, heatZones, profileAt, rackProfiles, reachCanvas } from "../heatmap";
import type { HeatmapKind } from "../heatmap";
import { fitDistance, floorSize, liveLines, MAX_POLAR_DEG, objectBox, presetAngles, rackRows, sensorPoint, VIEW_PRESETS } from "../scene3d";
import type { Box3, LiveLine } from "../scene3d";
import { DepthRange } from "../three/DepthRange";
import { equipmentPaint, floorTilesTexture } from "../three/faceplates";
import { edgeLabelsTexture, heatTexture, northTexture, reachTexture } from "../three/labels";
import { OrbitRig } from "../three/OrbitRig";
import { RoundedBox } from "../three/RoundedBox";
import type { RigApi } from "../three/OrbitRig";
import { StudioLight } from "../three/StudioLight";
import { WarmCanvas } from "../three/WarmCanvas";

import { FloorAreas } from "./FloorAreas";
import { FloorEquipment, HEAT_LEVELS } from "./FloorEquipment";
import type { EquipmentLook } from "./FloorEquipment";
import { FLOOR_ORDER, PAINT } from "./floorOrder";
import { FloorVents } from "./FloorVents";
import { HeatKey } from "./HeatKey";
import { SensorPins } from "./SensorPins";

const FOV = 38;
const INK = "#14191e";
const HALF_PI = Math.PI / 2;
/** How far the floor slab shows below and around the tiles. */
const SLAB = 0.16;

/** Lettering that reads on a fill of this colour: dark on light fills, white on dark ones. */
function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r! + 0.587 * g! + 0.114 * b! > 150 ? INK : "#ffffff";
}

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

const HEAT_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// uReach is 0 at a sensor and 1 at the farthest spot; the heat shows where the front has passed, with a pale rim on the front itself.
const HEAT_FRAGMENT = `
uniform sampler2D uHeat;
uniform sampler2D uReach;
uniform float uProgress;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  vec4 heat = texture2D(uHeat, vUv);
  float reach = texture2D(uReach, vUv).r;
  float front = uProgress * 1.3;
  float shown = 1.0 - smoothstep(front - 0.3, front, reach);
  float rim = smoothstep(front - 0.3, front - 0.1, reach) * shown;
  gl_FragColor = vec4(mix(heat.rgb, vec3(1.0), rim * 0.45), shown * uOpacity * heat.a);
  #include <colorspace_fragment>
}`;

/** Seconds the heat map takes to spread from the sensors over the whole floor. */
const SPREAD_SECONDS = 5;

interface HeatLayerProps {
  map: Texture;
  reach: Texture;
  width: number;
  depth: number;
}

/** The heat map on the floor. When it is switched on it spreads outwards from the sensors; new readings then repaint it in place. */
function HeatLayer({ map, reach, width, depth }: HeatLayerProps) {
  const material = useRef<ShaderMaterial>(null);
  // Clock time of the first drawn frame; the spread is timed from it, so a slow frame rate does not slow it down.
  const started = useRef<number | null>(null);
  const done = useRef(false);
  const invalidate = useThree((s) => s.invalidate);
  const args = useMemo(
    () =>
      [
        {
          uniforms: { uHeat: { value: null as Texture | null }, uReach: { value: null as Texture | null }, uProgress: { value: 0 }, uOpacity: { value: 0.88 } },
          vertexShader: HEAT_VERTEX,
          fragmentShader: HEAT_FRAGMENT,
          transparent: true,
          ...PAINT,
        },
      ] as const,
    [],
  );
  useEffect(() => invalidate(), [map, reach, invalidate]);
  useFrame(({ clock }) => {
    const uniforms = material.current?.uniforms;
    if (!uniforms) return;
    uniforms.uHeat!.value = map;
    uniforms.uReach!.value = reach;
    if (done.current) return;
    started.current ??= clock.elapsedTime;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const progress = still ? 1 : Math.min(1, (clock.elapsedTime - started.current) / SPREAD_SECONDS);
    // quick at the sensors, slower as it reaches the far corners
    uniforms.uProgress!.value = 1 - (1 - progress) ** 1.6;
    done.current = progress >= 1;
    invalidate();
  });
  return (
    <mesh rotation={[-HALF_PI, 0, 0]} position={[0, 0.005, 0]} renderOrder={FLOOR_ORDER.heat}>
      <planeGeometry args={[width, depth]} />
      <shaderMaterial ref={material} args={args} />
    </mesh>
  );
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

  const readings = useMemo(() => heatPoints(scene.objects, heatmap), [scene.objects, heatmap]);
  const zones = useMemo(() => heatZones({ areas: scene.areas, grid }), [scene.areas, grid]);
  const heat = useDisposable(
    useMemo(() => {
      const canvas = heatmap === "off" ? null : heatmapCanvas(readings, grid.cols, grid.rows, heatmap, zones);
      return canvas ? heatTexture(canvas) : null;
    }, [heatmap, readings, grid.cols, grid.rows, zones]),
  );
  const reach = useDisposable(
    useMemo(() => {
      const canvas = reachCanvas(readings, grid.cols, grid.rows, zones);
      return canvas ? reachTexture(canvas) : null;
    }, [readings, grid.cols, grid.rows, zones]),
  );

  const drawing = useDrawing(backgroundUrl);
  const drawingSize = drawing ? backgroundSizeM(grid, scene.background, { width: (drawing.image as HTMLImageElement).width, height: (drawing.image as HTMLImageElement).height }) : null;

  const columns = useDisposable(useMemo(() => edgeLabelsTexture(grid.columnLabels, "columns"), [grid.columnLabels]));
  const rows = useDisposable(useMemo(() => edgeLabelsTexture(grid.rowLabels, "rows"), [grid.rowLabels]));
  const north = useDisposable(useMemo(() => northTexture(), []));
  const tiles = useDisposable(useMemo(() => floorTilesTexture(grid.cols, grid.rows), [grid.cols, grid.rows]));

  return (
    <group>
      <RoundedBox args={[width + 0.36, SLAB, depth + 0.36]} radius={0.025} smoothness={3} position={[0, -SLAB / 2, 0]} renderOrder={FLOOR_ORDER.slab} receiveShadow>
        <meshStandardMaterial color="#a9a59c" roughness={0.9} metalness={0} polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1} />
      </RoundedBox>
      <mesh rotation={[-HALF_PI, 0, 0]} position={[0, 0.001, 0]} renderOrder={FLOOR_ORDER.tiles} receiveShadow onClick={(e) => e.delta < 5 && onClear()}>
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial map={tiles} roughness={0.88} metalness={0} />
      </mesh>
      {drawing && drawingSize ? (
        <mesh rotation={[-HALF_PI, 0, 0]} position={[-width / 2 + drawingSize.widthM / 2, 0.003, -depth / 2 + drawingSize.heightM / 2]} renderOrder={FLOOR_ORDER.drawing}>
          <planeGeometry args={[drawingSize.widthM, drawingSize.heightM]} />
          <meshBasicMaterial map={drawing} transparent opacity={scene.background?.opacity ?? 0.5} toneMapped={false} {...PAINT} />
        </mesh>
      ) : null}
      {heat && reach ? <HeatLayer key={heatmap} map={heat} reach={reach} width={width} depth={depth} /> : null}
      {/* the tiles carry their own joints; the heat map covers them, so it gets the grid drawn over it */}
      {heat ? (
        <lineSegments geometry={lines} position={[0, 0.012, 0]} renderOrder={FLOOR_ORDER.grid}>
          <lineBasicMaterial color="#ffffff" transparent opacity={0.55} depthWrite={false} />
        </lineSegments>
      ) : null}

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

/** Above this many racks their fronts are drawn a little coarser, to spare the graphics memory. */
const MANY_RACKS = 60;

/**
 * The shadows are drawn again only when something that throws one changes. The view moves far more often than the equipment,
 * and the alarm signs keep it ticking.
 */
function ShadowsOnChange({ watch }: { watch: string }) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    const { gl, invalidate } = get();
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [get, watch]);
  return null;
}

interface TagSpot {
  id: number;
  x: number;
  y: number;
  z: number;
  content: ReactNode;
}

/** On a floor with more equipment tags than this, only those within TAG_RANGE_M of the camera show; from afar they would cover the racks. */
const MANY_TAGS = 12;
const TAG_RANGE_M = 17;

/** Keeps the value tags (ordinary page elements over the canvas) on their objects as the camera moves. */
function TagProjector({ spots, nodes }: { spots: ReadonlyArray<TagSpot>; nodes: RefObject<Map<number, HTMLElement>> }) {
  const invalidate = useThree((s) => s.invalidate);
  const point = useMemo(() => new Vector3(), []);
  useEffect(() => invalidate(), [spots, invalidate]);
  const crowded = spots.filter((s) => typeof s.content !== "string").length > MANY_TAGS;
  useFrame(({ camera, size }) => {
    for (const spot of spots) {
      const el = nodes.current.get(spot.id);
      if (!el) continue;
      point.set(spot.x, spot.y, spot.z);
      const near = !crowded || typeof spot.content === "string" || point.distanceTo(camera.position) < TAG_RANGE_M;
      point.project(camera);
      const visible = near && point.z < 1 && Math.abs(point.x) < 1.15 && Math.abs(point.y) < 1.15;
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
  /** The Heat map button switches the temperature heat map on and off. */
  onHeatmap: (h: HeatmapKind) => void;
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
export default function Floor3D({ ref, scene, mode, thresholds, heatmap, onHeatmap, showSensors, backgroundUrl, selectedId, onSelect, onOpen, fed = null }: Floor3DProps) {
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
  // Room sensors only. A rack's own sensors are read in its pop-up; with the heat map on, the rack itself takes the colour of its reading.
  const pins = useMemo(() => scene.objects.flatMap((o) => (o.sensor && o.sensor.cabinetId == null ? [{ o, point: sensorPoint(o, grid)! }] : [])), [scene.objects, grid]);
  const hasTemperatures = scene.objects.some((o) => o.sensor?.temperatureC != null);
  const readings = useMemo(() => heatPoints(scene.objects, heatmap), [scene.objects, heatmap]);
  const zones = useMemo(() => heatZones({ areas: scene.areas, grid }), [scene.areas, grid]);
  const heatKey = useMemo(() => (heatmap !== "off" && readings.length > 0 ? heatStops(heatmap, readings) : null), [heatmap, readings]);
  /** What a rack reads on the heat map: its own inlet temperature, or the map's value where it stands. */
  const profiles = useMemo(() => rackProfiles(scene.objects, heatmap), [scene.objects, heatmap]);
  /**
   * What a rack shows on the heat map. With two or more sensors inside it: their readings graded by mounting height, and the
   * highest as its figure. Otherwise one colour: its own reading, or the map's value where it stands.
   */
  const rackHeat = useCallback((o: SceneObject, heightM: number): { colors: string; top: string; reading: number } | null => {
    if (!o.rack || o.status !== "installed" || !heatKey || o.gridCol === null || o.gridRow === null) return null;
    const profile = profiles.get(o.id) ?? [];
    if (profile.length >= 2) {
      const colors = Array.from({ length: HEAT_LEVELS }, (_, k) => stopColor(heatKey, profileAt(profile, (k / (HEAT_LEVELS - 1)) * heightM)));
      return { colors: colors.join(","), top: colors[HEAT_LEVELS - 1]!, reading: Math.max(...profile.map((p) => p.value)) };
    }
    const own = heatmap === "temperature" ? o.rack.maxInletTempC : null;
    const reading = own ?? profile[0]?.value ?? heatAt(readings, zones, o.gridCol + o.footprintCols / 2, o.gridRow + o.footprintRows / 2);
    if (reading === null) return null;
    const color = stopColor(heatKey, reading);
    return { colors: color, top: color, reading };
  }, [heatKey, heatmap, profiles, readings, zones]);
  // What is mounted in the racks, for their fronts. The key starts like the rack pop-up's, so a change to a rack refreshes both.
  const racks = useMemo(() => placed.filter((p) => p.o.rack), [placed]);
  const { data: fronts } = useQuery({
    queryKey: ["elevation", "room", scene.roomId],
    queryFn: ({ signal }) => getRackFronts(scene.roomId, signal),
    enabled: racks.length > 0,
    staleTime: 60_000,
    meta: { silent: true },
  });
  const contents = useMemo(() => new Map((fronts ?? []).map((f) => [f.cabinetId, f.items])), [fronts]);
  const looks = useMemo(
    () =>
      placed.map(({ o, box }): EquipmentLook => {
        const level = objectLevel(o, mode, thresholds);
        // In Status mode equipment keeps its own paint: an alarm shows as the sign above it, and only "offline" greys the top.
        // In a value mode the level of the value colours the top.
        const tinted = level !== null && (mode !== "status" || level === "off");
        const heat = rackHeat(o, box.height);
        return {
          o,
          box,
          heat: heat?.colors ?? null,
          tint: tinted ? LEVEL_COLOR[level] : null,
          ink: heat ? inkOn(heat.top) : tinted ? LEVEL_TEXT[level] : equipmentPaint(o.itemClass).lightBody ? INK : "#ffffff",
          lamp: LEVEL_COLOR[statusLevel(o)],
          value: heat ? (heatmap === "humidity" ? `${Math.round(heat.reading)}%` : `${heat.reading.toFixed(1)}°`) : rackValueText(o, mode),
          faded: (activeRow !== "" && Boolean(o.rack) && o.rack?.rowName !== activeRow) || (fed !== null && Boolean(o.rack) && !fed.has(o.id)),
        };
      }),
    [placed, mode, thresholds, rackHeat, heatmap, activeRow, fed],
  );
  const pinLooks = useMemo(() => pins.map((p) => ({ ...p, color: LEVEL_COLOR[sensorLevel(p.o, thresholds.temperature, scene)] })), [pins, thresholds, scene]);
  // Value tags: live values above floor equipment, the reading above room sensors.
  const tags = useMemo(() => {
    const out: TagSpot[] = [];
    for (const { o, box } of placed) {
      if (o.rack) continue;
      const lines = liveLines(o).slice(0, 5);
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
  const casters = useMemo(() => JSON.stringify([looks.map((l) => [l.box, l.faded, l.o.status, l.o.itemClass, l.o.makeName]), scene.areas]), [looks, scene.areas]);
  const hovered = hoverId === null ? null : (scene.objects.find((o) => o.id === hoverId) ?? null);

  const pick = useCallback(
    (o: SceneObject) => {
      onSelect(o);
      onOpen(o);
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
      className="view3d view3d-slate"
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
      <WarmCanvas shadows flat dpr={[1, 1.5]} scene={{ environmentIntensity: 0.45 }} camera={{ fov: FOV, near: 0.2, far: 600 }} gl={{ antialias: true, preserveDrawingBuffer: true }} onPointerMissed={clear}>
        {/* most of the light comes from the lamps, not the surroundings, so equipment throws a shadow on the floor */}
        <StudioLight />
        <hemisphereLight args={["#ffffff", "#b9b4aa", 0.4]} />
        <directionalLight position={[width * 0.9 + 4, 7, -depth * 0.4]} intensity={0.5} />
        <directionalLight position={[-width * 0.3, 5, -depth * 0.9 - 4]} intensity={0.3} />
        <directionalLight
          position={[-width * 0.7 - 3, Math.max(width, depth) * 0.95 + 5, depth * 0.55 + 3]}
          intensity={1.7}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-bias={-0.0005}
          shadow-normalBias={0.02}
          shadow-radius={5}
          shadow-camera-left={-(Math.max(width, depth) / 2 + 3)}
          shadow-camera-right={Math.max(width, depth) / 2 + 3}
          shadow-camera-top={Math.max(width, depth) / 2 + 3}
          shadow-camera-bottom={-(Math.max(width, depth) / 2 + 3)}
          shadow-camera-far={Math.max(width, depth) * 4 + 30}
        />
        <RoomRig ref={rig} width={width} depth={depth} spin={spin} />
        <DepthRange width={width} depth={depth} />
        <Floor scene={scene} heatmap={heatmap} backgroundUrl={backgroundUrl} onClear={clear} />
        <FloorVents grid={grid} vents={scene.vents} />
        <FloorAreas areas={scene.areas} grid={grid} />
        <ShadowsOnChange watch={casters} />
        <FloorEquipment looks={looks} contents={contents} frontScale={racks.length > MANY_RACKS ? 280 : 440} selectedId={selectedId} hoverId={hoverId} outlined={fed} onHover={setHoverId} onPick={pick} />
        {showSensors ? <SensorPins pins={pinLooks} selectedId={selectedId} hoverId={hoverId} onHover={setHoverId} onPick={pick} /> : null}
        <TagProjector spots={tags} nodes={tagNodes} />
      </WarmCanvas>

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
        <Button size="sm" icon={mdiThermometer} active={heatmap !== "off"} disabled={!hasTemperatures && heatmap === "off"} onClick={() => onHeatmap(heatmap === "off" ? "temperature" : "off")}>
          Heat map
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

      {heatmap !== "off" && heatKey ? <HeatKey kind={heatmap} stops={heatKey} overlay /> : null}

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
