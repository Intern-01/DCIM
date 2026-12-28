import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { QueryKey } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "./ConfirmDialog";
import { InfoRow, InfoTable } from "./InfoTable";

interface DeleteDialogProps {
  /** What is deleted: one, and several of it. */
  one: string;
  many: string;
  rows: ReadonlyArray<{ id: number; name: string }>;
  remove: (id: number) => Promise<unknown>;
  queryKey: QueryKey;
  /** Another word than delete: the button, and what the toast says after. */
  verb?: { label: string; done: string };
  /** What the names are. */
  nameLabel?: string;
  /** Something was deleted. */
  onDone?: () => void;
  /** More label / value rows. */
  children?: ReactNode;
  onClose: () => void;
}

/** Names of the first few, then how many more. */
export const someNames = (names: ReadonlyArray<string>, most = 8) => (names.length <= most ? names.join(", ") : `${names.slice(0, most).join(", ")} and ${names.length - most} more`);

const DELETE = { label: "Delete", done: "deleted" };

/** Asks once, then deletes the ticked records one after the other. One that the server refuses stays (its reason shows as a toast); the rest still go. */
export function DeleteDialog({ one, many, rows, remove, queryKey, verb = DELETE, nameLabel = "Name", children, onDone, onClose }: DeleteDialogProps) {
  const queryClient = useQueryClient();
  const word = rows.length === 1 ? one : `${rows.length} ${many}`;
  const run = useMutation({
    mutationFn: async () => {
      let gone = 0;
      for (const { id } of rows) {
        try {
          await remove(id);
          gone++;
        } catch {
          // apiFetch has shown why
        }
      }
      return gone;
    },
    onSuccess: async (gone) => {
      if (gone > 0) toast.success(gone === 1 ? `${one.charAt(0).toUpperCase()}${one.slice(1)} ${verb.done}` : `${gone} ${many} ${verb.done}`);
      await queryClient.invalidateQueries({ queryKey });
      if (gone > 0) onDone?.();
      onClose();
    },
  });
  return (
    <ConfirmDialog open title={`${verb.label} ${word}`} confirmLabel={rows.length === 1 ? verb.label : `${verb.label} ${word}`} busy={run.isPending} onClose={onClose} onConfirm={() => run.mutate()}>
      <InfoTable>
        <InfoRow label={nameLabel}>{someNames(rows.map((r) => r.name))}</InfoRow>
        {children}
      </InfoTable>
    </ConfirmDialog>
  );
}
