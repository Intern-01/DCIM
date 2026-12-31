import { Edges } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { BoxGeometry, BufferGeometry, Color, DataTexture, Float32BufferAttribute, FloatType, PlaneGeometry, RGBAFormat, Vector3 } from "three";
import type { Matrix4, ShaderMaterial, Texture } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

import type { SceneObject } from "../api";
import { alarmLevel } from "../colours";
import type { Box3 } from "../scene3d";
import { equipmentPaint, groundShadowTexture, rackDoorTexture, rackFrontTexture, sideTexture } from "../three/faceplates";
import type { MountedPlate } from "../three/faceplates";
import { Instances, partOf, standing } from "../three/Instances";
import { topLabelTexture } from "../three/labels";
import { Repeated } from "../three/Repeated";
import { facesGeometry, Sheets } from "../three/sheets";
import type { Picture } from "../three/sheets";

import { AlarmSign, SIGN_SIZE } from "./alarmMarks";
import { FloorCabinet } from "./FloorCabinet";
import { FLOOR_ORDER, PAINT } from "./floorOrder";

/** Outline and floor patch of the selected object. */
const SELECT = "#3aa0ff";
const HALF_PI = Math.PI / 2;
/** Rounding of a cabinet's edges, so they catch the light. */
const BEVEL = 0.014;
/** Heights a rack's heat colours are given at, foot to top. */
export const HEAT_LEVELS = 8;
/** Seconds a rack takes to fill with the colour of its reading, from the floor up. */
const RISE_SECONDS = 3.2;

const FACE = new PlaneGeometry(1, 1);
const CUBE = new BoxGeometry(1, 1, 1);

