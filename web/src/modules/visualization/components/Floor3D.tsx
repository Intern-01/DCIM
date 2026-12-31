import { mdiChevronDown, mdiChevronLeft, mdiChevronRight, mdiChevronUp, mdiHome, mdiMinus, mdiPlus, mdiRotate360 } from "@mdi/js";
import { useFrame, useThree } from "@react-three/fiber";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useDeferredValue, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode, Ref, RefObject } from "react";
import { BufferGeometry, Float32BufferAttribute, SRGBColorSpace, TextureLoader, Vector3 } from "three";
import type { ShaderMaterial, Texture } from "three";

import { classLabel } from "@/shared/itemClasses";
import { LEVEL_COLOR, LEVEL_TEXT, stopColor } from "@/shared/thresholds";
import { Button } from "@/shared/ui/Button";
import { Icon } from "@/shared/ui/Icon";

import type { PowerPath } from "@/modules/power/api";

import { getRackFronts } from "../api";
import type { RackFound, Scene, SceneObject } from "../api";
import { airPaths } from "../airflow";
import { backgroundSizeM } from "../background";
import { alarmLevel, lampLevel, objectLevel, rackAmountText, rackFacts, rackValue, sensorLevel, statusLevel } from "../colours";
import type { ColourMode, ModeThresholds } from "../colours";
import { heatAt, heatmapCanvas, heatPoints, heatStops, heatZones, profileAt, rackProfiles, reachCanvas } from "../heatmap";
import type { HeatmapKind, HeatOn } from "../heatmap";
import { fitDistance, floorSize, hoverLines, MAX_POLAR_DEG, statusLine, objectBox, presetAngles, rackRows, sensorPoint } from "../scene3d";
import type { Box3 } from "../scene3d";
import { DepthRange } from "../three/DepthRange";
import { equipmentPaint, floorTilesTexture } from "../three/faceplates";
import { edgeLabelsTexture, heatTexture, northTexture, reachTexture } from "../three/labels";
import { OrbitRig } from "../three/OrbitRig";
import { RoundedBox } from "../three/RoundedBox";
import type { RigApi } from "../three/OrbitRig";
import { StudioLight } from "../three/StudioLight";
import { placeTags, rackTagSizes, rowOrders, tagDetail } from "../tags";
import type { TagBox, TagSize } from "../tags";
import { WarmCanvas } from "../three/WarmCanvas";

import { AirFlow } from "./AirFlow";
import { SIGN_SIZE } from "./alarmMarks";
import { CountPins } from "./CountPins";
import { Fittings3D } from "./Fittings3D";
import { FloorAreas } from "./FloorAreas";
import { BAR_MIN_M, FloorEquipment, HEAT_LEVELS } from "./FloorEquipment";
import type { EquipmentLook, GlassLook } from "./FloorEquipment";
import { FLOOR_ORDER, PAINT } from "./floorOrder";
import { FloorVents } from "./FloorVents";
import { HeatSlice } from "./HeatSlice";
import { PowerLines, runHeight } from "./PowerLines";
import type { PowerRun } from "./PowerLines";
import { SensorPins } from "./SensorPins";

const FOV = 38;
const INK = "#14191e";
const HALF_PI = Math.PI / 2;
/** How far the floor slab shows below and around the tiles. */
const SLAB = 0.16;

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
  /** The thing the power path is of: its tag stands out. */
  main?: boolean;
  /** A floor unit's tag: how serious its state is (0 critical, 1 warning, 2 the rest). */
  rank?: number;
  /** A rack's tag: it shows while it has room, see TagProjector. */
  rack?: { rank: number; sizes: { brief: TagSize; full: TagSize }; widthM: number; rotationY: number; order: number };
}

/** What a rack's tag says: the amount under its name, and how serious its level is (0 critical, 1 warning, 2 the rest). */
interface RackTag {
  amount: string;
  rank: number;
}

/** How far a tag stands above its object, as in `index.css`: a rack's tag and a floor unit's on their pins, a sensor's reading close over it. */
const TAG_PIN_PX = 7;
const UNIT_PIN_PX = 14;
const SENSOR_GAP_PX = 4;

