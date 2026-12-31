import type { PowerPath } from "@/modules/power/api";
import { classLabel } from "@/shared/itemClasses";
import { Box } from "@/shared/ui/Box";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";

/** Colours of the two feeds, on the map and in this box. */
export const FEED_COLOR: Record<string, string> = { A: "#1b7fe0", B: "#8b46cf" };

const STEPS = ["generator", "ups", "floor_pdu"] as const;

/** What feeds a rack on each side, or what feeds a unit and how many racks it feeds. Shown while the power path is on the map; the red Exit mode at the top left of the map ends it, and so does a click on a Mode button. */
export function PowerPathBox({ path }: { path: PowerPath }) {
  const above = path.nodes.filter((n) => n.side === "up");
  const names = (itemClass: string, feed?: string) =>
    above
      .filter((n) => n.itemClass === itemClass && (feed === undefined || n.feeds.includes(feed)))
      .map((n) => n.name)
      .join(", ") || "—";
  return (
    <Box className="path-box" title={`Power path of ${path.name}`}>
      {path.itemClass === "cabinet" ? (
        <table className="table info" aria-label="Power path">
          <thead>
            <tr>
              <th />
              {["A", "B"].map((feed) => (
                <th key={feed} scope="col">
                  <i className="feed-dot" style={{ background: FEED_COLOR[feed] }} />
                  Feed {feed}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {STEPS.map((step) => (
              <tr key={step}>
                <th scope="row">{classLabel(step)}</th>
                <td>{names(step, "A")}</td>
                <td>{names(step, "B")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <InfoTable head={false} label="Power path">
          {STEPS.filter((step) => above.some((n) => n.itemClass === step)).map((step) => (
            <InfoRow key={step} label={classLabel(step)}>
              {names(step)}
            </InfoRow>
          ))}
          <InfoRow label="Racks fed">{path.nodes.filter((n) => n.side === "down" && n.itemClass === "cabinet").length}</InfoRow>
        </InfoTable>
      )}
    </Box>
  );
}
