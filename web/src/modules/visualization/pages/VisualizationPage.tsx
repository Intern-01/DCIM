import { mdiChartLine, mdiClose, mdiFitToPageOutline, mdiFullscreen, mdiMagnifyMinusOutline, mdiMagnifyPlusOutline, mdiPencil, mdiRedo, mdiRefresh, mdiUndo } from "@mdi/js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Workspace } from "@/app/layout/AppLayout";
import { LocationPicker } from "@/app/layout/LocationPicker";
import { flattenLocations, useLocationScope, useLocationTree } from "@/app/layout/locations";
import { useCan } from "@/shared/api/session";
import { ApiError, apiUrl, errorMessage } from "@/shared/api/apiFetch";
import { formatNumber } from "@/shared/format";
import { Box } from "@/shared/ui/Box";
import { Button, ButtonGroup, ToolButton } from "@/shared/ui/Button";
import { Select } from "@/shared/ui/Field";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { PageHeader } from "@/shared/ui/PageHeader";
import { NO_SIZE, parseSize } from "@/shared/ui/SizeInputs";
import type { Size } from "@/shared/ui/SizeInputs";
import { useDebounced } from "@/shared/useDebounced";
import { useStoredState } from "@/shared/useStoredState";

import { changeArea, createArea, deleteArea, discardCreatedItem, getFound, getModels, getScene, getUnplaced, movePlacement, patchVents, placeItem, removePlacement, resizePlacement, sceneKey, unplacedKey } from "../api";
import type { PlacementWrite, SceneArea, SceneObject, Tile, UnplacedItem } from "../api";
import { ventChange } from "../vents";
import { areaBody, doorGap, doorMiddle, doorNear, doorsMeet, draggedBox, movedArea, nextAreaName, slidDoor, turnedArea } from "../areas";
import { hasAirflow } from "../airflow";
import { COLOUR_MODES, isUsedMode, MAP_VIEWS, rackLevels } from "../colours";
import type { ColourMode, MapView, ModeThresholds, RackLevel, RackLook } from "../colours";
import { LimitsDialog, MapCorner } from "../components/MapCorner";
import { ViewBar } from "../components/ViewBar";
import { useSystemThresholds } from "../useSystemThresholds";
import { POWER_KEY, getDownstream, getPowerPath } from "@/modules/power/api";
import { AreaPanel, DoorPanel } from "../components/AreaPanels";
import { EditPalette } from "../components/EditPalette";
import type { FloorTool } from "../components/EditPalette";
import { FloorMap2D } from "../components/FloorMap2D";
import type { AreaPart, FloorMapApi, Ghost } from "../components/FloorMap2D";
import { ObjectPanel } from "../components/ObjectPanel";
import { EMPTY_DRAFT, PlacePanel } from "../components/PlacePanel";
import type { NewAssetDraft } from "../components/PlacePanel";
import { PowerPathBox } from "../components/PowerPathBox";
import { nameMatches, RackList } from "../components/RackList";
import { defaultRoom } from "../rooms";
import { EMPTY_HISTORY, pushStep, redoStep, undoAll, undoStep } from "../editHistory";
import type { EditHistory, EditStep } from "../editHistory";
import { baseFootprint, checkPlacement, nextRotation, rangeLabel, rotated, snap } from "../geometry";
import type { TileRect } from "../geometry";
import { heatPoints, heatStops } from "../heatmap";
import type { HeatmapKind, HeatOn } from "../heatmap";
import { usePointerDrag } from "../usePointerDrag";
import type { PressEvent } from "../usePointerDrag";
import { hasPopup, presetAngles } from "../scene3d";
import type { RigApi } from "../three/OrbitRig";
import { webglAvailable } from "../three/webgl";

const DownstreamTables = lazy(() => import("@/modules/power/components/PowerViews").then((m) => ({ default: m.DownstreamTables })));

// three.js is only downloaded when the 3D view or the rack pop-up is opened.
const Floor3D = lazy(() => import("../components/Floor3D"));
const RackPopup = lazy(() => import("../components/RackPopup"));
const EquipmentPopup = lazy(() => import("../components/EquipmentPopup"));
// The chart library likewise loads with the first trend.
const SensorTrendModal = lazy(() => import("../components/SensorTrendModal").then((m) => ({ default: m.SensorTrendModal })));

type View = "2d" | "3d";
const VIEWS: ReadonlyArray<{ value: View; label: string }> = [
  { value: "2d", label: "2D" },
  { value: "3d", label: "3D" },
];

type Tool =
  | { kind: "none" }
  | { kind: "place"; itemClass: string; source: "existing" | "new"; itemId: number | null; draft: NewAssetDraft; rotation: number; pinned: Tile | null }
  /** Floor vents and new areas: `from` is where a drag started and `to` where the pointer is; both null between drags. */
  | { kind: "vents" | "area"; from: Tile | null; to: Tile | null }
  | { kind: "door" }
  /** An area or a door being dragged: `draft` is drawn in place of the area. It stays until the server has answered. */
  | { kind: "shift"; draft: SceneArea; dropped: boolean }
  | DragTool;

/** An asset being dragged on the map, or onto it from the "Not on the plan" list. */
interface DragTool {
  kind: "drag";
  itemId: number;
  itemClass: string;
  label: string;
  /** Tiles taken at rotation 0. */
  base: { cols: number; rows: number };
  rotation: number;
  /** Point of the object under the pointer, in tiles from its top-left corner. */
  grab: Tile;
  /** Where it stood before; null when it comes from the list. */
  from: Position | null;
  /** Where the pointer let it go: the outline stays there until the server has answered. */
  dropped: Tile | null;
}

interface Position {
  gridCol: number;
  gridRow: number;
  rotationDeg: number;
}

const NO_TOOL: Tool = { kind: "none" };
/** What is not on the map yet is held by the middle of its first tile. */
const FIRST_TILE: Tile = { col: 0.5, row: 0.5 };
const REFRESH_OPTIONS = [
  { value: 0, label: "Off" },
  { value: 5, label: "5 seconds" },
  { value: 10, label: "10 seconds" },
  { value: 30, label: "30 seconds" },
  { value: 60, label: "1 minute" },
];

/** Room at the right of the 2D plan for the legend boxes over its corner: the widest of them and its margins. */
const LEGEND_ROOM_PX = 246;

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA" || target.isContentEditable);
}

