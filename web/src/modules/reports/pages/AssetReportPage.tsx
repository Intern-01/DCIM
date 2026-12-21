import { mdiFileDelimitedOutline, mdiMicrosoftExcel } from "@mdi/js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useDeferredValue, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { Link } from "react-router";

import { flattenLocations, useLocationScope, useLocationTree } from "@/app/layout/locations";
import { STATUSES, getItems } from "@/modules/assets/api";
import { errorMessage } from "@/shared/api/apiFetch";
import { formatNumber, humanize } from "@/shared/format";
import { ITEM_CLASSES, classLabel } from "@/shared/itemClasses";
import { Box } from "@/shared/ui/Box";
import { Field, Select, TextInput } from "@/shared/ui/Field";
import { Icon } from "@/shared/ui/Icon";
import { StatusBadge } from "@/shared/ui/Status";

import { ReportsFrame } from "../ReportsFrame";
import { assetReportUrl } from "../api";
import type { AssetReportFilter } from "../api";

const PREVIEW = 25;
const LABELS = { "--label-width": "90px" } as CSSProperties;

/** Asset report: items list filters → row count, first rows, Excel / CSV download. */
export function AssetReportPage() {
  const scope = useLocationScope();
  const tree = useLocationTree();
  const locations = useMemo(() => flattenLocations(tree.data ?? []), [tree.data]);
  const [filter, setFilter] = useState<AssetReportFilter>({ search: "", itemClass: "", status: "", locationId: scope.locationId });
  const deferred = useDeferredValue(filter);
  const set = <K extends keyof AssetReportFilter>(k: K, v: AssetReportFilter[K]) => setFilter((f) => ({ ...f, [k]: v }));

  const query = { ...deferred, search: deferred.search.trim(), page: 1, pageSize: PREVIEW, sort: "name" };
  const items = useQuery({ queryKey: ["items", "list", "report", query], queryFn: ({ signal }) => getItems(query, signal), placeholderData: keepPreviousData });
  const total = items.data?.total ?? 0;
  const rows = items.data?.items ?? [];

  return (
    <ReportsFrame crumb="Assets">
      <div className="flex items-start gap-[15px]">
        <Box primary title="Filter" className="w-[340px] shrink-0">
          <div className="form-horizontal" style={LABELS}>
            <Field label="Location">
              {(id) => (
                <Select id={id} value={filter.locationId ?? ""} onChange={(e) => set("locationId", Number(e.target.value) || null)}>
                  <option value="">All locations</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {" ".repeat(l.depth * 3)}
                      {l.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Class">
              {(id) => (
                <Select id={id} value={filter.itemClass} onChange={(e) => set("itemClass", e.target.value)}>
                  <option value="">All classes</option>
                  {Object.keys(ITEM_CLASSES).map((c) => (
                    <option key={c} value={c}>
                      {classLabel(c)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Status">
              {(id) => (
                <Select id={id} value={filter.status} onChange={(e) => set("status", e.target.value)}>
                  <option value="">All status</option>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {humanize(s)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Search">
              {(id) => <TextInput id={id} placeholder="Name, serial, asset tag, IP" value={filter.search} onChange={(e) => set("search", e.target.value)} />}
            </Field>
          </div>
          <dl className="props mt-[14px] border-t border-[var(--color-line-soft)] pt-[10px]">
            <dt>Rows</dt>
            <dd>{items.data ? formatNumber(total, 0) : "—"}</dd>
          </dl>
          <div className="mt-[14px] flex gap-2">
            <a className="btn btn-primary" href={assetReportUrl(filter, "xlsx")} download aria-disabled={total === 0 || undefined}>
              <Icon path={mdiMicrosoftExcel} size={16} />
              Excel
            </a>
            <a className="btn" href={assetReportUrl(filter, "csv")} download aria-disabled={total === 0 || undefined}>
              <Icon path={mdiFileDelimitedOutline} size={16} />
              CSV
            </a>
          </div>
        </Box>

        <Box
          flush
          className="min-w-0 flex-1"
          title={
            <span className="inline-flex items-center gap-2">
              Preview
              <StatusBadge level="info">{total > PREVIEW ? `first ${PREVIEW} of ${formatNumber(total, 0)}` : `${total} rows`}</StatusBadge>
            </span>
          }
        >
          <table className="table table-hover" aria-label="Asset report preview">
            <thead>
              <tr>
                <th>Name</th>
                <th>Class</th>
                <th>Status</th>
                <th>Make</th>
                <th>Model</th>
                <th>Location</th>
                <th>Cabinet</th>
                <th className="num">U</th>
                <th>Serial</th>
              </tr>
            </thead>
            <tbody>
              {items.isError ? (
                <tr>
                  <td colSpan={9} className="table-empty">
                    {errorMessage(items.error)}
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="table-empty">
                    {items.isPending ? "Loading…" : "No items"}
                  </td>
                </tr>
              ) : null}
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link className="link" to={`/assets/${r.id}`}>
                      {r.name}
                    </Link>
                  </td>
                  <td>{classLabel(r.itemClass)}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td>{r.makeName ?? "—"}</td>
                  <td>{r.modelName ?? "—"}</td>
                  <td>{r.locationPath.split(" › ").at(-1)}</td>
                  <td>{r.cabinetName ?? "—"}</td>
                  <td className="num">{r.uPosition ?? "—"}</td>
                  <td>{r.serialNo ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Box>
      </div>
    </ReportsFrame>
  );
}
