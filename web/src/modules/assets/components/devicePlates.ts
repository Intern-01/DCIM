import { blankDisplay, drawRear, lamp, makeCanvas, seeded, shade, shadeAcross } from "@/modules/visualization/three/faceplates";
import type { Ctx, Plate as Plate3D } from "@/modules/visualization/three/faceplates";

// Device fronts of the flat rack drawing, after the developer's picture. The 3D view has its own fronts (three/faceplates.ts); the rears are shared.

interface Plate extends Plate3D {
  /** Tells a cable manager and a blanking panel from a patch panel. */
  modelName?: string | null;
}

/** Honeycomb sheet: staggered six-sided holes, lit from below so they read as holes. */
function honeycomb(ctx: Ctx, x: number, y: number, w: number, h: number, pitch: number, metal = "#33383d", hole = "#060708") {
  ctx.fillStyle = metal;
  ctx.fillRect(x, y, w, h);
  const p = Math.max(pitch, 3);
  const r = p * 0.42;
  const cols = Math.max(1, Math.floor((w - p / 2) / p));
  const rows = Math.max(1, Math.floor(h / (p * 0.87)));
  const x0 = x + (w - (cols - 0.5) * p) / 2;
  const y0 = y + (h - (rows - 1) * p * 0.87) / 2;
  ctx.fillStyle = hole;
  ctx.beginPath();
  for (let row = 0; row < rows; row++) {
    for (let c = 0; c < cols; c++) {
      const cx = x0 + c * p + (row % 2 ? p / 2 : 0);
      const cy = y0 + row * p * 0.87;
      ctx.moveTo(cx, cy - r);
      for (let k = 1; k < 6; k++) ctx.lineTo(cx + Math.sin((k * Math.PI) / 3) * r, cy - Math.cos((k * Math.PI) / 3) * r);
      ctx.closePath();
    }
  }
  ctx.fill();
}

function screw(ctx: Ctx, cx: number, cy: number, r: number) {
  ctx.fillStyle = "#050607";
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#c3c8cd";
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#4d535a";
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
  ctx.fill();
}

const EAR = 0.026;
/** Black sheet metal with a lit edge, and the mounting ears with a screw at the top and the bottom. Returns the ear width. */
function body(ctx: Ctx, x: number, y: number, w: number, h: number, unit: number, top = "#24282c", bottom = "#0f1113"): number {
  shade(ctx, x, y, w, h, top, bottom);
  const ear = w * EAR;
  const line = Math.max(1, unit * 0.03);
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.fillRect(x + ear - line, y, line, h);
  ctx.fillRect(x + w - ear, y, line, h);
  for (const ex of [x + ear * 0.45, x + w - ear * 0.45]) for (const sy of [y + unit * 0.24, y + h - unit * 0.24]) screw(ctx, ex, sy, unit * 0.075);
  return ear;
}

/** One drive carrier lying on its side: status light at the left, honeycomb, latch at the right. */
function driveBay(ctx: Ctx, x: number, y: number, w: number, h: number, unit: number, light: string) {
  const line = Math.max(1, unit * 0.03);
  ctx.fillStyle = "#6d747b";
  ctx.fillRect(x, y, w, h);
  shade(ctx, x + line, y + line, w - line * 2, h - line * 2, "#1c1f22", "#101214");
  const latch = unit * 0.34;
  honeycomb(ctx, x + unit * 0.24, y + h * 0.17, w - latch - unit * 0.36, h * 0.66, unit * 0.1);
  // latch
  const lx = x + w - latch - line;
  shade(ctx, lx, y + line, latch, h - line * 2, "#3d4349", "#23272b");
  ctx.strokeStyle = "#8b9299";
  ctx.lineWidth = line;
  ctx.strokeRect(lx + latch * 0.2, y + h * 0.16, latch * 0.6, h * 0.68);
  // status light
  ctx.fillStyle = `${light}40`;
  ctx.fillRect(x + line, y + h * 0.1, unit * 0.2, h * 0.8);
  ctx.fillStyle = light;
  ctx.fillRect(x + unit * 0.07, y + h * 0.2, Math.max(1.5, unit * 0.08), h * 0.6);
}

