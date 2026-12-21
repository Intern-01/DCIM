import { mdiDeleteOutline, mdiUpload } from "@mdi/js";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, lazy, useRef, useState } from "react";
import type { ReactNode } from "react";

import { errorMessage } from "@/shared/api/apiFetch";
import { formatDateTime, formatNumber, formatValue, humanize } from "@/shared/format";
import { Button, ToolButton } from "@/shared/ui/Button";
import { Select, TextInput } from "@/shared/ui/Field";
import { Led, StatusBadge, statusLevel } from "@/shared/ui/Status";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";

import { ATTACHMENT_KINDS, attachmentUrl, deleteAttachment, getAttachments, getHistory, getItemDevices, getItemPoints, uploadAttachment } from "../api";
import type { Attachment, Item, ItemPoint } from "../api";

const PointTrendModal = lazy(async () => ({ default: (await import("./PointTrendModal")).PointTrendModal }));

export type TabKey = "power" | "monitoring" | "info" | "custom" | "attachments" | "history";

function Empty({ cols, children }: { cols: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={cols} className="table-empty">
        {children}
      </td>
    </tr>
  );
}

// ---------------------------------------------------------------- power
export function PowerTab({ item }: { item: Item }) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Kind</th>
          <th className="num w-[50px]">No.</th>
          <th>Port</th>
          <th>Connector</th>
          <th className="num">Budget (W)</th>
        </tr>
      </thead>
      <tbody>
        {item.powerPorts.length === 0 ? <Empty cols={5}>No power ports</Empty> : null}
        {item.powerPorts.map((p) => (
          <tr key={p.id}>
            <td>{humanize(p.kind)}</td>
            <td className="num">{p.portIndex}</td>
            <td>{p.name}</td>
            <td>{p.connector ?? "—"}</td>
            <td className="num">{formatNumber(p.budgetedW, 0)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---------------------------------------------------------------- monitoring
function pointValue(p: ItemPoint): string {
  if (p.lastText) return p.lastText;
  return formatValue(p.lastValue, p.unit, p.unit === "%" || p.unit === "W" ? 0 : 2);
}

export function MonitoringTab({ item }: { item: Item }) {
  const [trend, setTrend] = useState<ItemPoint | null>(null);
  const devices = useQuery({ queryKey: ["devices", "item", item.id], queryFn: ({ signal }) => getItemDevices(item.id, signal), refetchInterval: 30_000, meta: { silent: true } });
  const points = useQuery({ queryKey: ["points", "item", item.id], queryFn: ({ signal }) => getItemPoints(item.id, signal), refetchInterval: 15_000, meta: { silent: true } });

  return (
    <>
      <table className="table">
        <thead>
          <tr>
            <th>Device</th>
            <th>Protocol</th>
            <th>Address</th>
            <th>Poll</th>
            <th>Comm</th>
            <th>Last good read</th>
            <th className="num">Points</th>
          </tr>
        </thead>
        <tbody>
          {devices.data?.length === 0 ? <Empty cols={7}>No device connection</Empty> : null}
          {(devices.data ?? []).map((d) => (
            <tr key={d.id}>
              <td>#{d.id}</td>
              <td>{d.protocol.toUpperCase()}</td>
              <td>
                {d.host}:{d.port}
              </td>
              <td>{d.pollIntervalS} s</td>
              <td title={d.lastError ?? undefined}>
                <span className="inline-flex items-center gap-2">
                  <Led level={d.enabled ? statusLevel(d.commStatus) : "off"} />
                  {d.enabled ? humanize(d.commStatus) : "Disabled"}
                </span>
              </td>
              <td>{formatDateTime(d.lastSuccessAt)}</td>
              <td className="num">{d.pointCount}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="table table-hover border-t border-[var(--color-line-soft)]">
        <thead>
          <tr>
            <th>Point</th>
            <th>Role</th>
            <th className="num">Value</th>
            <th>Quality</th>
            <th>Updated</th>
          </tr>
        </thead>
        <tbody>
          {points.isError ? <Empty cols={5}>{errorMessage(points.error)}</Empty> : null}
          {points.data?.length === 0 ? <Empty cols={5}>No points</Empty> : null}
          {(points.data ?? []).map((p) => (
            <tr key={p.id} className="cursor-pointer" onClick={() => setTrend(p)}>
              <td>
                <button type="button" className="link" onClick={() => setTrend(p)}>
                  {p.name}
                </button>
              </td>
              <td>{humanize(p.role)}</td>
              <td className="num">{pointValue(p)}</td>
              <td>
                <StatusBadge status={p.enabled ? p.quality : "unknown"}>{p.enabled ? humanize(p.quality) : "Disabled"}</StatusBadge>
              </td>
              <td>{formatDateTime(p.lastTs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {trend ? (
        <Suspense fallback={null}>
          <PointTrendModal point={trend} itemName={item.name} onClose={() => setTrend(null)} />
        </Suspense>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------- attachments
const size = (bytes: number | null) =>
  bytes === null ? "—" : bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${formatNumber(bytes / 1024, 0)} KB` : `${formatNumber(bytes / 1024 / 1024, 1)} MB`;

export function AttachmentsTab({ item }: { item: Item }) {
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState("photo");
  const [description, setDescription] = useState("");
  const [removing, setRemoving] = useState<Attachment | null>(null);
  const key = ["attachments", item.id];
  const list = useQuery({ queryKey: key, queryFn: ({ signal }) => getAttachments(item.id, signal), meta: { silent: true } });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: key });
    await queryClient.invalidateQueries({ queryKey: ["items", "detail", item.id] });
  };
  const upload = useMutation({
    mutationFn: () => uploadAttachment(item.id, file!, kind, description),
    onSuccess: async () => {
      setFile(null);
      setDescription("");
      if (fileRef.current) fileRef.current.value = "";
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (a: Attachment) => deleteAttachment(a.id),
    onSuccess: async () => {
      setRemoving(null);
      await refresh();
    },
  });

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 px-[10px] py-2">
        <input ref={fileRef} type="file" aria-label="File" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <Select className="auto" aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)}>
          {ATTACHMENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {humanize(k)}
            </option>
          ))}
        </Select>
        <TextInput className="auto !w-[260px]" aria-label="Description" placeholder="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
        <Button size="sm" icon={mdiUpload} disabled={!file} busy={upload.isPending} onClick={() => upload.mutate()}>
          Upload
        </Button>
        <span className="text-muted ml-auto">20 MB</span>
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>File</th>
            <th>Kind</th>
            <th>Description</th>
            <th className="num">Size</th>
            <th>Uploaded by</th>
            <th>Uploaded</th>
            <th className="actions" />
          </tr>
        </thead>
        <tbody>
          {list.data?.length === 0 ? <Empty cols={7}>No attachments</Empty> : null}
          {(list.data ?? []).map((a) => (
            <tr key={a.id}>
              <td>
                <a href={attachmentUrl(a.id)} target="_blank" rel="noreferrer">
                  {a.fileName}
                </a>
              </td>
              <td>{humanize(a.kind)}</td>
              <td>{a.description ?? "—"}</td>
              <td className="num">{size(a.sizeBytes)}</td>
              <td>{a.uploadedBy ?? "—"}</td>
              <td>{formatDateTime(a.createdAt, false)}</td>
              <td className="actions">
                <ToolButton icon={mdiDeleteOutline} label={`Delete ${a.fileName}`} onClick={() => setRemoving(a)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ConfirmDialog open={removing !== null} title="Delete attachment" busy={remove.isPending} onConfirm={() => removing && remove.mutate(removing)} onClose={() => setRemoving(null)}>
        <dl className="props">
          <dt>File</dt>
          <dd>{removing?.fileName}</dd>
          <dt>Kind</dt>
          <dd>{humanize(removing?.kind)}</dd>
        </dl>
      </ConfirmDialog>
    </>
  );
}

// ---------------------------------------------------------------- history
const ACTION_LEVEL = { create: "ok", update: "info", delete: "crit" } as const;

export function HistoryTab({ item }: { item: Item }) {
  const [page, setPage] = useState(1);
  const pageSize = 50;
  const history = useQuery({
    queryKey: ["history", item.id, page],
    queryFn: ({ signal }) => getHistory(item.id, page, pageSize, signal),
    placeholderData: keepPreviousData,
    meta: { silent: true },
  });
  const total = history.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <>
      <table className="table">
        <thead>
          <tr>
            <th>Time</th>
            <th>User</th>
            <th>Action</th>
            <th>Field</th>
            <th>Old value</th>
            <th>New value</th>
          </tr>
        </thead>
        <tbody>
          {history.data?.items.length === 0 ? <Empty cols={6}>No changes</Empty> : null}
          {(history.data?.items ?? []).map((h, n) => (
            <tr key={`${h.ts}-${n}`}>
              <td className="whitespace-nowrap">{formatDateTime(h.ts)}</td>
              <td>{h.username}</td>
              <td>
                <StatusBadge level={ACTION_LEVEL[h.action as keyof typeof ACTION_LEVEL] ?? "off"}>{humanize(h.action)}</StatusBadge>
              </td>
              <td>{h.entityType === "items" ? humanize(h.field) : `${humanize(h.entityType.replace(/_details$/, ""))}: ${humanize(h.field)}`}</td>
              <td className="max-w-[260px] truncate" title={h.oldValue ?? undefined}>
                {h.oldValue ?? "—"}
              </td>
              <td className="max-w-[260px] truncate" title={h.newValue ?? undefined}>
                {h.newValue ?? "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {pages > 1 ? (
        <div className="flex items-center gap-3 px-[10px] py-2">
          <span>{total.toLocaleString("en-GB")} changes</span>
          <nav className="pagination ml-auto" aria-label="Pages">
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <button type="button" className="active" aria-current="page">
              {page} / {pages}
            </button>
            <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </nav>
        </div>
      ) : null}
    </>
  );
}
