import { mdiDownload } from "@mdi/js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/shared/api/apiFetch";
import { Button } from "@/shared/ui/Button";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { Icon } from "@/shared/ui/Icon";
import { Modal } from "@/shared/ui/Modal";
import { StatusBadge } from "@/shared/ui/Status";

import { importItems, importTemplateUrl } from "../api";
import type { ImportResult } from "../api";

/** Import wizard: pick an .xlsx (template) or .csv file, check it (nothing saved), then import all rows at once. */
export function ImportDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportResult | null>(null);

  const check = useMutation({ mutationFn: (f: File) => importItems(f, true), onSuccess: setReport, onMutate: () => setReport(null) });
  const run = useMutation({
    mutationFn: (f: File) => importItems(f, false),
    onSuccess: async (r) => {
      setReport(r);
      if (r.committed) {
        toast.success(`${r.valid} items imported`);
        await queryClient.invalidateQueries({ queryKey: ["items"] });
        await queryClient.invalidateQueries({ queryKey: ["locations"] });
        onClose();
      }
    },
  });
  const failure = check.error ?? run.error;
  const ready = report !== null && report.dryRun && report.errors.length === 0 && report.rows > 0;

  return (
    <Modal
      open
      onClose={onClose}
      title="Import items"
      width={760}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button disabled={!file} busy={check.isPending} onClick={() => file && check.mutate(file)}>
            Check file
          </Button>
          <Button variant="primary" disabled={!ready || !file} busy={run.isPending} onClick={() => file && run.mutate(file)}>
            {report && ready ? `Import ${report.valid} rows` : "Import"}
          </Button>
        </>
      }
    >
      <div className="form-horizontal" style={{ "--label-width": "90px" } as React.CSSProperties}>
        <label htmlFor="import-file">File</label>
        <div className="flex items-center gap-2">
          <input
            id="import-file"
            type="file"
            accept=".xlsx,.csv"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setReport(null);
            }}
          />
        </div>
        <label>Template</label>
        <div className="pt-[6px]">
          <a href={importTemplateUrl()} download className="inline-flex items-center gap-1">
            <Icon path={mdiDownload} size={14} />
            dcim-import-template.xlsx
          </a>
        </div>
      </div>

      {failure ? (
        <div className="help-error mt-3" role="alert">
          {errorMessage(failure)}
        </div>
      ) : null}

      {report ? (
        <>
          <InfoTable className="mt-4">
            <InfoRow label="Result">
              {report.committed ? (
                <StatusBadge level="ok">Imported</StatusBadge>
              ) : report.errors.length === 0 ? (
                <StatusBadge level="ok">Ready</StatusBadge>
              ) : (
                <StatusBadge level="crit">Errors</StatusBadge>
              )}
            </InfoRow>
            <InfoRow label="Rows">{report.rows}</InfoRow>
            <InfoRow label="Valid">{report.valid}</InfoRow>
            <InfoRow label="Errors">{report.errors.length}</InfoRow>
          </InfoTable>
          {report.errors.length > 0 ? (
            <div className="mt-3 max-h-[320px] overflow-auto border border-[var(--color-line)]">
              <table className="table table-bordered">
                <thead>
                  <tr>
                    <th>Sheet</th>
                    <th className="num">Row</th>
                    <th>Field</th>
                    <th>Message</th>
                  </tr>
                </thead>
                <tbody>
                  {report.errors.map((e, n) => (
                    <tr key={n}>
                      <td>{e.sheet}</td>
                      <td className="num">{e.row}</td>
                      <td>{e.field ?? "—"}</td>
                      <td>{e.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ) : null}
    </Modal>
  );
}
