import { useId } from "react";

import { LocationPicker } from "./LocationPicker";
import { useLocationScope } from "./locations";

/** Label and box in a page header: the location that dashboard, power, events and the lists share. */
export function LocationFilter() {
  const id = useId();
  const { locationId, setLocationId } = useLocationScope();
  return (
    <>
      <label htmlFor={id}>Location</label>
      <LocationPicker id={id} className="w-[200px]" pick="filter" value={locationId} onChange={setLocationId} />
    </>
  );
}