/** Servers and storage: four carriers in a row, the first a wide one that the name covers in the top row; controls at the right. */
function drawComputer(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate, kind: "server" | "storage") {
  const u = p.ruHeight;
  const unit = h / u;
  const ear = body(ctx, x, y, w, h, unit);
  const light = kind === "storage" ? "#3aa0ff" : "#2fe06a";
  const rows = kind === "storage" && u > 1 ? Math.round(u * 1.5) : u;
  const pad = unit * 0.12;
  const gap = unit * 0.1;
  const bh = (h - pad * 2 - gap * (rows - 1)) / rows;
  const left = x + ear + w * 0.014;
  const right = x + w * 0.885;
  const wide = w * 0.285;
  const each = (right - left - wide - gap * 3) / 3;
  for (let r = 0; r < rows; r++) {
    const by = y + pad + r * (bh + gap);
    driveBay(ctx, left, by, wide, bh, unit, light);
    for (let c = 0; c < 3; c++) driveBay(ctx, left + wide + gap + c * (each + gap), by, each, bh, unit, light);
  }
  // controls: power button and health light, air intake below
  const cx = right + unit * 0.22;
  const cw = x + w - ear - unit * 0.12 - cx;
  const line = Math.max(1, unit * 0.03);
  ctx.fillStyle = "#4b5157";
  ctx.fillRect(cx, y + pad, cw, h - pad * 2);
  ctx.fillStyle = "#0b0d0f";
  ctx.fillRect(cx + line, y + pad + line, cw - line * 2, h - pad * 2 - line * 2);
  const ly = y + unit * (u > 1 ? 0.45 : 0.36);
  lamp(ctx, cx + cw * 0.32, ly, unit * 0.1, light);
  lamp(ctx, cx + cw * 0.7, ly, unit * 0.1, light);
  const my = y + unit * (u > 1 ? 0.86 : 0.58);
  honeycomb(ctx, cx + cw * 0.12, my, cw * 0.76, y + h - pad - unit * 0.08 - my, unit * 0.1);
}

function networkPort(ctx: Ctx, x: number, y: number, w: number, h: number, upper: boolean) {
  const line = Math.max(1, w * 0.1);
  ctx.fillStyle = "#e3e7ea";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#07090a";
  ctx.fillRect(x + line, y + line, w - line * 2, h - line * 2);
  // latch notch, away from the light
  ctx.fillRect(x + w * 0.32, upper ? y + h - line * 1.2 : y - line * 0.2, w * 0.36, line * 1.4);
  ctx.fillStyle = "#36e272";
  ctx.fillRect(x + w * 0.2, upper ? y + line * 0.2 : y + h - line * 1.4, w * 0.6, line * 1.2);
}

/** Switches and routers: two rows of ports for each U in three blocks, four uplink cages. */
function drawNetwork(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate) {
  const u = p.ruHeight;
  const unit = h / u;
  const ear = body(ctx, x, y, w, h, unit);
  const right = x + w * 0.838;
  const px = x + w * 0.295;
  const blockGap = unit * 0.16;
  const cell = (right - px - blockGap * 2) / 24;
  for (let k = 0; k < u; k++) {
    const top = y + k * unit;
    honeycomb(ctx, x + ear + unit * 0.12, top + unit * 0.14, px - x - ear - unit * 0.28, unit * 0.72, unit * 0.1);
    for (let row = 0; row < 2; row++) {
      for (let c = 0; c < 24; c++) networkPort(ctx, px + c * cell + Math.floor(c / 8) * blockGap, top + unit * (row ? 0.52 : 0.1), cell * 0.92, unit * 0.38, row === 0);
    }
    const sx = right + unit * 0.3;
    const sw = (x + w - ear - unit * 0.24 - sx) / 2;
    for (let row = 0; row < 2; row++) {
      for (let c = 0; c < 2; c++) {
        ctx.fillStyle = "#c9ced3";
        ctx.fillRect(sx + c * sw, top + unit * (row ? 0.53 : 0.17), sw * 0.92, unit * 0.31);
        ctx.fillStyle = "#0b0d0f";
        ctx.fillRect(sx + c * sw + sw * 0.07, top + unit * (row ? 0.58 : 0.22), sw * 0.78, unit * 0.21);
      }
    }
  }
}

