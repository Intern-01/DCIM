import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { ConfirmDialog } from "@/shared/ui/ConfirmDialog";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";

import { POWER_KEY, deleteLink } from "../api";
import type { PortUse } from "../api";

/** Asks before the link on a port is removed. */
export function RemoveLink({ port, itemName, onClose }: { port: PortUse | null; itemName: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: (id: number) => deleteLink(id),
    onSuccess: async () => {
      toast.success("Link removed");
      onClose();
      await queryClient.invalidateQueries({ queryKey: POWER_KEY });
    },
  });
  return (
    <ConfirmDialog open={port !== null} title="Remove power link" confirmLabel="Remove" busy={remove.isPending} onConfirm={() => port?.linkId && remove.mutate(port.linkId)} onClose={onClose}>
      {port ? (
        <InfoTable>
          <InfoRow label={port.kind === "inlet" ? "From" : "To"}>{`${port.otherItemName ?? ""}  ${port.otherPortName ?? ""}`}</InfoRow>
          <InfoRow label={port.kind === "inlet" ? "Inlet" : "Outlet"}>{`${itemName}  ${port.name}`}</InfoRow>
          <InfoRow label="Feed">{port.feed}</InfoRow>
        </InfoTable>
      ) : null}
    </ConfirmDialog>
  );
}
