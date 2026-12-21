let cached: boolean | null = null;

/** True when the browser can draw the 3D view (some remote-desktop sessions cannot). */
export function webglAvailable(): boolean {
  if (cached === null) {
    try {
      cached = typeof WebGL2RenderingContext !== "undefined" && Boolean(document.createElement("canvas").getContext("webgl2"));
    } catch {
      cached = false;
    }
  }
  return cached;
}
