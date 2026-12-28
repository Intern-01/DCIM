import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { CSSProperties } from "react";
import { toast } from "sonner";

import { getItems } from "@/modules/assets/api";
import { fieldError, formLine } from "@/modules/settings/api";
import { ApiError } from "@/shared/api/apiFetch";
import { classLabel } from "@/shared/itemClasses";
import { Button } from "@/shared/ui/Button";
import { Field, Select } from "@/shared/ui/Field";
import { Modal } from "@/shared/ui/Modal";

import { POWER_KEY, SOURCE_CLASSES, createLink, getPorts, getSources, updateLink } from "../api";
import type { PortUse, PowerLink } from "../api";
import { sideOf } from "../chain";

export interface LinkItem {
  id: number;
  name: string;
  itemClass: string;
  status: string;
}

interface LinkDialogProps {
  /** The generator, UPS, … this was opened from. */
  item: LinkItem;
  /** "feeds": one of its outlets; "fed": one of its inlets. */
  side: "feeds" | "fed";
  /** Change this link; otherwise a new one. */
  link?: PowerLink | null;
  /** The outlet or inlet it was opened from. */
  portId?: number | null;
  onClose: () => void;
}

const LABELS = { "--label-width": "90px" } as CSSProperties;
/** What each class can feed. Everything in a rack is connected in the pop-up of the rack. */
const LOADS: Record<string, string[]> = {
  generator: ["ups", "floor_pdu", "crac"],
  ups: ["floor_pdu", "ups", "crac"],
  floor_pdu: ["rack_pdu", "crac"],
  rack_pdu: ["server", "network", "storage"],
};

function firstFree(ports: PortUse[] | undefined, kind: "inlet" | "outlet") {
  const free = ports?.find((p) => p.kind === kind && p.linkId === null);
  return free ? String(free.id) : "";
}

