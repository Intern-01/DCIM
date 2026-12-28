import { mdiDeleteOutline, mdiPlus } from "@mdi/js";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";

import { errorMessage } from "@/shared/api/apiFetch";
import { useCan } from "@/shared/api/session";
import { formatDateTime, formatNumber, humanize } from "@/shared/format";
import { PageBar } from "@/shared/table/DataTable";
import { useFitRows } from "@/shared/table/useFitRows";
import { usePage } from "@/shared/table/usePage";
import { Button, ButtonGroup, ToolButton } from "@/shared/ui/Button";
import { Field, Select, TextInput } from "@/shared/ui/Field";
import { Modal } from "@/shared/ui/Modal";
import { StatusBadge } from "@/shared/ui/Status";
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";

import { ATTACHMENT_KINDS, attachmentUrl, deleteAttachment, elevationKey, getAttachments, getHistory, getRackElevation, uploadAttachment } from "../api";
import type { Attachment, Item } from "../api";
import { isSource } from "@/modules/power/api";
import { PortsView } from "@/modules/power/components/PortsView";
import { FedFrom, RacksFed } from "@/modules/power/components/PowerViews";
import { RackSummaryTable } from "./RackSummaryTable";
import { SectionCard } from "./SectionCard";

export type TabKey = "overview" | "details" | "power" | "monitoring" | "history" | "row";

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
  return (
    <div className="flex flex-col gap-3">
      <FedFrom rack units={elevation.data.zeroU.filter((i) => i.itemClass === "rack_pdu")} />
      <RackSummaryTable summary={elevation.data.summary} only={["Power actual", "Power budget", "Current", "Heat"]} />
    </div>
  );
}

/** Where the power comes from, and below it one table: the ports, or the racks that hang on it. */
export function PowerTab({ item }: { item: Item }) {
  const [view, setView] = useState<"ports" | "racks">("ports");
  if (item.itemClass === "cabinet") return <RackPower item={item} />;
  const tools = isSource(item.itemClass) ? (
    <ButtonGroup label="Table" value={view} options={[{ value: "ports", label: "Ports" }, { value: "racks", label: "Racks fed" }]} onChange={setView} />
  ) : null;
  return (
    <div className="flex h-full flex-col">
      {item.itemClass === "generator" ? null : <FedFrom units={[item]} />}
      {view === "racks" ? <RacksFed itemId={item.id} tools={tools} /> : <PortsView item={item} tools={tools} />}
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
    <>
      <div className="gap-[4px]">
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
        {adding ? <AddFileDialog item={item} onClose={() => setAdding(false)} onDone={refresh} /> : null}
        <ConfirmDialog open={removing !== null} title="Delete file" busy={remove.isPending} onConfirm={() => removing && remove.mutate(removing)} onClose={() => setRemoving(null)}>
          <InfoTable>
            <InfoRow label="File">{removing?.fileName}</InfoRow>
            <InfoRow label="Kind">{humanize(removing?.kind)}</InfoRow>
          </InfoTable>
        </ConfirmDialog>
      </div>
      {canEdit ? (
        <>
          <span />
          <div className="file-add">
            <Button size="sm" icon={mdiPlus} onClick={() => setAdding(true)}>
              Add file
            </Button>
          </div>
        </>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------- history
const ACTION_LEVEL = { create: "ok", update: "info", delete: "crit" } as const;

export function HistoryTab({ item }: { item: Item }) {
  const { page, pageSize, onPageChange, onFit } = usePage(item.id);
  const box = useFitRows(onFit);
  const history = useQuery({
    queryKey: ["history", item.id, page, pageSize],
    queryFn: ({ signal }) => getHistory(item.id, page, pageSize, signal),
    placeholderData: keepPreviousData,
    meta: { silent: true },
  });
  const total = history.data?.total ?? 0;

  return (
    <div className="card-stack card-fill">
      <SectionCard title="Changes">
        <div ref={box} className="table-scroll table-fit">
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
        </div>
        <PageBar page={page} pageSize={pageSize} total={total} onPageChange={onPageChange} className="table-pages" />
      </SectionCard>
    </div>
  );
}
