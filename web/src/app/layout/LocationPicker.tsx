import { mdiChevronDown, mdiClose } from "@mdi/js";
import clsx from "clsx";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";

import { levelName } from "@/shared/locationLevels";
import { Button } from "@/shared/ui/Button";
import { Clearable } from "@/shared/ui/Clearable";
import { Select } from "@/shared/ui/Field";
import { Icon } from "@/shared/ui/Icon";

import { flattenLocations, useLocationTree } from "./locations";
import type { LocationNode } from "./locations";
import { chainTo, leadingTo, placeBoxes, settle } from "./place";

const PANEL_WIDTH = 290;
const isRoom = (n: LocationNode) => n.level === "room";

interface LocationPickerProps {
  id?: string;
  value: number | null;
  onChange: (id: number | null) => void;
  /** "room": only a room will do, and choosing it is enough. "filter": any level, or all locations. "parent": any of `allowed`, never none. */
  pick: "room" | "filter" | "parent";
  /** For "parent": what may be chosen. */
  allowed?: ReadonlySet<number>;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  "aria-label"?: string;
}

/** The one box for choosing a location: closed it shows the name, open it asks for Facility, Building, Floor and Room. */
export function LocationPicker({ id, value, onChange, pick, allowed, disabled, invalid, className, "aria-label": label }: LocationPickerProps) {
  const { data } = useLocationTree();
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const roots = useMemo(() => {
    if (pick === "room") return leadingTo(data ?? [], isRoom);
    return pick === "parent" ? leadingTo(data ?? [], (n) => allowed?.has(n.id) ?? false) : (data ?? []);
  }, [data, pick, allowed]);
  const chain = useMemo(() => chainTo(data ?? [], value), [data, value]);
  const close = () => {
    setOpen(false);
    opener.current?.focus();
  };

  return (
    <div ref={box} className={clsx("loc-picker", "form-control", invalid && "has-error", disabled && "loc-picker-off", className)}>
      <button
        ref={opener}
        id={id}
        type="button"
        className="loc-picker-open"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        title={chain.map((n) => n.name).join(" › ") || undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="truncate">{chain.at(-1)?.name ?? (pick === "filter" && value === null ? "All locations" : "")}</span>
      </button>
      {pick === "filter" && value !== null && !disabled ? (
        <button
          type="button"
          className="loc-picker-clear"
          aria-label="Clear location"
          title="All locations"
          onClick={() => {
            setOpen(false);
            onChange(null);
          }}
        >
          <Icon path={mdiClose} size={16} />
        </button>
      ) : null}
      <Icon path={mdiChevronDown} size={16} className="loc-picker-arrow" />
      {open ? (
        <Panel
          anchor={box}
          roots={roots}
          value={value}
          pick={pick}
          allowed={allowed}
          onClose={close}
          onPick={(next) => {
            close();
            if (next !== value) onChange(next);
          }}
        />
      ) : null}
    </div>
  );
}

interface PanelProps {
  anchor: RefObject<HTMLDivElement | null>;
  roots: ReadonlyArray<LocationNode>;
  value: number | null;
  pick: LocationPickerProps["pick"];
  allowed?: ReadonlySet<number>;
  onClose: () => void;
  onPick: (id: number | null) => void;
}

/** Nothing is changed until the room is chosen or Apply is clicked; ×, Esc and a click elsewhere leave it as it was. */
function Panel({ anchor, roots, value, pick, allowed, onClose, onPick }: PanelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const ids = useId();
  // with nothing chosen yet, start where the first real choice is
  const [spot, setSpot] = useState<number | null>(() => value ?? settle(roots)?.id ?? null);
  const boxes = placeBoxes(roots, chainTo(roots, spot));
  const levels = new Set(flattenLocations(roots).map((n) => n.level));
  const shown = pick === "parent" ? boxes.filter((b) => levels.has(b.level)) : boxes;

  // in the top layer, so no box around it cuts it off
  useLayoutEffect(() => {
    const panel = ref.current!;
    // set here and not in the markup: a browser without popovers would keep the panel hidden
    if (typeof panel.showPopover === "function") {
      panel.popover = "manual";
      panel.showPopover();
    }
    const place = () => {
      const r = anchor.current!.getBoundingClientRect();
      const below = r.bottom + 4;
      const top = below + panel.offsetHeight > window.innerHeight - 8 ? Math.max(8, r.top - 4 - panel.offsetHeight) : below;
      panel.style.top = `${top}px`;
      panel.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - PANEL_WIDTH - 8))}px`;
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    const selects = [...panel.querySelectorAll<HTMLSelectElement>("select:not(:disabled)")];
    (selects.find((s) => s.value === "") ?? selects.at(-1))?.focus();
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor]);

  useEffect(() => {
    const outside = (e: MouseEvent) => {
      if (!anchor.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [anchor, onClose]);

  const choose = (node: LocationNode | null, above: LocationNode | null) => {
    const next = node ? settle([node]) : above;
    if (next && isRoom(next) && (pick === "room" || (node && isRoom(node)))) onPick(next.id);
    else setSpot(next?.id ?? null);
  };

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Choose location"
      className="loc-panel"
      style={{ width: PANEL_WIDTH }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // not also the dialog this may stand in
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="loc-panel-head">
        Location
        <button type="button" className="loc-picker-clear" aria-label="Cancel" title="Cancel" onClick={onClose}>
          <Icon path={mdiClose} size={18} />
        </button>
      </div>
      <div className="loc-panel-grid">
        {shown.map(({ level, node, options, above }) => (
          <div key={level} className="contents">
            <label htmlFor={`${ids}${level}`}>{levelName(level)}</label>
            <Clearable label={`Clear ${levelName(level).toLowerCase()}`} on={node !== null} onClear={() => choose(null, above)}>
              <Select id={`${ids}${level}`} value={node?.id ?? ""} disabled={options.length === 0} onChange={(e) => choose(options.find((o) => String(o.id) === e.target.value) ?? null, above)}>
                <option value="">{pick === "filter" ? "All" : ""}</option>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            </Clearable>
          </div>
        ))}
      </div>
      {pick === "room" ? null : (
        <div className="loc-panel-foot">
          <Button size="sm" variant="primary" disabled={pick === "parent" && (spot === null || !allowed?.has(spot))} onClick={() => onPick(spot)}>
            Apply
          </Button>
        </div>
      )}
    </div>
  );
}
