import { mdiChartLine, mdiClose, mdiFitToPageOutline, mdiFullscreen, mdiMagnifyMinusOutline, mdiMagnifyPlusOutline, mdiPencil, mdiRedo, mdiRefresh, mdiUndo } from "@mdi/js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Workspace } from "@/app/layout/AppLayout";
import { flattenLocations, useLocationScope, useLocationTree } from "@/app/layout/locations";
import { useCan } from "@/shared/api/session";
import { ApiError, apiUrl, errorMessage } from "@/shared/api/apiFetch";
import { formatNumber } from "@/shared/format";
import { Box } from "@/shared/ui/Box";
import { Button, ButtonGroup, ToolButton } from "@/shared/ui/Button";
import { Select } from "@/shared/ui/Field";
import { PageHeader } from "@/shared/ui/PageHeader";
import { NO_SIZE, parseSize } from "@/shared/ui/SizeInputs";
import type { Size } from "@/shared/ui/SizeInputs";
import { useStoredState } from "@/shared/useStoredState";

import { discardCreatedItem, getModels, getScene, getUnplaced, movePlacement, patchVents, placeItem, removePlacement, resizePlacement, sceneKey, unplacedKey } from "../api";
import type { PlacementWrite, SceneObject, Tile, UnplacedItem } from "../api";
import { ventChange } from "../aisles";
import type { ColourMode, ModeThresholds } from "../colours";
import { DisplayPanel } from "../components/DisplayPanel";
import { useSystemThresholds } from "../useSystemThresholds";
import { POWER_KEY, getDownstream, isSource } from "@/modules/power/api";
import { EditPalette } from "../components/EditPalette";
import { FloorMap2D } from "../components/FloorMap2D";
import type { FloorMapApi, Ghost } from "../components/FloorMap2D";
import { ObjectPanel } from "../components/ObjectPanel";
import { EMPTY_DRAFT, PlacePanel } from "../components/PlacePanel";
import type { NewAssetDraft } from "../components/PlacePanel";
import { RackList } from "../components/RackList";
import { defaultRoom } from "../rooms";
import { EMPTY_HISTORY, pushStep, redoStep, undoAll, undoStep } from "../editHistory";
import type { EditHistory, EditStep } from "../editHistory";
import { baseFootprint, checkPlacement, nextRotation, rangeLabel, rotated, snap } from "../geometry";
import type { TileRect } from "../geometry";
import { heatPoints, heatStops } from "../heatmap";
import type { HeatmapKind } from "../heatmap";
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
  /** Floor vents: `from` is where a drag started and `to` where the pointer is; both null between drags. */
  | { kind: "vents"; from: Tile | null; to: Tile | null }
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

  const rooms = useMemo(() => {
    const all = flattenLocations(tree ?? []);
    const scope = all.find((l) => l.id === locationId);
    return all.filter((l) => l.level === "room" && (!scope || l.path === scope.path || l.path.startsWith(`${scope.path} › `)));
  }, [tree, locationId]);
  const fallbackRoom = useMemo(() => defaultRoom(rooms), [rooms]);
  const room = rooms.find((r) => r.id === Number(params.get("room"))) ?? fallbackRoom;
  const roomId = room?.id ?? 0;

  const [mode, setMode] = useStoredState<ColourMode>("viz.mode", "temperature");
  // Limits come from Settings › System until this browser changes them on the Display panel.
  const systemThresholds = useSystemThresholds();
  const [ownThresholds, setThresholds] = useStoredState<ModeThresholds | null>("viz.thresholds", null);
  const thresholds = ownThresholds ?? systemThresholds;
  const [heatmap, setHeatmap] = useStoredState<HeatmapKind>("viz.heatmap", "off");
  const [showSensors, setShowSensors] = useStoredState("viz.sensors", true);
  const [showBackground, setShowBackground] = useStoredState("viz.background", true);
  const [refreshS, setRefreshS] = useStoredState("viz.refresh", 10);
  // Always opens in 3D; the 2D/3D choice lasts until the page is left.
  const [view, setView] = useState<View>("3d");
  const [zoom, setZoom] = useState(1);
  const [selectedId, setSelectedId] = useState<number | null>(null);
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
  const powerSelected = selected && !editing && isSource(selected.itemClass) ? selected : null;
  const feedsId = powerSelected?.id ?? (editing ? null : feedsParam);
  const feeds = useQuery({ queryKey: [...POWER_KEY, "downstream", feedsId], queryFn: ({ signal }) => getDownstream(feedsId!, signal), enabled: feedsId !== null });
  const fed = useMemo(() => (feedsId !== null && feeds.data ? new Set(feeds.data.racks.map((r) => r.cabinetId)) : null), [feedsId, feeds.data]);
  const popup = objects.find((o) => o.id === popupId && hasPopup(o)) ?? null;
  const trendSensor = objects.find((o) => o.id === trendId && o.sensor) ?? null;
  // The layout is edited on the 2D map: Edit layout in 3D switches to it and comes back afterwards.
  const show3d = view === "3d" && can3d && !editing;
  const equipment = useMemo(() => objects.filter((o) => !o.rack && !o.sensor && o.gridCol !== null), [objects]);
  const openObject = useCallback((o: SceneObject) => {
    if (hasPopup(o)) setPopupId(o.id);
    else if (o.sensor) setTrendId(o.id);
  }, []);
  const select3d = useCallback((o: SceneObject | null) => setSelectedId(o?.id ?? null), []);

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
    setTool(NO_TOOL);
    setHistory(EMPTY_HISTORY);
    latestHistory.current = EMPTY_HISTORY;
    setEditError(null);
    alias.current.clear();
  };

  // ------------------------------------------------------------------ ghost outline
  /** Outline of the object being placed or dragged with the pointer at `anchor`: placing holds it by its first tile, dragging where it was grabbed. */
  const ghostAt = useCallback(
    (anchor: Tile | null): Ghost | null => {
      if (!scene || tool.kind === "none" || tool.kind === "vents" || !anchor) return null;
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

  const ventDraft = useMemo(() => {
    if (!scene || tool.kind !== "vents" || !tool.from || !tool.to) return null;
    const { rect, add, remove } = ventChange(scene, tool.from, tool.to);
    const count = add.length + remove.length;
    return { rect, remove: remove.length > 0, label: `${remove.length > 0 ? "Remove" : "Add"} ${count} ${count === 1 ? "vent" : "vents"}` };
  }, [scene, tool]);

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

  const rotateSelected = () => {
    if (selected?.gridCol === null || selected?.gridRow === null || !selected) return;
    const from = { gridCol: selected.gridCol, gridRow: selected.gridRow, rotationDeg: selected.rotationDeg };
    void change(selected, from, { ...from, rotationDeg: nextRotation(from.rotationDeg) }, "Rotate");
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

  // ------------------------------------------------------------------ floor vents
  const toggleVents = () => {
    setSelectedId(null);
    setEditError(null);
    setFieldErrors({});
    setTool((t) => (t.kind === "vents" ? NO_TOOL : { kind: "vents", from: null, to: null }));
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
  const latestVents = useRef(changeVents);
  useLayoutEffect(() => {
    latestVents.current = changeVents;
  });
  const pressFloor = (e: PressEvent) => {
    const from = map.current?.tileAt(e.clientX, e.clientY);
    if (!from) return;
    // Past the edge of the map the outline keeps the last tile it reached.
    let to = from;
    press(e, {
      onStart: () => setTool({ kind: "vents", from, to }),
      onMove: (x, y) => {
        to = map.current?.tileAt(x, y) ?? to;
        setTool({ kind: "vents", from, to });
      },
      onDrop: () => void latestVents.current(from, to),
      onCancel: () => setTool({ kind: "vents", from: null, to: null }),
    });
  };

  const onTileClick = (tile: Tile) => {
    if (tool.kind === "vents") void changeVents(tile, tile);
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
  }, []);

  const finishEditing = () => {
    setEditing(false);
    setTool(NO_TOOL);
    setHistory(EMPTY_HISTORY);
    latestHistory.current = EMPTY_HISTORY;
    setEditError(null);
    alias.current.clear();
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
  const keys = useRef({ tool, editing, busy, rotateSelected, removeSelected, cancelDrag });
  useEffect(() => {
    keys.current = { tool, editing, busy, rotateSelected, removeSelected, cancelDrag };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keys.current;
      if (!k.editing || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      // Let go already: the change is on its way to the server.
      if (k.tool.kind === "drag" && k.tool.dropped) return;
      if (e.key === "Escape") {
        k.cancelDrag();
        if (k.tool.kind === "vents" && k.tool.from) setTool({ kind: "vents", from: null, to: null });
        else if (k.tool.kind !== "none") setTool(NO_TOOL);
        else setSelectedId(null);
      } else if (e.key === "r" || e.key === "R") {
        if (k.tool.kind !== "none") setTool((t) => (t.kind === "none" || t.kind === "vents" ? t : { ...t, rotation: nextRotation(t.rotation) }));
        else if (!k.busy) k.rotateSelected();
      } else if ((e.key === "Delete" || e.key === "Backspace") && k.tool.kind === "none" && !k.busy) {
        k.removeSelected();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ------------------------------------------------------------------ render
  const background = scene?.background;
  const backgroundUrl = background?.displayable && background.show && showBackground ? apiUrl(`/api/floorplans/${roomId}/background`) : null;
  const env = scene?.environment;
  const placing = tool.kind === "place" ? tool : null;
  const candidates = placing ? unplaced.filter((u) => u.itemClass === placing.itemClass) : [];

  return (
    <>
      <PageHeader title="Floor map" breadcrumb={room ? room.path.split(" › ").map((label) => ({ label })) : undefined}>
        <label htmlFor="viz-room">Room</label>
        <Select
          id="viz-room"
          className="auto min-w-[170px]"
          value={room?.id ?? ""}
          disabled={rooms.length === 0 || (editing && history.done.length > 0)}
          onChange={(e) => {
            leaveRoomState();
            const next = new URLSearchParams(params);
            next.set("room", e.target.value);
            setParams(next, { replace: true });
          }}
        >
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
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
            ventsActive={tool.kind === "vents"}
            onVents={toggleVents}
            onPickClass={startPlaceClass}
            onPickItem={startPlaceItem}
            onGrabItem={grabItem}
          />
        ) : (
          <DisplayPanel
            mode={mode}
            onMode={setMode}
            thresholds={thresholds}
            onThresholds={setThresholds}
            onResetThresholds={ownThresholds ? () => setThresholds(null) : undefined}
            heatmap={heatmap}
            onHeatmap={setHeatmap}
            heatKey={heatKey}
            showSensors={showSensors}
            onShowSensors={setShowSensors}
            hasBackground={Boolean(background?.displayable)}
            showBackground={showBackground}
            onShowBackground={setShowBackground}
            hasVents={Boolean(scene?.vents?.length)}
            hasAisles={!show3d && heatmap === "off"}
          >
            <Box title="Room">
              <dl className="props">
                <dt>Size</dt>
                <dd>{scene ? `${formatNumber(scene.grid.lengthM, 1)} × ${formatNumber(scene.grid.widthM, 1)} m` : "—"}</dd>
                <dt>Tiles</dt>
                <dd>{scene ? `${scene.grid.cols} × ${scene.grid.rows} at ${scene.grid.tileSizeM} m` : "—"}</dd>
                <dt>Racks</dt>
                <dd>{scene ? racks.length : "—"}</dd>
                <dt>Not on plan</dt>
                <dd>{scene?.unplacedCount ?? "—"}</dd>
                <dt>Sensors</dt>
                <dd>{env?.sensorCount ?? "—"}</dd>
                <dt>Temperature</dt>
                <dd>{env?.avgTempC != null ? `${formatNumber(env.avgTempC, 1)} °C avg, ${formatNumber(env.maxTempC, 1)} °C max` : "—"}</dd>
                <dt>Humidity</dt>
                <dd>{env?.avgHumidityPct != null ? `${formatNumber(env.avgHumidityPct, 0)} % avg, ${formatNumber(env.maxHumidityPct, 0)} % max` : "—"}</dd>
              </dl>
            </Box>
          </DisplayPanel>
        )}

        <div ref={mapBox} className="flex min-w-0 flex-1 bg-[var(--color-page)]">
          <Box
            primary
            flush
            className="flex min-w-0 flex-1 flex-col"
            bodyClassName="min-h-0 flex-1"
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
            {scene && show3d ? (
              <Suspense fallback={<div className="flex h-full items-center justify-center text-muted">Loading…</div>}>
                <Floor3D
                  key={scene.roomId}
                  ref={rig}
                  scene={scene}
                  mode={mode}
                  thresholds={thresholds}
                  heatmap={heatmap}
                  onHeatmap={setHeatmap}
                  showSensors={showSensors}
                  backgroundUrl={backgroundUrl}
                  selectedId={selectedId}
                  onSelect={select3d}
                  onOpen={openObject}
                  fed={fed}
                />
              </Suspense>
            ) : scene ? (
              <FloorMap2D
                ref={map}
                scene={scene}
                mode={mode}
                thresholds={thresholds}
                heatmap={editing ? "off" : heatmap}
                showSensors={showSensors}
                backgroundUrl={backgroundUrl}
                zoom={zoom}
                selectedId={selectedId}
                onSelect={(o) => {
                  setSelectedId(o?.id ?? null);
                  if (o && hasPopup(o) && !editing) setPopupId(o.id);
                }}
                ghost={ghost}
                onGrab={editing && !busy && tool.kind === "none" ? grabObject : undefined}
                movingId={tool.kind === "drag" ? tool.itemId : null}
                onTileHover={placing ? setHover : undefined}
                onTileClick={placing || tool.kind === "vents" ? onTileClick : undefined}
                onFloorPress={tool.kind === "vents" && !busy ? pressFloor : undefined}
                ventDraft={ventDraft}
                fed={fed}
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
          {powerSelected && !popup ? (
            <Box title={`Fed from ${powerSelected.name}`} tools={<ToolButton icon={mdiClose} label="Clear" onClick={() => setSelectedId(null)} />}>
              <dl className="props">
                <dt>Racks</dt>
                <dd>{fed?.size ?? "—"}</dd>
              </dl>
            </Box>
          ) : null}
          {!placing && !selected && feedsParam !== null && !editing ? (
            <Box
              title={`Fed from ${feeds.data?.name ?? ""}`}
              flush
              tools={<ToolButton icon={mdiClose} label="Clear" onClick={clearFeeds} />}
            >
              <Suspense fallback={null}>
                <DownstreamTables compact currentRoomId={roomId} itemId={feedsParam} onRoom={(r) => goRoom(r, feedsParam)} />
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
            />
          )}
        </div>
      </Workspace>

      {tool.kind === "drag" && !tool.dropped && !hover && pointer ? (
        <div className="drag-chip" style={{ left: pointer.x + 14, top: pointer.y + 10 }}>
          {tool.label}
        </div>
      ) : null}

      {popup ? (
        <Suspense fallback={null}>
          {popup.rack ? (
            <RackPopup rack={popup} thresholds={thresholds} onClose={() => setPopupId(null)} />
          ) : (
            <EquipmentPopup unit={popup} roomId={roomId} onRoom={(r) => goRoom(r, popup.id)} onClose={() => setPopupId(null)} />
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
