import { CanvasTexture, LinearFilter, RepeatWrapping, NoColorSpace, SRGBColorSpace } from "three";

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
  ctx.fillStyle = "#d3e2f1";
  ctx.font = `600 26px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  labels.forEach((label, i) => {
    if (direction === "columns") ctx.fillText(label, i * cell + cell / 2, cell / 2);
    else ctx.fillText(label, cell / 2, i * cell + cell / 2);
  });
  return finish(canvas);
}

/** The name of an area, painted on its floor. `aspect` is width ÷ height of the lettering. */
export function areaNameTexture(name: string, ink: string): { texture: CanvasTexture; aspect: number } {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = `700 88px ${FONT}`;
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(name).width) + 24;
  canvas.height = 128;
  ctx.font = font;
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(name, canvas.width / 2, 66);
  return { texture: finish(canvas), aspect: canvas.width / canvas.height };
}

/** Chain-link wire of a fence, repeated along its length. */
export function fenceTexture(lengthM: number, heightM: number): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.strokeStyle = "rgba(196,203,209,0.9)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (const k of [-64, 0, 64]) {
    ctx.moveTo(k, 0);
    ctx.lineTo(k + 64, 64);
    ctx.moveTo(k + 64, 0);
    ctx.lineTo(k, 64);
  }
  ctx.stroke();
  const texture = finish(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(lengthM / 0.16, heightM / 0.16);
  return texture;
}

/** A floor vent seen from above: a metal frame around rows of dark slots, with a screw in each corner. */
export function ventTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#b9bec2";
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, size - 8, size - 8);
  ctx.strokeStyle = "rgba(40,46,52,0.5)";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);
  // three fields of slots with a rib between them
  const edge = 26;
  const field = (size - edge * 2 - 16) / 3;
  for (let f = 0; f < 3; f++) {
    const x = edge + f * (field + 8);
    for (let y = edge; y + 7 <= size - edge; y += 14) {
      ctx.fillStyle = "#23292e";
      ctx.fillRect(x, y, field, 8);
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fillRect(x, y + 8, field, 1.5);
    }
  }
  for (const [x, y] of [[13, 13], [size - 13, 13], [13, size - 13], [size - 13, size - 13]] as const) {
    ctx.fillStyle = "#6b7278";
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  return finish(canvas);
}

/** North arrow for the floor corner: the top of the plan (row 1 side) is drawn as north. */
export function northTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#d3e2f1";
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

/** Heat-map reach canvas (grey: how far a spot is from the nearest sensor) → data texture. */
export function reachTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

/** The alarm sign: a red warning triangle with a white rim and a white exclamation mark, on a clear background. */
export function alarmSignTexture(): CanvasTexture {
  const size = 192;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const triangle = (inset: number) => {
    ctx.beginPath();
    ctx.moveTo(size / 2, size * 0.1 + inset * 1.9);
    ctx.lineTo(size * 0.93 - inset * 1.7, size * 0.86 - inset);
    ctx.lineTo(size * 0.07 + inset * 1.7, size * 0.86 - inset);
    ctx.closePath();
  };
  ctx.lineJoin = "round";
  // dark edge so the sign reads on a light floor as well as on the dark backdrop
  triangle(0);
  ctx.lineWidth = size * 0.1;
  ctx.strokeStyle = "rgba(20,10,10,0.55)";
  ctx.stroke();
  ctx.lineWidth = size * 0.075;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  triangle(size * 0.045);
  const paint = ctx.createLinearGradient(0, size * 0.1, 0, size * 0.86);
  paint.addColorStop(0, "#f2382c");
  paint.addColorStop(1, "#c8140c");
  ctx.fillStyle = paint;
  ctx.lineWidth = size * 0.03;
  ctx.strokeStyle = "#c8140c";
  ctx.stroke();
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(size * 0.455, size * 0.36);
  ctx.lineTo(size * 0.545, size * 0.36);
  ctx.lineTo(size * 0.525, size * 0.62);
  ctx.lineTo(size * 0.475, size * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(size / 2, size * 0.715, size * 0.045, 0, Math.PI * 2);
  ctx.fill();
  return finish(canvas);
}
