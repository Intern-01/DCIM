import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/shared/api/apiFetch";
import { humanize } from "@/shared/format";
import { Button } from "@/shared/ui/Button";
import { Field, Select, TextInput } from "@/shared/ui/Field";
import { Modal } from "@/shared/ui/Modal";

import { STATUSES, bulkPatch } from "../api";
import type { BulkChanges } from "../api";
import { listId } from "../usePicklists";
import { Datalists } from "./Datalists";

const TEXT_FIELDS = [
  { key: "owner", label: "Owner", list: null },
  { key: "department", label: "Department", list: "department" },
  { key: "customer", label: "Customer", list: "customer" },
  { key: "function", label: "Function", list: "function" },
  { key: "vendor", label: "Vendor", list: "vendor" },
] as const;

/** Sets the same status or text fields on the selected items. Blank fields stay as they are. */
export function BulkEditDialog({ ids, onClose }: { ids: number[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => {
      const changes: BulkChanges = {};
      for (const [k, v] of Object.entries(values)) if (v.trim()) changes[k as keyof BulkChanges] = v.trim();
      return bulkPatch(ids, changes);
    },
    onMutate: () => setError(null),
    onSuccess: async (r) => {
      toast.success(`${r.updated} items updated`);
      await queryClient.invalidateQueries({ queryKey: ["items"] });
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const set = (key: string) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value }));

  return (
    <Modal
      open
      onClose={onClose}
      title={`Bulk edit  ${ids.length} items`}
      width={520}
      footer={
        <>
          {error ? (
            <span className="help-error mr-auto !mt-0" role="alert">
              {error}
            </span>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Apply
          </Button>
        </>
      }
    >
      <Datalists />
      <div className="form-horizontal" style={{ "--label-width": "110px" } as React.CSSProperties}>
        <Field label="Status">
          {(id) => (
            <Select id={id} value={values.status ?? ""} onChange={set("status")}>
              <option value="">Unchanged</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {TEXT_FIELDS.map((f) => (
          <Field key={f.key} label={f.label}>
            {(id) => <TextInput id={id} placeholder="Unchanged" list={f.list ? listId(f.list) : undefined} value={values[f.key] ?? ""} onChange={set(f.key)} />}
          </Field>
        ))}
      </div>
    </Modal>
  );
}
