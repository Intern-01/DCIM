import { numberOrNull, textOrNull } from "@/modules/settings/api";

import type { Size } from "@/shared/ui/SizeInputs";

import { RATED_CLASSES } from "./api";
import type { CustomValues, Item, ItemWrite } from "./api";

/** Every input of the item page as text (numbers and dates are parsed on save). */
export interface ItemForm {
  itemClass: string;
  makeName: string;
  modelId: string;
  /** Own size, set in Edit layout: shown here and sent back as it is. */
  size: Size | null;
  serialNo: string;
  rowId: string;
  powerLimitKw: string;
  maxWeightKg: string;
  ratingKva: string;
  ratingKw: string;
  inputVoltage: string;
  outputVoltage: string;
  phase: string;
  redundancyGroup: string;
  fuelTankL: string;
  fuelUseLPerKwh: string;
  ratingA: string;
  metered: boolean;
  name: string;
  alias: string;
  assetTag: string;
  hostname: string;
  mgmtIp: string;
  function: string;
  owner: string;
  department: string;
  customer: string;
  locationId: string;
  cabinetId: string;
  uPosition: string;
  face: string;
  rails: string;
  zeroUSide: string;
  sensorPosition: string;
  status: string;
  budgetedW: string;
  installDate: string;
  poNo: string;
  purchaseDate: string;
  warrantyExpiry: string;
  vendor: string;
  notes: string;
  customFields: CustomValues;
}

export type TextKey = { [K in keyof ItemForm]: ItemForm[K] extends string ? K : never }[keyof ItemForm];

const t = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v));

export interface NewItemDefaults {
  itemClass?: string;
  locationId?: number | null;
  cabinetId?: number | null;
  uPosition?: number | null;
  face?: string | null;
}

export function formFrom(item: Item | null, d: NewItemDefaults = {}): ItemForm {
  const p = item?.power;
  return {
    itemClass: item?.itemClass ?? d.itemClass ?? "server",
    makeName: item?.makeName ?? "",
    modelId: t(item?.modelId),
    size: item?.size ?? null,
    serialNo: t(item?.serialNo),
    rowId: t(item?.cabinet?.rowId),
    powerLimitKw: t(item?.cabinet?.powerLimitKw),
    maxWeightKg: t(item?.cabinet?.maxWeightKg),
    ratingKva: t(p?.ratingKva),
    ratingKw: t(p?.ratingKw),
    inputVoltage: t(p?.inputVoltage),
    outputVoltage: t(p?.outputVoltage),
    phase: t(p?.phase),
    redundancyGroup: t(p?.redundancyGroup),
    fuelTankL: t(p?.fuelTankL),
    fuelUseLPerKwh: t(p?.fuelUseLPerKwh),
    ratingA: t(p?.ratingA),
    metered: p?.metered ?? false,
    name: t(item?.name),
    alias: t(item?.alias),
    assetTag: t(item?.assetTag),
    hostname: t(item?.hostname),
    mgmtIp: t(item?.mgmtIp),
    function: t(item?.function),
    owner: t(item?.owner),
    department: t(item?.department),
    customer: t(item?.customer),
    locationId: t(item?.locationId ?? d.locationId),
    cabinetId: t(item?.cabinetId ?? d.cabinetId),
    uPosition: t(item?.uPosition ?? d.uPosition),
    face: item?.face ?? d.face ?? "front",
    rails: t(item?.rails),
    zeroUSide: item?.zeroUSide ?? "left",
    sensorPosition: item?.sensorPosition ?? "front_mid",
    status: item?.status ?? "planned",
    budgetedW: t(item?.budgetedW),
    installDate: t(item?.installDate),
    poNo: t(item?.poNo),
    purchaseDate: t(item?.purchaseDate),
    warrantyExpiry: t(item?.warrantyExpiry),
    vendor: t(item?.vendor),
    notes: t(item?.notes),
    customFields: item?.customFields ?? {},
  };
}

/** The form for one more like it: the same class, model, place and status; everything that is its own starts empty. */
export function nextForm(f: ItemForm): ItemForm {
  const { itemClass, makeName, modelId, locationId, rowId, cabinetId, face, rails, zeroUSide, sensorPosition, status } = f;
  return { ...formFrom(null), itemClass, makeName, modelId, locationId, rowId, cabinetId, face, rails, zeroUSide, sensorPosition, status };
}

/** The size the item has with the model chosen in the form: its own, part by part, else the model's. */
export function sizeOf(f: ItemForm, item: Item | null, model: Size | undefined): Partial<Size> | null {
  if (item && f.modelId === t(item.modelId)) return item;
  return {
    widthMm: f.size?.widthMm ?? model?.widthMm ?? null,
    depthMm: f.size?.depthMm ?? model?.depthMm ?? null,
    heightMm: f.size?.heightMm ?? model?.heightMm ?? null,
  };
}

