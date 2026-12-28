import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";

import { elevationKey, getRackElevation, getRackRow } from "@/modules/assets/api";
import type { ItemRow, RackElevation } from "@/modules/assets/api";
import { usePicturesOn } from "@/modules/assets/components/devicePictures";
import type { DeviceArt } from "@/modules/assets/components/devicePictures";
import { errorMessage } from "@/shared/api/apiFetch";
import { formatDateTime } from "@/shared/format";
import { Button } from "@/shared/ui/Button";
import { Field, Select } from "@/shared/ui/Field";
import { Modal } from "@/shared/ui/Modal";

import { rowsOf } from "../racks";
import { RackSheet } from "./RackSheet";

const LABELS = { "--label-width": "70px" } as CSSProperties;
const FACES = { both: ["front", "back"], front: ["front"], back: ["back"] } as const;

interface Sheets {
  racks: RackElevation[];
  art: DeviceArt | null;
}

/** Uploaded model pictures have to be in the browser before the page is printed; one that fails is printed without. */
async function picturesReady(root: HTMLElement | null) {
  const urls = new Set([...(root?.querySelectorAll("image") ?? [])].map((i) => i.getAttribute("href")).filter((u): u is string => Boolean(u) && !u!.startsWith("data:")));
  await Promise.all(
    [...urls].map((src) => {
      const image = new Image();
      image.src = src;
      return image.decode().catch(() => undefined);
    }),
  );
}

/** How to print the ticked racks. They are only loaded and drawn here, when they are asked for. */
export function PrintDialog({ racks, onClose }: { racks: ReadonlyArray<ItemRow>; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [faces, setFaces] = useState<keyof typeof FACES>("both");
  const picturesOn = usePicturesOn();
  const [style, setStyle] = useState<"blocks" | "pictures">(picturesOn ? "pictures" : "blocks");
  const [loaded, setLoaded] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheets, setSheets] = useState<Sheets | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  const busy = loaded !== null;

  useEffect(() => () => abort.current?.abort(), []);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  // the sheets are on the page now: print them, and close when the printer's own window is gone
  useEffect(() => {
    if (!sheets) return;
    let current = true;
    const done = () => close.current();
    window.addEventListener("afterprint", done);
    void picturesReady(area.current).then(() => {
      if (current) window.print();
    });
    return () => {
      current = false;
      window.removeEventListener("afterprint", done);
    };
  }, [sheets]);

  const load = async (signal: AbortSignal) => {
    const byId = new Map<number, RackElevation>();
    for (const row of rowsOf(racks)) {
      // two or more of a row come in one answer
      if (row.length > 1) for (const r of (await getRackRow(row[0]!.id, signal)).racks) byId.set(r.cabinetId, r);
      for (const { id } of row)
        if (!byId.has(id)) byId.set(id, await queryClient.fetchQuery({ queryKey: elevationKey(id), queryFn: () => getRackElevation(id, signal) }));
      setLoaded(racks.filter((r) => byId.has(r.id)).length);
    }
    return racks.map((r) => byId.get(r.id)!);
  };
  const print = async () => {
    const running = new AbortController();
    abort.current = running;
    setError(null);
    setLoaded(0);
    try {
      const [drawn, art] = await Promise.all([load(running.signal), style === "pictures" ? import("@/modules/assets/components/devicePlates") : null]);
      if (!running.signal.aborted) setSheets({ racks: drawn, art });
    } catch (e) {
      if (running.signal.aborted) return;
      setError(errorMessage(e));
      setLoaded(null);
    }
  };

  const count = racks.length;
  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={`Print ${count} ${count === 1 ? "rack" : "racks"}`}
        width={440}
        footer={
          <>
            {error ? (
              <span className="help-error mr-auto" role="alert">
                {error}
              </span>
            ) : null}
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" busy={busy} onClick={() => void print()}>
              {sheets ? "Preparing…" : busy ? `Loading ${loaded} of ${count}` : `Print ${count} ${count === 1 ? "page" : "pages"}`}
            </Button>
          </>
        }
      >
        <div className="form-horizontal" style={LABELS}>
          <Field label="Faces">
            {(id) => (
              <Select id={id} value={faces} disabled={busy} onChange={(e) => setFaces(e.target.value as keyof typeof FACES)}>
                <option value="both">Front and back</option>
                <option value="front">Front</option>
                <option value="back">Back</option>
              </Select>
            )}
          </Field>
          <Field label="Style">
            {(id) => (
              <Select id={id} value={style} disabled={busy} onChange={(e) => setStyle(e.target.value as "blocks" | "pictures")}>
                <option value="blocks">Blocks</option>
                <option value="pictures">Pictures</option>
              </Select>
            )}
          </Field>
        </div>
      </Modal>
      {sheets
        ? createPortal(
            <div className="print-sheets" ref={area}>
              {sheets.racks.map((r) => (
                <RackSheet key={r.cabinetId} data={r} faces={FACES[faces]} art={sheets.art} printedAt={formatDateTime(new Date(), false)} />
              ))}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
