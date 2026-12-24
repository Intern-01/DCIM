import { mdiPlus } from "@mdi/js";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import { Workspace } from "@/app/layout/AppLayout";
import { useLocationScope, useLocationTree } from "@/app/layout/locations";
import { errorMessage } from "@/shared/api/apiFetch";
import { useCan } from "@/shared/api/session";
import { Box } from "@/shared/ui/Box";
import { TextInput } from "@/shared/ui/Field";
import { Icon } from "@/shared/ui/Icon";
import { PageHeader } from "@/shared/ui/PageHeader";

import { getItem, getPlacedItems, itemKey } from "../api";
import { assetTree, keysAbove, toggled, visibleNodes } from "../assetTree";
import { AssetList } from "../components/AssetList";
import { AssetPanel } from "../components/AssetPanel";
import { AllLocations, AssetTree, AssetTreeLegend } from "../components/AssetTree";
import type { TabKey } from "../components/ItemTabs";
import { useAssetPath } from "../useAssetPath";

/** A search opens the racks by itself when it finds no more items than this. */
const OPEN_RACKS_UP_TO = 300;
const NOTHING = {};

/**
 * Assets: the tree of locations, rows, racks and devices at the left never changes; at the right is the chosen asset.
 * Only the form of a new one has the page to itself: it asks for the location in its own boxes.
 * /assets the list of all assets, /assets/61 an asset, /assets/new the form of a new one.
 */
