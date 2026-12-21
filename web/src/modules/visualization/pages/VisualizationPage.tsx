import { mdiChartLine, mdiClose, mdiCubeOutline, mdiFitToPageOutline, mdiFullscreen, mdiMagnifyMinusOutline, mdiMagnifyPlusOutline, mdiPencil, mdiRedo, mdiRefresh, mdiUndo } from "@mdi/js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { useStoredState } from "@/shared/useStoredState";

import { deleteItem, getModels, getScene, getUnplaced, movePlacement, placeItem, removePlacement, sceneKey, unplacedKey } from "../api";
import type { PlacementWrite, SceneObject, UnplacedItem } from "../api";
import type { ColourMode, ModeThresholds } from "../colours";
import { DisplayPanel } from "../components/DisplayPanel";
import { useSystemThresholds } from "../useSystemThresholds";
import { POWER_KEY, getDownstream, isSource } from "@/modules/power/api";
import { EditPalette } from "../components/EditPalette";
import { FloorMap2D } from "../components/FloorMap2D";
import type { Ghost, Tile } from "../components/FloorMap2D";
import { ObjectPanel } from "../components/ObjectPanel";
import { EMPTY_DRAFT, PlacePanel } from "../components/PlacePanel";
import type { NewAssetDraft } from "../components/PlacePanel";
import { RackPanel } from "../components/RackPanel";
import { EMPTY_HISTORY, pushStep, redoStep, undoAll, undoStep } from "../editHistory";
import type { EditHistory, EditStep } from "../editHistory";
import { baseFootprint, checkPlacement, nextRotation, rangeLabel, rotated } from "../geometry";
import type { TileRect } from "../geometry";
import type { HeatmapKind } from "../heatmap";
import { presetAngles } from "../scene3d";
import type { RigApi } from "../three/OrbitRig";
import { webglAvailable } from "../three/webgl";

const DownstreamTables = lazy(() => import("@/modules/power/components/PowerViews").then((m) => ({ default: m.DownstreamTables })));

// three.js is only downloaded when the 3D view or the rack pop-up is opened.
const Floor3D = lazy(() => import("../components/Floor3D"));
const RackPopup = lazy(() => import("../components/RackPopup"));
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
  | { kind: "move"; objectId: number; rotation: number };

