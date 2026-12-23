import { mdiDeleteOutline, mdiUpload } from "@mdi/js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import { Workspace } from "@/app/layout/AppLayout";
import { flattenLocations, useLocationTree } from "@/app/layout/locations";
import type { FlatLocation } from "@/app/layout/locations";
import { SETTINGS_TABS } from "@/app/pages/sections";
import { ApiError, apiUrl, errorMessage } from "@/shared/api/apiFetch";
import { formatDateTime } from "@/shared/format";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { Checkbox, Field, Select, TextInput } from "@/shared/ui/Field";
import { PageHeader } from "@/shared/ui/PageHeader";
import { SubTabs } from "@/shared/ui/SubTabs";

import { deleteBackground, floorPlanKey, getFloorPlan, getScene, putFloorPlan, sceneKey, uploadBackground } from "@/modules/visualization/api";
import type { FloorPlan, FloorPlanWrite, Scene } from "@/modules/visualization/api";
import { backgroundSizeM, useImageSize } from "@/modules/visualization/background";
import { INITIAL_THRESHOLDS } from "@/modules/visualization/components/DisplayPanel";
import { FloorMap2D } from "@/modules/visualization/components/FloorMap2D";
import { gridCount, gridLabels } from "@/modules/visualization/geometry";

import { getLocation, locationKey } from "../api";

const ORIGINS = [
  { value: "top_left", label: "Top left" },
  { value: "top_right", label: "Top right" },
  { value: "bottom_left", label: "Bottom left" },
  { value: "bottom_right", label: "Bottom right" },
];
const MAX_PREVIEW_TILES = 40_000;

