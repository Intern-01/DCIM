import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";
import type { CSSProperties } from "react";
import { toast } from "sonner";

import { getItems } from "@/modules/assets/api";
import { fieldError, formLine } from "@/modules/settings/api";
import { ApiError } from "@/shared/api/apiFetch";
import { classLabel } from "@/shared/itemClasses";
import { Button } from "@/shared/ui/Button";
import { Field, Select, TextInput } from "@/shared/ui/Field";
import { Modal } from "@/shared/ui/Modal";

import { FEEDS, POWER_KEY, SOURCE_CLASSES, createLink, getPorts, getSources, updateLink } from "../api";
import type { PortUse, PowerLink } from "../api";

export interface LinkDraft {
  sourceItemId?: number | null;
  sourcePortId?: number | null;
  loadItemId?: number | null;
  loadItemName?: string;
  loadPortId?: number | null;
}

interface LinkDialogProps {
  /** Edit this link; otherwise a new link from the draft. */
  link?: PowerLink | null;
  draft?: LinkDraft;
  /** The load is fixed (item page, inlet row). */
  fixedLoad?: boolean;
  locationId?: number | null;
  onClose: () => void;
}

const SHOWN = ["sourceItemId", "sourcePortId", "loadItemId", "loadPortId", "feed", "status"];
const LABELS = { "--label-width": "110px" } as CSSProperties;

/** "" = no port, a number = that port, null = not chosen yet (first free one). */
type PortChoice = string | null;

function portOptions(ports: PortUse[], kind: "inlet" | "outlet", ownLinkId: number | null) {
  return ports
    .filter((p) => p.kind === kind)
    .map((p) => {
      const taken = p.linkId !== null && p.linkId !== ownLinkId;
      return (
        <option key={p.id} value={p.id} disabled={taken}>
          {taken ? `${p.name}  → ${p.otherItemName ?? ""}` : p.name}
        </option>
      );
    });
}

function firstFree(ports: PortUse[] | undefined, kind: "inlet" | "outlet") {
  const free = ports?.find((p) => p.kind === kind && p.linkId === null);
  return free ? String(free.id) : "";
}

