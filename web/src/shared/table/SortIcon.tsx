import { mdiChevronDown, mdiChevronUp } from "@mdi/js";
import clsx from "clsx";

import { Icon } from "@/shared/ui/Icon";

/** Arrow of a sortable column: always there on the sorted one, on the others only under the pointer. */
export function SortIcon({ sorted }: { sorted: "asc" | "desc" | false }) {
  return <Icon path={sorted === "desc" ? mdiChevronDown : mdiChevronUp} size={16} className={clsx("sort-icon", !sorted && "idle")} />;
}
