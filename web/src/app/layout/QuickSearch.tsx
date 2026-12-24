import { useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { apiFetch } from "@/shared/api/apiFetch";
import type { Paged } from "@/shared/api/apiFetch";
import { useCan } from "@/shared/api/session";
import { classLabel } from "@/shared/itemClasses";
import { levelName } from "@/shared/locationLevels";

import { flattenLocations, useLocationScope, useLocationTree } from "./locations";

interface ItemHit {
  id: number;
  name: string;
  itemClass: string;
  cabinetName: string | null;
  locationPath: string | null;
}

interface ModelHit {
  id: number;
  name: string;
  makeName: string;
  itemClass: string;
}

interface Hit {
  key: string;
  group: "Assets" | "Locations" | "Models";
  name: string;
  kind: string;
  where: string;
  open: () => void;
}

const MOST_ASSETS = 8;
const MOST_OTHERS = 4;

/**
 * Top-bar search: assets by name, serial number, asset tag, hostname or IP; locations by name or code; models by make, name or part number.
 * An asset opens its page, a location the list of what is in it, a model its page in Settings (so only for those who may go there).
 */
export function QuickSearch() {
  const navigate = useNavigate();
  const canSet = useCan("admin");
  const { setLocationId } = useLocationScope();
  const locations = useLocationTree();
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);

  const searching = term.length >= 2;
  const assets = useQuery({
    queryKey: ["quick-search", term],
    queryFn: ({ signal }) => apiFetch<Paged<ItemHit>>("/api/items", { query: { search: term, pageSize: MOST_ASSETS }, signal }),
    enabled: searching,
    meta: { silent: true },
  });
  const models = useQuery({
    queryKey: ["quick-search", "models", term],
    queryFn: ({ signal }) => apiFetch<Paged<ModelHit>>("/api/models", { query: { search: term, pageSize: MOST_OTHERS }, signal }),
    enabled: searching && canSet,
    meta: { silent: true },
  });
  const places = useMemo(() => flattenLocations(locations.data ?? []), [locations.data]);

  const wanted = term.toLowerCase();
  const hits: Hit[] = !searching
    ? []
    : [
        ...(assets.data?.items ?? []).map((i): Hit => ({
          key: `asset-${i.id}`, group: "Assets", name: i.name, kind: classLabel(i.itemClass), where: i.cabinetName ?? i.locationPath?.split(" › ").pop() ?? "",
          open: () => void navigate(`/assets/${i.id}`),
        })),
        ...places
          .filter((l) => l.name.toLowerCase().includes(wanted) || l.code.toLowerCase().includes(wanted))
          .slice(0, MOST_OTHERS)
          .map((l): Hit => ({
            key: `location-${l.id}`, group: "Locations", name: l.name, kind: levelName(l.level), where: l.path.split(" › ").slice(0, -1).join(" › "),
            open: () => {
              setLocationId(l.id);
              void navigate("/assets");
            },
          })),
        ...(models.data?.items ?? []).map((m): Hit => ({
          key: `model-${m.id}`, group: "Models", name: m.name, kind: classLabel(m.itemClass), where: m.makeName, open: () => void navigate(`/settings/models/${m.id}`),
        })),
      ];

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const go = (hit: Hit | undefined) => {
    if (!hit) return;
    setOpen(false);
    setText("");
    hit.open();
  };
  const moreAssets = (assets.data?.total ?? 0) > (assets.data?.items.length ?? 0) ? assets.data!.total : null;

  return (
    <div className="relative" ref={boxRef}>
      <input
        type="search"
        className="topbar-control w-[230px]"
        placeholder={canSet ? "Asset, location or model" : "Asset or location"}
        title="Asset name, serial number, asset tag, hostname or IP"
        aria-label="Search"
        role="combobox"
        aria-expanded={open && searching}
        aria-controls="quick-search-list"
        aria-autocomplete="list"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.max(0, Math.min(a + 1, hits.length - 1)));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") go(hits[active]);
          else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && searching ? (
        <div className="dropdown-menu right-0 w-[380px]" id="quick-search-list" role="listbox">
          {hits.length === 0 ? (
            <div className="dropdown-note">{assets.isFetching || models.isFetching ? "Searching…" : "No match"}</div>
          ) : (
            hits.map((hit, i) => (
              <Fragment key={hit.key}>
                {hits[i - 1]?.group !== hit.group ? (
                  <div className="dropdown-head" role="presentation">
                    {hit.group}
                    {hit.group === "Assets" && moreAssets !== null ? <span>{`${moreAssets.toLocaleString("en-GB")} matches`}</span> : null}
                  </div>
                ) : null}
                <button type="button" role="option" aria-selected={i === active} className={i === active ? "active" : undefined} onMouseEnter={() => setActive(i)} onClick={() => go(hit)}>
                  <span className="whitespace-nowrap font-bold">{hit.name}</span>
                  <span className="whitespace-nowrap text-muted">{hit.kind}</span>
                  <span className="text-muted ml-auto truncate">{hit.where}</span>
                </button>
              </Fragment>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