interface PixelPoints {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Starting size of the form: the saved plan, else the room's length and width from Settings › Locations, else 12 × 9 m. */
export function planDefaults(plan: Pick<FloorPlan, "lengthM" | "widthM"> | null, room: { lengthM: number | null; widthM: number | null } | null) {
  return { lengthM: plan?.lengthM ?? room?.lengthM ?? 12, widthM: plan?.widthM ?? room?.widthM ?? 9 };
}

function SetupForm({ room, plan, scene, size }: { room: FlatLocation; plan: FloorPlan | null; scene: Scene | null; size: { lengthM: number; widthM: number } }) {
  const queryClient = useQueryClient();
  const roomId = room.id;
  const [lengthM, setLengthM] = useState(String(size.lengthM));
  const [widthM, setWidthM] = useState(String(size.widthM));
  const [tileSizeM, setTileSizeM] = useState(String(plan?.tileSizeM ?? 0.6));
  const [originCorner, setOriginCorner] = useState(plan?.originCorner ?? "top_left");
  const [opacity, setOpacity] = useState(plan?.background?.opacity ?? 0.5);
  const [show, setShow] = useState(plan?.background?.show ?? true);
  const cal = plan?.background?.calibration ?? null;
  const [points, setPoints] = useState<PixelPoints | null>(cal ? { x1: cal.x1, y1: cal.y1, x2: cal.x2, y2: cal.y2 } : null);
  const [distanceM, setDistanceM] = useState(cal ? String(cal.distanceM) : "");
  const [picked, setPicked] = useState<Array<{ xM: number; yM: number }> | null>(null);
  const [version, setVersion] = useState(0);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const L = Number(lengthM);
  const W = Number(widthM);
  const T = Number(tileSizeM);
  const valid = L > 0 && W > 0 && T >= 0.1;
  const cols = valid ? gridCount(L, T) : 0;
  const rows = valid ? gridCount(W, T) : 0;
  const distance = Number(distanceM);
  const calibration = points && distance > 0 ? { ...points, distanceM: distance } : null;

  const background = plan?.background ?? null;
  const backgroundUrl = background?.displayable ? apiUrl(`/api/floorplans/${roomId}/background`, { v: `${plan?.updatedAt ?? ""}-${version}` }) : null;
  const natural = useImageSize(backgroundUrl);

  const preview = useMemo<Scene | null>(() => {
    if (!valid || cols * rows > MAX_PREVIEW_TILES) return null;
    return {
      roomId,
      roomName: room.name,
      spaceType: room.spaceType,
      grid: { cols, rows, tileSizeM: T, lengthM: L, widthM: W, originCorner, ...gridLabels(cols, rows, originCorner) },
      background: background ? { ...background, opacity, show, calibration } : null,
      objects: (scene?.objects ?? []).filter((o) => o.itemClass !== "sensor" && o.gridCol !== null),
      unplacedCount: 0,
      generatedAt: "",
    };
    // calibration is rebuilt from points + distance
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valid, cols, rows, T, L, W, originCorner, background, opacity, show, points, distance, scene, roomId, room.name, room.spaceType]);

  // Calibration points are stored in image pixels; the preview works in metres.
  const drawn = preview ? backgroundSizeM(preview.grid, preview.background, natural) : null;
  const marks =
    picked ??
    (points && natural && drawn
      ? [
          { xM: (points.x1 / natural.width) * drawn.widthM, yM: (points.y1 / natural.height) * drawn.heightM },
          { xM: (points.x2 / natural.width) * drawn.widthM, yM: (points.y2 / natural.height) * drawn.heightM },
        ]
      : []);

  const onPointClick = (xM: number, yM: number) => {
    if (!picked || !natural || !drawn) return;
    const next = [...picked, { xM, yM }];
    if (next.length < 2) return setPicked(next);
    const px = (m: { xM: number; yM: number }) => ({ x: (m.xM / drawn.widthM) * natural.width, y: (m.yM / drawn.heightM) * natural.height });
    const a = px(next[0]!);
    const b = px(next[1]!);
    setPoints({ x1: Math.round(a.x), y1: Math.round(a.y), x2: Math.round(b.x), y2: Math.round(b.y) });
    setPicked(null);
  };

  const refresh = async () => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: floorPlanKey(roomId) }), queryClient.invalidateQueries({ queryKey: sceneKey(roomId) })]);
    setVersion((v) => v + 1);
  };

  const save = useMutation({
    mutationFn: () => {
      const body: FloorPlanWrite = {
        lengthM: L,
        widthM: W,
        tileSizeM: T,
        originCorner,
        calibX1: calibration?.x1 ?? null,
        calibY1: calibration?.y1 ?? null,
        calibX2: calibration?.x2 ?? null,
        calibY2: calibration?.y2 ?? null,
        calibDistanceM: calibration?.distanceM ?? null,
        backgroundOpacity: opacity,
        showBackground: show,
      };
      return putFloorPlan(roomId, body);
    },
    onMutate: () => {
      setFieldErrors({});
      setFormError(null);
    },
    onSuccess: async () => {
      toast.success("Floor plan saved");
      await refresh();
    },
    onError: (error) => {
      setFormError(errorMessage(error));
      if (error instanceof ApiError) setFieldErrors(error.fieldErrors);
    },
  });

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      const png = isPdf ? await (await import("../pdf")).renderPdfFirstPage(file) : undefined;
      return uploadBackground(roomId, file, png);
    },
    onSuccess: async () => {
      toast.success("Drawing uploaded");
      await refresh();
    },
    onError: (error) => {
      if (!(error instanceof ApiError)) toast.error(errorMessage(error));
    },
  });

  const remove = useMutation({
    mutationFn: () => deleteBackground(roomId),
    onSuccess: async () => {
      setPoints(null);
      setDistanceM("");
      await refresh();
    },
  });

  const err = (key: string) => fieldErrors[key]?.[0] ?? fieldErrors[key.charAt(0).toUpperCase() + key.slice(1)]?.[0];
  const busy = save.isPending || upload.isPending || remove.isPending;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[400px_minmax(0,1fr)] gap-[15px]">
      <div className="min-h-0 overflow-auto">
        <Box
          title="Room"
          footer={
            <div className="flex items-center gap-2">
              <Button variant="primary" busy={save.isPending} disabled={busy || !valid} onClick={() => save.mutate()}>
                Save
              </Button>
              {formError ? (
                <span className="help-error !mt-0" role="alert">
                  {formError}
                </span>
              ) : null}
            </div>
          }
        >
          <form
            className="form-horizontal"
            style={{ "--label-width": "118px" } as React.CSSProperties}
            onSubmit={(e) => {
              e.preventDefault();
              if (valid && !busy) save.mutate();
            }}
          >
            <Field label="Length (m)" required error={err("lengthM")}>
              {(id) => <TextInput id={id} type="number" min="0.1" step="0.1" className="!w-[120px]" value={lengthM} invalid={Boolean(err("lengthM"))} onChange={(e) => setLengthM(e.target.value)} />}
            </Field>
            <Field label="Width (m)" required error={err("widthM")}>
              {(id) => <TextInput id={id} type="number" min="0.1" step="0.1" className="!w-[120px]" value={widthM} invalid={Boolean(err("widthM"))} onChange={(e) => setWidthM(e.target.value)} />}
            </Field>
            <Field label="Tile size (m)" required error={err("tileSizeM")}>
              {(id) => <TextInput id={id} type="number" min="0.1" step="0.05" className="!w-[120px]" value={tileSizeM} invalid={Boolean(err("tileSizeM"))} onChange={(e) => setTileSizeM(e.target.value)} />}
            </Field>
            <Field label="Grid">{() => <div className="pt-[6px]">{valid ? `${cols} × ${rows} tiles` : "—"}</div>}</Field>
            <Field label="Origin corner" error={err("originCorner")}>
              {(id) => (
                <Select id={id} className="!w-[160px]" value={originCorner} onChange={(e) => setOriginCorner(e.target.value)}>
                  {ORIGINS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Objects placed">{() => <div className="pt-[6px]">{plan?.placedCount ?? 0}</div>}</Field>
            <Field label="Last saved">{() => <div className="pt-[6px]">{plan ? formatDateTime(plan.updatedAt, false) : "Not set up"}</div>}</Field>
          </form>
        </Box>

        <Box title="Drawing" className="mt-[15px]">
          <div className="form-horizontal" style={{ "--label-width": "118px" } as React.CSSProperties}>
            <Field label="File">
              {() => (
                <div className="flex flex-wrap items-center gap-2 pt-[1px]">
                  <span className="min-w-[36px]">{background ? background.type.toUpperCase() : "None"}</span>
                  <input
                    ref={fileInput}
                    type="file"
                    hidden
                    accept=".png,.jpg,.jpeg,.pdf,.dxf,.dwg"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) upload.mutate(file);
                    }}
                  />
                  <Button size="sm" icon={mdiUpload} busy={upload.isPending} disabled={busy || !plan} onClick={() => fileInput.current?.click()}>
                    Upload
                  </Button>
                  {background ? (
                    <Button size="sm" icon={mdiDeleteOutline} disabled={busy} onClick={() => remove.mutate()}>
                      Remove
                    </Button>
                  ) : null}
                </div>
              )}
            </Field>
            {background?.note ? <Field label="Note">{() => <div className="pt-[6px]">{background.note}</div>}</Field> : null}
            <Field label="Formats">{() => <div className="pt-[6px]">PNG, JPG, PDF (page 1), DXF, DWG (stored only)</div>}</Field>
            {background?.displayable ? (
              <>
                <Field label="Show">{() => <div className="pt-[5px]"><Checkbox label="On the floor map" checked={show} onChange={(e) => setShow(e.target.checked)} /></div>}</Field>
                <Field label="Opacity">
                  {(id) => (
                    <div className="flex items-center gap-2 pt-[4px]">
                      <input id={id} type="range" min="0.05" max="1" step="0.05" value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} className="w-[150px]" />
                      {Math.round(opacity * 100)} %
                    </div>
                  )}
                </Field>
                <Field label="Calibration">
                  {() => (
                    <div className="flex flex-wrap items-center gap-2 pt-[1px]">
                      <Button size="sm" active={picked !== null} disabled={!natural || !preview} onClick={() => setPicked(picked ? null : [])}>
                        {picked ? `Point ${picked.length + 1} of 2` : "Pick 2 points"}
                      </Button>
                      {points ? (
                        <Button
                          size="sm"
                          onClick={() => {
                            setPoints(null);
                            setDistanceM("");
                          }}
                        >
                          Clear
                        </Button>
                      ) : null}
                    </div>
                  )}
                </Field>
                <Field label="Distance (m)" error={err("calibDistanceM")}>
                  {(id) => <TextInput id={id} type="number" min="0.01" step="0.01" className="!w-[120px]" value={distanceM} disabled={!points} invalid={Boolean(err("calibDistanceM"))} onChange={(e) => setDistanceM(e.target.value)} />}
                </Field>
                <Field label="Scale">
                  {() => <div className="pt-[6px]">{calibration && natural && drawn ? `${(natural.width / drawn.widthM).toFixed(1)} px/m, drawing ${drawn.widthM.toFixed(2)} × ${drawn.heightM.toFixed(2)} m` : "Fitted to the room"}</div>}
                </Field>
              </>
            ) : null}
          </div>
        </Box>
      </div>

      <Box primary flush title={`${room.name} preview`} className="flex min-w-0 flex-col" bodyClassName="min-h-[360px] flex-1">
        {preview ? (
          <FloorMap2D
            scene={preview}
            mode="status"
            thresholds={INITIAL_THRESHOLDS}
            heatmap="off"
            showSensors={false}
            backgroundUrl={show ? backgroundUrl : null}
            zoom={1}
            selectedId={null}
            onSelect={() => undefined}
            onPointClick={picked ? onPointClick : undefined}
            marks={marks}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-muted">{valid ? "Grid too fine to preview" : "—"}</div>
        )}
      </Box>
    </div>
  );
}

