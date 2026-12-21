import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { getPicklistValues } from "./api";

/** Pick-list values by list type (customer, department, function, vendor), in their sort order. */
export function usePicklists(): Record<string, string[]> {
  const { data } = useQuery({ queryKey: ["picklists"], queryFn: ({ signal }) => getPicklistValues(signal), staleTime: 60_000, meta: { silent: true } });
  return useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const v of [...(data ?? [])].sort((a, b) => a.sortOrder - b.sortOrder)) (out[v.listType] ??= []).push(v.value);
    return out;
  }, [data]);
}

/** `<datalist>` ids used by the item forms. */
export const listId = (listType: string) => `picklist-${listType}`;
