import { mdiMenuDown } from "@mdi/js";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "./Button";
import { Icon } from "./Icon";

/** Button that opens a short list of actions under it. The list closes on a click elsewhere, on Escape, or when an action calls `close`. */
export function MenuButton({ label, busy, variant, size = "sm", onOpen, children }: { label: string; busy?: boolean; variant?: "primary"; size?: "md" | "sm"; onOpen?: () => void; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <Button size={size} variant={variant} busy={busy} aria-haspopup="true" aria-expanded={open} onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
      >
        {label}
        <Icon path={mdiMenuDown} size={14} />
      </Button>
      {open ? <div className="dropdown-menu right-0">{children(() => setOpen(false))}</div> : null}
    </div>
  );
}
