import dayjs from "dayjs";

import { convertTemperature } from "./units";

const EMPTY = "—";

/** 1234.5 → "1,234.5"; null → "—". */
export function formatNumber(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EMPTY;
  return value.toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** 23.84, "°C" → "23.8 °C". */
export function formatValue(value: number | null | undefined, unit?: string | null, digits = 1): string {
  if (value !== null && value !== undefined && unit === "°C") ({ value, unit } = convertTemperature(value, unit));
  const text = formatNumber(value, digits);
  return text === EMPTY || !unit ? text : unit === "%" ? `${text} %` : `${text} ${unit}`;
}

/** API timestamps are UTC; they are shown in the browser's zone until the site timezone setting exists (phase 9). */
export function formatDateTime(value: string | Date | null | undefined, withSeconds = true): string {
  if (!value) return EMPTY;
  const d = dayjs(value);
  return d.isValid() ? d.format(withSeconds ? "DD-MMM-YYYY HH:mm:ss" : "DD-MMM-YYYY HH:mm") : EMPTY;
}

/** "2025-03-01" → "01-Mar-2025", "—" when empty. */
export const formatDate = (iso: string | null | undefined) => (iso ? dayjs(iso).format("DD-MMM-YYYY") : "—");

export function formatTime(value: string | Date | null | undefined): string {
  if (!value) return EMPTY;
  const d = dayjs(value);
  return d.isValid() ? d.format("HH:mm:ss") : EMPTY;
}

/** "UTC+8", "UTC−5:30". */
export function utcOffsetLabel(date = new Date()): string {
  const minutes = -date.getTimezoneOffset();
  const sign = minutes >= 0 ? "+" : "−";
  const h = Math.floor(Math.abs(minutes) / 60);
  const m = Math.abs(minutes) % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, "0")}` : ""}`;
}

/** "rack_pdu" → "Rack PDU", "powered_off" → "Powered off". A cabinet is called a rack on every screen. */
const WORDS: Record<string, string> = { pdu: "PDU", ups: "UPS", crac: "CRAC", u: "U", cabinet: "rack" };
export function humanize(code: string | null | undefined): string {
  if (!code) return EMPTY;
  const words = code.split("_").map((w) => WORDS[w] ?? w);
  const text = words.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
