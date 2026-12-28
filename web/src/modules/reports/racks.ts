import type { LocationNode } from "@/app/layout/locations";
import type { ItemRow } from "@/modules/assets/api";

const names = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
export const byName = (a: Pick<ItemRow, "name">, b: Pick<ItemRow, "name">) => names.compare(a.name, b.name);

/** The location and everything under it; null for all locations. */
export function idsUnder(tree: ReadonlyArray<LocationNode>, id: number | null): Set<number> | null {
  if (id === null) return null;
  const ids = new Set<number>();
  const visit = (nodes: ReadonlyArray<LocationNode>, inside: boolean) => {
    for (const n of nodes) {
      const here = inside || n.id === id;
      if (here) ids.add(n.id);
      visit(n.children, here);
    }
  };
  visit(tree, false);
  return ids;
}

/** Names of the rows these racks stand in, A to Z. */
export const rowNames = (racks: ReadonlyArray<ItemRow>) => [...new Set(racks.flatMap((r) => (r.rowName ? [r.rowName] : [])))].sort(names.compare);

/** Racks that the server can give in one answer: those of one row, or of one room without a row. */
export function rowsOf<T extends Pick<ItemRow, "locationId" | "rowName">>(racks: ReadonlyArray<T>): T[][] {
  const rows = new Map<string, T[]>();
  for (const r of racks) {
    const key = `${r.locationId}/${r.rowName ?? ""}`;
    rows.set(key, [...(rows.get(key) ?? []), r]);
  }
  return [...rows.values()];
}
