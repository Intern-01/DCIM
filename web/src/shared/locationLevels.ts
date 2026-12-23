import { mdiFloorPlan, mdiLayersOutline, mdiMapMarkerOutline, mdiOfficeBuildingOutline } from "@mdi/js";

import { humanize } from "@/shared/format";

/** What each location level is called on screen, and its icon in a tree. The API calls a facility a "site". */
export const LEVEL_NAMES: Record<string, string> = { site: "Facility", building: "Building", floor: "Floor", room: "Room" };
const LEVEL_ICONS: Record<string, string> = { site: mdiMapMarkerOutline, building: mdiOfficeBuildingOutline, floor: mdiLayersOutline, room: mdiFloorPlan };

export const levelName = (level: string | null | undefined) => (level ? (LEVEL_NAMES[level] ?? humanize(level)) : "");
export const levelIcon = (level: string) => LEVEL_ICONS[level] ?? mdiFloorPlan;
