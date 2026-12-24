import { mdiImageOutline } from "@mdi/js";
import { useEffect, useState, useSyncExternalStore } from "react";

import { Button } from "@/shared/ui/Button";

const KEY = "dcim.assets.pictures";
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "true";
  } catch {
    return false;
  }
}

/** Whether rack drawings show the devices as they look. One choice for every rack drawing, kept in this browser. */
export const usePicturesOn = () => useSyncExternalStore(subscribe, read);

/** Turns the pictures in the rack drawings on and off. */
export function PicturesButton() {
  const on = usePicturesOn();
  return (
    <Button
      size="sm"
      icon={mdiImageOutline}
      active={on}
      title="Pictures"
      aria-label="Pictures"
      onClick={() => {
        localStorage.setItem(KEY, String(!on));
        for (const listener of listeners) listener();
      }}
    />
  );
}

/** Draws device fronts, rears and power strips as pictures. */
export type DeviceArt = Pick<typeof import("./devicePlates"), "platePicture" | "powerStripPicture">;

/** The device pictures while they are on, loaded when first needed; null until then. */
export function useDeviceArt(): DeviceArt | null {
  const on = usePicturesOn();
  const [art, setArt] = useState<DeviceArt | null>(null);
  useEffect(() => {
    if (!on) return;
    let current = true;
    void import("./devicePlates").then((m) => {
      if (current) setArt(m);
    });
    return () => {
      current = false;
    };
  }, [on]);
  return on ? art : null;
}
