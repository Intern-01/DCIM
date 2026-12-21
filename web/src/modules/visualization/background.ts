import { useEffect, useState } from "react";

import type { Background, SceneGrid } from "./api";

export interface ImageSize {
  width: number;
  height: number;
}

/** Natural pixel size of the room drawing; null until it has loaded. */
export function useImageSize(url: string | null): ImageSize | null {
  const [size, setSize] = useState<(ImageSize & { url: string }) | null>(null);
  useEffect(() => {
    if (!url) return;
    const img = new Image();
    img.onload = () => setSize({ url, width: img.naturalWidth, height: img.naturalHeight });
    img.src = url;
    return () => {
      img.onload = null;
    };
  }, [url]);
  return size && size.url === url ? size : null;
}

/**
 * Size of the drawing on the floor, in metres. The drawing's top-left corner sits on the room's top-left corner.
 * Calibrated (two points in image pixels + their real distance): scaled so that distance is right.
 * Not calibrated: stretched over the whole room.
 */
export function backgroundSizeM(grid: Pick<SceneGrid, "lengthM" | "widthM">, background: Pick<Background, "calibration"> | null | undefined, natural: ImageSize | null): { widthM: number; heightM: number } {
  const cal = background?.calibration;
  if (cal && natural) {
    const pixels = Math.hypot(cal.x2 - cal.x1, cal.y2 - cal.y1);
    if (pixels > 0) {
      const metresPerPixel = cal.distanceM / pixels;
      return { widthM: natural.width * metresPerPixel, heightM: natural.height * metresPerPixel };
    }
  }
  return { widthM: grid.lengthM, heightM: grid.widthM };
}
