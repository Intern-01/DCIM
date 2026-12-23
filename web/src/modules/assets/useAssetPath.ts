import { useSearchParams } from "react-router";

/** The search in the tree stays while the user moves about; everything else belongs to one screen. */
function useAddress() {
  const [params] = useSearchParams();
  const q = params.get("q");
  return (path: string, parts: Record<string, string | number>) => {
    const next = new URLSearchParams(q ? { q } : undefined);
    for (const [k, v] of Object.entries(parts)) next.set(k, String(v));
    const search = next.toString();
    return search ? `${path}?${search}` : path;
  };
}

/** Address of an asset, or of the form for a new one; with null of the list of assets. */
export function useAssetPath() {
  const address = useAddress();
  return (target: number | "new" | null, extra: Record<string, string | number> = {}) => address(target === null ? "/assets" : `/assets/${target}`, extra);
}
