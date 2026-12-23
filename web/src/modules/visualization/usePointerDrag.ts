import { useCallback, useEffect, useRef } from "react";

/** Movement in px before a press counts as a drag; below it the press stays a click. */
const START_PX = 4;

export interface DragHandlers {
  onStart: () => void;
  onMove: (clientX: number, clientY: number) => void;
  onDrop: (clientX: number, clientY: number) => void;
  onCancel: () => void;
}

export interface PressEvent {
  button: number;
  pointerId: number;
  clientX: number;
  clientY: number;
}

/** Mouse, pen or touch drag followed on the window, so it may start in one panel and end in another. */
export function usePointerDrag() {
  const stop = useRef<(() => void) | null>(null);
  const cancel = useCallback(() => {
    stop.current?.();
    stop.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);

  const press = useCallback(
    (e: PressEvent, handlers: DragHandlers) => {
      if (e.button !== 0) return;
      cancel();
      const { pointerId, clientX, clientY } = e;
      let dragging = false;
      const move = (m: PointerEvent) => {
        if (m.pointerId !== pointerId) return;
        if (!dragging) {
          if (Math.hypot(m.clientX - clientX, m.clientY - clientY) < START_PX) return;
          dragging = true;
          document.body.classList.add("dragging");
          handlers.onStart();
        }
        handlers.onMove(m.clientX, m.clientY);
      };
      const up = (u: PointerEvent) => {
        if (u.pointerId !== pointerId) return;
        cancel();
        if (!dragging) return;
        // The click that follows a drag must not select or deselect anything.
        const swallow = (c: Event) => c.stopPropagation();
        window.addEventListener("click", swallow, { capture: true, once: true });
        window.setTimeout(() => window.removeEventListener("click", swallow, true), 0);
        handlers.onDrop(u.clientX, u.clientY);
      };
      const abort = (a: PointerEvent) => {
        if (a.pointerId !== pointerId) return;
        cancel();
        if (dragging) handlers.onCancel();
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", abort);
      stop.current = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", abort);
        document.body.classList.remove("dragging");
      };
    },
    [cancel],
  );

  return { press, cancel };
}
