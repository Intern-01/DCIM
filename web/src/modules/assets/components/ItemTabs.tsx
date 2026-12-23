import { mdiDeleteOutline, mdiPlus } from "@mdi/js";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";

import { errorMessage } from "@/shared/api/apiFetch";
import { useCan } from "@/shared/api/session";
import { formatDateTime, formatNumber, humanize } from "@/shared/format";
import { Button, ToolButton } from "@/shared/ui/Button";
import { Field, Select, TextInput } from "@/shared/ui/Field";
import { Modal } from "@/shared/ui/Modal";
import { StatusBadge } from "@/shared/ui/Status";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";

import { ATTACHMENT_KINDS, attachmentUrl, deleteAttachment, elevationKey, getAttachments, getHistory, getRackElevation, uploadAttachment } from "../api";
import type { Attachment, Item } from "../api";
import { isSource } from "@/modules/power/api";
import { DownstreamTables, PortsTable, TraceLines } from "@/modules/power/components/PowerPanels";
import { RackSummaryTable } from "./RackSummaryTable";

export type TabKey = "overview" | "details" | "power" | "monitoring" | "history";

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="form-section mx-[14px] mt-[14px]">{children}</h3>;
}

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
function RackPower({ item }: { item: Item }) {
  const elevation = useQuery({ queryKey: elevationKey(item.id), queryFn: ({ signal }) => getRackElevation(item.id, signal), refetchInterval: 30_000, meta: { silent: true } });
  if (!elevation.data) return <div className="table-empty">{elevation.isError ? errorMessage(elevation.error) : "Loading…"}</div>;
  const strips = elevation.data.zeroU.filter((i) => i.itemClass === "rack_pdu");
  return (
    <>
      <Heading>Rack power</Heading>
      <RackSummaryTable summary={elevation.data.summary} only={["Power actual", "Power budget", "Current", "Heat"]} />
      {strips.map((pdu) => (
        <div key={pdu.id}>
          <Heading>{pdu.name}</Heading>
          <TraceLines itemId={pdu.id} />
        </div>
      ))}
    </>
  );
}

export function PowerTab({ item }: { item: Item }) {
  if (item.itemClass === "cabinet") return <RackPower item={item} />;
  const source = isSource(item.itemClass);
  const trace =
    item.itemClass === "generator" ? null : (
      <>
        <Heading>Trace</Heading>
        <TraceLines itemId={item.id} />
      </>
    );
  const ports = (
    <>
      <Heading>Ports</Heading>
      <PortsTable itemId={item.id} itemName={item.name} canFeed={source} />
    </>
  );
  if (!source) {
    return (
      <>
        {ports}
        {trace}
      </>
    );
  }
  // both lists can be long: each has its own half, so all sections show at once
  return (
    <div className="asset-halves">
      <div>{ports}</div>
      <div>
        {trace}
        <Heading>Feeds</Heading>
        <DownstreamTables itemId={item.id} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- attachments
const size = (bytes: number | null) =>
  bytes === null ? "—" : bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${formatNumber(bytes / 1024, 0)} KB` : `${formatNumber(bytes / 1024 / 1024, 1)} MB`;

function AddFileDialog({ item, onClose, onDone }: { item: Item; onClose: () => void; onDone: () => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<string>("photo");
  const [description, setDescription] = useState("");
  const upload = useMutation({
    mutationFn: () => uploadAttachment(item.id, file!, kind, description),
    onSuccess: async () => {
      await onDone();
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Add file"
      subtitle={item.name}
      width={480}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!file} busy={upload.isPending} onClick={() => upload.mutate()}>
            Upload
          </Button>
        </>
      }
    >
      <div className="form-horizontal" style={{ "--label-width": "100px" } as CSSProperties}>
        <Field label="File" required>
          {(id) => (
            <div className="pt-[4px]">
              <input id={id} type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              <div className="text-muted">Up to 20 MB</div>
            </div>
          )}
        </Field>
        <Field label="Kind">
          {(id) => (
            <Select id={id} value={kind} onChange={(e) => setKind(e.target.value)}>
              {ATTACHMENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {humanize(k)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Description">{(id) => <TextInput id={id} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
      </div>
    </Modal>
  );
}

/** Files of an asset: a short list with add and delete. They are saved at once, not with the form. */
export function FilesList({ item }: { item: Item }) {
  const canEdit = useCan("editor");
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Attachment | null>(null);
  const key = ["attachments", item.id];
  const list = useQuery({ queryKey: key, queryFn: ({ signal }) => getAttachments(item.id, signal), meta: { silent: true } });
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: key });
    await queryClient.invalidateQueries({ queryKey: ["items", "detail", item.id] });
  };
  const remove = useMutation({
    mutationFn: (a: Attachment) => deleteAttachment(a.id),
    onSuccess: async () => {
      setRemoving(null);
      await refresh();
    },
  });

  return (
    <div className="grid justify-items-start gap-[4px] pt-[6px]">
      {list.data?.length === 0 ? <span className="text-muted">None</span> : null}
      {(list.data ?? []).map((a) => (
        <div key={a.id} className="flex items-center gap-2" title={[a.description, a.uploadedBy, formatDateTime(a.createdAt, false)].filter(Boolean).join(", ")}>
          <a href={attachmentUrl(a.id)} target="_blank" rel="noreferrer">
            {a.fileName}
          </a>
          <span className="text-muted">
            {humanize(a.kind)}, {size(a.sizeBytes)}
          </span>
          {canEdit ? <ToolButton icon={mdiDeleteOutline} label={`Delete ${a.fileName}`} onClick={() => setRemoving(a)} /> : null}
        </div>
      ))}
      {canEdit ? (
        <Button size="sm" icon={mdiPlus} onClick={() => setAdding(true)}>
          Add file
        </Button>
      ) : null}
      {adding ? <AddFileDialog item={item} onClose={() => setAdding(false)} onDone={refresh} /> : null}
      <ConfirmDialog open={removing !== null} title="Delete file" busy={remove.isPending} onConfirm={() => removing && remove.mutate(removing)} onClose={() => setRemoving(null)}>
        <dl className="props">
          <dt>File</dt>
          <dd>{removing?.fileName}</dd>
          <dt>Kind</dt>
          <dd>{humanize(removing?.kind)}</dd>
        </dl>
      </ConfirmDialog>
    </div>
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