// vLevel is 0 at the foot of the body and 1 at its top; the colour stands below the front, which has a pale rim like the floor's.
const RISE_VERTEX = `
varying float vLevel;
flat varying int vRack;
void main() {
  vLevel = position.y + 0.5;
  vRack = gl_InstanceID;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;

// uColors has a line per rack with the body's colours at eight heights, foot to top: all the same for one reading, graded for several sensors.
const RISE_FRAGMENT = `
uniform sampler2D uColors;
uniform float uProgress;
uniform float uOpacity;
uniform float uTop;
varying float vLevel;
flat varying int vRack;
vec3 heatAt(float level) {
  float f = clamp(level, 0.0, 1.0) * 7.0;
  int i = int(floor(f));
  int j = i < 7 ? i + 1 : 7;
  return mix(texelFetch(uColors, ivec2(i, vRack), 0).rgb, texelFetch(uColors, ivec2(j, vRack), 0).rgb, f - float(i));
}
void main() {
  vec3 color = heatAt(mix(vLevel, 1.0, uTop));
  float front = uProgress * 1.2;
  float shown = mix(1.0 - smoothstep(front - 0.2, front, vLevel), smoothstep(0.82, 1.0, uProgress), uTop);
  float rim = smoothstep(front - 0.2, front - 0.06, vLevel) * shown * (1.0 - uTop);
  gl_FragColor = vec4(mix(color, vec3(1.0), rim * 0.4), shown * uOpacity);
  #include <colorspace_fragment>
}`;

function useDisposable<T extends { dispose: () => void } | null>(value: T): T {
  useEffect(() => () => value?.dispose(), [value]);
  return value;
}

/** How one object is to look now. */
export interface EquipmentLook {
  o: SceneObject;
  box: Box3;
  /** Level colour for the top plate; null leaves the equipment in its own paint. */
  tint: string | null;
  /** With the heat map on: the colours of this rack's readings, foot to top and joined by commas, drawn over its body and top. */
  heat: string | null;
  /** Colour of the name on top of a floor unit. A rack has its name on a tag over it. */
  ink: string;
  /** Status lamp on the front. */
  lamp: string;
  /** Drawn as glass, a faint fill of this colour inside a thin outline, so what is behind it shows. Null: drawn in full. */
  glass: string | null;
  /** Drawn as a bar with a thin outline: how full it is (0 to 1) and the colour of that level. */
  bar: { share: number; color: string } | null;
}

/** How the glass is drawn now: the same for everything that is glass. */
export interface GlassLook {
  opacity: number;
  edgeColor: string;
  edgeOpacity: number;
}

/** Thin dark outline of a bar, so two bars side by side read as two. */
const BAR_EDGE = { color: "#14212d", opacity: 0.55 } as const;
/** A bar is never lower than this, so an empty rack still shows where it stands. */
export const BAR_MIN_M = 0.03;

/** The part of a look that says what stands where. It changes rarely, the readings every few seconds. */
interface Stand {
  id: number;
  itemClass: string;
  make: string | null;
  totalU: number | null;
  box: Box3;
  /** solid: drawn in full. planned: a see-through body of its own colour. glass and bar: see EquipmentLook. */
  kind: "solid" | "planned" | "glass" | "bar";
  solid: boolean;
}

const ofLook = ({ o, box, glass, bar }: EquipmentLook): Stand => {
  const kind = glass ? "glass" : bar ? "bar" : o.status === "installed" ? "solid" : "planned";
  return { id: o.id, itemClass: o.itemClass, make: o.makeName, totalU: o.rack?.totalU ?? null, box, kind, solid: kind === "solid" };
};

const baseOf = ({ box }: Stand) => standing(box.x, box.z, box.rotationY);

function groupBy<T>(list: ReadonlyArray<T>, keyOf: (t: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const t of list) {
    const key = keyOf(t);
    const group = groups.get(key);
    if (group) group.push(t);
    else groups.set(key, [t]);
  }
  return groups;
}

interface MouseProps {
  onHover: (id: number | null) => void;
  onPick: (id: number) => void;
}

/** Bodies, rear doors and side panels of all racks of one size. */
function RackShells({ stands, onHover, onPick }: { stands: ReadonlyArray<Stand> } & MouseProps) {
  const { width: w, depth: d, height: h } = stands[0]!.box;
  const body = useDisposable(useMemo(() => new RoundedBoxGeometry(w - 0.02, h, d - 0.02, 3, BEVEL), [w, d, h]));
  const door = useDisposable(useMemo(() => rackDoorTexture(w, h), [w, h]));
  const side = useDisposable(useMemo(() => sideTexture(d, h), [d, h]));
  const places = useMemo(() => {
    const bases = stands.map(baseOf);
    const [faceW, sideW, faceH] = [w - 0.02 - BEVEL * 2, d - 0.02 - BEVEL * 2, h - BEVEL * 2];
    return {
      bodies: bases.map((b) => partOf(b, [0, h / 2, 0])),
      doors: bases.map((b) => partOf(b, [0, h / 2, -(d / 2 - 0.009)], [0, Math.PI, 0], [faceW, faceH, 1])),
      sides: bases.flatMap((b) => [-1, 1].map((s) => partOf(b, [s * (w / 2 - 0.009), h / 2, 0], [0, s * HALF_PI, 0], [sideW, faceH, 1]))),
    };
  }, [stands, w, d, h]);
  return (
    <>
      <Instances places={places.bodies} geometry={body} castShadow receiveShadow onHover={(k) => onHover(k === null ? null : stands[k]!.id)} onPick={(k) => onPick(stands[k]!.id)}>
        <meshStandardMaterial color={equipmentPaint("cabinet").body} roughness={0.5} metalness={0.3} />
      </Instances>
      <Instances places={places.doors} geometry={FACE}>
        <meshStandardMaterial map={door} roughness={0.55} metalness={0.35} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
      </Instances>
      <Instances places={places.sides} geometry={FACE}>
        <meshStandardMaterial map={side} roughness={0.55} metalness={0.3} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
      </Instances>
    </>
  );
}

/** All machines of one make and size. The mouse feels their boxes, not every handle. */
function Machines({ kind, stands, onHover, onPick }: { kind: string; stands: ReadonlyArray<Stand> } & MouseProps) {
  const { itemClass, make, box } = stands[0]!;
  const bases = useMemo(() => stands.map(baseOf), [stands]);
  const boxes = useMemo(() => stands.map((s, k) => partOf(bases[k]!, [0, s.box.height / 2, 0], [0, 0, 0], [s.box.width, s.box.height, s.box.depth])), [stands, bases]);
  return (
    <>
      <Repeated of={kind} places={bases}>
        <FloorCabinet itemClass={itemClass} make={make} width={box.width - 0.02} depth={box.depth - 0.02} height={box.height} near={false} />
      </Repeated>
      <Instances places={boxes} geometry={CUBE} onHover={(k) => onHover(k === null ? null : stands[k]!.id)} onPick={(k) => onPick(stands[k]!.id)}>
        <meshBasicMaterial visible={false} />
      </Instances>
    </>
  );
}

interface PicturesProps {
  pictures: ReadonlyArray<Picture>;
  /** Place of every picture that is shown. */
  places: ReadonlyMap<number, Matrix4>;
  children: (map: Texture) => ReactNode;
  renderOrder?: number;
}

/** One picture per object, each on its own face. They share a few large sheets; a changed reading repaints only its own spot. */
function Pictures({ pictures, places, children, renderOrder = 0 }: PicturesProps) {
  const invalidate = useThree((s) => s.invalidate);
  const [sheets] = useState(() => new Sheets());
  const [faces, setFaces] = useState<ReadonlyArray<{ geometry: BufferGeometry; map: Texture }>>([]);
  const last = useRef<ReadonlyMap<number, Matrix4> | null>(null);
  useLayoutEffect(() => {
    const moved = sheets.update(pictures);
    invalidate();
    if (!moved && last.current === places) return;
    last.current = places;
    setFaces(
      sheets.textures.map((map, n) => {
        const own = [...places].flatMap(([id, place]) => {
          const spot = sheets.spot(id);
          return spot?.sheet === n ? [{ spot, place }] : [];
        });
        return { map, geometry: facesGeometry(own, map.image as HTMLCanvasElement) };
      }),
    );
  }, [sheets, pictures, places, invalidate]);
  useEffect(() => () => faces.forEach((f) => f.geometry.dispose()), [faces]);
  useEffect(() => () => sheets.dispose(), [sheets]);
  return faces.map(({ geometry, map }) => (
    <mesh key={map.uuid} geometry={geometry} renderOrder={renderOrder}>
      {children(map)}
    </mesh>
  ));
}

/**
 * The racks' readings on the heat map: one colour for one sensor, a foot-to-top gradient for several. When the heat map is
 * switched on the colour climbs the cabinets from the floor and then covers their tops; new readings afterwards change it in place.
 */
function HeatRise({ racks }: { racks: ReadonlyArray<{ stand: Stand; colors: string }> }) {
  const body = useRef<ShaderMaterial>(null);
  const top = useRef<ShaderMaterial>(null);
  const started = useRef<number | null>(null);
  const done = useRef(false);
  const invalidate = useThree((s) => s.invalidate);
  const colors = racks.map((r) => r.colors).join(";");
  const table = useDisposable(
    useMemo(() => {
      const lines = colors.split(";").map((l) => l.split(","));
      const data = new Float32Array(lines.length * HEAT_LEVELS * 4);
      const c = new Color();
      lines.forEach((line, n) => {
        for (let k = 0; k < HEAT_LEVELS; k++) {
          c.set(line[Math.min(k, line.length - 1)]!);
          data.set([c.r, c.g, c.b, 1], (n * HEAT_LEVELS + k) * 4);
        }
      });
      const t = new DataTexture(data, HEAT_LEVELS, lines.length, RGBAFormat, FloatType);
      t.needsUpdate = true;
      return t;
    }, [colors]),
  );
  const spots = JSON.stringify(racks.map((r) => r.stand.box));
  const places = useMemo(() => {
    const boxes = JSON.parse(spots) as Box3[];
    const bases = boxes.map((b) => standing(b.x, b.z, b.rotationY));
    return {
      bodies: boxes.map((b, k) => partOf(bases[k]!, [0, b.height / 2, 0], [0, 0, 0], [b.width - 0.01, b.height, b.depth - 0.01])),
      tops: boxes.map((b, k) => partOf(bases[k]!, [0, b.height + 0.002, 0], [-HALF_PI, 0, 0], [b.width - 0.02, b.depth - 0.02, 1])),
    };
  }, [spots]);
  const args = useMemo(() => {
    const shader = (onTop: boolean) =>
      [
        {
          uniforms: { uColors: { value: null as Texture | null }, uProgress: { value: 0 }, uOpacity: { value: onTop ? 1 : 0.55 }, uTop: { value: onTop ? 1 : 0 } },
          vertexShader: RISE_VERTEX,
          fragmentShader: RISE_FRAGMENT,
          transparent: true,
          ...PAINT,
        },
      ] as const;
    return { body: shader(false), top: shader(true) };
  }, []);
  useEffect(() => invalidate(), [table, places, invalidate]);
  useFrame(({ clock }) => {
    const parts = [body.current?.uniforms, top.current?.uniforms];
    if (!parts[0] || !parts[1]) return;
    for (const u of parts) u!.uColors!.value = table;
    if (done.current) return;
    started.current ??= clock.elapsedTime;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const progress = still ? 1 : Math.min(1, (clock.elapsedTime - started.current) / RISE_SECONDS);
    for (const u of parts) u!.uProgress!.value = progress;
    done.current = progress >= 1;
    invalidate();
  });
  return (
    <>
      <Instances places={places.bodies} geometry={CUBE} renderOrder={1}>
        <shaderMaterial ref={body} args={args.body} />
      </Instances>
      <Instances places={places.tops} geometry={FACE} renderOrder={2}>
        <shaderMaterial ref={top} args={args.top} />
      </Instances>
    </>
  );
}

const corner = new Vector3();

/** The twelve edges of every box as one set of lines: hundreds of outlines drawn in one go. */
function boxEdges(boxes: ReadonlyArray<Box3>): BufferGeometry {
  const points: number[] = [];
  for (const b of boxes) {
    const base = standing(b.x, b.z, b.rotationY);
    const [w, d] = [b.width / 2 - 0.009, b.depth / 2 - 0.009];
    const at = (x: number, y: number, z: number) => {
      corner.set(x, y, z).applyMatrix4(base);
      points.push(corner.x, corner.y, corner.z);
    };
    const foot: Array<[number, number]> = [[-w, -d], [w, -d], [w, d], [-w, d]];
    foot.forEach(([x, z], k) => {
      const [nx, nz] = foot[(k + 1) % 4]!;
      for (const y of [0.01, b.height]) {
        at(x, y, z);
        at(nx, y, nz);
      }
      at(x, 0.01, z);
      at(x, b.height, z);
    });
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
  return geometry;
}

interface ShellsProps extends MouseProps {
  /** What is drawn this way, with the colour of its fill. */
  list: ReadonlyArray<{ stand: Stand; color: string }>;
  opacity: number;
  edgeColor: string;
  edgeOpacity: number;
}

/**
 * Glass: a faint fill inside a thin outline, for any number of objects in two commands. The fills do not hide each other or
 * what stands behind them; the mouse still feels them.
 */
function GlassShells({ list, opacity, edgeColor, edgeOpacity, onHover, onPick }: ShellsProps) {
  const spots = JSON.stringify(list.map((g) => g.stand.box));
  const { edges, places } = useMemo(() => {
    const boxes = JSON.parse(spots) as Box3[];
    return {
      edges: boxEdges(boxes),
      places: boxes.map((b) => partOf(standing(b.x, b.z, b.rotationY), [0, b.height / 2, 0], [0, 0, 0], [b.width - 0.02, b.height, b.depth - 0.02])),
    };
  }, [spots]);
  useDisposable(edges);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [edges, opacity, edgeColor, edgeOpacity, invalidate]);
  return (
    <>
      <Instances places={places} geometry={CUBE} colors={list.map((g) => g.color)} renderOrder={5} onHover={(k) => onHover(k === null ? null : (list[k]?.stand.id ?? null))} onPick={(k) => list[k] && onPick(list[k].stand.id)}>
        <meshBasicMaterial transparent opacity={opacity} depthWrite={false} toneMapped={false} />
      </Instances>
      <lineSegments geometry={edges} renderOrder={6}>
        <lineBasicMaterial color={edgeColor} transparent opacity={edgeOpacity} depthWrite={false} toneMapped={false} />
      </lineSegments>
    </>
  );
}

/**
 * Racks as bars: a coloured block on the rack's footprint whose height says how full the rack is, with a thin outline.
 * The rack itself is not drawn (the developer's choice of 30-Dec-2026: no see-through shape, no upright frame).
 */
function Bars({ bars, onHover, onPick }: { bars: ReadonlyArray<{ stand: Stand; height: number; color: string }> } & MouseProps) {
  const spots = JSON.stringify(bars.map((b) => [b.stand.box, b.height]));
  const { places, edges } = useMemo(() => {
    const list = JSON.parse(spots) as Array<[Box3, number]>;
    return {
      places: list.map(([b, h]) => partOf(standing(b.x, b.z, b.rotationY), [0, h / 2, 0], [0, 0, 0], [b.width - 0.03, h, b.depth - 0.03])),
      edges: boxEdges(list.map(([b, h]) => ({ ...b, height: h + 0.002 }))),
    };
  }, [spots]);
  useDisposable(edges);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [edges, invalidate]);
  return (
    <>
      <Instances places={places} geometry={CUBE} colors={bars.map((b) => b.color)} castShadow receiveShadow onHover={(k) => onHover(k === null ? null : (bars[k]?.stand.id ?? null))} onPick={(k) => bars[k] && onPick(bars[k].stand.id)}>
        <meshStandardMaterial roughness={0.5} metalness={0.1} />
      </Instances>
      <lineSegments geometry={edges} renderOrder={6}>
        <lineBasicMaterial color={BAR_EDGE.color} transparent opacity={BAR_EDGE.opacity} toneMapped={false} />
      </lineSegments>
    </>
  );
}

let groundShadow: Texture | null = null;
/** One soft floor shadow shared by every piece of equipment; it is small and lives as long as the page. */
function useGroundShadow(): Texture {
  return (groundShadow ??= groundShadowTexture());
}

interface MarksProps extends MouseProps {
  look: EquipmentLook;
  selected: boolean;
  hovered: boolean;
}

/** What belongs to one object only: its outline, the see-through body of a planned one, the patch under the selected one, the sign of an alarm. */
function Marks({ look: { o, box, glass, bar }, selected, hovered, onHover, onPick }: MarksProps) {
  // Glass and bars have their body drawn with all the others; only a planned object gets its own here.
  const planned = o.status !== "installed" && !glass && !bar;
  const solid = !planned;
  const turned = o.rotationDeg === 90 || o.rotationDeg === 270;
  const mouse = solid
    ? {}
    : {
        onPointerOver: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          onHover(o.id);
        },
        onPointerOut: () => onHover(null),
        onClick: (e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          if (e.delta < 5) onPick(o.id);
        },
      };
  return (
    <>
      <group position={[box.x, 0, box.z]} rotation={[0, box.rotationY, 0]}>
        {selected || hovered || !solid ? (
          <mesh position={[0, box.height / 2, 0]} {...mouse}>
            <boxGeometry args={[box.width - 0.018, box.height + 0.002, box.depth - 0.018]} />
            {/* A body that is drawn elsewhere gets only its outline here. */}
            {solid ? <meshBasicMaterial visible={false} /> : <meshStandardMaterial color={equipmentPaint(o.itemClass).body} roughness={0.62} metalness={0.1} transparent opacity={0.4} depthWrite={false} />}
            <Edges threshold={15} color={selected ? SELECT : hovered ? "#ffffff" : "#b7cbe0"} lineWidth={selected ? 2.8 : hovered ? 2 : 1} />
          </mesh>
        ) : null}
        {alarmLevel(o) && !glass ? <AlarmSign y={box.height + SIGN_SIZE * 0.62} /> : null}
      </group>
      {selected ? (
        <mesh rotation={[-HALF_PI, 0, 0]} position={[box.x, 0.009, box.z]} renderOrder={FLOOR_ORDER.selected}>
          <planeGeometry args={[(turned ? box.depth : box.width) + 0.2, (turned ? box.width : box.depth) + 0.2]} />
          <meshBasicMaterial color={SELECT} transparent toneMapped={false} {...PAINT} />
        </mesh>
      ) : null}
    </>
  );
}

interface FloorEquipmentProps {
  looks: ReadonlyArray<EquipmentLook>;
  /** What is mounted in each rack; empty while it loads. */
  contents: ReadonlyMap<number, ReadonlyArray<MountedPlate>>;
  /** Pixels per metre of the rack fronts. */
  frontScale: number;
  selectedId: number | null;
  hoverId: number | null;
  glassLook: GlassLook;
  onHover: (id: number | null) => void;
  onPick: (o: SceneObject) => void;
}

/**
 * The racks and the floor equipment in their real size and paint. A rack shows its rails and the equipment mounted in it on the front
 * and a perforated door on the back; other equipment is built from parts (`FloorCabinet`). The name is on top.
 */
export const FloorEquipment = memo(function FloorEquipment({ looks, contents, frontScale, selectedId, hoverId, glassLook, onHover, onPick }: FloorEquipmentProps) {
  // the scene is read again every few seconds: what stands where is worked out anew only when it has changed
  const standsKey = JSON.stringify(looks.map(ofLook));
  const stands = useMemo(() => JSON.parse(standsKey) as Stand[], [standsKey]);
  const solid = useMemo(() => stands.filter((s) => s.solid), [stands]);
  const racks = useMemo(() => [...groupBy(solid.filter((s) => s.totalU !== null), (s) => `${s.box.width}x${s.box.depth}x${s.box.height}`)], [solid]);
  const machines = useMemo(() => [...groupBy(solid.filter((s) => s.totalU === null), (s) => `${s.itemClass}|${s.make}|${s.box.width}x${s.box.depth}x${s.box.height}`)], [solid]);
  const ground = useGroundShadow();
  const byId = useMemo(() => new Map(looks.map((l) => [l.o.id, l])), [looks]);
  const standById = useMemo(() => new Map(stands.map((s) => [s.id, s])), [stands]);
  // A bar's height follows its reading, so it is kept apart from what stands where.
  const barKey = JSON.stringify(looks.flatMap((l) => (l.bar && !l.glass ? [[l.o.id, Math.round(l.bar.share * 200) / 200, l.bar.color]] : [])));
  const bars = useMemo(
    () =>
      (JSON.parse(barKey) as Array<[number, number, string]>).flatMap(([id, share, color]) => {
        const stand = standById.get(id);
        return stand ? [{ stand, color, height: Math.max(BAR_MIN_M, Math.min(1, share) * stand.box.height) }] : [];
      }),
    [barKey, standById],
  );
  const glassKey = JSON.stringify(looks.flatMap((l) => (l.glass ? [[l.o.id, l.glass]] : [])));
  const glass = useMemo(
    () =>
      (JSON.parse(glassKey) as Array<[number, string]>).flatMap(([id, color]) => {
        const stand = standById.get(id);
        return stand ? [{ stand, color }] : [];
      }),
    [glassKey, standById],
  );

  const places = useMemo(
    () => ({
      grounds: solid.map((s) => partOf(baseOf(s), [0, 0.006, 0], [-HALF_PI, 0, 0], [s.box.width + 0.34, s.box.depth + 0.34, 1])),
      lamps: solid.map((s) => partOf(baseOf(s), [0, s.box.height - 0.028, s.box.depth / 2 - 0.004], [0, 0, 0], [Math.min(0.26, s.box.width * 0.42), 0.014, 0.012])),
      fronts: new Map(solid.flatMap((s): [number, Matrix4][] => (s.totalU === null ? [] : [[s.id, partOf(baseOf(s), [0, s.box.height / 2, s.box.depth / 2 - 0.009], [0, 0, 0], [s.box.width - 0.02 - BEVEL * 2, s.box.height - BEVEL * 2, 1])]]))),
      // the name on top of a floor unit; a rack has its name on a tag over it
      labels: new Map(stands.flatMap((s): [number, Matrix4][] => (s.kind === "glass" || s.totalU !== null ? [] : [[s.id, partOf(standing(s.box.x, s.box.z, 0), [0, s.box.height + 0.004, 0], [-HALF_PI, 0, 0], [...topSize(s.box), 1])]]))),
    }),
    [solid, stands],
  );
  // Racks of a hidden row keep their picture, so showing them again is quick.
  const fronts = useMemo(
    () =>
      stands.flatMap(({ id, totalU, box }): Picture[] => {
        if (totalU === null) return [];
        const items = contents.get(id) ?? null;
        return [{ id, key: `${box.width}x${box.height}|${totalU}|${frontScale}|${JSON.stringify(items)}`, draw: () => rackFrontTexture({ widthM: box.width, heightM: box.height, totalU, items, scale: frontScale }) }];
      }),
    [stands, contents, frontScale],
  );
  const labels = useMemo(
    () =>
      looks.flatMap(({ o, box, ink }): Picture[] => {
        if (o.rack) return [];
        const [across, deep] = topSize(box);
        return [{ id: o.id, key: `${o.name}|${ink}|${across}|${deep}`, draw: () => topLabelTexture(o.name, across, deep, ink) }];
      }),
    [looks],
  );

  const pick = (id: number) => {
    const look = byId.get(id);
    if (look) onPick(look.o);
  };
  const heated = solid.flatMap((stand) => {
    const colors = byId.get(stand.id)?.heat;
    return colors ? [{ stand, colors }] : [];
  });
  const tinted = useMemo(
    () =>
      solid.flatMap((s) => {
        const look = byId.get(s.id);
        return look?.tint && !look.heat ? [{ color: look.tint, place: partOf(baseOf(s), [0, s.box.height + 0.002, 0], [-HALF_PI, 0, 0], [s.box.width - 0.02, s.box.depth - 0.02, 1]) }] : [];
      }),
    [solid, byId],
  );
  const tintPlaces = useMemo(() => tinted.map((t) => t.place), [tinted]);

  return (
    <>
      <Instances places={places.grounds} geometry={FACE} renderOrder={FLOOR_ORDER.shadows}>
        <meshBasicMaterial map={ground} transparent toneMapped={false} {...PAINT} />
      </Instances>
      {racks.map(([size, list]) => (
        <RackShells key={size} stands={list} onHover={onHover} onPick={pick} />
      ))}
      {machines.map(([kind, list]) => (
        <Machines key={kind} kind={kind} stands={list} onHover={onHover} onPick={pick} />
      ))}
      <Pictures pictures={fronts} places={places.fronts}>
        {(map) => <meshStandardMaterial map={map} emissiveMap={map} emissive="#ffffff" emissiveIntensity={0.16} roughness={0.55} metalness={0.2} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />}
      </Pictures>
      <Instances places={places.lamps} geometry={CUBE} colors={solid.map((s) => byId.get(s.id)?.lamp ?? "#ffffff")}>
        <meshBasicMaterial toneMapped={false} />
      </Instances>
      <Instances places={tintPlaces} geometry={FACE} colors={tinted.map((t) => t.color)} renderOrder={2}>
        <meshBasicMaterial transparent toneMapped={false} {...PAINT} />
      </Instances>
      {heated.length > 0 ? <HeatRise racks={heated} /> : null}
      {bars.length > 0 ? <Bars bars={bars} onHover={onHover} onPick={pick} /> : null}
      {glass.length > 0 ? <GlassShells list={glass} opacity={glassLook.opacity} edgeColor={glassLook.edgeColor} edgeOpacity={glassLook.edgeOpacity} onHover={onHover} onPick={pick} /> : null}
      <Pictures pictures={labels} places={places.labels} renderOrder={3}>
        {(map) => <meshBasicMaterial map={map} transparent toneMapped={false} {...PAINT} />}
      </Pictures>
      {looks.map((look) => {
        const { o, glass: seeThrough, bar } = look;
        const hovered = o.id === hoverId;
        const planned = o.status !== "installed" && !seeThrough && !bar;
        if (!hovered && o.id !== selectedId && !planned && !(alarmLevel(o) && !seeThrough)) return null;
        return <Marks key={o.id} look={look} selected={o.id === selectedId} hovered={hovered} onHover={onHover} onPick={pick} />;
      })}
    </>
  );
});

/** Width and depth of the lettering on top, as seen from above with the columns running across. */
function topSize(box: Box3): [number, number] {
  const turned = Math.abs(Math.sin(box.rotationY)) > 0.5;
  return [(turned ? box.depth : box.width) - 0.06, (turned ? box.width : box.depth) - 0.06];
}
