/** Temperature unit chosen in the user menu, kept in this browser. Values from the API are always °C. */
export type TemperatureUnit = "C" | "F";

const KEY = "dcim.units.temperature";

export function temperatureUnit(): TemperatureUnit {
  try {
    return localStorage.getItem(KEY) === "F" ? "F" : "C";
  } catch {
    return "C";
  }
}

export function setTemperatureUnit(unit: TemperatureUnit) {
  localStorage.setItem(KEY, unit);
}

/** A °C value in the chosen unit, with the unit to show. */
export function convertTemperature(value: number, unit: string): { value: number; unit: string } {
  if (unit !== "°C" || temperatureUnit() === "C") return { value, unit };
  return { value: (value * 9) / 5 + 32, unit: "°F" };
}
