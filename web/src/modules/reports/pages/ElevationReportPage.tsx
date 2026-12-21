import { mdiPrinter } from "@mdi/js";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { CSSProperties } from "react";

import { flattenLocations, useLocationScope, useLocationTree } from "@/app/layout/locations";
import { elevationKey, getItems, getRackElevation } from "@/modules/assets/api";
import type { RackElevation as Elevation } from "@/modules/assets/api";
import { ELEVATION_WIDTH, RackElevation } from "@/modules/assets/components/RackElevation";
import { RackSummaryTable } from "@/modules/assets/components/RackSummaryTable";
import { formatDateTime, humanize } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { Box } from "@/shared/ui/Box";
import { Button, ButtonGroup } from "@/shared/ui/Button";
import { Checkbox, Field, Select } from "@/shared/ui/Field";

import { ReportsFrame } from "../ReportsFrame";

type Faces = "both" | "front" | "back";
const FACES = [
  { value: "both", label: "Front + back" },
  { value: "front", label: "Front" },
  { value: "back", label: "Back" },
] as const;
const LABELS = { "--label-width": "80px" } as CSSProperties;

/** One printed sheet: rack name and place, the elevation face(s), the summary and the zero-U / unmounted list. */
function Sheet({ data, faces, images, printedAt }: { data: Elevation; faces: Faces; images: boolean; printedAt: string }) {
  const shown: Array<"front" | "back"> = faces === "both" ? ["front", "back"] : [faces];
  const side = [...data.zeroU, ...data.unpositioned];
  return (
    <section className="print-sheet box" aria-label={`Rack ${data.name}`}>
      <div className="box-header">
        <h3 className="box-title">{data.name}</h3>
        <span className="text-muted">
          {data.locationPath}
          {data.rowName ? `  ›  Row ${data.rowName}` : ""}
        </span>
      </div>
      <div className="flex flex-wrap items-start gap-[20px] p-[10px]">
        {shown.map((f) => (
          <figure key={f} style={{ width: ELEVATION_WIDTH }} className="m-0">
            <figcaption className="mb-1 font-semibold">{f === "front" ? "Front" : "Back"}</figcaption>
            <RackElevation data={data} face={f} images={images} />
          </figure>
        ))}
        <div className="min-w-[280px] flex-1">
          <RackSummaryTable summary={data.summary} />
          {side.length > 0 ? (
            <table className="table mt-2">
              <thead>
                <tr>
                  <th>Zero-U / unmounted</th>
                  <th>Class</th>
                  <th>Side</th>
                </tr>
              </thead>
              <tbody>
                {side.map((i) => (
                  <tr key={i.id}>
                    <td>{i.name}</td>
                    <td>{classLabel(i.itemClass)}</td>
                    <td>{i.zeroUSide ? humanize(i.zeroUSide) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          <div className="text-muted mt-2 text-right text-[11px]">Printed {printedAt}</div>
        </div>
      </div>
    </section>
  );
}

/** Rack elevation print: a room, its cabinets (all or some), faces, blocks or pictures → print sheets, one rack per sheet. */
export function ElevationReportPage() {
  const scope = useLocationScope();
  const tree = useLocationTree();
  const rooms = useMemo(() => flattenLocations(tree.data ?? []).filter((l) => l.level === "room"), [tree.data]);
  const [roomChoice, setRoomChoice] = useState<number | null>(null);
  // the top-bar room, else the room with the most items (the white space)
  const busiest = rooms.reduce<(typeof rooms)[number] | null>((best, r) => (best === null || r.itemCount > best.itemCount ? r : best), null);
  const roomId = roomChoice ?? (rooms.some((r) => r.id === scope.locationId) ? scope.locationId : (busiest?.id ?? null));
  const [picked, setPicked] = useState<Set<number> | null>(null);
  const [faces, setFaces] = useState<Faces>("both");
  const [images, setImages] = useState(false);
  const [printedAt] = useState(() => formatDateTime(new Date(), false));

  const query = { search: "", itemClass: "cabinet", status: "", locationId: roomId, page: 1, pageSize: 200, sort: "name" };
  const cabinets = useQuery({ queryKey: ["items", "list", query], queryFn: ({ signal }) => getItems(query, signal), enabled: roomId !== null });
  const list = cabinets.data?.items ?? [];
  const chosen = picked === null ? list.map((c) => c.id) : list.filter((c) => picked.has(c.id)).map((c) => c.id);

  const elevations = useQueries({
    queries: chosen.map((id) => ({ queryKey: elevationKey(id), queryFn: ({ signal }: { signal: AbortSignal }) => getRackElevation(id, signal) })),
  });
  const loaded = elevations.flatMap((e) => (e.data ? [e.data] : []));
  const loading = elevations.some((e) => e.isPending);

  const toggle = (id: number) => {
    const next = new Set(picked ?? list.map((c) => c.id));
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };

  return (
    <ReportsFrame
      crumb="Rack elevation"
      tools={
        <Button variant="primary" icon={mdiPrinter} disabled={loaded.length === 0 || loading} onClick={() => window.print()}>
          Print
        </Button>
      }
    >
      <div className="flex items-start gap-[15px]">
        <Box primary title="Racks" className="no-print w-[300px] shrink-0" flush>
          <div className="form-horizontal p-[10px]" style={LABELS}>
            <Field label="Room">
              {(id) => (
                <Select
                  id={id}
                  value={roomId ?? ""}
                  onChange={(e) => {
                    setRoomChoice(Number(e.target.value) || null);
                    setPicked(null);
                  }}
                >
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <label>Faces</label>
            <div>
              <ButtonGroup size="sm" label="Faces" value={faces} onChange={setFaces} options={FACES} />
            </div>
            <span />
            <div>
              <Checkbox label="Model pictures" checked={images} onChange={(e) => setImages(e.target.checked)} />
            </div>
          </div>
          <table className="table table-hover" aria-label="Cabinets">
            <thead>
              <tr>
                <th className="w-[28px]">
                  <input
                    type="checkbox"
                    aria-label="All cabinets"
                    checked={list.length > 0 && chosen.length === list.length}
                    onChange={(e) => setPicked(e.target.checked ? null : new Set())}
                  />
                </th>
                <th>Cabinet</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {list.length === 0 ? (
                <tr>
                  <td colSpan={3} className="table-empty">
                    {cabinets.isPending && roomId !== null ? "Loading…" : "No cabinets"}
                  </td>
                </tr>
              ) : null}
              {list.map((c) => (
                <tr key={c.id} className="cursor-pointer" onClick={() => toggle(c.id)}>
                  <td>
                    <input type="checkbox" aria-label={c.name} checked={chosen.includes(c.id)} onChange={() => toggle(c.id)} onClick={(e) => e.stopPropagation()} />
                  </td>
                  <td>{c.name}</td>
                  <td className="text-muted">{c.status === "installed" ? "" : humanize(c.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="box-footer">
            <span className="text-muted">
              {chosen.length} of {list.length} sheets
            </span>
          </div>
        </Box>

        <div className="print-area flex min-w-0 flex-1 flex-col gap-[15px]">
          {chosen.length === 0 ? (
            <Box title="Sheets">
              <div className="table-empty">No cabinets chosen</div>
            </Box>
          ) : null}
          {loaded.map((d) => (
            <Sheet key={d.cabinetId} data={d} faces={faces} images={images} printedAt={printedAt} />
          ))}
          {loading ? <div className="table-empty">Loading…</div> : null}
        </div>
      </div>
    </ReportsFrame>
  );
}