/** Connects a generator or UPS with what it feeds: an outlet and an item. Inlet, feed and status follow from the two. */
export function LinkDialog({ item, side, link, portId, onClose }: LinkDialogProps) {
  const queryClient = useQueryClient();
  const feeds = side === "feeds";
  const [otherId, setOtherId] = useState(String((feeds ? link?.loadItemId : link?.sourceItemId) ?? ""));
  // null = not chosen yet: the first free one
  const [outlet, setOutlet] = useState<string | null>(link ? String(link.sourcePortId ?? "") : feeds && portId ? String(portId) : null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const sourceId = feeds ? item.id : Number(otherId) || null;
  const loadId = feeds ? Number(otherId) || null : item.id;

  const loadClasses = feeds ? (LOADS[item.itemClass] ?? []) : [];
  const loads = useQueries({
    queries: loadClasses.map((itemClass) => {
      const query = { search: "", itemClass, status: "", locationId: null, page: 1, pageSize: 200, sort: "name" };
      return { queryKey: ["items", "list", query], queryFn: ({ signal }: { signal: AbortSignal }) => getItems(query, signal), meta: { silent: true } };
    }),
  });
  const sources = useQuery({ queryKey: [...POWER_KEY, "sources", null], queryFn: ({ signal }) => getSources(null, signal), enabled: !feeds, meta: { silent: true } });
  const groups: Array<{ itemClass: string; items: Array<LinkItem & { full?: boolean }> }> = feeds
    ? loadClasses.map((itemClass, i) => ({ itemClass, items: (loads[i]?.data?.items ?? []).filter((x) => x.id !== item.id && x.status !== "archived") }))
    : SOURCE_CLASSES.filter((c) => (LOADS[c] ?? []).includes(item.itemClass) || !SOURCE_CLASSES.concat("crac").includes(item.itemClass)).map((itemClass) => ({
        itemClass,
        items: (sources.data ?? []).filter((x) => x.itemClass === itemClass && x.id !== item.id).map((x) => ({ ...x, full: x.outlets > 0 && x.freeOutlets === 0 })),
      }));
  const other = groups.flatMap((g) => g.items).find((x) => String(x.id) === otherId);
  const linkedId = feeds ? link?.loadItemId : link?.sourceItemId;
  const linkedName = feeds ? link?.loadItemName : link?.sourceItemName;

  const portsQuery = (id: number | null) => ({ queryKey: [...POWER_KEY, "ports", id], queryFn: ({ signal }: { signal: AbortSignal }) => getPorts(id!, signal), enabled: id !== null });
  const sourcePorts = useQuery(portsQuery(sourceId)).data;
  const loadPorts = useQuery(portsQuery(loadId)).data;

  const sameSource = link?.sourceItemId === sourceId;
  const sameLoad = link?.loadItemId === loadId;
  const outletValue = outlet ?? firstFree(sourcePorts, "outlet");
  const outlets = (sourcePorts ?? []).filter((p) => p.kind === "outlet");
  const inletValue = link && sameLoad ? String(link.loadPortId ?? "") : !feeds && portId ? String(portId) : firstFree(loadPorts, "inlet");
  const inlets = (loadPorts ?? []).filter((p) => p.kind === "inlet");
  const loadFull = inletValue === "" && inlets.length > 0 && !(link && sameLoad);
  const noOutlet = outletValue === "" && outlets.length > 0 && !(link && sameSource && link.sourcePortId === null);

  // the side the load gives on, else the side the source is on
  const given = (loadPorts ?? []).filter((p) => p.kind === "outlet" && p.feed);
  const feed = link && sameLoad ? link.feed : given.length > 0 ? sideOf(given) : ((sourcePorts ?? []).find((p) => p.kind === "inlet" && p.feed)?.feed ?? "A");
  const status = item.status === "planned" || other?.status === "planned" ? "planned" : "installed";
  const ready = sourceId !== null && loadId !== null && sourcePorts !== undefined && loadPorts !== undefined && !loadFull && !noOutlet;

  const save = useMutation({
    mutationFn: () => {
      const body = { sourceItemId: sourceId!, sourcePortId: Number(outletValue) || null, loadItemId: loadId!, loadPortId: Number(inletValue) || null, feed, status };
      return link ? updateLink(link.id, body) : createLink(body);
    },
    onMutate: () => {
      setErrors({});
      setFormError(null);
    },
    onSuccess: async (saved) => {
      toast.success(`${saved.sourceItemName} → ${saved.loadItemName} saved`);
      onClose();
      await queryClient.invalidateQueries({ queryKey: POWER_KEY });
    },
    onError: (error) => {
      setFormError(formLine(error, ["sourceItemId", "sourcePortId", "loadItemId"]));
      if (error instanceof ApiError) setErrors(error.fieldErrors);
    },
  });
  const err = (k: string) => fieldError(errors, k);
  const itemError = err(feeds ? "loadItemId" : "sourceItemId") ?? (loadFull ? `Already fed from ${[...new Set(inlets.map((p) => p.otherItemName))].join(", ")}` : undefined);

  const itemField = (
    <Field label={feeds ? "Feeds" : "Fed from"} required error={itemError}>
      {(id) => (
        <Select
          id={id}
          value={otherId}
          invalid={Boolean(itemError)}
          onChange={(e) => {
            setOtherId(e.target.value);
            if (!feeds) setOutlet(Number(e.target.value) === link?.sourceItemId ? String(link.sourcePortId ?? "") : null);
          }}
        >
          <option value="">Choose item</option>
          {linkedId && !other ? <option value={linkedId}>{linkedName}</option> : null}
          {groups
            .filter((g) => g.items.length > 0)
            .map((g) => (
              <optgroup key={g.itemClass} label={classLabel(g.itemClass)}>
                {g.items.map((x) => (
                  <option key={x.id} value={x.id} disabled={x.full && x.id !== linkedId}>
                    {x.full ? `${x.name}  (no free outlet)` : x.name}
                  </option>
                ))}
              </optgroup>
            ))}
        </Select>
      )}
    </Field>
  );
  const outletField = (
    <Field label="Outlet" required error={err("sourcePortId")}>
      {(id) => (
        <Select id={id} value={outletValue} invalid={Boolean(err("sourcePortId"))} disabled={!sourcePorts} onChange={(e) => setOutlet(e.target.value)}>
          {outletValue === "" ? <option value="">{!sourcePorts ? "" : outlets.length === 0 || !noOutlet ? "—" : "No free outlet"}</option> : null}
          {outlets.map((p) => {
            const taken = p.linkId !== null && p.linkId !== link?.id;
            return (
              <option key={p.id} value={p.id} disabled={taken}>
                {taken ? `${p.name}  → ${p.otherItemName ?? ""}` : p.name}
              </option>
            );
          })}
        </Select>
      )}
    </Field>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title={`${link ? "Edit" : "Connect"} ${item.name}`}
      width={480}
      footer={
        <>
          {formError ? (
            <span className="help-error mr-auto !mt-0" role="alert">
              {formError}
            </span>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} disabled={!ready} onClick={() => save.mutate()}>
            {link ? "Save" : "Connect"}
          </Button>
        </>
      }
    >
      <div className="form-horizontal" style={LABELS}>
        {feeds ? outletField : itemField}
        {feeds ? itemField : outletField}
      </div>
    </Modal>
  );
}