/** Floor map. The map is also the layout editor: Edit layout turns the side panels into a palette and a link form. */
export function VisualizationPage() {
  const canEdit = useCan("editor");
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const { data: tree } = useLocationTree();
  const { locationId } = useLocationScope();

  const all = useMemo(() => flattenLocations(tree ?? []), [tree]);
  const rooms = useMemo(() => all.filter((l) => l.level === "room"), [all]);
  // opens on a room of the location chosen elsewhere, but every room can be chosen here
  const fallbackRoom = useMemo(() => {
    const scope = all.find((l) => l.id === locationId);
    return defaultRoom(rooms.filter((r) => scope && (r.id === scope.id || r.path.startsWith(`${scope.path} › `)))) ?? defaultRoom(rooms);
  }, [all, rooms, locationId]);
  const room = rooms.find((r) => r.id === Number(params.get("room"))) ?? fallbackRoom;
  const roomId = room?.id ?? 0;

  // ?colour= from the dashboard shows the racks by what was clicked there; the choice made here stays what it was
  const [storedView, setOwnView] = useStoredState<MapView>("viz.show", "temperature");
  // whatever the browser kept is used only when it is one of the views
  const ownView: MapView = MAP_VIEWS.some((v) => v.value === storedView) ? storedView : "temperature";
  const askedMode = COLOUR_MODES.find((m) => m.value === params.get("colour"))?.value;
  // Limits come from Settings › System until this browser changes them on the Display panel.
  const systemThresholds = useSystemThresholds();
  const [ownThresholds, setThresholds] = useStoredState<ModeThresholds | null>("viz.thresholds", null);
  // limits saved before a colour was added have none for it: those come from the system
  const thresholds = useMemo(() => ({ ...systemThresholds, ...ownThresholds }), [systemThresholds, ownThresholds]);
  /** Temperature with its heat map; kept for the next time Temperature is shown. */
  const [heatWithTemperature, setHeatWithTemperature] = useStoredState("viz.temperatureHeat", false);
  const [rackLook, setRackLook] = useStoredState<RackLook>("viz.racks", "solid");
  const [heatOn, setHeatOn] = useStoredState<HeatOn>("viz.heatOn", "floor");
  // The map shows one thing at a time; the racks are coloured by it, or by their status where it has no colour of its own.
  const mapView: MapView = askedMode ?? ownView;
  const mode: ColourMode = mapView === "humidity" || mapView === "airflow" ? "status" : mapView;
  const heatmap: HeatmapKind = mapView === "humidity" ? "humidity" : mapView === "temperature" && heatWithTemperature ? "temperature" : "off";
  const airflowOn = mapView === "airflow";
  /** Another view: what the one before put on the map goes with it, the legend line that was picked and the power path. */
  const showView = (next: MapView) => {
    setPicked(null);
    setPathId(null);
    setOwnView(next);
    if (askedMode === undefined) return;
    const rest = new URLSearchParams(params);
    rest.delete("colour");
    setParams(rest, { replace: true });
  };
  const setHeat = (on: HeatOn | "off") => {
    if (on === "off") return setHeatWithTemperature(false);
    if (mapView === "temperature") setHeatWithTemperature(true);
    setHeatOn(on);
  };
  /** The legend line that was clicked: only racks at that level stay solid. It holds for the colour it was picked in. */
  const [picked, setPicked] = useState<{ mode: ColourMode; level: RackLevel } | null>(null);
  const group = picked?.mode === mode ? picked.level : null;
  /** Rack name, make or model typed above the rack list. */
  const [search, setSearch] = useState("");
  /** The rack or unit whose power path is on the map. */
  const [pathId, setPathId] = useState<number | null>(null);
  const [showSensors, setShowSensors] = useStoredState("viz.sensors", true);
  const [showBackground, setShowBackground] = useStoredState("viz.background", true);
  const [refreshS, setRefreshS] = useStoredState("viz.refresh", 10);
  // Always opens in 3D; the 2D/3D choice lasts until the page is left.
  const [view, setView] = useState<View>("3d");
  const [zoom, setZoom] = useState(1);
  const [selectedId, setSelectedObject] = useState<number | null>(null);
  /** Edit mode: the chosen area or door. One thing is chosen at a time, an asset or a part of the floor. */
  const [part, setPart] = useState<AreaPart | null>(null);
  const setSelectedId = useCallback((id: number | null) => {
    setSelectedObject(id);
    setPart(null);
  }, []);
  const selectPart = useCallback((next: AreaPart | null) => {
    setSelectedObject(null);
    setPart(next);
  }, []);
  /** Rack or floor unit shown in the pop-up and sensor shown in the trend dialog. */
  const [popupId, setPopupId] = useState<number | null>(null);
  const [trendId, setTrendId] = useState<number | null>(null);
  const rig = useRef<RigApi>(null);
  const can3d = useMemo(() => webglAvailable(), []);

  const [editing, setEditing] = useState(params.get("edit") === "1");
  const [tool, setTool] = useState<Tool>(NO_TOOL);
  const [hover, setHover] = useState<Tile | null>(null);
  const [history, setHistory] = useState<EditHistory>(EMPTY_HISTORY);
  const [busy, setBusy] = useState(false);
  /** The change on its way to the server, and the changes including it: Save and Cancel wait for it. */
  const running = useRef<Promise<unknown>>(Promise.resolve());
  const latestHistory = useRef(EMPTY_HISTORY);
  const [editError, setEditError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const mapBox = useRef<HTMLDivElement>(null);
  const map = useRef<FloorMapApi>(null);
  const { press, cancel: cancelDrag } = usePointerDrag();
  /** Pointer position during a drag, for the name shown beside it outside the grid. */
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);

  // A created asset gets a new id when its creation is undone and redone; later steps follow it through this map.
  const alias = useRef(new Map<number, number>());
  const cur = useCallback((id: number) => alias.current.get(id) ?? id, []);
  const rebind = useCallback((oldId: number, newId: number) => {
    for (const [key, value] of alias.current) if (value === oldId) alias.current.set(key, newId);
    alias.current.set(oldId, newId);
  }, []);

  // The same for areas: their ids have nothing to do with those of assets.
  const areaAlias = useRef(new Map<number, number>());
  const curArea = (id: number) => areaAlias.current.get(id) ?? id;
  const rebindArea = (oldId: number, newId: number) => {
    for (const [key, value] of areaAlias.current) if (value === oldId) areaAlias.current.set(key, newId);
    areaAlias.current.set(oldId, newId);
  };

  const sceneQuery = useQuery({
    queryKey: sceneKey(roomId),
    queryFn: ({ signal }) => getScene(roomId, signal),
    enabled: roomId > 0,
    refetchInterval: refreshS > 0 ? refreshS * 1000 : false,
    retry: false,
    meta: { silent: true },
  });
  const scene = sceneQuery.data;
  const heatKey = useMemo(() => {
    if (!scene || heatmap === "off") return null;
    const readings = heatPoints(scene.objects, heatmap);
    return readings.length > 0 ? heatStops(heatmap, readings) : null;
  }, [scene, heatmap]);
  const unplacedQuery = useQuery({
    queryKey: unplacedKey(roomId),
    queryFn: ({ signal }) => getUnplaced(roomId, signal),
    enabled: roomId > 0 && editing && Boolean(scene),
    meta: { silent: true },
  });
  const unplaced = useMemo(() => unplacedQuery.data ?? [], [unplacedQuery.data]);

  // Models of the class being placed; a new asset uses the first one until another is picked.
  const placeClass = tool.kind === "place" ? tool.itemClass : "";
  const modelsQuery = useQuery({
    queryKey: ["models", placeClass],
    queryFn: ({ signal }) => getModels(placeClass, signal),
    enabled: placeClass !== "",
    staleTime: 60_000,
  });
  const placeModels = useMemo(() => modelsQuery.data ?? [], [modelsQuery.data]);
  const placeModel = tool.kind === "place" ? (placeModels.find((m) => m.id === tool.draft.modelId) ?? placeModels[0] ?? null) : null;

  const objects = useMemo(() => scene?.objects ?? [], [scene]);
  const racks = useMemo(() => objects.filter((o) => o.rack && o.gridCol !== null), [objects]);
  const selected = objects.find((o) => o.id === selectedId) ?? null;
  // What gets a details box beside the map. Racks and floor units have none outside Edit layout: everything about them is in their pop-up.
  const detail = selected && (editing || !hasPopup(selected)) ? selected : null;
  // Power: a selected UPS, PDU or generator, or ?feeds= from the Power page, marks the racks it feeds.
  const feedsParam = Number(params.get("feeds")) || null;
  const feedsId = editing ? null : feedsParam;
  const feeds = useQuery({ queryKey: [...POWER_KEY, "downstream", feedsId], queryFn: ({ signal }) => getDownstream(feedsId!, signal), enabled: feedsId !== null });
  const fed = useMemo(() => (feedsId !== null && feeds.data ? new Set(feeds.data.racks.map((r) => r.cabinetId)) : null), [feedsId, feeds.data]);
  const [limitsOpen, setLimitsOpen] = useState(false);
  // The legend counts the racks at each level; a click on a line picks them out.
  const levels = useMemo(() => rackLevels(racks, mode, thresholds), [racks, mode, thresholds]);
  const counts = useMemo(() => {
    const count: Record<RackLevel, number> = { ok: 0, warn: 0, crit: 0, off: 0 };
    for (const level of levels.values()) count[level]++;
    return count;
  }, [levels]);
  // Makes and models inside the racks are looked up on the server; rack names are matched here.
  const term = useDebounced(search.trim());
  const asked = term.length >= 2 && term === search.trim() ? term : "";
  const findQuery = useQuery({
    queryKey: ["floor-find", roomId, asked],
    queryFn: ({ signal }) => getFound(roomId, asked, signal),
    enabled: roomId > 0 && asked !== "" && !editing,
    staleTime: 30_000,
    meta: { silent: true },
  });
  const found = useMemo(() => new Map((asked === "" ? [] : (findQuery.data ?? [])).map((f) => [f.cabinetId, f])), [asked, findQuery.data]);
  const pathQuery = useQuery({ queryKey: [...POWER_KEY, "path", pathId], queryFn: ({ signal }) => getPowerPath(pathId!, signal), enabled: pathId !== null && !editing });
  const path = pathId !== null && !editing ? (pathQuery.data ?? null) : null;
  const only = useMemo(() => (group ? new Set(racks.filter((o) => levels.get(o.id) === group).map((o) => o.id)) : null), [group, racks, levels]);
  /**
   * What stays solid on the map while the rest turns to glass: everything on the power path; or the racks of the legend line
   * that was clicked and of the search; or the racks fed from the Power page's source. Null: nothing is picked out.
   */
  const focus = useMemo(() => {
    if (editing) return null;
    if (path) return new Set([path.itemId, ...path.nodes.map((n) => n.itemId)]);
    const text = search.trim();
    if (group || text !== "") {
      const ids = racks.filter((o) => (!only || only.has(o.id)) && (text === "" || nameMatches(o, text) || found.has(o.id))).map((o) => o.id);
      // a search that finds nothing leaves the map as it is
      return ids.length > 0 || group ? new Set(ids) : null;
    }
    return fed;
  }, [editing, path, search, group, only, racks, found, fed]);
  /** The count over each rack that holds what was searched for. */
  const pins = useMemo(() => new Map([...found].filter(([id]) => focus?.has(id)).map(([id, f]) => [id, f.count])), [found, focus]);
  const canAirflow = useMemo(() => hasAirflow(objects), [objects]);
  /** The power path is drawn on the plain map: a heat map or the airflow under it would be two things at once. */
  const showPath = (id: number) => {
    showView("status");
    setPathId(id);
    setPopupId(null);
    setSelectedId(null);
    setPicked(null);
    setSearch("");
    if (can3d) setView("3d");
  };
  const popup = objects.find((o) => o.id === popupId && hasPopup(o)) ?? null;
  const trendSensor = objects.find((o) => o.id === trendId && o.sensor) ?? null;
  // The layout is edited on the 2D map: Edit layout in 3D switches to it and comes back afterwards.
  const show3d = view === "3d" && can3d && !editing;
  const equipment = useMemo(() => objects.filter((o) => !o.rack && !o.sensor && o.gridCol !== null), [objects]);
  const openObject = useCallback((o: SceneObject) => {
    if (hasPopup(o)) setPopupId(o.id);
    else if (o.sensor) setTrendId(o.id);
  }, []);
  const select3d = useCallback((o: SceneObject | null) => setSelectedId(o?.id ?? null), [setSelectedId]);

  const areas = useMemo(() => scene?.areas ?? [], [scene]);
  const partArea = editing && part ? (areas.find((a) => a.id === part.areaId) ?? null) : null;
  const partDoor = partArea && part?.door != null ? (partArea.doors[part.door] ?? null) : null;
  /** The chosen area or door with what is typed in its panel, before Save. */
  const [preview, setPreview] = useState<SceneArea | null>(null);
  /** What the map draws: the scene, with the area being dragged or changed as it will be. */
  const shifted = tool.kind === "shift" ? tool.draft : editing ? preview : null;
  const mapScene = useMemo(() => (scene && shifted ? { ...scene, areas: areas.map((a) => (a.id === shifted.id ? shifted : a)) } : scene), [scene, areas, shifted]);

  const clearFeeds = () => {
    const next = new URLSearchParams(params);
    next.delete("feeds");
    setParams(next, { replace: true });
  };
  const goRoom = (target: number, source: number) => {
    leaveRoomState();
    const next = new URLSearchParams(params);
    next.set("room", String(target));
    next.set("feeds", String(source));
    setParams(next, { replace: true });
  };

  const leaveRoomState = () => {
    setSelectedId(null);
    setPopupId(null);
    setTrendId(null);
    setPathId(null);
    setPicked(null);
    setSearch("");
    setTool(NO_TOOL);
    setHistory(EMPTY_HISTORY);
    latestHistory.current = EMPTY_HISTORY;
    setEditError(null);
    alias.current.clear();
    areaAlias.current.clear();
  };

  // ------------------------------------------------------------------ ghost outline
  /** Outline of the object being placed or dragged with the pointer at `anchor`: placing holds it by its first tile, dragging where it was grabbed. */
  const ghostAt = useCallback(
    (anchor: Tile | null): Ghost | null => {
      if (!scene || (tool.kind !== "place" && tool.kind !== "drag") || !anchor) return null;
      let base: { cols: number; rows: number };
      let label: string;
      let itemClass: string;
      let exceptId: number | undefined;
      if (tool.kind === "place") {
        const existing = tool.source === "existing" ? unplaced.find((u) => u.id === tool.itemId) : undefined;
        itemClass = tool.itemClass;
        base = existing ? existing.footprint : baseFootprint(tool.itemClass, placeModel, scene.grid.tileSizeM, parseSize(tool.draft.size));
        label = existing?.name ?? (tool.draft.name.trim() || "New");
      } else {
        itemClass = tool.itemClass;
        base = tool.base;
        label = tool.label;
        exceptId = tool.itemId;
      }
      const size = rotated(base, tool.rotation);
      const hold = tool.kind === "drag" ? tool.grab : FIRST_TILE;
      const grab = { col: Math.min(hold.col, size.cols), row: Math.min(hold.row, size.rows) };
      const rect: TileRect = snap({ col: anchor.col - grab.col, row: anchor.row - grab.row, cols: size.cols, rows: size.rows }, itemClass, scene.grid, objects, exceptId);
      if (tool.kind === "drag") label = `${label}  ${rangeLabel(rect, scene.grid)}`;
      return { rect, rotationDeg: tool.rotation, label, check: checkPlacement(rect, itemClass, scene.grid, objects, exceptId) };
    },
    [scene, tool, unplaced, objects, placeModel],
  );
  const ghost = useMemo(() => ghostAt(tool.kind === "place" ? (tool.pinned ?? hover) : tool.kind === "drag" ? (tool.dropped ?? hover) : hover), [ghostAt, tool, hover]);

  const boxDraft = useMemo(() => {
    if (!scene || (tool.kind !== "vents" && tool.kind !== "area") || !tool.from || !tool.to) return null;
    if (tool.kind === "area") {
      const box = draggedBox(tool.from, tool.to, scene.grid);
      const t = scene.grid.tileSizeM;
      return { rect: { col: box.leftM / t, row: box.topM / t, cols: box.lengthM / t, rows: box.widthM / t }, remove: false, label: `${formatNumber(box.lengthM, 1)} × ${formatNumber(box.widthM, 1)} m` };
    }
    const { rect, add, remove } = ventChange(scene, tool.from, tool.to);
    const count = add.length + remove.length;
    return { rect, remove: remove.length > 0, label: `${remove.length > 0 ? "Remove" : "Add"} ${count} ${count === 1 ? "vent" : "vents"}` };
  }, [scene, tool]);

  /** The door a click at this point of the grid would add. */
  const doorTarget = useCallback(
    (at: Tile | null) => {
      if (!scene || !at) return null;
      const near = doorNear(areas, { x: at.col * scene.grid.tileSizeM, y: at.row * scene.grid.tileSizeM });
      if (!near) return null;
      const area: SceneArea = { ...near.area, doors: [...near.area.doors, near.door] };
      const index = near.area.doors.length;
      return { from: near.area, area, index, gap: doorGap(area, near.door, index)!, ok: !doorsMeet(area, areas) };
    },
    [scene, areas],
  );
  const doorDraft = useMemo(() => (tool.kind === "door" ? doorTarget(hover) : null), [tool.kind, doorTarget, hover]);

  // ------------------------------------------------------------------ layout changes
  const run = (action: () => Promise<EditHistory | void>): Promise<boolean> => {
    const done = perform(action);
    running.current = done;
    return done;
  };
  const perform = async (action: () => Promise<EditHistory | void>): Promise<boolean> => {
    setBusy(true);
    setEditError(null);
    setFieldErrors({});
    try {
      const next = await action();
      if (next) {
        latestHistory.current = next;
        setHistory(next);
      }
      return true;
    } catch (error) {
      setEditError(errorMessage(error));
      if (error instanceof ApiError) setFieldErrors(error.fieldErrors);
      return false;
    } finally {
      await Promise.all([queryClient.invalidateQueries({ queryKey: sceneKey(roomId) }), queryClient.invalidateQueries({ queryKey: unplacedKey(roomId) })]);
      setBusy(false);
    }
  };

  /** Puts an asset that already exists on the plan. */
  const placeExisting = async (item: { id: number; name: string }, position: Position): Promise<EditStep> => {
    await placeItem(roomId, { itemId: item.id, ...position });
    return {
      label: `Place ${item.name}`,
      undo: () => removePlacement(roomId, cur(item.id)),
      redo: async () => void (await placeItem(roomId, { itemId: cur(item.id), ...position })),
    };
  };

  const place = () => {
    if (tool.kind !== "place" || !tool.pinned || !ghost) return;
    const position = { gridCol: ghost.rect.col, gridRow: ghost.rect.row, rotationDeg: tool.rotation };
    void run(async () => {
      let step: EditStep;
      let placedId: number;
      if (tool.source === "existing") {
        const item = unplaced.find((u) => u.id === tool.itemId);
        if (!item) throw new Error("Pick an asset.");
        placedId = item.id;
        step = await placeExisting(item, position);
      } else {
        const d = tool.draft;
        const body: PlacementWrite = {
          newItem: {
            name: d.name.trim(),
            modelId: placeModel?.id ?? 0,
            rowName: d.rowName.trim() || null,
            status: d.status,
            customer: d.customer.trim() || null,
            powerLimitKw: d.powerLimitKw === "" ? null : Number(d.powerLimitKw),
            size: tool.itemClass === "sensor" ? null : parseSize(d.size),
          },
          ...position,
        };
        const created = await placeItem(roomId, body);
        placedId = created.itemId;
        step = {
          label: `Add ${created.name}`,
          undo: () => discardCreatedItem(cur(created.itemId)),
          redo: async () => {
            const again = await placeItem(roomId, body);
            rebind(cur(created.itemId), again.itemId);
          },
        };
      }
      setTool(NO_TOOL);
      setSelectedId(placedId);
      return pushStep(history, step);
    });
  };

  const change = (o: { id: number; name: string }, from: Position, to: Position, verb: string) =>
    run(async () => {
      await movePlacement(roomId, o.id, to);
      return pushStep(history, {
        label: `${verb} ${o.name}`,
        undo: async () => void (await movePlacement(roomId, cur(o.id), from)),
        redo: async () => void (await movePlacement(roomId, cur(o.id), to)),
      });
    });

  const rotateSelected = (rotationDeg: number) => {
    if (busy) return;
    if (selected?.gridCol === null || selected?.gridRow === null || !selected) return;
    const from = { gridCol: selected.gridCol, gridRow: selected.gridRow, rotationDeg: selected.rotationDeg };
    void change(selected, from, { ...from, rotationDeg }, "Rotate");
  };

  /** The size belongs to the asset: the Assets page and the rack drawings read it too. */
  const resizeSelected = async (to: Size): Promise<boolean> => {
    const o = selected;
    if (!o) return false;
    const from = o.size ?? NO_SIZE;
    const resize = async (id: number, size: Size) => {
      await resizePlacement(roomId, id, size);
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["items"] }), queryClient.invalidateQueries({ queryKey: ["elevation"] })]);
    };
    return run(async () => {
      await resize(o.id, to);
      return pushStep(history, { label: `Resize ${o.name}`, undo: () => resize(cur(o.id), from), redo: () => resize(cur(o.id), to) });
    });
  };

  const removeSelected = () => {
    const o = selected;
    if (!o || o.gridCol === null || o.gridRow === null) return;
    const from = { gridCol: o.gridCol, gridRow: o.gridRow, rotationDeg: o.rotationDeg };
    void run(async () => {
      await removePlacement(roomId, o.id);
      setSelectedId(null);
      return pushStep(history, {
        label: `Remove ${o.name}`,
        undo: async () => void (await placeItem(roomId, { itemId: cur(o.id), ...from })),
        redo: () => removePlacement(roomId, cur(o.id)),
      });
    });
  };

  // ------------------------------------------------------------------ areas and their doors
  /** Every change sends the whole area with its doors, so taking it back is sending what it was. */
  const saveArea = (from: SceneArea, to: SceneArea, label: string) =>
    run(async () => {
      await changeArea(roomId, from.id, areaBody(to));
      return pushStep(history, {
        label,
        undo: async () => void (await changeArea(roomId, curArea(from.id), areaBody(from))),
        redo: async () => void (await changeArea(roomId, curArea(from.id), areaBody(to))),
      });
    });
  const addArea = async (from: Tile, to: Tile) => {
    if (!scene || busy) return;
    const body = { name: nextAreaName(areas), ...draggedBox(from, to, scene.grid), boundary: "wall" as const, rotationDeg: 0, doors: [] };
    const added: AreaPart = { areaId: 0, door: null };
    const ok = await run(async () => {
      const created = await createArea(roomId, body);
      added.areaId = created.id;
      return pushStep(history, {
        label: `Add ${created.name}`,
        undo: () => deleteArea(roomId, curArea(created.id)),
        redo: async () => rebindArea(curArea(created.id), (await createArea(roomId, body)).id),
      });
    });
    setTool(NO_TOOL);
    if (ok) selectPart(added);
  };
  const addDoor = async (at: Tile) => {
    if (busy) return;
    const target = doorTarget(at);
    if (!target) return setEditError(areas.some((a) => a.boundary !== "none") ? "Click on a wall." : "This room has no walls. Add an area first.");
    if (!target.ok) return setEditError("There is a door already.");
    if (!(await saveArea(target.from, target.area, `Add door to ${target.area.name}`))) return;
    setTool(NO_TOOL);
    selectPart({ areaId: target.area.id, door: target.index });
  };
  const rotatePart = (rotationDeg: number) => {
    if (!scene || !partArea || busy) return;
    const turned = turnedArea(partArea, rotationDeg, scene.grid);
    if (!turned) return setEditError(`${partArea.name} does not fit in the room when turned.`);
    void saveArea(partArea, turned, `Rotate ${partArea.name}`);
  };
  const removePart = () => {
    if (!partArea) return;
    const area = partArea;
    if (partDoor) {
      void saveArea(area, { ...area, doors: area.doors.filter((d) => d !== partDoor) }, `Remove door from ${area.name}`).then((ok) => ok && selectPart({ areaId: area.id, door: null }));
      return;
    }
    void run(async () => {
      await deleteArea(roomId, area.id);
      selectPart(null);
      return pushStep(history, {
        label: `Remove ${area.name}`,
        undo: async () => rebindArea(curArea(area.id), (await createArea(roomId, areaBody(area))).id),
        redo: () => deleteArea(roomId, curArea(area.id)),
      });
    });
  };
  const dropShift = async (from: SceneArea, to: SceneArea, door: number | null) => {
    if (JSON.stringify(from) === JSON.stringify(to)) return setTool(NO_TOOL);
    setTool({ kind: "shift", draft: to, dropped: true });
    await saveArea(from, to, door === null ? `Move ${from.name}` : `Move door of ${from.name}`);
    setTool(NO_TOOL);
  };
  const latestShift = useRef(dropShift);
  useLayoutEffect(() => {
    latestShift.current = dropShift;
  });
  const grabPart = ({ areaId, door }: AreaPart, e: PressEvent) => {
    const from = areas.find((a) => a.id === areaId);
    const start = map.current?.tileAt(e.clientX, e.clientY);
    if (!scene || !from || !start) return;
    const { grid } = scene;
    // the door keeps its distance to the pointer, which may hold it by its open leaf
    const middle = door === null ? null : doorMiddle(from, from.doors[door]!);
    let draft = from;
    press(e, {
      onStart: () => {
        setEditError(null);
        setFieldErrors({});
        selectPart({ areaId, door });
      },
      onMove: (x, y) => {
        const at = map.current?.tileAt(x, y);
        if (!at) return;
        const next =
          door === null || !middle
            ? movedArea(from, start, at, grid)
            : slidDoor(from, door, { x: middle.x + (at.col - start.col) * grid.tileSizeM, y: middle.y + (at.row - start.row) * grid.tileSizeM });
        // A door stops at the next one.
        if (doorsMeet(next, areas)) return;
        draft = next;
        setTool({ kind: "shift", draft, dropped: false });
      },
      onDrop: () => void latestShift.current(from, draft, door),
      onCancel: () => setTool(NO_TOOL),
    });
  };

  // ------------------------------------------------------------------ floor vents
  const toggleFloorTool = (kind: FloorTool) => {
    setSelectedId(null);
    setHover(null);
    setEditError(null);
    setFieldErrors({});
    setTool((t) => (t.kind === kind ? NO_TOOL : kind === "door" ? { kind } : { kind, from: null, to: null }));
  };
  const changeVents = async (from: Tile, to: Tile) => {
    if (!scene || busy) return;
    const { add, remove } = ventChange(scene, from, to);
    const count = add.length + remove.length;
    if (count > 0) {
      const label = `${remove.length > 0 ? "Remove" : "Add"} ${count} floor ${count === 1 ? "vent" : "vents"}`;
      await run(async () => {
        await patchVents(roomId, { add, remove });
        return pushStep(history, {
          label,
          undo: async () => void (await patchVents(roomId, { add: remove, remove: add })),
          redo: async () => void (await patchVents(roomId, { add, remove })),
        });
      });
    }
    // The outline stays until the vents are drawn; the tool stays on for the next aisle.
    setTool((t) => (t.kind === "vents" ? { ...t, from: null, to: null } : t));
  };
  const latestBox = useRef({ vents: changeVents, area: addArea });
  useLayoutEffect(() => {
    latestBox.current = { vents: changeVents, area: addArea };
  });
  const pressFloor = (e: PressEvent) => {
    const from = map.current?.tileAt(e.clientX, e.clientY);
    if (!from || (tool.kind !== "vents" && tool.kind !== "area")) return;
    const { kind } = tool;
    // Past the edge of the map the outline keeps the last tile it reached.
    let to = from;
    press(e, {
      onStart: () => setTool({ kind, from, to }),
      onMove: (x, y) => {
        to = map.current?.tileAt(x, y) ?? to;
        setTool({ kind, from, to });
      },
      onDrop: () => void latestBox.current[kind](from, to),
      onCancel: () => setTool({ kind, from: null, to: null }),
    });
  };

  const onTileClick = (tile: Tile) => {
    if (tool.kind === "vents") void changeVents(tile, tile);
    else if (tool.kind === "door") void addDoor(tile);
    else setTool((t) => (t.kind === "place" ? { ...t, pinned: tile } : t));
  };

  // ------------------------------------------------------------------ dragging
  const drop = async (tile: Tile | null) => {
    if (tool.kind !== "drag" || !scene) return;
    const target = ghostAt(tile);
    // Let go outside the grid: nothing changes.
    if (!target) return setTool(NO_TOOL);
    if (!target.check.ok) {
      setEditError(target.check.reason === "Taken" ? `${rangeLabel(target.rect, scene.grid)} is taken: it overlaps ${target.check.blocker}.` : `${tool.label} would leave the room there.`);
      return setTool(NO_TOOL);
    }
    const { from } = tool;
    const item = { id: tool.itemId, name: tool.label };
    const to = { gridCol: target.rect.col, gridRow: target.rect.row, rotationDeg: tool.rotation };
    if (from && from.gridCol === to.gridCol && from.gridRow === to.gridRow && from.rotationDeg === to.rotationDeg) return setTool(NO_TOOL);
    setTool({ ...tool, dropped: tile });
    const ok = from ? await change(item, from, to, "Move") : await run(async () => pushStep(history, await placeExisting(item, to)));
    setTool(NO_TOOL);
    if (ok) setSelectedId(item.id);
  };
  const latestDrop = useRef(drop);
  useLayoutEffect(() => {
    latestDrop.current = drop;
  });

  const startDrag = (e: PressEvent, asset: Omit<DragTool, "kind" | "dropped">) =>
    press(e, {
      // Drawn at once, so that a quick drop already finds the drag.
      onStart: () =>
        flushSync(() => {
          setEditError(null);
          setFieldErrors({});
          setSelectedId(asset.from ? asset.itemId : null);
          setTool({ kind: "drag", dropped: null, ...asset });
        }),
      onMove: (x, y) => {
        setPointer({ x, y });
        setHover(map.current?.tileAt(x, y) ?? null);
      },
      onDrop: (x, y) => void latestDrop.current(map.current?.tileAt(x, y) ?? null),
      onCancel: () => setTool(NO_TOOL),
    });
  const grabObject = (o: SceneObject, e: PressEvent) => {
    // A sensor fixed to a rack moves with its rack.
    if (o.gridCol === null || o.gridRow === null) return;
    const at = map.current?.tileAt(e.clientX, e.clientY);
    const size = { cols: o.footprintCols || 1, rows: o.footprintRows || 1 };
    startDrag(e, {
      itemId: o.id,
      itemClass: o.itemClass,
      label: o.name,
      base: rotated(size, o.rotationDeg),
      rotation: o.rotationDeg,
      grab: { col: Math.max(0, (at?.col ?? o.gridCol) - o.gridCol), row: Math.max(0, (at?.row ?? o.gridRow) - o.gridRow) },
      from: { gridCol: o.gridCol, gridRow: o.gridRow, rotationDeg: o.rotationDeg },
    });
  };
  const grabItem = (item: UnplacedItem, e: PressEvent) =>
    startDrag(e, { itemId: item.id, itemClass: item.itemClass, label: item.name, base: { cols: item.footprint.cols, rows: item.footprint.rows }, rotation: 0, grab: FIRST_TILE, from: null });

  const startPlaceClass = (itemClass: string) => {
    setSelectedId(null);
    setEditError(null);
    setFieldErrors({});
    setTool({ kind: "place", itemClass, source: "new", itemId: null, draft: EMPTY_DRAFT, rotation: 0, pinned: null });
  };
  const startPlaceItem = useCallback((item: UnplacedItem) => {
    setSelectedId(null);
    setEditError(null);
    setFieldErrors({});
    setTool({ kind: "place", itemClass: item.itemClass, source: "existing", itemId: item.id, draft: EMPTY_DRAFT, rotation: 0, pinned: null });
  }, [setSelectedId]);

  const finishEditing = () => {
    setEditing(false);
    setPart(null);
    setTool(NO_TOOL);
    setHistory(EMPTY_HISTORY);
    latestHistory.current = EMPTY_HISTORY;
    setEditError(null);
    alias.current.clear();
    areaAlias.current.clear();
    if (params.has("edit") || params.has("place")) {
      const next = new URLSearchParams(params);
      next.delete("edit");
      next.delete("place");
      setParams(next, { replace: true });
    }
  };
  // A click here right after typing a size also saves that size: it waits for it instead of being lost.
  const saveLayout = async () => {
    await running.current;
    const count = latestHistory.current.done.length;
    finishEditing();
    toast.success(count === 0 ? "No changes" : `Layout saved (${count} ${count === 1 ? "change" : "changes"})`);
  };
  const cancelEditing = async () => {
    await running.current;
    if (latestHistory.current.done.length === 0) return finishEditing();
    const ok = await run(() => undoAll(latestHistory.current));
    if (ok) finishEditing();
  };

  // Opened from an asset (?edit=1&place=<item id>): start with that asset ready to drop.
  const requested = Number(params.get("place")) || 0;
  const [handled, setHandled] = useState(0);
  if (editing && requested > 0 && requested !== handled && unplacedQuery.data) {
    setHandled(requested);
    const item = unplacedQuery.data.find((u) => u.id === requested);
    if (item) startPlaceItem(item);
  }

  // ------------------------------------------------------------------ keyboard: R rotate, Esc cancel, Del remove
  const removeChosen = partArea ? removePart : removeSelected;
  const rotateChosen = () => (partArea ? rotatePart(nextRotation(partArea.rotationDeg)) : selected ? rotateSelected(nextRotation(selected.rotationDeg)) : undefined);
  const keys = useRef({ tool, editing, busy, rotateChosen, removeChosen, cancelDrag });
  useEffect(() => {
    keys.current = { tool, editing, busy, rotateChosen, removeChosen, cancelDrag };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keys.current;
      if (!k.editing || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      // Let go already: the change is on its way to the server.
      if ((k.tool.kind === "drag" || k.tool.kind === "shift") && k.tool.dropped) return;
      if (e.key === "Escape") {
        k.cancelDrag();
        if ((k.tool.kind === "vents" || k.tool.kind === "area") && k.tool.from) setTool({ kind: k.tool.kind, from: null, to: null });
        else if (k.tool.kind !== "none") setTool(NO_TOOL);
        else setSelectedId(null);
      } else if (e.key === "r" || e.key === "R") {
        if (k.tool.kind !== "none") setTool((t) => (t.kind === "place" || t.kind === "drag" ? { ...t, rotation: nextRotation(t.rotation) } : t));
        else if (!k.busy) k.rotateChosen();
      } else if ((e.key === "Delete" || e.key === "Backspace") && k.tool.kind === "none" && !k.busy) {
        k.removeChosen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setSelectedId]);

  // ------------------------------------------------------------------ render
  const background = scene?.background;
  const backgroundUrl = background?.displayable && background.show && showBackground ? apiUrl(`/api/floorplans/${roomId}/background`) : null;
  const env = scene?.environment;
  const placing = tool.kind === "place" ? tool : null;
  const candidates = placing ? unplaced.filter((u) => u.itemClass === placing.itemClass) : [];

  // The boxes at the top right of the map, 2D and 3D alike, that say what its colours mean.
  const corner = (
    <MapCorner
      objects={objects}
      mode={mode}
      thresholds={thresholds}
      onLimits={() => setLimitsOpen(true)}
      heatmap={heatmap}
      heatKey={heatKey}
      airflow={airflowOn && canAirflow && show3d}
      in3d={show3d}
      counts={counts}
      group={group}
      onGroup={(level) => {
        setPicked(level ? { mode, level } : null);
        setPathId(null);
      }}
    />
  );
  const limitsMode = COLOUR_MODES.find((m) => m.value === mode)!;

  return (
    <>
      <PageHeader title="Floor map" breadcrumb={room ? room.path.split(" › ").map((label) => ({ label })) : undefined}>
        <label htmlFor="viz-room">Location</label>
        <LocationPicker
          id="viz-room"
          className="w-[200px]"
          pick="room"
          value={room?.id ?? null}
          disabled={rooms.length === 0 || (editing && history.done.length > 0)}
          onChange={(id) => {
            leaveRoomState();
            const next = new URLSearchParams(params);
            next.set("room", String(id));
            setParams(next, { replace: true });
          }}
        />
        <label htmlFor="viz-refresh">Refresh</label>
        <Select id="viz-refresh" className="auto" value={refreshS} onChange={(e) => setRefreshS(Number(e.target.value))}>
          {REFRESH_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
        {!editing && canEdit ? (
          <Button
            variant="primary"
            icon={mdiPencil}
            disabled={!scene}
            onClick={() => {
              setSelectedId(null);
              setEditing(true);
            }}
          >
            Edit layout
          </Button>
        ) : null}
      </PageHeader>

      {editing ? (
        <div className="editbar" role="toolbar" aria-label="Edit layout">
          <span className="editbar-title">Edit layout</span>
          <span>
            {history.done.length} {history.done.length === 1 ? "change" : "changes"}
          </span>
          <Button size="sm" icon={mdiUndo} disabled={busy || history.done.length === 0} title={history.done.at(-1)?.label} onClick={() => void run(() => undoStep(history))}>
            Undo
          </Button>
          <Button size="sm" icon={mdiRedo} disabled={busy || history.undone.length === 0} title={history.undone.at(-1)?.label} onClick={() => void run(() => redoStep(history))}>
            Redo
          </Button>
          {editError ? (
            <span className="editbar-error" role="alert">
              {editError}
            </span>
          ) : null}
          <span className="ml-auto flex gap-2">
            <Button size="sm" variant="primary" onClick={() => void saveLayout()}>
              Save layout
            </Button>
            <Button size="sm" onClick={() => void cancelEditing()}>
              Cancel
            </Button>
          </span>
        </div>
      ) : null}

      <Workspace className="flex gap-[15px] !overflow-hidden">
        {editing ? (
          <EditPalette
            activeClass={placing?.itemClass ?? null}
            activeItemId={placing?.source === "existing" ? placing.itemId : null}
            unplaced={unplaced}
            loading={unplacedQuery.isLoading}
            disabled={busy || !scene}
            floorTool={tool.kind === "vents" || tool.kind === "area" || tool.kind === "door" ? tool.kind : null}
            onFloorTool={toggleFloorTool}
            onPickClass={startPlaceClass}
            onPickItem={startPlaceItem}
            onGrabItem={grabItem}
          />
        ) : (
          <div className="side-panel w-[300px]">
            <Box title="Room information">
              <InfoTable label="Room information">
                <InfoRow label="Size">{scene ? `${formatNumber(scene.grid.lengthM, 1)} × ${formatNumber(scene.grid.widthM, 1)} m` : "—"}</InfoRow>
                <InfoRow label="Tiles">{scene ? `${scene.grid.cols} × ${scene.grid.rows}` : "—"}</InfoRow>
                <InfoRow label="Tile size">{scene ? `${scene.grid.tileSizeM} m` : "—"}</InfoRow>
                <InfoRow label="Racks">{scene ? racks.length : "—"}</InfoRow>
                <InfoRow label="Not on plan">{scene?.unplacedCount ?? "—"}</InfoRow>
                <InfoRow label="Sensors">{env?.sensorCount ?? "—"}</InfoRow>
              </InfoTable>
              <table className="table info mt-[8px]" aria-label="Room climate">
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th>Avg.</th>
                    <th>Max.</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">Temperature</th>
                    <td>{env?.avgTempC != null ? `${formatNumber(env.avgTempC, 1)} °C` : "—"}</td>
                    <td>{env?.maxTempC != null ? `${formatNumber(env.maxTempC, 1)} °C` : "—"}</td>
                  </tr>
                  <tr>
                    <th scope="row">Humidity</th>
                    <td>{env?.avgHumidityPct != null ? `${formatNumber(env.avgHumidityPct, 0)} %` : "—"}</td>
                    <td>{env?.maxHumidityPct != null ? `${formatNumber(env.maxHumidityPct, 0)} %` : "—"}</td>
                  </tr>
                </tbody>
              </table>
            </Box>
            {path ? <PowerPathBox path={path} /> : null}
          </div>
        )}

        <div ref={mapBox} className="flex min-w-0 flex-1 bg-[var(--color-page)]">
          <Box
            primary
            flush
            className="flex min-w-0 flex-1 flex-col"
            bodyClassName="flex min-h-0 flex-1 flex-col"
            title={scene?.roomName ?? room?.name ?? "Floor map"}
            tools={
              <>
                {editing ? null : (
                  <span className="mr-2" title={can3d ? undefined : "3D needs WebGL, which this browser does not provide"}>
                    <ButtonGroup size="sm" label="View" value={show3d ? "3d" : "2d"} options={VIEWS} onChange={(v) => (v === "3d" && !can3d ? undefined : setView(v))} />
                  </span>
                )}
                <ToolButton icon={mdiMagnifyMinusOutline} label="Zoom out" disabled={!show3d && zoom <= 0.5} onClick={() => (show3d ? rig.current?.zoom(1.25) : setZoom((z) => Math.max(0.5, z / 1.25)))} />
                <ToolButton icon={mdiMagnifyPlusOutline} label="Zoom in" disabled={!show3d && zoom >= 4} onClick={() => (show3d ? rig.current?.zoom(0.8) : setZoom((z) => Math.min(4, z * 1.25)))} />
                <ToolButton
                  icon={mdiFitToPageOutline}
                  label="Fit"
                  onClick={() => {
                    const home = presetAngles("iso");
                    if (show3d) rig.current?.goTo(home.azimuthDeg, home.polarDeg);
                    else setZoom(1);
                  }}
                />
                <ToolButton icon={mdiRefresh} label="Refresh" onClick={() => void sceneQuery.refetch()} />
                <ToolButton
                  icon={mdiFullscreen}
                  label="Full screen"
                  onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void mapBox.current?.requestFullscreen())}
                />
              </>
            }
          >
            {editing ? null : (
              <ViewBar
                view={mapView}
                onView={showView}
                in3d={show3d}
                canAirflow={canAirflow}
                heat={heatmap === "off" ? "off" : show3d ? heatOn : "floor"}
                onHeat={setHeat}
                rackLook={rackLook}
                onRackLook={setRackLook}
                showSensors={showSensors}
                onShowSensors={setShowSensors}
                hasBackground={Boolean(background?.displayable)}
                showBackground={showBackground}
                onShowBackground={setShowBackground}
              />
            )}
            <div className="relative min-h-0 flex-1">
            {scene && show3d ? (
              <Suspense fallback={<div className="flex h-full items-center justify-center text-muted">Loading…</div>}>
                <Floor3D
                  key={scene.roomId}
                  ref={rig}
                  scene={scene}
                  mode={mode}
                  thresholds={thresholds}
                  heatmap={heatmap}
                  showSensors={showSensors}
                  backgroundUrl={backgroundUrl}
                  selectedId={selectedId}
                  onSelect={select3d}
                  onOpen={openObject}
                  focus={focus}
                  bars={rackLook === "bars" && isUsedMode(mode)}
                  heatOn={heatmap === "off" ? "floor" : heatOn}
                  airflow={canAirflow && airflowOn}
                  pins={pins}
                  found={found}
                  path={path}
                  corner={corner}
                  onExitPath={path ? () => setPathId(null) : null}
                />
              </Suspense>
            ) : mapScene ? (
              <FloorMap2D
                ref={map}
                scene={mapScene}
                mode={mode}
                thresholds={thresholds}
                heatmap={editing ? "off" : heatmap}
                showSensors={showSensors}
                backgroundUrl={backgroundUrl}
                zoom={zoom}
                keepRight={editing ? 0 : LEGEND_ROOM_PX}
                selectedId={selectedId}
                onSelect={(o) => {
                  setSelectedId(o?.id ?? null);
                  if (o && hasPopup(o) && !editing) setPopupId(o.id);
                }}
                ghost={ghost}
                onGrab={editing && !busy && tool.kind === "none" ? grabObject : undefined}
                movingId={tool.kind === "drag" ? tool.itemId : null}
                onTileHover={placing || tool.kind === "door" ? setHover : undefined}
                onTileClick={placing || tool.kind === "vents" || tool.kind === "area" || tool.kind === "door" ? onTileClick : undefined}
                onFloorPress={(tool.kind === "vents" || tool.kind === "area") && !busy ? pressFloor : undefined}
                boxDraft={boxDraft}
                onPickPart={editing && (tool.kind === "none" || tool.kind === "shift") ? selectPart : undefined}
                onGrabPart={editing && !busy && tool.kind === "none" ? grabPart : undefined}
                selectedPart={editing ? part : null}
                doorDraft={doorDraft}
                fed={focus}
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-muted">
                {rooms.length === 0 && tree ? "No rooms" : sceneQuery.isError ? errorMessage(sceneQuery.error) : "Loading…"}
                {sceneQuery.isError && sceneQuery.error instanceof ApiError && sceneQuery.error.status === 404 && roomId > 0 ? (
                  <Link className="btn" to={`/settings/floor-plans?room=${roomId}`}>
                    Floor plan setup
                  </Link>
                ) : null}
              </div>
            )}
            {!show3d && mapScene && !editing ? <div className="room-corner">{corner}</div> : null}
            {!show3d && path ? (
              <div className="view3d-bar">
                <Button size="sm" variant="danger" onClick={() => setPathId(null)}>
                  Exit mode
                </Button>
              </div>
            ) : null}
            </div>
          </Box>
        </div>

        <div className="flex min-h-0 w-[290px] flex-none flex-col gap-[15px] overflow-auto">
          {placing && scene ? (
            <Box title="Place">
              <PlacePanel
                itemClass={placing.itemClass}
                source={placing.source}
                onSource={(source) => setTool((t) => (t.kind === "place" ? { ...t, source, itemId: source === "existing" ? (candidates[0]?.id ?? null) : null } : t))}
                candidates={candidates}
                itemId={placing.itemId}
                onItemId={(itemId) => setTool((t) => (t.kind === "place" ? { ...t, itemId } : t))}
                draft={placing.draft}
                onDraft={(draft) => setTool((t) => (t.kind === "place" ? { ...t, draft } : t))}
                models={placeModels}
                modelId={placeModel?.id ?? null}
                rotation={placing.rotation}
                onRotation={(rotation) => setTool((t) => (t.kind === "place" ? { ...t, rotation } : t))}
                tileLabel={placing.pinned && ghost ? rangeLabel(ghost.rect, scene.grid) : null}
                check={placing.pinned && ghost ? ghost.check : null}
                fieldErrors={fieldErrors}
                busy={busy}
                onPlace={place}
                onCancel={() => setTool(NO_TOOL)}
              />
            </Box>
          ) : partArea && partDoor ? (
            <Box title="Door">
              <DoorPanel
                key={`${partArea.id}-${part?.door}-${JSON.stringify(partDoor)}`}
                area={partArea}
                door={partDoor}
                busy={busy}
                fieldErrors={fieldErrors}
                onPreview={setPreview}
                onSave={(to) => void saveArea(partArea, to, `Change door of ${partArea.name}`)}
                onDelete={removePart}
              />
            </Box>
          ) : partArea ? (
            <Box title="Area">
              <AreaPanel
                key={JSON.stringify(partArea)}
                area={partArea}
                busy={busy}
                fieldErrors={fieldErrors}
                onPreview={setPreview}
                onRotate={rotatePart}
                onSave={(to) => void saveArea(partArea, to, `Change ${partArea.name}`)}
                onDelete={removePart}
              />
            </Box>
          ) : detail ? (
            <Box title={detail.name} tools={!editing && detail.sensor ? <ToolButton icon={mdiChartLine} label="Trend" onClick={() => setTrendId(detail.id)} /> : undefined}>
              <ObjectPanel
                object={detail}
                editing={editing}
                busy={busy}
                onRotate={rotateSelected}
                onRemove={removeSelected}
                onResize={resizeSelected}
              />
            </Box>
          ) : null}
          {!placing && !selected && !path && feedsParam !== null && !editing ? (
            <Box
              title={`Fed from ${feeds.data?.name ?? ""}`}
              flush
              tools={<ToolButton icon={mdiClose} label="Clear" onClick={clearFeeds} />}
            >
              <Suspense fallback={null}>
                <DownstreamTables currentRoomId={roomId} itemId={feedsParam} onRoom={(r) => goRoom(r, feedsParam)} />
              </Suspense>
            </Box>
          ) : null}
          {editing ? null : (
            <RackList
              racks={racks}
              equipment={equipment}
              mode={mode}
              selectedId={selectedId}
              onSelect={(o) => {
                setSelectedId(o.id);
                if (hasPopup(o)) setPopupId(o.id);
              }}
              search={search}
              onSearch={(text) => {
                setSearch(text);
                setPathId(null);
              }}
              found={found}
              only={path ? null : only}
            />
          )}
        </div>
      </Workspace>

      {tool.kind === "drag" && !tool.dropped && !hover && pointer ? (
        <div className="drag-chip" style={{ left: pointer.x + 14, top: pointer.y + 10 }}>
          {tool.label}
        </div>
      ) : null}

      {limitsOpen && mode !== "status" ? (
        <LimitsDialog
          title={limitsMode.label}
          unit={limitsMode.unit}
          limits={thresholds[mode]}
          onReset={
            ownThresholds
              ? () => {
                  setThresholds(null);
                  setLimitsOpen(false);
                }
              : undefined
          }
          onSave={(next) => {
            setThresholds({ ...thresholds, [mode]: next });
            setLimitsOpen(false);
          }}
          onClose={() => setLimitsOpen(false)}
        />
      ) : null}
      {popup ? (
        <Suspense fallback={null}>
          {popup.rack ? (
            <RackPopup rack={popup} thresholds={thresholds} onClose={() => setPopupId(null)} onPowerPath={() => showPath(popup.id)} />
          ) : (
            <EquipmentPopup unit={popup} objects={objects} thresholds={thresholds} onClose={() => setPopupId(null)} onPowerPath={popup.itemClass === "crac" ? undefined : () => showPath(popup.id)} />
          )}
        </Suspense>
      ) : null}
      {trendSensor ? (
        <Suspense fallback={null}>
          <SensorTrendModal sensor={trendSensor} limits={thresholds.temperature} onClose={() => setTrendId(null)} />
        </Suspense>
      ) : null}
    </>
  );
}