function drawPatchPanel(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate) {
  const unit = h / p.ruHeight;
  const ear = body(ctx, x, y, w, h, unit);
  const px = x + ear + w * 0.012;
  const right = x + w - ear - unit * 0.3;
  const blockGap = unit * 0.32;
  const cell = (right - px - blockGap * 5) / 36;
  for (let row = 0; row < p.ruHeight; row++) {
    const ry = y + row * unit;
    ctx.fillStyle = "#d9dde1";
    ctx.fillRect(px, ry + unit * 0.13, right - px, unit * 0.09);
    for (let b = 0; b < 6; b++) {
      const bx = px + b * (cell * 6 + blockGap);
      ctx.fillStyle = "#596067";
      ctx.fillRect(bx, ry + unit * 0.32, cell * 6, unit * 0.52);
      for (let c = 0; c < 6; c++) {
        ctx.fillStyle = "#07090a";
        ctx.fillRect(bx + c * cell + cell * 0.1, ry + unit * 0.38, cell * 0.8, unit * 0.4);
        ctx.fillStyle = "#23272b";
        ctx.fillRect(bx + c * cell + cell * 0.3, ry + unit * 0.38, cell * 0.4, unit * 0.1);
      }
    }
  }
}

/** Cable manager: a brush across the panel with rings over it. */
function drawCableManager(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate) {
  const unit = h / p.ruHeight;
  const ear = body(ctx, x, y, w, h, unit);
  const bx = x + ear + unit * 0.12;
  const bw = w - ear * 2 - unit * 0.24;
  shade(ctx, bx, y + unit * 0.22, bw, h - unit * 0.44, "#0a0b0d", "#1b1e21");
  ctx.fillStyle = "rgba(255,255,255,0.09)";
  const hair = Math.max(1, unit * 0.025);
  for (let k = 0; k * hair * 3 < bw; k++) ctx.fillRect(bx + k * hair * 3, y + unit * 0.24, hair, h - unit * 0.48);
  for (let k = 0; k < 6; k++) {
    const rx = x + w * (0.165 + k * 0.1485);
    const rw = unit * 0.36;
    ctx.fillStyle = "#050607";
    ctx.fillRect(rx - unit * 0.04, y + unit * 0.08, rw + unit * 0.08, h - unit * 0.16);
    shadeAcross(ctx, rx, y + unit * 0.1, rw, h - unit * 0.2, "#5b6269", "#22262a");
  }
}

