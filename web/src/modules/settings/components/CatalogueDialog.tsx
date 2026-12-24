import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";

import { errorMessage } from "@/shared/api/apiFetch";
import { formatNumber, humanize } from "@/shared/format";
import { classLabel } from "@/shared/itemClasses";
import { Button } from "@/shared/ui/Button";
import { Select, TextInput } from "@/shared/ui/Field";
import { InfoRow, InfoTable } from "@/shared/ui/InfoTable";
import { Modal } from "@/shared/ui/Modal";
import { StatusBadge } from "@/shared/ui/Status";

import { getCatalogueMakes, importModel, makesKey, searchCatalogue } from "../api";
import type { CatalogueModel } from "../api";

/** What a rack-mounted model can be; the catalogue only guesses it. */
const CLASSES = ["server", "network", "storage", "passive", "rack_pdu", "ups"];

const sizeOf = (m: CatalogueModel) =>
  m.widthMm || m.depthMm || m.heightMm ? [m.widthMm, m.depthMm, m.heightMm].map((v) => (v === null ? "—" : formatNumber(v, 0))).join(" × ") : "—";

function Facts({ model, itemClass, onClass }: { model: CatalogueModel; itemClass: string; onClass: (itemClass: string) => void }) {
  const fixed = model.itemClass === "cabinet" || model.libraryId !== null;
  return (
    <InfoTable label={`${model.make} ${model.name}`}>
      <InfoRow label="Make">{model.make}</InfoRow>
      <InfoRow label="Model">{model.name}</InfoRow>
      <InfoRow label="Part number">{model.partNumber ?? "—"}</InfoRow>
      {model.description ? <InfoRow label="Description">{model.description}</InfoRow> : null}
      <InfoRow label="Class">
        {fixed ? (
          classLabel(model.itemClass)
        ) : (
          <Select aria-label="Class" className="auto" value={itemClass} onChange={(e) => onClass(e.target.value)}>
            {CLASSES.map((c) => (
              <option key={c} value={c}>
                {classLabel(c)}
              </option>
            ))}
          </Select>
        )}
      </InfoRow>
      <InfoRow label="Mounting">{humanize(model.mounting)}</InfoRow>
      <InfoRow label="Height">{model.u > 0 ? `${model.u} U` : "0 U"}</InfoRow>
      {model.mounting === "rackable" ? <InfoRow label="Full depth">{model.fullDepth ? "Yes" : "No"}</InfoRow> : null}
      <InfoRow label="W × D × H (mm)">{sizeOf(model)}</InfoRow>
      <InfoRow label="Weight">{model.weightKg === null ? "—" : `${formatNumber(model.weightKg, 1)} kg`}</InfoRow>
      {model.itemClass === "cabinet" ? null : (
        <>
          <InfoRow label="Nameplate">{model.nameplateW === null ? "—" : `${formatNumber(model.nameplateW, 0)} W`}</InfoRow>
          <InfoRow label="Power supplies">{model.psuCount ?? "—"}</InfoRow>
        </>
      )}
    </InfoTable>
  );
}

/** Settings › Models: finds a ready-made model and adds it to the library. The model's page opens after it, for what the catalogue does not know. */
export function CatalogueDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [make, setMake] = useState("");
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<{ key: string; itemClass: string } | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);

  const makes = useQuery({ queryKey: ["models", "catalogue", "makes"], queryFn: ({ signal }) => getCatalogueMakes(signal), staleTime: Infinity, meta: { silent: true } });
  const asked = make !== "" || search.length >= 2;
  const found = useQuery({
    queryKey: ["models", "catalogue", make, search],
    queryFn: ({ signal }) => searchCatalogue(make, search, signal),
    enabled: asked,
    placeholderData: keepPreviousData,
    meta: { silent: true },
  });
  const items = asked ? (found.data?.items ?? []) : [];
  const model = items.find((m) => m.key === chosen?.key);

  const add = useMutation({
    mutationFn: () => importModel(chosen!.key, chosen!.itemClass),
    onSuccess: async (saved) => {
      toast.success(`${saved.makeName} ${saved.name} imported`);
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["models"] }), queryClient.invalidateQueries({ queryKey: makesKey })]);
      void navigate(`/settings/models/${saved.id}`);
    },
  });
  const choose = (m: CatalogueModel) => {
    setChosen({ key: m.key, itemClass: m.itemClass });
    add.reset();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Import from catalogue"
      width={1000}
      sideWidth={370}
      side={
        <div className="catalogue-facts">
          {model && chosen ? <Facts model={model} itemClass={chosen.itemClass} onClass={(itemClass) => setChosen({ ...chosen, itemClass })} /> : <div className="table-empty">No model chosen</div>}
          {add.isError ? (
            <div className="help-error mt-2" role="alert">
              {errorMessage(add.error)}
            </div>
          ) : null}
        </div>
      }
      footer={
        <>
          {model?.libraryId ? (
            <Link className="btn btn-primary" to={`/settings/models/${model.libraryId}`}>
              Open model
            </Link>
          ) : (
            <Button variant="primary" disabled={!model} busy={add.isPending} onClick={() => add.mutate()}>
              Import
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
        </>
      }
    >
      <div className="catalogue">
        <div className="flex gap-2">
          <Select aria-label="Make" className="auto !w-[190px]" value={make} onChange={(e) => setMake(e.target.value)}>
            <option value="">All makes</option>
            {(makes.data ?? []).map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
          <TextInput type="search" autoFocus className="flex-1" placeholder="Make, model or part number" aria-label="Search the catalogue" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className="catalogue-list">
          {items.length > 0 ? (
            <table className="table table-hover table-sticky" aria-label="Catalogue">
              <thead>
                <tr>
                  <th>Make</th>
                  <th>Model</th>
                  <th>Class</th>
                  <th className="num">RU</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((m) => (
                  <tr key={m.key} className={m.key === model?.key ? "cursor-pointer selected" : "cursor-pointer"} onClick={() => choose(m)}>
                    <td>{m.make}</td>
                    <td>
                      <button type="button" className="link" aria-pressed={m.key === model?.key}>
                        {m.name}
                      </button>
                    </td>
                    <td>{classLabel(m.itemClass)}</td>
                    <td className="num">{m.u}</td>
                    <td className="whitespace-nowrap">{m.libraryId ? <StatusBadge level="ok">In library</StatusBadge> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="table-empty" role={found.isError ? "alert" : undefined}>
              {!asked ? (
                "Enter a make or model"
              ) : found.isError ? (
                <>
                  <div className="mb-2">{errorMessage(found.error)}</div>
                  <Button onClick={() => void found.refetch()}>Try again</Button>
                </>
              ) : found.isFetching ? (
                "Loading…"
              ) : (
                <>
                  <div className="mb-2">No match</div>
                  <Link className="btn" to="/settings/models/new">
                    Add model
                  </Link>
                </>
              )}
            </div>
          )}
        </div>
        <div className="text-muted catalogue-count">{items.length > 0 && found.data ? (found.data.total > items.length ? `${items.length} of ${found.data.total.toLocaleString("en-GB")} models` : `${found.data.total} ${found.data.total === 1 ? "model" : "models"}`) : ""}</div>
      </div>
    </Modal>
  );
}
