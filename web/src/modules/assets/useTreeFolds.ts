import { useEffect, useMemo, useRef, useState } from "react";

import { keysAbove, toggled, visibleNodes } from "./assetTree";
import type { AssetNode, VisibleNode } from "./assetTree";

/** A search opens the racks by itself when it finds no more items than this. */
const OPEN_RACKS_UP_TO = 300;
const NOTHING: Record<string, boolean> = {};

interface TreeFolds {
  tree: ReadonlyArray<AssetNode>;
  /** The search this tree was made for; "" for the whole tree. */
  found: string;
  /** Items in the tree. */
  count: number;
  selectedKey: string | null;
  /** The tree belongs to the search and is complete. */
  ready: boolean;
}

/**
 * What is open in a tree of locations. It starts with the rooms; a search starts afresh, and clearing it brings back what was open before.
 * The chosen line is brought in sight once: the lines above it, and its own, are opened.
 */
export function useTreeFolds({ tree, found, count, selectedKey, ready }: TreeFolds): { lines: VisibleNode[]; toggle: (node: AssetNode, open: boolean) => void } {
  const searching = found !== "";
  const [opened, setOpened] = useState(NOTHING);
  const [whileSearching, setWhileSearching] = useState({ search: "", open: NOTHING });
  const chosen = !searching ? opened : whileSearching.search === found ? whileSearching.open : NOTHING;
  const setChosen = (open: Record<string, boolean>) => (searching ? setWhileSearching({ search: found, open }) : setOpened(open));
  const lines = useMemo(() => visibleNodes(tree, chosen, !searching ? "rooms" : count <= OPEN_RACKS_UP_TO ? "all" : "rows"), [tree, chosen, searching, count]);

  const revealed = useRef<string | null>(null);
  useEffect(() => {
    if (selectedKey === null || !ready) return;
    const wanted = `${found}|${selectedKey}`;
    if (revealed.current === wanted) return;
    const above = keysAbove(tree, selectedKey);
    if (!above) return;
    revealed.current = wanted;
    // oxlint-disable-next-line react/set-state-in-effect -- once per chosen line, when the tree that holds it has arrived
    setChosen({ ...chosen, ...Object.fromEntries([...above, selectedKey].map((k) => [k, true])) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, tree, ready, found]);

  return { lines, toggle: (node, open) => setChosen(toggled(chosen, node, open)) };
}