/** Socket of a power strip: a rounded frame around the shape of a plug, with three pins. */
function outlet(ctx: Ctx, x: number, y: number, w: number, h: number) {
  const line = Math.max(1, w * 0.07);
  ctx.fillStyle = "#17191c";
  ctx.strokeStyle = "#6b7279";
  ctx.lineWidth = line;
  ctx.beginPath();
  ctx.roundRect(x + line / 2, y + line / 2, w - line, h - line, w * 0.2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = "#8d949b";
  ctx.fillStyle = "#050607";
  ctx.beginPath();
  ctx.moveTo(x + w * 0.24, y + h * 0.36);
  ctx.lineTo(x + w * 0.38, y + h * 0.2);
  ctx.lineTo(x + w * 0.62, y + h * 0.2);
  ctx.lineTo(x + w * 0.76, y + h * 0.36);
  ctx.lineTo(x + w * 0.76, y + h * 0.8);
  ctx.lineTo(x + w * 0.24, y + h * 0.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#b4babf";
  ctx.fillRect(x + w * 0.46, y + h * 0.32, w * 0.08, h * 0.15);
  ctx.fillRect(x + w * 0.35, y + h * 0.54, w * 0.08, h * 0.15);
  ctx.fillRect(x + w * 0.57, y + h * 0.54, w * 0.08, h * 0.15);
}

function drawPowerStrip(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate) {
  const unit = h / p.ruHeight;
  const ear = body(ctx, x, y, w, h, unit);
  blankDisplay(ctx, x + w * 0.345, y + h / 2 - unit * 0.2, unit * 0.9, unit * 0.4);
  const ox = x + w * 0.435;
  const count = 10;
  const cell = (x + w - ear - unit * 0.2 - ox) / count;
  const size = Math.min(cell * 0.86, unit * 0.72);
  for (let row = 0; row < p.ruHeight; row++) for (let c = 0; c < count; c++) outlet(ctx, ox + c * cell, y + row * unit + (unit - size) / 2, size, size);
}

function drawUps(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate, rand: () => number) {
  const unit = h / p.ruHeight;
  const ear = body(ctx, x, y, w, h, unit);
  const ix = x + ear;
  const iw = w - ear * 2;
  const pad = unit * 0.14;
  const dw = Math.min(iw * 0.24, unit * 2.4);
  const dh = Math.min(h - pad * 2, unit * 1.2);
  const dx = x + w * 0.47;
  const dy = y + (h - dh) / 2;
  honeycomb(ctx, ix + unit * 0.2, y + pad, dx - ix - unit * 0.5, h - pad * 2, unit * 0.1);
  honeycomb(ctx, dx + dw + unit * 0.3, y + pad, ix + iw - dx - dw - unit * 0.8, h - pad * 2, unit * 0.1);
  ctx.fillStyle = "#050506";
  ctx.fillRect(dx - unit * 0.08, dy - unit * 0.08, dw + unit * 0.16, dh + unit * 0.16);
  shade(ctx, dx, dy, dw, dh * 0.7, "#123a63", "#0b2443");
  ctx.fillStyle = "#8fd0ff";
  const bars = 6;
  const lit = 3 + Math.floor(rand() * 4);
  for (let k = 0; k < bars; k++) {
    ctx.globalAlpha = k < lit ? 1 : 0.2;
    ctx.fillRect(dx + dw * (0.08 + k * 0.145), dy + dh * 0.14, dw * 0.1, dh * 0.4);
  }
  ctx.globalAlpha = 1;
  for (let k = 0; k < 4; k++) {
    ctx.fillStyle = "#555b62";
    ctx.beginPath();
    ctx.arc(dx + dw * (0.14 + k * 0.24), dy + dh * 0.87, Math.min(dh * 0.09, dw * 0.06), 0, Math.PI * 2);
    ctx.fill();
  }
  lamp(ctx, ix + iw - unit * 0.22, y + unit * 0.3, unit * 0.08, "#2fe06a");
}

function drawBlank(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate) {
  const unit = h / p.ruHeight;
  const ear = body(ctx, x, y, w, h, unit);
  const bx = x + ear + unit * 0.12;
  const bw = w - ear * 2 - unit * 0.24;
  ctx.fillStyle = "#c9ced3";
  ctx.fillRect(bx, y + unit * 0.1, bw, Math.max(1, unit * 0.06));
  honeycomb(ctx, bx, y + unit * 0.24, bw, h - unit * 0.42, unit * 0.13);
}

/** An item that is not there yet: a pale front without drives or lights. */
function drawPlanned(ctx: Ctx, x: number, y: number, w: number, h: number, unit: number) {
  shade(ctx, x, y, w, h, "#b3bdc7", "#98a4b0");
  const line = Math.max(1, unit * 0.03);
  ctx.strokeStyle = "#75818d";
  ctx.lineWidth = line;
  ctx.strokeRect(x + w * 0.022, y + unit * 0.1, w * 0.956, h - unit * 0.2);
  for (const [fx, fw] of [[0.215, 0.275], [0.52, 0.255]] as const) honeycomb(ctx, x + w * fx, y + unit * 0.2, w * fw, h - unit * 0.4, unit * 0.12, "#a5b0bb", "#76828e");
  ctx.strokeRect(x + w * 0.965, y + unit * 0.18, w * 0.012, h - unit * 0.36);
}

/** What a passive panel is, by its model or else its own name. */
export function passiveKind(plate: Pick<Plate, "name" | "modelName">): "patch" | "cable" | "blank" {
  const text = plate.modelName || plate.name;
  if (/\bblank|\bfiller|^BP\b/i.test(text)) return "blank";
  if (/cable\s*(manage|organi[sz]|guide)|\bbrush|^CM\b/i.test(text)) return "cable";
  return "patch";
}

/** Draws the front of a rack-mounted item into the given rectangle. */
function drawFront(ctx: Ctx, x: number, y: number, w: number, h: number, plate: Plate) {
  const p = { ...plate, ruHeight: Math.max(1, Math.round(plate.ruHeight)) };
  const rand = seeded(p.id);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const passive = p.itemClass === "passive" ? passiveKind(p) : null;
  if (p.itemClass === "server" || p.itemClass === "storage") drawComputer(ctx, x, y, w, h, p, p.itemClass);
  else if (p.itemClass === "network") drawNetwork(ctx, x, y, w, h, p);
  else if (passive === "patch") drawPatchPanel(ctx, x, y, w, h, p);
  else if (passive === "cable") drawCableManager(ctx, x, y, w, h, p);
  else if (p.itemClass === "rack_pdu") drawPowerStrip(ctx, x, y, w, h, p);
  else if (p.itemClass === "ups") drawUps(ctx, x, y, w, h, p, rand);
  else drawBlank(ctx, x, y, w, h, p);
  // bevel: light along the top edge, shadow along the bottom
  ctx.fillStyle = "rgba(255,255,255,0.2)";
  ctx.fillRect(x, y, w, Math.max(1, h * 0.012));
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.fillRect(x, y + h - Math.max(1, h * 0.02), w, Math.max(1, h * 0.02));
  ctx.restore();
}

function powerStripCanvas(width: number, height: number): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(width, height);
  const w = canvas.width;
  const h = canvas.height;
  shadeAcross(ctx, 0, 0, w, h, "#202326", "#0c0d0f");
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.fillRect(0, 0, Math.max(1, w * 0.04), h);
  // switch and light
  const s = w * 0.4;
  ctx.fillStyle = "#050607";
  ctx.fillRect(w / 2 - s * 0.7, w * 0.4, s * 1.4, s * 1.4);
  shade(ctx, w / 2 - s / 2, w * 0.4 + s * 0.2, s, s, "#ff6a55", "#d92a17");
  ctx.fillStyle = "#050607";
  ctx.fillRect(w / 2 - s * 0.5, w * 1.24, s, s);
  ctx.fillStyle = "#3be477";
  ctx.fillRect(w / 2 - s * 0.32, w * 1.24 + s * 0.18, s * 0.64, s * 0.64);
  // sockets
  const first = w * 2;
  const last = h - w * 1.2;
  const size = w * 0.72;
  const count = Math.max(1, Math.floor((last - first) / (w * 1.12)));
  const pitch = (last - first) / count;
  for (let k = 0; k < count; k++) outlet(ctx, (w - size) / 2, first + k * pitch, size, size);
  return canvas;
}

const PICTURES = new Map<string, string>();
function picture(key: string, draw: () => HTMLCanvasElement): string {
  let url = PICTURES.get(key);
  if (!url) {
    if (PICTURES.size >= 600) PICTURES.clear(); // a few racks' worth; drawn again when needed
    url = draw().toDataURL();
    PICTURES.set(key, url);
  }
  return url;
}

/** Front or rear panel, drawn for a place of `width` × `height` so nothing is stretched. A planned item gets a pale one. */
export function platePicture(plate: Plate & { status?: string }, rear: boolean, width: number, height: number): string {
  const planned = plate.status === "planned";
  const look = planned ? "planned" : `${plate.itemClass}|${plate.itemClass === "passive" ? passiveKind(plate) : ""}|${plate.id}|${rear}`;
  return picture(`${look}|${plate.ruHeight}|${width}x${height}`, () => {
    const { canvas, ctx } = makeCanvas(width * 4, height * 4);
    if (planned) drawPlanned(ctx, 0, 0, canvas.width, canvas.height, canvas.height / Math.max(1, plate.ruHeight));
    else if (rear) drawRear(ctx, 0, 0, canvas.width, canvas.height, plate);
    else drawFront(ctx, 0, 0, canvas.width, canvas.height, plate);
    return canvas;
  });
}

export function powerStripPicture(width: number, height: number): string {
  return picture(`strip|${width}x${height}`, () => powerStripCanvas(width * 4, height * 4));
}
