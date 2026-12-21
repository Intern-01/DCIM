/** Item classes as the API names them, with the label and the colour used for blocks in elevations and on the floor map. */
export const ITEM_CLASSES = {
  cabinet: { label: "Cabinet", color: "#5d6b7a" },
  server: { label: "Server", color: "#4f79a8" },
  network: { label: "Network", color: "#2f8f86" },
  storage: { label: "Storage", color: "#8767ad" },
  passive: { label: "Passive", color: "#a7aeb6" },
  rack_pdu: { label: "Rack PDU", color: "#b9772f" },
  floor_pdu: { label: "Floor PDU", color: "#a8672a" },
  ups: { label: "UPS", color: "#7a5c9e" },
  crac: { label: "CRAC", color: "#3b86a6" },
  generator: { label: "Generator", color: "#74663f" },
  sensor: { label: "Sensor", color: "#55616d" },
} as const;

export type ItemClass = keyof typeof ITEM_CLASSES;

export function classLabel(itemClass: string): string {
  return (ITEM_CLASSES as Record<string, { label: string }>)[itemClass]?.label ?? itemClass;
}

export function classColor(itemClass: string): string {
  return (ITEM_CLASSES as Record<string, { color: string }>)[itemClass]?.color ?? "#7b858e";
}