/** Settings › Floor plans: room size, tile grid, origin corner and the room drawing. Equipment is placed on the Visualization tab. */
export function FloorPlanSetupPage() {
  const [params, setParams] = useSearchParams();
  const { data: tree } = useLocationTree();
  const rooms = useMemo(() => flattenLocations(tree ?? []).filter((l) => l.level === "room"), [tree]);
  const room = rooms.find((r) => r.id === Number(params.get("room"))) ?? rooms[0];
  const roomId = room?.id ?? 0;

  const planQuery = useQuery({
    queryKey: floorPlanKey(roomId),
    // 404 = the room has no floor plan yet: the form starts from defaults.
    queryFn: async ({ signal }) => {
      try {
        return await getFloorPlan(roomId, signal);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    enabled: roomId > 0,
    meta: { silent: true },
  });
  const plan = planQuery.data ?? null;
  // The room's own size (Settings › Locations) is the starting size of a new floor plan.
  const locationQuery = useQuery({ queryKey: locationKey(roomId), queryFn: ({ signal }) => getLocation(roomId, signal), enabled: roomId > 0, meta: { silent: true } });
  const sceneQuery = useQuery({ queryKey: sceneKey(roomId), queryFn: ({ signal }) => getScene(roomId, signal), enabled: roomId > 0 && plan !== null, meta: { silent: true } });

  return (
    <>
      <PageHeader title="Settings" breadcrumb={[{ label: "Settings" }, { label: "Floor plans" }, ...(room ? [{ label: room.name }] : [])]}>
        <label htmlFor="setup-room">Room</label>
        <Select id="setup-room" className="auto min-w-[240px]" value={room?.id ?? ""} disabled={rooms.length === 0} onChange={(e) => setParams({ room: e.target.value }, { replace: true })}>
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.path.split(" › ").slice(-2).join(" › ")}
            </option>
          ))}
        </Select>
      </PageHeader>
      <Workspace className="flex flex-col !overflow-hidden">
        <SubTabs tabs={SETTINGS_TABS} label="Settings sections" />
        {room && planQuery.isSuccess && (plan !== null || !locationQuery.isPending) ? (
          <SetupForm
            key={`${roomId}:${plan?.updatedAt ?? "new"}`}
            room={room}
            plan={plan}
            scene={sceneQuery.data ?? null}
            size={planDefaults(plan, locationQuery.data ?? null)}
          />
        ) : (
          <div className="text-muted p-6 text-center">{planQuery.isError ? errorMessage(planQuery.error) : rooms.length === 0 && tree ? "No rooms" : "Loading…"}</div>
        )}
      </Workspace>
    </>
  );
}
