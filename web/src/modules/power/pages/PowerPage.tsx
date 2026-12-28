import { mdiPlus } from "@mdi/js";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";

import { Workspace } from "@/app/layout/AppLayout";
import { LocationFilter } from "@/app/layout/LocationFilter";
import { useLocationScope } from "@/app/layout/locations";
import { errorMessage } from "@/shared/api/apiFetch";
import { useCan } from "@/shared/api/session";
import { Box } from "@/shared/ui/Box";
import { Button } from "@/shared/ui/Button";
import { PageHeader } from "@/shared/ui/PageHeader";

import { POWER_KEY, getChain, getPorts, getWarnings } from "../api";
import { connectFrom } from "../chain";
import { ChainList } from "../components/ChainList";
import { PowerOverview } from "../components/PowerOverview";
import { RackDialog } from "../components/RackDialog";
import type { RackStart } from "../components/RackDialog";
import { RackView } from "../components/RackView";
import { SourceView } from "../components/SourceView";

/**
 * Power: the chain down to the floor PDUs at the left never changes; at the right is what was chosen.
 * /power warnings and loads, ?item=4 the outlets of a generator, UPS or floor PDU, ?rack=61 both feeds of a rack.
 * Every change is made in a pop-up, over the page as it is.
 */
export function PowerPage() {
  const canEdit = useCan("editor");
  const { locationId } = useLocationScope();
  const [params] = useSearchParams();
  const chain = useQuery({ queryKey: [...POWER_KEY, "chain", locationId], queryFn: ({ signal }) => getChain(locationId, signal), refetchInterval: 30_000 });
  const warnings = useQuery({ queryKey: [...POWER_KEY, "warnings", locationId], queryFn: ({ signal }) => getWarnings(locationId, signal) });

  const [dialog, setDialog] = useState<RackStart | null>(null);
  const itemId = Number(params.get("item")) || null;
  const rackId = Number(params.get("rack")) || null;
  const node = chain.data?.find((n) => n.itemId === itemId);
  // Connect rack is always there; with a floor PDU open it starts from that one
  const pduId = node?.itemClass === "floor_pdu" ? node.itemId : null;
  const ports = useQuery({ queryKey: [...POWER_KEY, "ports", pduId], queryFn: ({ signal }) => getPorts(pduId!, signal), enabled: canEdit && pduId !== null });
  const parents = [...new Map((chain.data ?? []).filter((n) => n.itemId === itemId && n.parentId !== null).map((n) => [n.parentId!, { id: n.parentId!, name: n.parentName ?? "" }])).values()];

  return (
    <>
      <PageHeader title="Power" breadcrumb={[{ label: "Power" }]}>
        <LocationFilter />
        {canEdit ? (
          <Button variant="primary" icon={mdiPlus} onClick={() => setDialog(pduId === null ? {} : connectFrom(pduId, (ports.data ?? []).filter((p) => p.kind === "outlet")))}>
            Connect rack
          </Button>
        ) : null}
      </PageHeader>
      <Workspace className="flex gap-[15px]">
        <ChainList chain={chain.data} locationId={locationId} itemId={itemId} rackId={rackId} overview={itemId === null && rackId === null} onConnect={setDialog} />
        {rackId !== null ? (
          <RackView key={rackId} rackId={rackId} onEdit={() => setDialog({ rackId })} />
        ) : itemId === null ? (
          <PowerOverview chain={chain.data} warnings={warnings.data} onEdit={(id) => setDialog({ rackId: id })} />
        ) : node ? (
          <SourceView key={node.itemId} node={node} parents={parents} onRack={setDialog} />
        ) : (
          <Box flush className="power-fill">
            <div className="table-empty">{chain.error ? errorMessage(chain.error) : chain.isPending ? "Loading…" : "Not in this location"}</div>
          </Box>
        )}
      </Workspace>
      {dialog ? <RackDialog start={dialog} locationId={locationId} onClose={() => setDialog(null)} /> : null}
    </>
  );
}
