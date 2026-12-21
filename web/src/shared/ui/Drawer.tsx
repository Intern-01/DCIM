import { useEffect, useId } from "react";
import type { CSSProperties, ReactNode } from "react";

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  width?: number;
  footer?: ReactNode;
  children: ReactNode;
}

/** Panel that slides over the right edge and leaves the page usable (details of the selected row or rack). Esc closes it. */
export function Drawer({ open, onClose, title, width, footer, children }: DrawerProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <aside className="drawer" role="dialog" aria-labelledby={titleId} style={width ? ({ "--drawer-width": `${width}px` } as CSSProperties) : undefined}>
      <header className="modal-header">
        <h2 id={titleId} className="modal-title">
          {title}
        </h2>
        <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="drawer-body">{children}</div>
      {footer ? <footer className="modal-footer">{footer}</footer> : null}
    </aside>
  );
}
