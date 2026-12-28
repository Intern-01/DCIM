import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { CSSProperties } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { errorMessage } from "@/shared/api/apiFetch";
import { Button } from "@/shared/ui/Button";
import { Checkbox, Field, Select } from "@/shared/ui/Field";
import { Modal } from "@/shared/ui/Modal";
import { StatusBadge } from "@/shared/ui/Status";

import { FEEDS, POWER_KEY, getChain, getPorts, getRackFeeds, getRackPower, saveRack } from "../api";
import type { RackFeed, RackPower, RackSupply } from "../api";
import { feedSources, isOpen, partnerOf } from "../chain";
import type { ConnectStart } from "../chain";
import { NO_RACK, breakerChoices, changesOf, draftOf, outletChoices, outletText, plugAll, supplyKey, upsAbove } from "../rackEdit";
import type { FeedDraft, RackDraft } from "../rackEdit";

/** Edit this rack, or connect one that is still to be chosen. */
export type RackStart = { rackId: number } | ConnectStart;

const LABELS = { "--label-width": "70px" } as CSSProperties;
const fresh = { refetchOnMount: "always", meta: { silent: true } } as const;

/**
 * The one pop-up for the power of a rack. "Connect rack" chooses the rack first and can plug in all its servers;
 * "Edit" has the outlet of every plug in place of that. Nothing is saved before the button.
 */