const NO_TOOL: Tool = { kind: "none" };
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
  const room = rooms.find((r) => r.id === Number(params.get("room"))) ?? rooms[0];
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
  const [view, setView] = useStoredState<View>("viz.view", "3d");
  const [zoom, setZoom] = useState(1);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  /** Rack shown in the pop-up and sensor shown in the trend dialog. */
  const [popupId, setPopupId] = useState<number | null>(null);
  const [trendId, setTrendId] = useState<number | null>(null);
  const rig = useRef<RigApi>(null);
  const can3d = useMemo(() => webglAvailable(), []);

  const [editing, setEditing] = useState(params.get("edit") === "1");
  const [tool, setTool] = useState<Tool>(NO_TOOL);
  const [hover, setHover] = useState<Tile | null>(null);
  const [history, setHistory] = useState<EditHistory>(EMPTY_HISTORY);
  const [busy, setBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const mapBox = useRef<HTMLDivElement>(null);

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
  // Power: a selected UPS, PDU or generator, or ?feeds= from the Power page, marks the racks it feeds.
  const feedsParam = Number(params.get("feeds")) || null;
  const powerSelected = selected && !editing && isSource(selected.itemClass) ? selected : null;
  const feedsId = powerSelected?.id ?? (editing ? null : feedsParam);
  const feeds = useQuery({ queryKey: [...POWER_KEY, "downstream", feedsId], queryFn: ({ signal }) => getDownstream(feedsId!, signal), enabled: feedsId !== null });
  const fed = useMemo(() => (feedsId !== null && feeds.data ? new Set(feeds.data.racks.map((r) => r.cabinetId)) : null), [feedsId, feeds.data]);
  const popupRack = objects.find((o) => o.id === popupId && o.rack) ?? null;
  const trendSensor = objects.find((o) => o.id === trendId && o.sensor) ?? null;
  // The layout is edited on the 2D map: Edit layout in 3D switches to it and comes back afterwards.
  const show3d = view === "3d" && can3d && !editing;
  const equipment = useMemo(() => objects.filter((o) => !o.rack && !o.sensor && o.gridCol !== null), [objects]);
  const openObject = useCallback((o: SceneObject) => {
    if (o.rack) setPopupId(o.id);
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
    setEditError(null);
    alias.current.clear();
  };

  // ------------------------------------------------------------------ ghost outline
  /** Outline of the object being placed or moved, with its top-left corner on `anchor`. */
  const ghostAt = useCallback(
    (anchor: Tile | null): Ghost | null => {
      if (!scene || tool.kind === "none" || !anchor) return null;
      let base: { cols: number; rows: number };
      let label: string;
      let itemClass: string;
      let exceptId: number | undefined;
      if (tool.kind === "place") {
        const existing = tool.source === "existing" ? unplaced.find((u) => u.id === tool.itemId) : undefined;
        itemClass = tool.itemClass;
        base = existing ? existing.footprint : baseFootprint(tool.itemClass, placeModel, scene.grid.tileSizeM);
        label = existing?.name ?? (tool.draft.name.trim() || "New");
      } else {
        const o = objects.find((x) => x.id === tool.objectId);
        if (!o) return null;
        itemClass = o.itemClass;
        base = rotated({ cols: Math.max(1, o.footprintCols), rows: Math.max(1, o.footprintRows) }, o.rotationDeg);
        label = o.name;
        exceptId = o.id;
      }
      const size = rotated(base, tool.rotation);
      const rect: TileRect = { col: anchor.col, row: anchor.row, cols: size.cols, rows: size.rows };
      return { rect, rotationDeg: tool.rotation, label, check: checkPlacement(rect, itemClass, scene.grid, objects, exceptId) };
    },
    [scene, tool, unplaced, objects, placeModel],
  );
  const ghost = useMemo(() => ghostAt(tool.kind === "place" ? (tool.pinned ?? hover) : hover), [ghostAt, tool, hover]);

  // ------------------------------------------------------------------ layout changes
  const run = async (action: () => Promise<EditHistory | void>): Promise<boolean> => {
    setBusy(true);
    setEditError(null);
    setFieldErrors({});
    try {
      const next = await action();
      if (next) setHistory(next);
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

  const place = () => {
    if (tool.kind !== "place" || !tool.pinned) return;
    const position = { gridCol: tool.pinned.col, gridRow: tool.pinned.row, rotationDeg: tool.rotation };
    void run(async () => {
      let step: EditStep;
      let placedId: number;
      if (tool.source === "existing") {
        const item = unplaced.find((u) => u.id === tool.itemId);
        if (!item) throw new Error("Pick an asset.");
        await placeItem(roomId, { itemId: item.id, ...position });
        placedId = item.id;
        step = {
          label: `Place ${item.name}`,
          undo: () => removePlacement(roomId, cur(item.id)),
          redo: async () => void (await placeItem(roomId, { itemId: cur(item.id), ...position })),
        };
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
          },
          ...position,
        };
        const created = await placeItem(roomId, body);
        placedId = created.itemId;
        step = {
          label: `Add ${created.name}`,
          undo: () => deleteItem(cur(created.itemId)),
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

  const change = (o: SceneObject, to: { gridCol: number; gridRow: number; rotationDeg: number }, verb: string) =>
    run(async () => {
      const from = { gridCol: o.gridCol!, gridRow: o.gridRow!, rotationDeg: o.rotationDeg };
      await movePlacement(roomId, o.id, to);
      return pushStep(history, {
        label: `${verb} ${o.name}`,
        undo: async () => void (await movePlacement(roomId, cur(o.id), from)),
        redo: async () => void (await movePlacement(roomId, cur(o.id), to)),
      });
    });

  const rotateSelected = () => {
    if (selected?.gridCol === null || selected?.gridRow === null || !selected) return;
    void change(selected, { gridCol: selected.gridCol, gridRow: selected.gridRow, rotationDeg: nextRotation(selected.rotationDeg) }, "Rotate");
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

  const onTileClick = (tile: Tile) => {
    if (tool.kind === "place") setTool((t) => (t.kind === "place" ? { ...t, pinned: tile } : t));
    else if (tool.kind === "move") {
      const o = objects.find((x) => x.id === tool.objectId);
      const target = ghostAt(tile);
      if (!o || !target || !scene) return;
      if (!target.check.ok) {
        setEditError(target.check.reason === "Taken" ? `${rangeLabel(target.rect, scene.grid)} is taken: it overlaps ${target.check.blocker}.` : `${o.name} would leave the room there.`);
        return;
      }
      const rotation = tool.rotation;
      setTool(NO_TOOL);
      void change(o, { gridCol: tile.col, gridRow: tile.row, rotationDeg: rotation }, "Move");
    }
  };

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
    setEditError(null);
    alias.current.clear();
    if (params.has("edit") || params.has("place")) {
      const next = new URLSearchParams(params);
      next.delete("edit");
      next.delete("place");
      setParams(next, { replace: true });
    }
  };
  const saveLayout = () => {
    const count = history.done.length;
    finishEditing();
    toast.success(count === 0 ? "No changes" : `Layout saved (${count} ${count === 1 ? "change" : "changes"})`);
  };
  const cancelEditing = async () => {
    if (history.done.length === 0) return finishEditing();
    const ok = await run(async () => undoAll(history));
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
  const keys = useRef({ tool, editing, busy, rotateSelected, removeSelected });
  useEffect(() => {
    keys.current = { tool, editing, busy, rotateSelected, removeSelected };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keys.current;
      if (!k.editing || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") {
        if (k.tool.kind !== "none") setTool(NO_TOOL);
        else setSelectedId(null);
      } else if (e.key === "r" || e.key === "R") {
        if (k.tool.kind !== "none") setTool((t) => (t.kind === "none" ? t : { ...t, rotation: nextRotation(t.rotation) }));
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
            <Button size="sm" variant="primary" disabled={busy} onClick={saveLayout}>
              Save layout
            </Button>
            <Button size="sm" disabled={busy} onClick={() => void cancelEditing()}>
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
            onPickClass={startPlaceClass}
            onPickItem={startPlaceItem}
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
            showSensors={showSensors}
            onShowSensors={setShowSensors}
            hasBackground={Boolean(background?.displayable)}
            showBackground={showBackground}
            onShowBackground={setShowBackground}
            racks={racks}
            equipment={equipment}
            selectedId={selectedId}
            onSelect={(o) => setSelectedId(o.id)}
          />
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
                scene={scene}
                mode={mode}
                thresholds={thresholds}
                heatmap={editing ? "off" : heatmap}
                showSensors={showSensors}
                backgroundUrl={backgroundUrl}
                zoom={zoom}
                selectedId={selectedId}
                onSelect={(o) => setSelectedId(o?.id ?? null)}
                ghost={ghost}
                movingId={tool.kind === "move" ? tool.objectId : null}
                onTileHover={tool.kind !== "none" ? setHover : undefined}
                onTileClick={tool.kind !== "none" ? onTileClick : undefined}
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

        <div className="w-[290px] flex-none overflow-auto">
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
          ) : selected ? (
            <Box
              title={selected.name}
              tools={
                editing ? undefined : selected.rack ? (
                  <ToolButton icon={mdiCubeOutline} label="3D rack" onClick={() => setPopupId(selected.id)} />
                ) : selected.sensor ? (
                  <ToolButton icon={mdiChartLine} label="Trend" onClick={() => setTrendId(selected.id)} />
                ) : undefined
              }
            >
              {selected.rack && !editing ? (
                <RackPanel rack={selected} thresholds={thresholds} />
              ) : (
                <ObjectPanel
                  object={selected}
                  editing={editing}
                  busy={busy}
                  moving={tool.kind === "move"}
                  onMove={() => setTool(tool.kind === "move" ? NO_TOOL : { kind: "move", objectId: selected.id, rotation: selected.rotationDeg })}
                  onRotate={rotateSelected}
                  onRemove={removeSelected}
                />
              )}
            </Box>
          ) : null}
          {powerSelected ? (
            <Box title="Feeds" flush className="mt-[15px]">
              <Suspense fallback={null}>
                <DownstreamTables compact currentRoomId={roomId} itemId={powerSelected.id} onRoom={(r) => goRoom(r, powerSelected.id)} />
              </Suspense>
            </Box>
          ) : null}
          {!placing && !selected && feedsParam !== null && !editing ? (
            <Box
              title={`Fed from ${feeds.data?.name ?? ""}`}
              flush
              className="mb-[15px]"
              tools={<ToolButton icon={mdiClose} label="Clear" onClick={clearFeeds} />}
            >
              <Suspense fallback={null}>
                <DownstreamTables compact currentRoomId={roomId} itemId={feedsParam} onRoom={(r) => goRoom(r, feedsParam)} />
              </Suspense>
            </Box>
          ) : null}
          {placing || selected ? null : (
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
          )}
        </div>
      </Workspace>

      {popupRack ? (
        <Suspense fallback={null}>
          <RackPopup rack={popupRack} thresholds={thresholds} onClose={() => setPopupId(null)} />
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
