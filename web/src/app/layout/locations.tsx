import { useQuery } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { apiFetch } from "@/shared/api/apiFetch";

export interface LocationNode {
  id: number;
  code: string;
  name: string;
  level: "site" | "building" | "floor" | "room" | string;
  spaceType: string;
  canContainAssets: boolean;
  status: string;
  itemCount: number;
  rackCount: number;
  children: LocationNode[];
}

export interface FlatLocation extends LocationNode {
  depth: number;
  /** "HQ Data Centre › Main › L1 › Data Hall 1" */
  path: string;
}

export function flattenLocations(nodes: ReadonlyArray<LocationNode>, depth = 0, parentPath = ""): FlatLocation[] {
  return nodes.flatMap((n) => {
    const path = parentPath ? `${parentPath} › ${n.name}` : n.name;
    return [{ ...n, depth, path }, ...flattenLocations(n.children, depth + 1, path)];
  });
}

/** Racks, and everything that is not a rack, in a location and the ones under it: what the assets list shows for it. */
export function countsBelow(l: LocationNode): { racks: number; devices: number } {
  return l.children.map(countsBelow).reduce((sum, c) => ({ racks: sum.racks + c.racks, devices: sum.devices + c.devices }), { racks: l.rackCount, devices: l.itemCount - l.rackCount });
}

export function useLocationTree() {
  return useQuery({
    queryKey: ["locations", "tree"],
    queryFn: ({ signal }) => apiFetch<LocationNode[]>("/api/locations/tree", { signal }),
    staleTime: 60_000,
    meta: { silent: true },
  });
}

interface LocationScope {
  /** null = all locations. */
  locationId: number | null;
  setLocationId: (id: number | null) => void;
}

const STORAGE_KEY = "dcim.location";
const LocationScopeContext = createContext<LocationScope>({ locationId: null, setLocationId: () => undefined });

/** The location chosen in a page header or above the assets list; lists and dashboards filter by it. Saved in localStorage. */
export function LocationScopeProvider({ children }: { children: ReactNode }) {
  const [locationId, setId] = useState<number | null>(() => {
    const saved = Number(localStorage.getItem(STORAGE_KEY));
    return Number.isInteger(saved) && saved > 0 ? saved : null;
  });
  const setLocationId = useCallback((id: number | null) => {
    setId(id);
    if (id === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, String(id));
  }, []);
  const value = useMemo(() => ({ locationId, setLocationId }), [locationId, setLocationId]);
  return <LocationScopeContext.Provider value={value}>{children}</LocationScopeContext.Provider>;
}

export function useLocationScope(): LocationScope {
  return useContext(LocationScopeContext);
}
