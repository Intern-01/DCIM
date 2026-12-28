import { Suspense, lazy, useState } from "react";

import { errorMessage } from "@/shared/api/apiFetch";
import { formatDateTime, humanize } from "@/shared/format";
import { StatusBadge } from "@/shared/ui/Status";

import { pointValue } from "../api";
import type { DeviceTest, PointRow } from "../api";

const PointTrendModal = lazy(async () => ({ default: (await import("@/modules/assets/components/PointTrendModal")).PointTrendModal }));

/** The readings of an asset with their last value; the name opens the chart. */
export function ReadingsTable({ points, error, test, className }: {
  points: PointRow[] | undefined;
  error: unknown;
  /** Adds a column with what a test has just read. */
  test: DeviceTest | null;
  className?: string;
}) {
  const [trend, setTrend] = useState<PointRow | null>(null);
  const cols = 4 + (test ? 1 : 0);

  return (
    <>
      <table className={className ?? "table table-hover"} aria-label="Readings">
        <thead>
          <tr>
            <th>Reading</th>
            <th className="num">Value</th>
            {test ? <th className="num">Test</th> : null}
            <th>Quality</th>
            <th>Updated</th>
          </tr>
        </thead>
        <tbody>
          {points?.length ? null : (
            <tr>
              <td colSpan={cols} className="table-empty">
                {points ? "No readings" : error ? errorMessage(error) : "Loading…"}
              </td>
            </tr>
          )}
          {points?.map((p) => {
            const t = test?.points.find((x) => x.pointId === p.id);
            return (
              <tr key={p.id}>
                <td>
                  <button type="button" className="link" onClick={() => setTrend(p)}>
                    {p.name}
                  </button>
                </td>
                <td className="num">{pointValue(p)}</td>
                {test ? (
                  <td className={t?.error ? "num text-crit" : "num"}>{t ? (t.error ?? pointValue({ lastValue: t.value, lastText: t.text, unit: t.unit })) : "—"}</td>
                ) : null}
                <td>
                  <StatusBadge status={p.enabled && p.lastTs ? p.quality : "unknown"}>{!p.enabled ? "Disabled" : p.lastTs ? humanize(p.quality) : "Not read yet"}</StatusBadge>
                </td>
                <td>{formatDateTime(p.lastTs)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {trend ? (
        <Suspense fallback={null}>
          <PointTrendModal point={trend} itemName={trend.itemName} onClose={() => setTrend(null)} />
        </Suspense>
      ) : null}
    </>
  );
}
