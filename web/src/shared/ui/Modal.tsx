import { useEffect, useId, useRef } from "react";
import type { CSSProperties, ReactNode } from "react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Shown after the title, behind a divider: e.g. where the thing is. */
  subtitle?: string;
  /** Dialog width in px (default 900). */
  width?: number;
  /** Right-hand panel, e.g. a point tree. */
  side?: ReactNode;
  /** Width of that panel in px (default 280). */
  sideWidth?: number;
  /** Buttons at the right of the title bar, before the ×. */
  actions?: ReactNode;
  /** Buttons, right-aligned. */
  footer?: ReactNode;
  children: ReactNode;
}

/** Large white dialog with a close × at the top right. Native <dialog>: focus is trapped and Esc closes it. */
export function Modal({ open, onClose, title, subtitle, width, side, sideWidth, actions, footer, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // the browser puts the cursor on the ×; a field with autoFocus wants it
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby={titleId}
      style={width ? ({ "--modal-width": `${width}px` } as CSSProperties) : undefined}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {open ? (
        <>
          <header className="modal-header">
            <h2 id={titleId} className="modal-title">
              {title}
            </h2>
            {subtitle ? <span className="modal-subtitle">{subtitle}</span> : null}
            {actions ? <div className="modal-actions">{actions}</div> : null}
            <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
              ×
            </button>
          </header>
          <div className="modal-main">
            <div className="modal-body">{children}</div>
            {side ? <aside className="modal-side" style={sideWidth ? { width: sideWidth } : undefined}>{side}</aside> : null}
          </div>
          {footer ? <footer className="modal-footer">{footer}</footer> : null}
        </>
      ) : null}
    </dialog>
  );
}