export function RackDialog({ start, locationId = null, onClose }: { start: RackStart; locationId?: number | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const editId = "rackId" in start ? start.rackId : null;
  const from: ConnectStart = "rackId" in start ? {} : start;
  const [pickedId, setPickedId] = useState<number | null>(null);
  const rackId = editId ?? pickedId;

  const chain = useQuery({ queryKey: [...POWER_KEY, "chain", null], queryFn: ({ signal }) => getChain(null, signal), meta: { silent: true } });
  const racks = useQuery({ queryKey: [...POWER_KEY, "racks", locationId], queryFn: ({ signal }) => getRackFeeds(locationId, signal), enabled: editId === null, meta: { silent: true } });
  const loaded = useQuery({ queryKey: [...POWER_KEY, "rack", rackId], queryFn: ({ signal }) => getRackPower(rackId!, signal), enabled: rackId !== null, ...fresh });

  // new readings must not change the form under the hands of the user
  const [kept, setKept] = useState<RackPower | null>(null);
  if (rackId !== null && loaded.data?.id === rackId && loaded.isFetchedAfterMount && kept?.id !== rackId) setKept(loaded.data);
  const rack = rackId === null ? NO_RACK : kept?.id === rackId ? kept : null;

  // ---- what was changed in the form; a feed without power takes the floor PDU that was chosen before the rack
  const [feeds, setFeeds] = useState<Record<number, FeedDraft>>({});
  const [plugs, setPlugs] = useState<Record<string, string>>({});
  const [wish, setWish] = useState<{ A?: FeedDraft; B?: FeedDraft }>({});
  const [plug, setPlug] = useState(true);

  const sources = feedSources(chain.data ?? []);
  const wished = (feed: "A" | "B"): FeedDraft => {
    if (wish[feed]) return wish[feed];
    const [own, port] = feed === "A" ? [from.a, from.aPort] : [from.b, from.bPort];
    if (own) return { sourceId: own, breakerId: port ?? null };
    // opened from one floor PDU: the other feed comes from the one its racks have already
    const [other, side] = feed === "A" ? [from.b, "B" as const] : [from.a, "A" as const];
    return { sourceId: other ? partnerOf(other, side, sources, racks.data ?? []) : null, breakerId: null };
  };
  const shown = rack ?? NO_RACK;
  const start0 = draftOf(shown);
  const draft: RackDraft = {
    feeds: Object.fromEntries(
      shown.feeds.map((f, i) => {
        const first = shown.feeds.findIndex((x) => x.feed === f.feed) === i;
        return [f.pduId, feeds[f.pduId] ?? (f.sourceId === null && first ? wished(f.feed) : start0.feeds[f.pduId]!)];
      }),
    ),
    plugs: { ...start0.plugs, ...plugs },
  };

  const chosen = [...new Set(Object.values(draft.feeds).map((f) => f.sourceId).filter((id) => id !== null))];
  const ports = useQueries({ queries: chosen.map((id) => ({ queryKey: [...POWER_KEY, "ports", id], queryFn: ({ signal }: { signal: AbortSignal }) => getPorts(id, signal), ...fresh })) });
  const portsOf = (sourceId: number | null) => (sourceId === null ? undefined : ports[chosen.indexOf(sourceId)]?.data);

  // a feed that got another floor PDU takes its first free breaker until one is chosen
  let ready = rack !== null && rackId !== null && Object.values(draft.feeds).some((f) => f.sourceId !== null);
  for (const f of shown.feeds) {
    const feed = draft.feeds[f.pduId]!;
    if (feed.sourceId === null || feed.breakerId !== null || feed.sourceId === f.sourceId) continue;
    const list = portsOf(feed.sourceId);
    const first = breakerChoices(shown, draft, f.pduId, list)[0]?.id ?? null;
    draft.feeds[f.pduId] = { ...feed, breakerId: first };
    // a source without outlet records needs no breaker
    if (!list || (first === null && list.some((p) => p.kind === "outlet"))) ready = false;
  }
  if (editId !== null) ready ||= rack !== null && Object.values(draft.feeds).every((f) => f.sourceId === null);

  const open = Object.values(draft.plugs).filter((v) => v === "").length;
  if (editId === null && plug) draft.plugs = plugAll(shown, draft);
  const noOutlet = editId === null && plug ? Object.values(draft.plugs).filter((v) => v === "").length : 0;

  const body = changesOf(shown, draft);
  const changed = body.feeds.length + body.supplies.length > 0;
  const ups = (letter: string) => shown.feeds.filter((f) => f.feed === letter).flatMap((f) => upsAbove(chain.data ?? [], draft.feeds[f.pduId]!.sourceId));
  const shared = [...new Set(ups("A").filter((u) => ups("B").includes(u)))];

  const save = useMutation({
    mutationFn: () => saveRack(rackId!, body),
    onSuccess: async (saved) => {
      toast.success(editId === null ? `${saved.name} connected` : `${saved.name} saved`);
      queryClient.setQueryData([...POWER_KEY, "rack", saved.id], saved);
      onClose();
      await queryClient.invalidateQueries({ queryKey: POWER_KEY });
    },
  });
  const error = save.error ?? loaded.error ?? chain.error ?? racks.error;

  const pick = (id: number | null) => {
    setPickedId(id);
    setFeeds({});
    setPlugs({});
    save.reset();
  };
  const setFeed = (f: RackFeed, value: FeedDraft) => {
    if (f.sourceId === null) setWish((w) => ({ ...w, [f.feed]: value }));
    else setFeeds((all) => ({ ...all, [f.pduId]: value }));
  };

  const rackGroups = [
    { label: "Not connected", rows: (racks.data ?? []).filter(isOpen) },
    { label: "Connected", rows: (racks.data ?? []).filter((r) => !isOpen(r)) },
  ].filter((g) => g.rows.length > 0);

  const feedRow = (f: RackFeed, id?: string) => {
    const feed = draft.feeds[f.pduId]!;
    const list = portsOf(feed.sourceId);
    const breakers = breakerChoices(shown, draft, f.pduId, list);
    const known = f.sourceId === null || sources.some((s) => s.itemId === f.sourceId);
    return (
      <div key={f.pduId} className="power-pair">
        <Select
          id={id}
          aria-label={`Feed ${f.feed} floor PDU`}
          value={feed.sourceId ?? ""}
          disabled={!chain.data}
          onChange={(e) => {
            const to = Number(e.target.value) || null;
            setFeed(f, { sourceId: to, breakerId: to === f.sourceId ? f.breakerId : null });
          }}
        >
          <option value="">Not connected</option>
          {known ? null : <option value={f.sourceId!}>{f.sourceName}</option>}
          {sources.map((s) => (
            <option key={s.itemId} value={s.itemId}>
              {s.name}
            </option>
          ))}
        </Select>
        <Select aria-label={`Feed ${f.feed} breaker`} value={feed.breakerId ?? ""} disabled={feed.sourceId === null || !list} onChange={(e) => setFeed(f, { ...feed, breakerId: Number(e.target.value) || null })}>
          {feed.breakerId === null ? <option value="">{feed.sourceId === null ? "" : !list ? "Loading…" : breakers.length > 0 ? "Choose breaker" : "No free breaker"}</option> : null}
          {breakers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </div>
    );
  };

  const outlet = (key: string, s: RackSupply, label: string) => (
    <Select key={key} className="power-pick" aria-label={`Outlet for ${label}`} value={draft.plugs[key]} onChange={(e) => setPlugs((all) => ({ ...all, [key]: e.target.value }))}>
      <option value="">Not connected</option>
      {start0.plugs[key] === "keep" ? <option value="keep">{outletText(shown, s)}</option> : null}
      {outletChoices(shown, draft, key, s.feed).map((g) => (
        <optgroup key={g.pduId} label={g.pduName}>
          {g.outlets.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title={editId === null ? "Connect rack" : `Edit ${rack?.name ?? "rack"}`}
      width={editId === null ? 560 : 720}
      footer={
        <>
          {error ? (
            <span className="help-error mr-auto !mt-0" role="alert">
              {errorMessage(error)}
            </span>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} disabled={!ready || !changed} onClick={() => save.mutate()}>
            {editId === null ? "Connect" : "Save"}
          </Button>
        </>
      }
    >
      {editId !== null && !rack ? (
        <div className="table-empty">Loading…</div>
      ) : (
        <>
          <div className="form-horizontal" style={LABELS}>
            {editId === null ? (
              <Field label="Rack" required>
                {(id) => (
                  <Select id={id} value={pickedId ?? ""} onChange={(e) => pick(Number(e.target.value) || null)}>
                    <option value="">{racks.data ? "Choose rack" : "Loading…"}</option>
                    {rackGroups.map((g) => (
                      <optgroup key={g.label} label={g.label}>
                        {g.rows.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.pdus === 0 ? `${r.name}  (no rack PDU)` : r.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </Select>
                )}
              </Field>
            ) : null}
            {FEEDS.map((letter) => (
              <Field key={letter} label={`Feed ${letter}`}>
                {(id) => {
                  const own = shown.feeds.filter((f) => f.feed === letter);
                  if (own.length > 0) return <div className="flex flex-col gap-2">{own.map((f, i) => feedRow(f, i === 0 ? id : undefined))}</div>;
                  return (
                    <div className="power-none">
                      <span className="text-muted">No rack PDU</span>
                      <Link className="link" to={`/assets/new?cabinetId=${shown.id}`}>
                        Add rack PDU
                      </Link>
                    </div>
                  );
                }}
              </Field>
            ))}
            <span />
            <div className="power-note">
              {editId === null ? <Checkbox label="Plug in all servers" checked={plug} onChange={(e) => setPlug(e.target.checked)} /> : null}
              {editId === null && plug && noOutlet > 0 ? <StatusBadge level="warn">{`${noOutlet} of ${open} without a free outlet`}</StatusBadge> : null}
              {shared.length > 0 ? <StatusBadge level="crit">{`A and B both on ${shared.join(", ")}`}</StatusBadge> : null}
            </div>
          </div>
          {editId === null ? null : (
            <table className="table power-table power-devices" aria-label="Outlets">
              <thead>
                <tr>
                  <th>Device</th>
                  {FEEDS.map((letter) => (
                    <th key={letter} className="w-[210px]">{`Feed ${letter}`}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.devices.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="table-empty">
                      No devices
                    </td>
                  </tr>
                ) : null}
                {shown.devices.map((d) => (
                  <tr key={d.id}>
                    <td>{d.name}</td>
                    {FEEDS.map((letter) => {
                      const supplies = d.supplies.filter((s) => s.feed === letter);
                      return <td key={letter}>{supplies.length === 0 ? "—" : supplies.map((s) => outlet(supplyKey(d, s), s, `${d.name} ${s.inlet ?? "supply"}`))}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </Modal>
  );
}
