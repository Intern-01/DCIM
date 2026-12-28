import type { RackElevation as Elevation } from "@/modules/assets/api";
import type { DeviceArt } from "@/modules/assets/components/devicePictures";
import { ELEVATION_WIDTH, RackElevation } from "@/modules/assets/components/RackElevation";
import { RackSummaryTable } from "@/modules/assets/components/RackSummaryTable";
import { humanize } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";

/** What is in the rack without a U: strips at the side, sensors, items without a position. */
function UnmountedTable({ data }: { data: Elevation }) {
  const side = [...data.zeroU, ...data.unpositioned];
  if (side.length === 0) return null;
  return (
    <table className="table" aria-label="Zero-U and unmounted">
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
  );
}

/** One printed page: a rack with its place, the chosen faces, the summary and what hangs beside it. */
export function RackSheet({ data, faces, art, printedAt }: { data: Elevation; faces: ReadonlyArray<"front" | "back">; art: DeviceArt | null; printedAt: string }) {
  return (
    <section className="print-sheet" aria-label={`Rack ${data.name}`}>
      <header>
        <h3>{data.name}</h3>
        <span className="text-muted">
          {data.locationPath}
          {data.rowName ? `  ›  Row ${data.rowName}` : ""}
        </span>
      </header>
      <div className="flex items-start gap-[20px]">
        {faces.map((f) => (
          <figure key={f} style={{ width: ELEVATION_WIDTH }} className="m-0 flex-none">
            <figcaption className="mb-1 font-semibold">{humanize(f)}</figcaption>
            <RackElevation data={data} face={f} images={art !== null} art={art} />
          </figure>
        ))}
        <div className="flex min-w-0 flex-1 flex-col gap-[10px]">
          <RackSummaryTable summary={data.summary} />
          <UnmountedTable data={data} />
          <div className="text-muted text-right text-[11px]">Printed {printedAt}</div>
        </div>
      </div>
    </section>
  );
}
