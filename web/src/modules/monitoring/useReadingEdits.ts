import { useState } from "react";

import { numberOrNull } from "@/modules/settings/api";

import { DATA_TYPES, TYPES_FOR, createPoint, deletePoint, updatePoint } from "./api";
import type { PointRow, PointWrite } from "./api";

/** A reading as it is typed. */
export interface ReadingDraft {
  name: string;
  role: string;
  address: string;
  dataType: string;
  scale: string;
  offset: string;
  unit: string;
  logIntervalS: string;
  enabled: boolean;
}

export const draftOf = (p: PointRow): ReadingDraft => ({
  name: p.name, role: p.role, address: p.address, dataType: p.dataType, scale: String(p.scale), offset: String(p.offset),
  unit: p.unit ?? "", logIntervalS: String(p.logIntervalS), enabled: p.enabled,
});

function bodyOf(d: ReadingDraft, deviceId: number, itemId: number | null): PointWrite {
  return {
    deviceConnectionId: deviceId, name: d.name.trim(), role: d.role.trim(), address: d.address.trim(), dataType: d.dataType,
    scale: numberOrNull(d.scale) ?? 1, offset: numberOrNull(d.offset) ?? 0, unit: d.unit.trim() || null, logIntervalS: numberOrNull(d.logIntervalS) ?? 60, enabled: d.enabled, itemId,
  };
}

const same = (a: ReadingDraft, b: ReadingDraft) => (Object.keys(a) as Array<keyof ReadingDraft>).every((k) => a[k] === b[k]);

/**
 * Changes to the readings of a device that are not saved yet: several can be changed, added and removed, and one Save sends them all.
 * The server takes them one at a time; what it has accepted is remembered, so Save can be pressed again after an error.
 */
export function useReadingEdits(points: ReadonlyArray<PointRow>) {
  const [drafts, setDrafts] = useState<Record<string, ReadingDraft>>({});
  const [added, setAdded] = useState<string[]>([]);
  const [removed, setRemoved] = useState<ReadonlyArray<string>>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [nextKey, setNextKey] = useState(1);
  const [created, setCreated] = useState<Readonly<Record<string, number>>>({});
  const [deleted, setDeleted] = useState<ReadonlyArray<string>>([]);

  const rows = [
    ...points.filter((p) => !deleted.includes(String(p.id))).map((p) => ({ key: String(p.id), point: p as PointRow | null, draft: drafts[p.id] ?? draftOf(p) })),
    // one that was accepted comes back as a saved reading
    ...added.filter((key) => !deleted.includes(key) && !points.some((p) => p.id === created[key])).map((key) => ({ key, point: null as PointRow | null, draft: drafts[key]! })),
  ].map((r) => ({ ...r, removed: removed.includes(r.key) }));
  const current = rows.find((r) => r.key === chosen) ?? rows[0] ?? null;
  const toRemove = rows.filter((r) => r.removed);
  const toSave = rows.filter((r) => !r.removed && (r.point === null || !same(r.draft, draftOf(r.point))));

  return {
    rows,
    current,
    choose: setChosen,
    changed: toRemove.length + toSave.length > 0,
    /** Readings the device has after saving. */
    count: rows.length - toRemove.length,
    set: (changes: Partial<ReadingDraft>) => {
      if (current) setDrafts({ ...drafts, [current.key]: { ...current.draft, ...changes } });
    },
    add: (protocol: string) => {
      const key = `new-${nextKey}`;
      setNextKey(nextKey + 1);
      setDrafts({ ...drafts, [key]: { name: "", role: "", address: "", dataType: (TYPES_FOR[protocol] ?? DATA_TYPES)[0]!, scale: "1", offset: "0", unit: "", logIntervalS: "60", enabled: true } });
      setAdded([...added, key]);
      setChosen(key);
    },
    /** A saved reading stays in the list until Save, so it can be kept after all; a new one is just gone. */
    remove: () => {
      if (!current) return;
      if (current.point || created[current.key] !== undefined) return setRemoved([...removed, current.key]);
      setAdded(added.filter((k) => k !== current.key));
      setChosen(null);
    },
    keep: () => setRemoved(removed.filter((k) => k !== current?.key)),
    /** `failing` hears which reading is being sent, so an error can be shown at it. */
    saveRemoved: async (failing: (key: string | null) => void) => {
      for (const r of toRemove) {
        failing(r.key);
        await deletePoint(created[r.key] ?? r.point!.id);
        setDeleted((all) => [...all, r.key]);
      }
      failing(null);
    },
    saveRest: async (deviceId: number, failing: (key: string | null) => void) => {
      for (const r of toSave) {
        failing(r.key);
        const id = created[r.key] ?? r.point?.id;
        const body = bodyOf(r.draft, deviceId, r.point?.itemId ?? null);
        if (id !== undefined) await updatePoint(id, body);
        else {
          const point = await createPoint(body);
          setCreated((all) => ({ ...all, [r.key]: point.id }));
        }
      }
      failing(null);
    },
  };
}

export type ReadingEdits = ReturnType<typeof useReadingEdits>;
