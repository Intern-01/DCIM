import { listId, usePicklists } from "../usePicklists";

const TYPES = ["customer", "department", "function", "vendor"] as const;

/** Suggestion lists for the text boxes that take pick-list values. */
export function Datalists() {
  const lists = usePicklists();
  return (
    <>
      {TYPES.map((t) => (
        <datalist key={t} id={listId(t)}>
          {(lists[t] ?? []).map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      ))}
    </>
  );
}
