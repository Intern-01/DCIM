import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { apiFetch } from "@/shared/api/apiFetch";
import type { Paged } from "@/shared/api/apiFetch";
import { humanize } from "@/shared/format";

interface ItemHit {
  id: number;
  name: string;
  itemClass: string;
  cabinetName: string | null;
  locationPath: string | null;
  serialNo: string | null;
}

/** Top-bar search over item name, serial, asset tag and IP; Enter or a click opens the item. */
export function QuickSearch() {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);

  const { data, isFetching } = useQuery({
    queryKey: ["quick-search", term],
    queryFn: ({ signal }) => apiFetch<Paged<ItemHit>>("/api/items", { query: { search: term, pageSize: 8 }, signal }),
    enabled: term.length >= 2,
    meta: { silent: true },
  });
  const hits = term.length >= 2 ? (data?.items ?? []) : [];

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const go = (hit: ItemHit | undefined) => {
    if (!hit) return;
    setOpen(false);
    setText("");
    void navigate(`/assets/${hit.id}`);
  };

  return (
    <div className="relative" ref={boxRef}>
      <input
        type="search"
        className="topbar-control w-[200px]"
        placeholder="Name, serial, asset tag, IP"
        aria-label="Search items"
        role="combobox"
        aria-expanded={open && term.length >= 2}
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
            setActive((a) => Math.min(a + 1, hits.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") go(hits[active]);
          else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && term.length >= 2 ? (
        <div className="dropdown-menu right-0 w-[380px]" id="quick-search-list" role="listbox">
          {hits.length === 0 ? (
            <div className="dropdown-note">{isFetching ? "Searching…" : "No match"}</div>
          ) : (
            hits.map((hit, i) => (
              <button type="button" key={hit.id} role="option" aria-selected={i === active} className={i === active ? "active" : undefined} onMouseEnter={() => setActive(i)} onClick={() => go(hit)}>
                <span className="font-bold">{hit.name}</span>
                <span className="text-muted">{humanize(hit.itemClass)}</span>
                <span className="text-muted ml-auto truncate">{hit.cabinetName ?? hit.locationPath?.split(" › ").pop() ?? ""}</span>
              </button>
            ))
          )}
          {data && data.total > hits.length ? <div className="dropdown-note">{data.total.toLocaleString("en-GB")} matches</div> : null}
        </div>
      ) : null}
    </div>
  );
}