/** What the item's model allows in a cabinet. */
export type Fit = "cabinet" | "rack" | "zero_u" | "sensor" | "floor";

export function fitFor(itemClass: string, mounting: string | null | undefined): Fit {
  if (itemClass === "cabinet") return "cabinet";
  if (itemClass === "sensor") return "sensor";
  if (mounting === "rackable" || mounting === "shelf") return "rack";
  if (mounting === "zero_u") return "zero_u";
  if (!mounting) {
    // no model chosen yet: what the class usually is
    if (["server", "network", "storage", "passive"].includes(itemClass)) return "rack";
    if (itemClass === "rack_pdu") return "zero_u";
  }
  return "floor";
}

/** The API body for the form; placement fields the model cannot use are left out. */
export function bodyFrom(f: ItemForm, mounting: string | null | undefined): ItemWrite {
  const fit = fitFor(f.itemClass, mounting);
  const cabinetId = fit === "cabinet" || fit === "floor" ? null : numberOrNull(f.cabinetId);
  const inRack = cabinetId !== null;
  return {
    name: f.name.trim(),
    alias: textOrNull(f.alias),
    itemClass: f.itemClass,
    modelId: numberOrNull(f.modelId),
    locationId: numberOrNull(f.locationId),
    cabinetId,
    uPosition: inRack && fit === "rack" ? numberOrNull(f.uPosition) : null,
    face: inRack && fit === "rack" ? f.face || "front" : null,
    rails: inRack && fit === "rack" ? textOrNull(f.rails) : null,
    zeroUSide: inRack && fit === "zero_u" ? f.zeroUSide || "left" : null,
    sensorPosition: fit === "sensor" ? (inRack ? f.sensorPosition || "front_mid" : "room") : null,
    serialNo: textOrNull(f.serialNo),
    assetTag: textOrNull(f.assetTag),
    function: textOrNull(f.function),
    owner: textOrNull(f.owner),
    department: textOrNull(f.department),
    customer: textOrNull(f.customer),
    hostname: textOrNull(f.hostname),
    mgmtIp: textOrNull(f.mgmtIp),
    budgetedW: numberOrNull(f.budgetedW),
    status: f.status,
    poNo: textOrNull(f.poNo),
    purchaseDate: textOrNull(f.purchaseDate),
    installDate: textOrNull(f.installDate),
    warrantyExpiry: textOrNull(f.warrantyExpiry),
    vendor: textOrNull(f.vendor),
    notes: textOrNull(f.notes),
    size: fit === "sensor" ? null : f.size,
    customFields: Object.fromEntries(
      Object.entries(f.customFields).filter(([, v]) => v !== null && v !== "" && !(Array.isArray(v) && v.length === 0) && v !== false),
    ),
    cabinet: f.itemClass === "cabinet" ? { rowId: numberOrNull(f.rowId), maxWeightKg: numberOrNull(f.maxWeightKg), powerLimitKw: numberOrNull(f.powerLimitKw) } : null,
    power: RATED_CLASSES.includes(f.itemClass)
      ? {
          ratingKva: numberOrNull(f.ratingKva), ratingKw: numberOrNull(f.ratingKw), inputVoltage: numberOrNull(f.inputVoltage),
          outputVoltage: numberOrNull(f.outputVoltage), phase: numberOrNull(f.phase), redundancyGroup: textOrNull(f.redundancyGroup),
          fuelTankL: f.itemClass === "generator" ? numberOrNull(f.fuelTankL) : null,
          fuelUseLPerKwh: f.itemClass === "generator" ? numberOrNull(f.fuelUseLPerKwh) : null, ratingA: numberOrNull(f.ratingA), metered: f.metered,
        }
      : null,
  };
}

/** Form keys the panels show, for telling field errors from errors that need the line beside Save. */
export const SHOWN_FIELDS = [
  "name", "alias", "itemClass", "modelId", "locationId", "cabinetId", "uPosition", "face", "rails", "zeroUSide", "sensorPosition",
  "serialNo", "assetTag", "function", "owner", "department", "customer", "hostname", "mgmtIp", "budgetedW", "status", "poNo",
  "purchaseDate", "installDate", "warrantyExpiry", "vendor", "notes", "cabinet.rowId", "cabinet.maxWeightKg", "cabinet.powerLimitKw",
  "power.ratingKva", "power.ratingKw", "power.inputVoltage", "power.outputVoltage", "power.phase", "power.fuelTankL", "power.fuelUseLPerKwh", "power.ratingA",
];