export function AssetsPage() {
  const canEdit = useCan("editor");
  const assetPath = useAssetPath();
  const locations = useLocationTree();
  const { locationId, setLocationId } = useLocationScope();
  const roots = useMemo(() => locations.data ?? [], [locations.data]);
  const [params, setParams] = useSearchParams();
  const search = params.get("q") ?? "";
  const { id } = useParams();
  const isNew = id === "new";
  const openId = isNew ? null : Number(id) || null;
  const [tab, setTab] = useState<TabKey>("overview");

  const [searchText, setSearchText] = useState(search);
  // a link may bring its own search, or none
  const [searchSeen, setSearchSeen] = useState(search);
  if (searchSeen !== search) {
    setSearchSeen(search);
    if (searchText.trim() !== search) setSearchText(search);
  }
  useEffect(() => {
    const t = setTimeout(() => {
      const q = searchText.trim();
      if (q === search) return;
      setParams(
        (old) => {
          const next = new URLSearchParams(old);
          if (q) next.set("q", q);
          else next.delete("q");
          return next;
        },
        { replace: true },
      );
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText]);

  // ---- the tree
  const filters = { search, itemClass: "", status: "", locationId: null };
  const placed = useQuery({
    queryKey: ["items", "tree", search],
    // the answer carries its search: the tree keeps the old one until the new one is there
    queryFn: async ({ signal }) => ({ ...(await getPlacedItems(filters, signal)), search }),
    placeholderData: keepPreviousData,
    meta: { silent: true },
  });
  const items = useMemo(() => placed.data?.items ?? [], [placed.data]);
  const total = placed.data?.total ?? 0;
  const found = placed.data?.search ?? "";
  const searching = found !== "";
  const tree = useMemo(() => assetTree(items, roots, searching), [items, roots, searching]);

  // The page starts with the rooms; a search starts afresh, and clearing it brings back what was open before.
  const [opened, setOpened] = useState<Record<string, boolean>>(NOTHING);
  const [whileSearching, setWhileSearching] = useState<{ search: string; open: Record<string, boolean> }>({ search: "", open: NOTHING });
  const chosen = !searching ? opened : whileSearching.search === found ? whileSearching.open : NOTHING;
  const setChosen = (open: Record<string, boolean>) => (searching ? setWhileSearching({ search: found, open }) : setOpened(open));
  const lines = useMemo(
    () => visibleNodes(tree, chosen, !searching ? "rooms" : items.length <= OPEN_RACKS_UP_TO ? "all" : "rows"),
    [tree, chosen, searching, items.length],
  );

  const newInRack = isNew ? Number(params.get("cabinetId")) || null : null;
  const isRack = (rackId: number) => items.some((i) => i.cabinetId === rackId || (i.id === rackId && i.itemClass === "cabinet"));
  const selectedKey = newInRack ? `rack-${newInRack}` : openId === null ? null : isRack(openId) ? `rack-${openId}` : `item-${openId}`;

  // The asset shown at the right has its line in sight in the tree: the lines above it, and its own, are opened once.
  const revealed = useRef<string | null>(null);
  const ready = Boolean(placed.data && locations.data) && !placed.isPlaceholderData;
  useEffect(() => {
    if (selectedKey === null || !ready) return;
    const wanted = `${found}|${selectedKey}`;
    if (revealed.current === wanted) return;
    const above = keysAbove(tree, selectedKey);
    if (!above) return;
    revealed.current = wanted;
    // oxlint-disable-next-line react/set-state-in-effect -- once per chosen asset, when the tree that holds it has arrived
    setChosen({ ...chosen, ...Object.fromEntries([...above, selectedKey].map((k) => [k, true])) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, tree, ready, found]);

  // a new item goes into the rack that is open
  const openAsset = useQuery({ queryKey: itemKey(openId ?? 0), queryFn: ({ signal }) => getItem(openId!, signal), enabled: openId !== null, meta: { silent: true } });
  const openRack = openId !== null && openAsset.data?.id === openId && openAsset.data.itemClass === "cabinet" ? openId : null;

  // back to the table; on the table itself its class and status stay chosen
  const tableFilters = id === undefined ? Object.fromEntries(["class", "status"].flatMap((k) => (params.get(k) ? [[k, params.get(k)!]] : []))) : {};

  const problem = locations.error ?? placed.error;
  const empty = problem ? errorMessage(problem) : !locations.data || !placed.data ? "Loading…" : searching && lines.length === 0 ? "Nothing found" : roots.length === 0 ? "No locations" : null;

  return (
    <>
      <PageHeader title="Assets" breadcrumb={[{ label: "Assets", to: id === undefined ? undefined : assetPath(null) }]}>
        {canEdit && !isNew ? (
          <Link className="btn btn-primary" to={assetPath("new", openRack === null ? {} : { cabinetId: openRack })}>
            <Icon path={mdiPlus} size={16} />
            Add item
          </Link>
        ) : null}
      </PageHeader>
      <Workspace className="flex gap-[15px]">
        {isNew ? null : (
          <Box
            flush
            className="asset-side"
            bodyClassName="flex min-h-0 flex-1 flex-col"
            footer={
              <>
                {searching || items.length < total ? (
                  <div className="mb-[6px] text-muted">
                    {items.length < total ? `First ${items.length.toLocaleString("en-GB")} of ${total.toLocaleString("en-GB")} assets` : `${total.toLocaleString("en-GB")} found`}
                  </div>
                ) : null}
                <AssetTreeLegend />
              </>
            }
          >
            <div className="p-[10px]">
              <TextInput type="search" placeholder="Search assets" aria-label="Search assets" title="Name, serial number, asset tag, hostname or IP" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
            </div>
            <AllLocations to={assetPath(null, tableFilters)} count={placed.data ? total : null} selected={id === undefined && locationId === null} onOpen={() => setLocationId(null)} />
            <div className="asset-tree-scroll min-h-0 flex-1 overflow-auto">
              {empty ? (
                <div className="table-empty">{empty}</div>
              ) : (
                <AssetTree lines={lines} selectedKey={selectedKey} onToggle={(node, open) => setChosen(toggled(chosen, node, open))} />
              )}
            </div>
          </Box>
        )}
        {id === undefined ? <AssetList /> : <AssetPanel itemId={openId} isNew={isNew} tab={tab} onTab={setTab} />}
      </Workspace>
    </>
  );
}
