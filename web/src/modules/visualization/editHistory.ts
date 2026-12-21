/** One layout change that can be taken back and done again. Both directions call the API. */
export interface EditStep {
  /** "Place C01", "Move A04", "Rotate UPS-1", "Remove B02". */
  label: string;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

export interface EditHistory {
  done: EditStep[];
  undone: EditStep[];
}

export const EMPTY_HISTORY: EditHistory = { done: [], undone: [] };

/** A new change clears the redo list. */
export function pushStep(h: EditHistory, step: EditStep): EditHistory {
  return { done: [...h.done, step], undone: [] };
}

export async function undoStep(h: EditHistory): Promise<EditHistory> {
  const step = h.done[h.done.length - 1];
  if (!step) return h;
  await step.undo();
  return { done: h.done.slice(0, -1), undone: [...h.undone, step] };
}

export async function redoStep(h: EditHistory): Promise<EditHistory> {
  const step = h.undone[h.undone.length - 1];
  if (!step) return h;
  await step.redo();
  return { done: [...h.done, step], undone: h.undone.slice(0, -1) };
}

/** Takes back every change, newest first (Cancel). Stops at the first failure and returns what is left. */
export async function undoAll(h: EditHistory): Promise<EditHistory> {
  let current = h;
  while (current.done.length > 0) current = await undoStep(current);
  return { done: [], undone: [] };
}