/** Add or change a power link: source and outlet → load and inlet, feed A/B, status. */
export function LinkDialog({ link, draft = {}, fixedLoad, locationId = null, onClose }: LinkDialogProps) {
  const queryClient = useQueryClient();
  const [sourceId, setSourceId] = useState(String(link?.sourceItemId ?? draft.sourceItemId ?? ""));
  const [sourcePort, setSourcePort] = useState<PortChoice>(link ? String(link.sourcePortId ?? "") : draft.sourcePortId ? String(draft.sourcePortId) : null);
  const [loadId, setLoadId] = useState(String(link?.loadItemId ?? draft.loadItemId ?? ""));
  const [loadPort, setLoadPort] = useState<PortChoice>(link ? String(link.loadPortId ?? "") : draft.loadPortId ? String(draft.loadPortId) : null);
  const [feed, setFeed] = useState<string | null>(link?.feed ?? null);
  const [status, setStatus] = useState<string>(link?.status ?? "installed");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search.trim());
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const sources = useQuery({ queryKey: [...POWER_KEY, "sources", locationId], queryFn: ({ signal }) => getSources(locationId, signal) });
  const sourceNum = Number(sourceId) || null;
  const loadNum = Number(loadId) || null;
  const sourcePorts = useQuery({ queryKey: [...POWER_KEY, "ports", sourceNum], queryFn: ({ signal }) => getPorts(sourceNum!, signal), enabled: sourceNum !== null });
  const loadPorts = useQuery({ queryKey: [...POWER_KEY, "ports", loadNum], queryFn: ({ signal }) => getPorts(loadNum!, signal), enabled: loadNum !== null });
  const loadQuery = { search: deferredSearch, itemClass: "", status: "", locationId, page: 1, pageSize: 50, sort: "name" };
  const loads = useQuery({
    queryKey: ["items", "list", loadQuery],
    queryFn: ({ signal }) => getItems(loadQuery, signal),
    enabled: !fixedLoad && deferredSearch.length > 0,
    meta: { silent: true },
  });

  // defaults until the user picks: first free outlet / inlet, and the feed the source itself is on
  const ownLink = link?.id ?? null;
  const sourcePortValue = sourcePort ?? firstFree(sourcePorts.data, "outlet");
  const loadPortValue = loadPort ?? firstFree(loadPorts.data, "inlet");
  const sourceFeed = sourcePorts.data?.find((p) => p.kind === "inlet" && p.feed)?.feed ?? "A";
  const feedValue = feed ?? sourceFeed;

  const loadChoices = (loads.data?.items ?? []).filter((i) => i.itemClass !== "cabinet" && String(i.id) !== sourceId);
  const loadName = link?.loadItemName ?? draft.loadItemName ?? loadChoices.find((i) => String(i.id) === loadId)?.name;

  const save = useMutation({
    mutationFn: () => {
      const body = {
        sourceItemId: Number(sourceId) || 0,
        sourcePortId: Number(sourcePortValue) || null,
        loadItemId: Number(loadId) || 0,
        loadPortId: Number(loadPortValue) || null,
        feed: feedValue,
        status,
      };
      return link ? updateLink(link.id, body) : createLink(body);
    },
    onMutate: () => {
      setErrors({});
      setFormError(null);
    },
    onSuccess: async (saved) => {
      toast.success(`${saved.sourceItemName} → ${saved.loadItemName} saved`);
      await queryClient.invalidateQueries({ queryKey: POWER_KEY });
      onClose();
    },
    onError: (error) => {
      setFormError(formLine(error, SHOWN));
      if (error instanceof ApiError) setErrors(error.fieldErrors);
    },
  });
  const err = (k: string) => fieldError(errors, k);

  const groups = SOURCE_CLASSES.map((c) => ({ c, items: (sources.data ?? []).filter((s) => s.itemClass === c) })).filter((g) => g.items.length > 0);

  return (
    <Modal
      open
      onClose={onClose}
      title={link ? "Edit power link" : "New power link"}
      width={560}
      footer={
        <>
          {formError ? (
            <span className="help-error mr-auto !mt-0" role="alert">
              {formError}
            </span>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} disabled={!sourceId || !loadId} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="form-horizontal"
        style={LABELS}
        onSubmit={(e) => {
          e.preventDefault();
          if (sourceId && loadId) save.mutate();
        }}
      >
        <div className="form-section">Source</div>
        <Field label="Item" required error={err("sourceItemId")}>
          {(id) => (
            <Select
              id={id}
              value={sourceId}
              invalid={Boolean(err("sourceItemId"))}
              onChange={(e) => {
                setSourceId(e.target.value);
                setSourcePort(null);
                setFeed(null);
              }}
            >
              <option value="" />
              {groups.map((g) => (
                <optgroup key={g.c} label={classLabel(g.c)}>
                  {g.items.map((s) => (
                    <option key={s.id} value={s.id}>
                      {`${s.name}  (${s.freeOutlets}/${s.outlets} free)`}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Outlet" error={err("sourcePortId")}>
          {(id) => (
            <Select id={id} value={sourcePortValue} invalid={Boolean(err("sourcePortId"))} disabled={!sourceId} onChange={(e) => setSourcePort(e.target.value)}>
              <option value="">No port</option>
              {portOptions(sourcePorts.data ?? [], "outlet", ownLink)}
            </Select>
          )}
        </Field>

        <div className="form-section">Load</div>
        <Field label="Item" required error={err("loadItemId")}>
          {(id) =>
            fixedLoad || link ? (
              <div className="min-h-[30px] pt-[6px]">{loadName}</div>
            ) : (
              <div className="flex flex-col gap-1">
                <TextInput id={id} placeholder="Name, serial, asset tag, IP" value={search} onChange={(e) => setSearch(e.target.value)} />
                <Select
                  aria-label="Load item"
                  value={loadId}
                  invalid={Boolean(err("loadItemId"))}
                  onChange={(e) => {
                    setLoadId(e.target.value);
                    setLoadPort(null);
                  }}
                >
                  <option value="">{deferredSearch ? `${loadChoices.length} found` : ""}</option>
                  {loadChoices.map((i) => (
                    <option key={i.id} value={i.id}>
                      {`${i.name}  ${classLabel(i.itemClass)}${i.cabinetName ? `  ${i.cabinetName}` : ""}`}
                    </option>
                  ))}
                  {loadId && !loadChoices.some((i) => String(i.id) === loadId) && loadName ? <option value={loadId}>{loadName}</option> : null}
                </Select>
              </div>
            )
          }
        </Field>
        <Field label="Inlet" error={err("loadPortId")}>
          {(id) => (
            <Select id={id} value={loadPortValue} invalid={Boolean(err("loadPortId"))} disabled={!loadId} onChange={(e) => setLoadPort(e.target.value)}>
              <option value="">No port</option>
              {portOptions(loadPorts.data ?? [], "inlet", ownLink)}
            </Select>
          )}
        </Field>

        <div className="form-section">Link</div>
        <Field label="Feed" required error={err("feed")}>
          {(id) => (
            <Select id={id} className="!w-[100px]" value={feedValue} onChange={(e) => setFeed(e.target.value)}>
              {FEEDS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Status" required error={err("status")}>
          {(id) => (
            <Select id={id} className="!w-[140px]" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="installed">Installed</option>
              <option value="planned">Planned</option>
            </Select>
          )}
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