/** Fill of glass that carries no reading. */
const GLASS = "#8fa6bd";
/** A rack between the viewer and a slice of the heat map: a grey ghost the sheet shows through. */
const GHOST = "#444c55";

/** On a floor with more equipment tags than this, only those within TAG_RANGE_M of the camera show; from afar they would cover the racks. */
const MANY_TAGS = 12;
const TAG_RANGE_M = 17;

/**
 * Keeps the value tags (ordinary page elements over the canvas) on their objects as the camera moves.
 *
 * A rack's tag shows only while it has room beside those of its row (see tagDetail): every rack, every second or every
 * fourth one, or none from afar. A rack at Warning or Critical always shows. No rack tag lies on another tag: where two
 * would, the more serious one stays, then the nearer one.
 *
 * A floor unit's tag is its name; its lamp and readings are in the box under the mouse, as a rack's are. Of two unit
 * tags that would overlap, the more serious one stays, then the nearer one. A room sensor's reading gives way to a
 * unit's tag, an ordinary rack's tag to both; the tag of a rack at Warning or Critical lies over them.
 */
function TagProjector({ spots, nodes }: { spots: ReadonlyArray<TagSpot>; nodes: RefObject<Map<number, HTMLElement>> }) {
  const invalidate = useThree((s) => s.invalidate);
  const point = useMemo(() => new Vector3(), []);
  const next = useMemo(() => new Vector3(), []);
  // size of the tags that are not a rack's, read off the page once each time they are drawn anew
  const measured = useRef(new Map<number, TagSize>());
  useEffect(() => {
    measured.current.clear();
    invalidate();
  }, [spots, invalidate]);
  const crowded = spots.filter((s) => !s.rack && typeof s.content !== "string").length > MANY_TAGS;
  useFrame(({ camera, size }) => {
    const racks: Array<TagBox & { el: HTMLElement; at: string; brief: boolean }> = [];
    const others: Array<TagBox & { el: HTMLElement; at: string; reading: boolean }> = [];
    const unread: Array<[number, HTMLElement]> = [];
    for (const spot of spots) {
      const el = nodes.current.get(spot.id);
      if (!el) continue;
      point.set(spot.x, spot.y, spot.z);
      const depth = point.distanceTo(camera.position);
      if (spot.rack) {
        const { rank, sizes, widthM, rotationY, order } = spot.rack;
        next.set(spot.x + Math.cos(rotationY) * widthM, spot.y, spot.z - Math.sin(rotationY) * widthM).project(camera);
        point.project(camera);
        const seen = point.z < 1 && Math.abs(point.x) < 1.05 && Math.abs(point.y) < 1.05;
        const detail = seen ? tagDetail(((next.x - point.x) / 2) * size.width, ((next.y - point.y) / 2) * size.height, sizes, order, rank < 2) : "none";
        if (detail === "none") {
          el.style.display = "none";
          continue;
        }
        const { w, h } = detail === "amount" ? sizes.full : sizes.brief;
        const [x, y] = [((point.x + 1) / 2) * size.width, ((1 - point.y) / 2) * size.height];
        racks.push({ id: spot.id, x: x - w / 2, y: y - TAG_PIN_PX - h, w, h, rank, depth, el, at: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`, brief: detail === "name" });
        continue;
      }
      const reading = typeof spot.content === "string";
      const near = !crowded || reading || depth < TAG_RANGE_M;
      point.project(camera);
      const visible = near && point.z < 1 && Math.abs(point.x) < 1.15 && Math.abs(point.y) < 1.15;
      if (!visible) {
        el.style.display = "none";
        continue;
      }
      const [x, y] = [((point.x + 1) / 2) * size.width, ((1 - point.y) / 2) * size.height];
      const at = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      const box = measured.current.get(spot.id);
      if (!box) {
        // drawn once so its size can be read; it takes its place among the others from the next frame on
        el.style.display = "flex";
        el.style.transform = at;
        unread.push([spot.id, el]);
        continue;
      }
      others.push({ id: spot.id, x: x - box.w / 2, y: y - (reading ? SENSOR_GAP_PX : UNIT_PIN_PX) - box.h, w: box.w, h: box.h, rank: spot.rank ?? 2, depth, el, at, reading });
    }
    const units = others.filter((t) => !t.reading);
    const unitsShown = placeTags(units);
    const readings = others.filter((t) => t.reading);
    const readingsShown = placeTags(
      readings,
      units.filter((t) => unitsShown.has(t.id)),
    );
    for (const t of others) {
      const on = (t.reading ? readingsShown : unitsShown).has(t.id);
      t.el.style.display = on ? "flex" : "none";
      if (on) t.el.style.transform = t.at;
    }
    // an ordinary rack tag gives way to these; one of a rack at Warning or Critical lies over them
    const taken = others.filter((t) => (t.reading ? readingsShown : unitsShown).has(t.id)).map((t) => ({ ...t, rank: 2 }));
    const shown = placeTags(racks, taken);
    for (const r of racks) {
      r.el.style.display = shown.has(r.id) ? "flex" : "none";
      if (!shown.has(r.id)) continue;
      r.el.style.transform = r.at;
      r.el.classList.toggle("tag3d-brief", r.brief);
    }
    // read last, in one go, so the page is laid out once
    for (const [id, el] of unread) measured.current.set(id, { w: el.offsetWidth, h: el.offsetHeight });
    if (unread.length > 0) invalidate();
  });
  return null;
}

/** How far the view has to turn past looking along the sheet before the racks swap: the sine of about 8 degrees. */
const SLICE_SIDE_TURN = 0.14;

/**
 * Tells from which side an upright slice is looked at (1: from the far side along the room, -1: from the near one), when
 * that changes. It goes by the way the camera looks, not by where it stands: zooming and sliding the view carry the
 * camera through the sheet's plane without turning it, and the racks must not swap for that. Only turning the view past
 * the sheet's own line swaps them.
 */
function SliceSide({ onSide }: { onSide: (side: 1 | -1) => void }) {
  const last = useRef(0);
  const look = useMemo(() => new Vector3(), []);
  useFrame(({ camera }) => {
    camera.getWorldDirection(look);
    const flat = Math.hypot(look.x, look.z);
    // straight down, or nearly along the sheet: as it was
    const across = flat < 0.05 ? 0 : look.x / flat;
    if (last.current !== 0 && Math.abs(across) < SLICE_SIDE_TURN) return;
    const side = across > 0 ? -1 : 1;
    if (side === last.current) return;
    last.current = side;
    onSide(side);
  });
  return null;
}

/** Head of the box under the mouse: the name, and a lamp in the colour of its state. */
function TagHead({ o }: { o: SceneObject }) {
  return (
    <b>
      {o.name}
      <em data-level={lampLevel(o)} />
    </b>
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
  /** What is picked out (a legend line, a search, a power path): these stay solid, the other racks turn to glass. */
  focus?: ReadonlySet<number> | null;
  /** Racks as bars: the height is how full the rack is in the colour mode. */
  bars?: boolean;
  /** The heat map on the floor, or as a slice through the air. */
  heatOn?: HeatOn;
  /** Moving arrows where the air is expected to go. */
  airflow?: boolean;
  /** The count shown on a pin over a rack, by rack id. */
  pins?: ReadonlyMap<number, number>;
  /** What was found in each rack, for the box under the mouse. */
  found?: ReadonlyMap<number, RackFound>;
  /** The power path drawn as lines over the equipment. */
  path?: PowerPath | null;
  /** The boxes at the top right that say what the colours mean; the slider of a slice joins them here. */
  corner?: ReactNode;
  /** Takes the power path off the map again; the Exit mode button beside Row is there while this is given. */
  onExitPath?: (() => void) | null;
}

/** 3D view of a room. Left-drag turns it, right-drag or Shift-drag pans, the wheel zooms; the pad and the view buttons do the same. */
export default function Floor3D({
  ref, scene, mode, thresholds, heatmap, showSensors, backgroundUrl, selectedId, onSelect, onOpen,
  focus = null, bars = false, heatOn = "floor", airflow = false, pins: pinCounts, found, path = null, corner, onExitPath,
}: Floor3DProps) {
  const { grid } = scene;
  const { width, depth } = floorSize(grid);
  const rig = useRef<RigApi>(null);
  const tip = useRef<HTMLDivElement>(null);
  const tagNodes = useRef(new Map<number, HTMLElement>());
  const [hoverId, setHoverId] = useState<number | null>(null);
  const [spin, setSpin] = useState(false);
  const [row, setRow] = useState("");
  /** Where the slice through the air is: the height of a flat one, the place across the room of an upright one (null = the middle of the racks). */
  const [flatAt, setFlatAt] = useState(1.2);
  const [uprightAt, setUprightAt] = useState<number | null>(null);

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
  const sliced = heatmap !== "off" && heatOn !== "floor";
  const onFloor = heatmap !== "off" && heatOn === "floor";
  // an upright slice starts in the middle of the racks, where there is most to see
  const middle = useMemo(() => {
    const xs = racks.map((r) => r.box.x + width / 2);
    return Math.round((xs.length > 0 ? (Math.min(...xs) + Math.max(...xs)) / 2 : width / 2) * 10) / 10;
  }, [racks, width]);
  const sliceAt = heatOn === "upright" ? (uprightAt ?? middle) : flatAt;
  const shownAt = useDeferredValue(sliceAt);
  // An upright slice hides what stands behind it and is hidden by what stands before it. So the racks behind it are
  // drawn as they are, and those between it and the camera (or cut by it) as grey ghosts. A flat slice cuts every rack.
  const [cutSide, setCutSide] = useState<1 | -1>(1);
  const cutX = sliced && heatOn === "upright" ? shownAt - width / 2 : null;
  /** Heat map, slice and airflow are read through the racks: these turn to glass unless something is picked out. */
  const wide = heatmap !== "off" || airflow;
  const glassLook = useMemo(
    (): GlassLook => ({
      // the first look, put back at the developer's wish (30-Dec-2026); the lighter one was made for the frames around bars, which are gone
      opacity: onFloor ? 0.3 : sliced ? 0.5 : 0.09,
      edgeColor: sliced ? "#262c33" : wide ? "#33475c" : "#40566e",
      edgeOpacity: sliced ? 0.22 : focus || airflow ? 0.2 : 0.4,
    }),
    [onFloor, sliced, wide, focus, airflow],
  );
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
      placed.map(({ o, box }): EquipmentLook & { tag: RackTag | null } => {
        const level = objectLevel(o, mode, thresholds);
        // In Status mode equipment keeps its own paint: an alarm shows as the sign above it, and only "offline" greys the top.
        // In a value mode the level of the value colours the top.
        const isRack = Boolean(o.rack);
        // under a slice the sheet carries the readings: the racks keep their own paint
        const tinted = level !== null && (mode !== "status" || level === "off") && !(sliced && isRack);
        // Glass: a rack of another row than the one shown; what is not picked out (only a power path picks among the floor
        // units too); every rack while the heat map is on the floor or the airflow is on; under a slice, the racks before it.
        // Bars stay bars under a heat map.
        const offRow = activeRow !== "" && isRack && o.rack?.rowName !== activeRow;
        const unpicked = focus !== null && (isRack || path !== null) && !focus.has(o.id);
        const reach = Math.abs(Math.cos(box.rotationY)) * (box.width / 2) + Math.abs(Math.sin(box.rotationY)) * (box.depth / 2);
        const before = cutX === null || (box.x - cutX) * cutSide > -reach;
        const glassy = offRow || unpicked || (focus === null && isRack && !bars && (sliced ? before : wide));
        const bar = bars && isRack && !glassy;
        const read = onFloor && !bar ? rackHeat(o, box.height) : null;
        const heat = glassy ? null : read;
        return {
          o,
          box,
          heat: heat?.colors ?? null,
          tint: tinted ? LEVEL_COLOR[level] : null,
          ink: tinted ? LEVEL_TEXT[level] : equipmentPaint(o.itemClass).lightBody ? INK : "#ffffff",
          lamp: LEVEL_COLOR[lampLevel(o)],
          // No tag on a rack that is faded out, nor where the racks are only there to be seen through.
          tag:
            isRack && !offRow && !unpicked && !airflow && !sliced
              ? { amount: read ? (heatmap === "humidity" ? `${Math.round(read.reading)} %` : `${read.reading.toFixed(1)} °C`) : rackAmountText(o, mode), rank: level === "crit" ? 0 : level === "warn" ? 1 : 2 }
              : null,
          glass: glassy ? (read?.top ?? (sliced ? GHOST : GLASS)) : null,
          bar: bar ? { share: Math.min(1, Math.max(0, (rackValue(o, mode) ?? 0) / 100)), color: LEVEL_COLOR[level ?? "off"] } : null,
        };
      }),
    [placed, mode, thresholds, rackHeat, heatmap, activeRow, focus, path, wide, bars, onFloor, airflow, sliced, cutX, cutSide],
  );
  const boxes = useMemo(() => new Map(placed.map((p) => [p.o.id, p])), [placed]);
  // The power path: a run for every link whose two ends stand in this room.
  const runs = useMemo(
    () =>
      (path?.lines ?? []).flatMap((l): PowerRun[] => {
        const [from, to] = [boxes.get(l.fromId), boxes.get(l.toId)];
        // to a rack: along its row to it; from a generator to a UPS beside it: across first
        return from && to ? [{ from: from.box, to: to.box, feed: l.feed, alongFirst: Boolean(to.o.rack) || to.o.itemClass === "floor_pdu" }] : [];
      }),
    [path, boxes],
  );
  const countPins = useMemo(
    () =>
      [...(pinCounts ?? [])].flatMap(([id, count]) => {
        const p = boxes.get(id);
        return p ? [{ id, count, x: p.box.x, y: p.box.height + 0.05, z: p.box.z }] : [];
      }),
    [pinCounts, boxes],
  );
  const air = useMemo(() => (airflow ? airPaths(scene) : null), [airflow, scene]);
  const orders = useMemo(() => rowOrders(racks.map(({ o, box }) => ({ id: o.id, row: o.rack?.rowName ?? null, x: box.x, z: box.z }))), [racks]);
  const pinLooks = useMemo(() => pins.map((p) => ({ ...p, color: LEVEL_COLOR[sensorLevel(p.o, thresholds.temperature, scene)] })), [pins, thresholds, scene]);
  // Tags: the name above floor equipment, the reading above room sensors, name and amount above the racks.
  const tags = useMemo(() => {
    const out: TagSpot[] = [];
    if (path) {
      // on a power path only what is on it is named: the units, and the thing the path is of
      const above = runHeight(runs.flatMap((r) => [r.from, r.to])) + 0.35;
      const named = new Set([path.itemId, ...path.nodes.filter((n) => n.itemClass !== "cabinet").map((n) => n.itemId)]);
      for (const { o, box } of placed) if (named.has(o.id)) out.push({ id: o.id, x: box.x, y: above, z: box.z, content: <b>{o.name}</b>, main: o.id === path.itemId, rank: o.id === path.itemId ? 0 : 2 });
      return out;
    }
    for (const { o, box } of placed) {
      if (o.rack) continue;
      // its readings are in the box under the mouse, as a rack's are
      const level = statusLevel(o);
      out.push({ id: o.id, x: box.x, y: box.height + 0.1, z: box.z, content: <b>{o.name}</b>, rank: level === "crit" ? 0 : level === "warn" ? 1 : 2 });
    }
    if (showSensors) {
      for (const { o, point } of pins) {
        const reading = o.sensor?.temperatureC;
        if (o.sensor?.cabinetId == null && reading != null) out.push({ id: o.id, x: point.x, y: point.y + 0.14, z: point.z, content: `${reading.toFixed(1)}°` });
      }
    }
    for (const { o, box, bar, glass, tag } of looks) {
      // a rack with a count pin on it has that over it
      if (!tag || pinCounts?.has(o.id)) continue;
      // the tag stands on the bar itself, and clear of the alarm sign over the rack
      const top = bar ? Math.max(BAR_MIN_M, Math.min(1, bar.share) * box.height) : box.height;
      const sign = alarmLevel(o) !== null && glass === null && top > box.height - 0.5;
      out.push({
        id: o.id,
        x: box.x,
        y: sign ? box.height + SIGN_SIZE * 1.2 : top + 0.02,
        z: box.z,
        content: (
          <>
            <b>{o.name}</b>
            {tag.amount ? <span className={tag.rank === 0 ? "bad" : undefined}>{tag.amount}</span> : null}
          </>
        ),
        rack: { rank: tag.rank, sizes: rackTagSizes(o.name, tag.amount), widthM: box.width, rotationY: box.rotationY, order: orders.get(o.id) ?? 0 },
      });
    }
    return out;
  }, [placed, pins, showSensors, path, runs, looks, pinCounts, orders]);
  const casters = useMemo(() => JSON.stringify([looks.map((l) => [l.box, l.glass !== null, l.bar && Math.round(l.bar.share * 50), l.o.status, l.o.itemClass, l.o.makeName]), scene.areas]), [looks, scene.areas]);
  const hovered = hoverId === null ? null : (scene.objects.find((o) => o.id === hoverId) ?? null);

  const pick = useCallback(
    (o: SceneObject) => {
      onSelect(o);
      onOpen(o);
    },
    [onSelect, onOpen],
  );
  const clear = useCallback(() => onSelect(null), [onSelect]);

  const goHome = () => {
    setSpin(false);
    const a = presetAngles("iso");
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
      Home: goHome,
    };
    const run = action[e.key];
    if (run) {
      e.preventDefault();
      run();
    }
  };

  // Under the mouse: Status first, then how full the rack is while the racks are bars, its readings otherwise; and what the search found in it.
  const tipLines: Array<{ label: string; value: string; bad?: boolean }> = hovered ? [...(bars && rackFacts(hovered, mode) ? [statusLine(hovered), ...rackFacts(hovered, mode)!] : hoverLines(hovered)), ...(found?.get(hovered.id)?.models.slice(0, 6).map((m) => ({ label: m.name, value: String(m.count) })) ?? [])] : [];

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
        <Floor scene={scene} heatmap={sliced ? "off" : heatmap} backgroundUrl={backgroundUrl} onClear={clear} />
        <FloorVents grid={grid} vents={scene.vents} />
        <FloorAreas areas={scene.areas} grid={grid} />
        <Fittings3D areas={scene.areas} grid={grid} />
        <ShadowsOnChange watch={casters} />
        <FloorEquipment looks={looks} contents={contents} frontScale={racks.length > MANY_RACKS ? 280 : 440} selectedId={selectedId} hoverId={hoverId} glassLook={glassLook} onHover={setHoverId} onPick={pick} />
        {cutX !== null ? <SliceSide onSide={setCutSide} /> : null}
        {sliced && heatKey ? <HeatSlice scene={scene} kind={heatmap} cut={heatOn === "upright" ? { on: "upright", acrossM: shownAt } : { on: "flat", heightM: shownAt }} stops={heatKey} /> : null}
        {air ? <AirFlow paths={air} /> : null}
        {countPins.length > 0 ? <CountPins pins={countPins} /> : null}
        {runs.length > 0 ? <PowerLines runs={runs} /> : null}
        {showSensors ? <SensorPins pins={pinLooks} selectedId={selectedId} hoverId={hoverId} onHover={setHoverId} onPick={pick} /> : null}
        <TagProjector spots={tags} nodes={tagNodes} />
      </WarmCanvas>

      <div className="tags3d">
        {tags.map((t) => (
          <div
            key={t.id}
            className={typeof t.content === "string" ? "tag3d tag3d-pin" : t.rack ? "tag3d tag3d-rack" : t.main ? "tag3d tag3d-unit tag3d-main" : "tag3d tag3d-unit"}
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
        {onExitPath ? (
          <Button size="sm" variant="danger" onClick={onExitPath}>
            Exit mode
          </Button>
        ) : null}
      </div>

      <div className="room-corner">
        {corner}
        {sliced && heatKey ? (
          <div className="tip3d slice-box" role="group" aria-label="Slice">
            <b>
              {heatOn === "upright" ? "Across the room" : "Height"}
              <span>{sliceAt.toFixed(1)} m</span>
            </b>
            <div>
              <input
                type="range"
                aria-label="Slice position"
                min={heatOn === "upright" ? 0.3 : 0.1}
                max={heatOn === "upright" ? Math.floor((width - 0.3) * 10) / 10 : 2.5}
                step={0.1}
                value={sliceAt}
                onChange={(e) => (heatOn === "upright" ? setUprightAt : setFlatAt)(Number(e.target.value))}
              />
            </div>
          </div>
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
        <button type="button" className="btn btn-sm" title="Home" aria-label="Home" onClick={goHome}>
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
            <TagHead o={hovered} />
            <div>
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
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
