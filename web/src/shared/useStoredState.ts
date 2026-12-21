import { useCallback, useState } from "react";

/** useState that remembers its value in localStorage under `dcim.<key>`. */
export function useStoredState<T>(key: string, initial: T) {
  const storageKey = `dcim.${key}`;
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // storage full or blocked: the value still applies for this visit
      }
    },
    [storageKey],
  );
  return [value, set] as const;
}
