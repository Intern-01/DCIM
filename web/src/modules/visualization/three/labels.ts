import { CanvasTexture, LinearFilter, SRGBColorSpace } from "three";

const FONT = '"Segoe UI", "Open Sans", "Helvetica Neue", Helvetica, Arial, sans-serif';

function finish(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * Name + value drawn for the top of a box (transparent background). `widthM` × `heightM` is the face the label covers;
 * the text is scaled to fit it.
 */
export function topLabelTexture(name: string, value: string, widthM: number, heightM: number, ink: string): CanvasTexture {
  const scale = 300; // px per metre
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(32, Math.round(widthM * scale));
  canvas.height = Math.max(32, Math.round(heightM * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const fit = (text: string, weight: number, wanted: number) => {
    let size = wanted;
    ctx.font = `${weight} ${size}px ${FONT}`;
    const width = ctx.measureText(text).width;
    const room = canvas.width * 0.88;
    if (width > room) size = Math.floor((size * room) / width);
    ctx.font = `${weight} ${size}px ${FONT}`;
    return size;
  };
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  const base = Math.min(canvas.width * 0.36, canvas.height * 0.3, 64);
  if (value) {
    const nameSize = fit(name, 700, base);
    ctx.fillText(name, cx, cy - nameSize * 0.55);
    fit(value, 400, base * 0.8);
    ctx.fillText(value, cx, cy + nameSize * 0.6);
  } else {
    fit(name, 700, base);
    ctx.fillText(name, cx, cy);
  }
  return finish(canvas);
}

/** Column letters or row numbers along a floor edge: one label per tile, in a strip `count` tiles long. */
export function edgeLabelsTexture(labels: ReadonlyArray<string>, direction: "columns" | "rows"): CanvasTexture {
  const cell = 64;
  const canvas = document.createElement("canvas");
  canvas.width = direction === "columns" ? cell * labels.length : cell;
  canvas.height = direction === "columns" ? cell : cell * labels.length;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#4a5560";
  ctx.font = `600 26px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  labels.forEach((label, i) => {
    if (direction === "columns") ctx.fillText(label, i * cell + cell / 2, cell / 2);
    else ctx.fillText(label, cell / 2, i * cell + cell / 2);
  });
  return finish(canvas);
}

/** North arrow for the floor corner: the top of the plan (row 1 side) is drawn as north. */
export function northTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#4a5560";
  ctx.beginPath();
  ctx.moveTo(64, 8);
  ctx.lineTo(92, 78);
  ctx.lineTo(64, 64);
  ctx.lineTo(36, 78);
  ctx.closePath();
  ctx.fill();
  ctx.font = `700 34px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("N", 64, 104);
  return finish(canvas);
}

/** Heatmap canvas (one pixel per tile) → smooth floor texture. */
export function heatTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

/** Item name for the front of a slab in the rack model. */
export function slabLabelTexture(name: string, widthM: number, heightM: number): CanvasTexture {
  const scale = 900;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(widthM * scale);
  canvas.height = Math.max(24, Math.round(heightM * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let size = Math.min(canvas.height * 0.72, 30);
  ctx.font = `600 ${size}px ${FONT}`;
  const width = ctx.measureText(name).width;
  if (width > canvas.width * 0.9) {
    size = Math.floor((size * canvas.width * 0.9) / width);
    ctx.font = `600 ${size}px ${FONT}`;
  }
  ctx.fillText(name, canvas.width / 2, canvas.height / 2 + 1);
  return finish(canvas);
}
