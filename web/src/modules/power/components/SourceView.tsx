import { Link } from "react-router";

import { Box } from "@/shared/ui/Box";

import type { ChainNode } from "../api";
import { PortsView } from "./PortsView";
import { FedFrom } from "./PowerViews";

/** A generator, UPS or floor PDU: where its power comes from, every outlet, what hangs on it, and the free ones. */
export function SourceView({ node, locationId }: { node: ChainNode; locationId: number | null }) {
  const item = { id: node.itemId, name: node.name, itemClass: node.itemClass, status: node.status, cabinetId: null };
  return (
    <Box
      primary
      flush
      className="power-fill"
      bodyClassName="flex min-h-0 flex-1 flex-col"
      title={
        <Link className="link" to={`/assets/${node.itemId}`}>
          {node.name}
        </Link>
      }
    >
      {node.itemClass === "generator" ? null : <FedFrom units={[item]} to={(id) => `/power?item=${id}`} />}
      <PortsView item={item} power={{ locationId }} />
    </Box>
  );
}
