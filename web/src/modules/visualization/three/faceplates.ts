import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three";

import { classColor } from "@/shared/itemClasses";

import { U_HEIGHT_M } from "../scene3d";

/** Width of a 19-inch front panel, ears included. */
export const PANEL_WIDTH_M = 0.4826;

const FONT = '"Segoe UI", "Open Sans", "Helvetica Neue", Helvetica, Arial, sans-serif';

export type Ctx = CanvasRenderingContext2D;

/** What a front or rear panel is drawn from. */
export interface Plate {
  id: number;
  name: string;
  itemClass: string;
  ruHeight: number;
}

/** A plate at its place in a rack. */
export interface MountedPlate extends Plate {
  uPosition: number | null;
  face: "front" | "back" | "both" | null;
  status: string;
}

/** Repeatable random numbers from an item id, so an item looks the same every time it is drawn. */
function seeded(seed: number): () => number {
  let a = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shade(ctx: Ctx, x: number, y: number, w: number, h: number, top: string, bottom: string) {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

function shadeAcross(ctx: Ctx, x: number, y: number, w: number, h: number, left: string, right: string) {
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, left);
  g.addColorStop(1, right);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

/** A lamp: lit ones glow. `color` is a six-digit hex colour. */
function lamp(ctx: Ctx, x: number, y: number, r: number, color: string, on = true) {
  if (on) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.6);
    g.addColorStop(0, `${color}aa`);
    g.addColorStop(1, `${color}00`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r * 2.6, y - r * 2.6, r * 5.2, r * 5.2);
  }
  ctx.fillStyle = on ? color : "#262a2e";
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  if (on) {
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.beginPath();
    ctx.arc(x - r * 0.25, y - r * 0.25, r * 0.38, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Perforated sheet: staggered holes. */
function perforate(ctx: Ctx, x: number, y: number, w: number, h: number, pitch: number, color = "rgba(0,0,0,0.6)") {
  const p = Math.max(pitch, 3);
  const s = p * 0.52;
  ctx.fillStyle = color;
  let row = 0;
  for (let py = y + p * 0.3; py + s <= y + h; py += p * 0.9, row++) {
    for (let px = x + p * 0.3 + (row % 2 ? p / 2 : 0); px + s <= x + w; px += p) ctx.fillRect(px, py, s, s);
  }
}

/** Horizontal slats (louvres, grilles). */
export function slats(ctx: Ctx, x: number, y: number, w: number, h: number, pitch: number, dark = "rgba(0,0,0,0.55)", lightEdge = "rgba(255,255,255,0.12)") {
  const p = Math.max(pitch, 3);
  for (let py = y; py + p * 0.55 <= y + h; py += p) {
    ctx.fillStyle = dark;
    ctx.fillRect(x, py, w, p * 0.55);
    ctx.fillStyle = lightEdge;
    ctx.fillRect(x, py + p * 0.55, w, Math.max(1, p * 0.12));
  }
}

/** Mounting ears with their screws. Returns the ear width. */
function ears(ctx: Ctx, x: number, y: number, w: number, h: number, u: number, steel = false): number {
  const ear = w * 0.034;
  const unit = h / u;
  for (const ex of [x, x + w - ear]) {
    shade(ctx, ex, y, ear, h, steel ? "#c9ced3" : "#3a3f45", steel ? "#8d949b" : "#1e2125");
    for (let i = 0; i < u; i++) {
      for (const f of [0.24, 0.76]) {
        const cy = y + (i + f) * unit;
        const r = ear * 0.27;
        ctx.fillStyle = "#0c0d0e";
        ctx.beginPath();
        ctx.arc(ex + ear / 2, cy, r * 1.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#aeb4ba";
        ctx.beginPath();
        ctx.arc(ex + ear / 2, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#4d535a";
        ctx.fillRect(ex + ear / 2 - r * 0.7, cy - r * 0.14, r * 1.4, r * 0.28);
      }
    }
  }
  return ear;
}

/** White asset label with the item name. */
function assetTag(ctx: Ctx, x: number, y: number, w: number, h: number, text: string) {
  if (!text || w < 12 || h < 6) return;
  ctx.fillStyle = "#eef0f2";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#14191e";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let size = h * 0.74;
  ctx.font = `700 ${size}px ${FONT}`;
  const width = ctx.measureText(text).width;
  if (width > w * 0.92) {
    size = (size * w * 0.92) / width;
    ctx.font = `700 ${size}px ${FONT}`;
  }
  ctx.fillText(text, x + w / 2, y + h / 2 + size * 0.04);
}

/** One drive carrier. Tall bays hold the drive on its side. */
function driveBay(ctx: Ctx, x: number, y: number, w: number, h: number, rand: () => number, filled: boolean, activity: string) {
  ctx.fillStyle = "#050506";
  ctx.fillRect(x, y, w, h);
  const inset = Math.max(1, Math.min(w, h) * 0.05);
  const fx = x + inset;
  const fy = y + inset;
  const fw = w - inset * 2;
  const fh = h - inset * 2;
  if (!filled) {
    shade(ctx, fx, fy, fw, fh, "#1b1e21", "#131517");
    return;
  }
  shade(ctx, fx, fy, fw, fh, "#444a51", "#2b2f34");
  const tall = fh > fw * 1.2;
  if (tall) {
    perforate(ctx, fx + fw * 0.12, fy + fh * 0.2, fw * 0.76, fh * 0.56, fw * 0.24);
    shade(ctx, fx, fy + fh * 0.82, fw, fh * 0.18, "#666c74", "#454a51");
    lamp(ctx, fx + fw * 0.3, fy + fh * 0.09, Math.max(1, fw * 0.11), activity, rand() < 0.9);
    lamp(ctx, fx + fw * 0.7, fy + fh * 0.09, Math.max(1, fw * 0.11), "#f5a623", rand() < 0.04);
  } else {
    perforate(ctx, fx + fw * 0.1, fy + fh * 0.16, fw * 0.66, fh * 0.68, fh * 0.26);
    shadeAcross(ctx, fx + fw * 0.82, fy, fw * 0.18, fh, "#666c74", "#454a51");
    lamp(ctx, fx + fw * 0.045, fy + fh * 0.28, Math.max(1, fh * 0.09), activity, rand() < 0.9);
    lamp(ctx, fx + fw * 0.045, fy + fh * 0.72, Math.max(1, fh * 0.09), "#f5a623", rand() < 0.04);
  }
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.fillRect(fx, fy, fw, Math.max(1, inset * 0.6));
}

function bayLayout(kind: "server" | "storage", u: number, pick: number): { rows: number; cols: number } {
  if (kind === "storage") {
    if (u === 1) return { rows: 1, cols: 12 };
    if (u === 2) return pick < 0.5 ? { rows: 1, cols: 24 } : { rows: 3, cols: 4 };
    return { rows: Math.round(u * 1.5), cols: 4 };
  }
  if (u === 1) return { rows: 1, cols: 8 };
  if (u === 2) return pick < 0.5 ? { rows: 3, cols: 4 } : { rows: 1, cols: 16 };
  return { rows: Math.round(u * 1.5), cols: 4 };
}

function drawComputer(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate, rand: () => number, tag: boolean, kind: "server" | "storage") {
  const u = p.ruHeight;
  const unit = h / u;
  shade(ctx, x, y, w, h, kind === "storage" ? "#25282d" : "#2c3035", "#16181b");
  const ear = ears(ctx, x, y, w, h, u);
  const ix = x + ear;
  const iw = w - ear * 2;
  const pad = unit * 0.09;

  // information block: class stripe, asset label, health lamps
  const lw = iw * 0.13;
  ctx.fillStyle = classColor(p.itemClass);
  ctx.fillRect(ix + unit * 0.04, y + pad, unit * 0.06, h - pad * 2);
  if (tag) assetTag(ctx, ix + unit * 0.2, y + pad * 1.6, lw - unit * 0.32, unit * 0.34, p.name);
  lamp(ctx, ix + unit * 0.3, y + h - unit * 0.26, unit * 0.055, "#35d36b");
  lamp(ctx, ix + unit * 0.52, y + h - unit * 0.26, unit * 0.055, "#3aa0ff", rand() < 0.7);

  // control block: power button, ports
  const cw = unit * (kind === "storage" ? 0.7 : 1.2);
  const cx = ix + iw - cw;
  const by = y + Math.min(h / 2, unit * 0.5);
  ctx.strokeStyle = "#9aa1a8";
  ctx.lineWidth = Math.max(1, unit * 0.03);
  ctx.fillStyle = "#101214";
  ctx.beginPath();
  ctx.arc(cx + unit * 0.32, by, unit * 0.17, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  lamp(ctx, cx + unit * 0.32, by, unit * 0.06, "#35d36b");
  if (kind === "server") {
    for (const k of [0, 1]) {
      ctx.fillStyle = "#050506";
      ctx.fillRect(cx + unit * 0.66, y + unit * (0.24 + k * 0.3), unit * 0.34, unit * 0.15);
      ctx.fillStyle = "#cfd4d9";
      ctx.fillRect(cx + unit * 0.7, y + unit * (0.29 + k * 0.3), unit * 0.26, unit * 0.04);
    }
  }

  // drive bays
  const { rows, cols } = bayLayout(kind, u, rand());
  const bx = ix + lw;
  const bw = iw - lw - cw - pad;
  const gap = unit * 0.035;
  const bh = (h - pad * 2 - gap * (rows - 1)) / rows;
  const bwid = (bw - gap * (cols - 1)) / cols;
  const fill = kind === "storage" ? 0.96 : 0.8;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      driveBay(ctx, bx + c * (bwid + gap), y + pad + r * (bh + gap), bwid, bh, rand, rand() < fill, kind === "storage" ? "#3aa0ff" : "#35d36b");
    }
  }
}

function networkPort(ctx: Ctx, x: number, y: number, w: number, h: number, upper: boolean, rand: () => number) {
  const lh = h * 0.2;
  const py = upper ? y + lh : y;
  const ph = h - lh;
  ctx.fillStyle = "#8c939a";
  ctx.fillRect(x, py, w, ph);
  ctx.fillStyle = "#040405";
  ctx.fillRect(x + w * 0.09, py + ph * 0.1, w * 0.82, ph * 0.8);
  // latch notch
  ctx.fillRect(x + w * 0.32, upper ? py : py + ph * 0.86, w * 0.36, ph * 0.14);
  ctx.fillStyle = "#b99d4a";
  for (let k = 0; k < 4; k++) ctx.fillRect(x + w * (0.22 + k * 0.16), upper ? py + ph * 0.62 : py + ph * 0.14, Math.max(1, w * 0.06), ph * 0.22);
  const ly = upper ? y : y + ph + lh * 0.1;
  const linked = rand() < 0.62;
  ctx.fillStyle = linked ? "#3ee07a" : "#1c2a22";
  ctx.fillRect(x + w * 0.08, ly, w * 0.3, lh * 0.8);
  ctx.fillStyle = linked && rand() < 0.25 ? "#f5a623" : "#2a251a";
  ctx.fillRect(x + w * 0.62, ly, w * 0.3, lh * 0.8);
}

function drawNetwork(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate, rand: () => number, tag: boolean) {
  const u = p.ruHeight;
  const unit = h / u;
  shade(ctx, x, y, w, h, "#343a41", "#1d2125");
  const ear = ears(ctx, x, y, w, h, u);
  const ix = x + ear;
  const iw = w - ear * 2;
  const pad = unit * 0.1;

  const lw = iw * 0.13;
  ctx.fillStyle = classColor(p.itemClass);
  ctx.fillRect(ix + unit * 0.04, y + pad, unit * 0.06, h - pad * 2);
  if (tag) assetTag(ctx, ix + unit * 0.2, y + pad * 1.5, lw - unit * 0.32, unit * 0.32, p.name);
  for (let k = 0; k < 3; k++) lamp(ctx, ix + unit * (0.3 + k * 0.2), y + unit * 0.62, unit * 0.045, k === 2 && rand() < 0.1 ? "#f5a623" : "#35d36b");
  // console port
  ctx.fillStyle = "#6fb6d9";
  ctx.fillRect(ix + unit * 0.86, y + unit * 0.52, unit * 0.26, unit * 0.24);
  ctx.fillStyle = "#040405";
  ctx.fillRect(ix + unit * 0.9, y + unit * 0.56, unit * 0.18, unit * 0.16);

  // uplink cages
  const sw = unit * 1.5;
  const sx = ix + iw - sw;
  for (let row = 0; row < u * 2; row++) {
    for (let c = 0; c < 2; c++) {
      const cx = sx + c * unit * 0.72;
      const cy = y + pad + row * ((h - pad * 2) / (u * 2)) + unit * 0.03;
      ctx.fillStyle = "#b7bdc3";
      ctx.fillRect(cx, cy, unit * 0.62, unit * 0.32);
      ctx.fillStyle = rand() < 0.5 ? "#101214" : "#3b4046";
      ctx.fillRect(cx + unit * 0.04, cy + unit * 0.04, unit * 0.54, unit * 0.24);
    }
  }

  // access ports: 24 across, two rows per U, in blocks of six
  const px = ix + lw + unit * 0.1;
  const pw = iw - lw - sw - unit * 0.3;
  const cols = 24;
  const blockGap = unit * 0.16;
  const cell = (pw - blockGap * 3) / cols;
  const rowsTotal = u * 2;
  const rowH = (h - pad * 2) / rowsTotal;
  for (let r = 0; r < rowsTotal; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = px + c * cell + Math.floor(c / 6) * blockGap;
      networkPort(ctx, cx + cell * 0.07, y + pad + r * rowH + rowH * 0.05, cell * 0.86, rowH * 0.9, r % 2 === 0, rand);
    }
  }
}

function drawPatchPanel(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate, tag: boolean) {
  const u = p.ruHeight;
  const unit = h / u;
  shade(ctx, x, y, w, h, "#26292d", "#141618");
  const ear = ears(ctx, x, y, w, h, u);
  const ix = x + ear;
  const iw = w - ear * 2;
  const lw = iw * 0.13;
  if (tag) assetTag(ctx, ix + unit * 0.12, y + unit * 0.32, lw - unit * 0.24, unit * 0.34, p.name);
  const px = ix + lw;
  const pw = iw - lw - unit * 0.2;
  const blockGap = unit * 0.2;
  const cell = (pw - blockGap * 3) / 24;
  for (let row = 0; row < u; row++) {
    const ry = y + row * unit;
    for (let b = 0; b < 4; b++) {
      ctx.fillStyle = "#e6e9ec";
      ctx.fillRect(px + b * (cell * 6 + blockGap), ry + unit * 0.14, cell * 6 - cell * 0.1, unit * 0.16);
    }
    for (let c = 0; c < 24; c++) {
      const cx = px + c * cell + Math.floor(c / 6) * blockGap;
      ctx.fillStyle = "#3b4046";
      ctx.fillRect(cx + cell * 0.08, ry + unit * 0.4, cell * 0.8, unit * 0.44);
      ctx.fillStyle = "#040405";
      ctx.fillRect(cx + cell * 0.18, ry + unit * 0.46, cell * 0.6, unit * 0.32);
    }
  }
}

function outlet(ctx: Ctx, x: number, y: number, w: number, h: number, collar: string) {
  ctx.fillStyle = collar;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#0a0b0c";
  ctx.beginPath();
  ctx.moveTo(x + w * 0.1, y + h * 0.12);
  ctx.lineTo(x + w * 0.9, y + h * 0.12);
  ctx.lineTo(x + w * 0.9, y + h * 0.66);
  ctx.lineTo(x + w * 0.72, y + h * 0.9);
  ctx.lineTo(x + w * 0.28, y + h * 0.9);
  ctx.lineTo(x + w * 0.1, y + h * 0.66);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#6c7279";
  for (const fx of [0.26, 0.46, 0.66]) ctx.fillRect(x + w * fx, y + h * 0.34, w * 0.09, h * 0.3);
}

function readout(ctx: Ctx, x: number, y: number, w: number, h: number, text: string, color: string, back: string) {
  ctx.fillStyle = "#050506";
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  ctx.fillStyle = back;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${h * 0.7}px Consolas, "Courier New", monospace`;
  ctx.fillText(text, x + w / 2, y + h / 2 + h * 0.04, w * 0.9);
}

function drawPowerStrip(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate, rand: () => number, tag: boolean) {
  const u = p.ruHeight;
  const unit = h / u;
  shade(ctx, x, y, w, h, "#202326", "#101113");
  const ear = ears(ctx, x, y, w, h, u);
  const ix = x + ear;
  const iw = w - ear * 2;
  if (tag) assetTag(ctx, ix + unit * 0.12, y + unit * 0.1, iw * 0.12, unit * 0.3, p.name);
  readout(ctx, ix + unit * 0.2, y + h - unit * 0.48, unit * 0.9, unit * 0.34, (6 + rand() * 9).toFixed(1), "#ff5a4d", "#2a0b09");
  const ox = ix + iw * 0.18;
  const count = 10;
  const cell = (iw * 0.8) / count;
  for (let row = 0; row < u; row++) {
    for (let c = 0; c < count; c++) outlet(ctx, ox + c * cell + cell * 0.12, y + row * unit + unit * 0.14, cell * 0.76, unit * 0.72, c < count / 2 ? "#2b2f33" : "#3a3320");
  }
}

function drawUps(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate, rand: () => number, tag: boolean) {
  const u = p.ruHeight;
  const unit = h / u;
  shade(ctx, x, y, w, h, "#2a2e33", "#141618");
  const ear = ears(ctx, x, y, w, h, u);
  const ix = x + ear;
  const iw = w - ear * 2;
  const pad = unit * 0.14;
  const dw = Math.min(iw * 0.24, unit * 2.4);
  const dh = Math.min(h - pad * 2, unit * 1.2);
  const dx = ix + (iw - dw) / 2;
  const dy = y + (h - dh) / 2;
  slats(ctx, ix + unit * 0.2, y + pad, dx - ix - unit * 0.5, h - pad * 2, unit * 0.16);
  slats(ctx, dx + dw + unit * 0.3, y + pad, ix + iw - dx - dw - unit * 0.5, h - pad * 2, unit * 0.16);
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
  lamp(ctx, ix + iw - unit * 0.22, y + unit * 0.22, unit * 0.05, "#35d36b");
  if (tag) assetTag(ctx, ix + unit * 0.2, y + pad, unit * 1.4, unit * 0.32, p.name);
}

function drawBlank(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate, tag: boolean) {
  const u = p.ruHeight;
  const unit = h / u;
  shade(ctx, x, y, w, h, "#2a2e32", "#17191c");
  const ear = ears(ctx, x, y, w, h, u);
  const ix = x + ear;
  const iw = w - ear * 2;
  perforate(ctx, ix + iw * 0.2, y + unit * 0.16, iw * 0.76, h - unit * 0.32, unit * 0.1);
  if (tag) assetTag(ctx, ix + unit * 0.12, y + unit * 0.3, iw * 0.13, unit * 0.34, p.name);
}

/** Draws the front of a rack-mounted item into the given rectangle. `tag` adds the asset label with its name. */
export function drawFaceplate(ctx: Ctx, x: number, y: number, w: number, h: number, plate: Plate, tag: boolean) {
  const p = { ...plate, ruHeight: Math.max(1, Math.round(plate.ruHeight)) };
  const rand = seeded(p.id);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (p.itemClass === "server") drawComputer(ctx, x, y, w, h, p, rand, tag, "server");
  else if (p.itemClass === "storage") drawComputer(ctx, x, y, w, h, p, rand, tag, "storage");
  else if (p.itemClass === "network") drawNetwork(ctx, x, y, w, h, p, rand, tag);
  else if (p.itemClass === "passive") drawPatchPanel(ctx, x, y, w, h, p, tag);
  else if (p.itemClass === "rack_pdu") drawPowerStrip(ctx, x, y, w, h, p, rand, tag);
  else if (p.itemClass === "ups") drawUps(ctx, x, y, w, h, p, rand, tag);
  else drawBlank(ctx, x, y, w, h, p, tag);
  // bevel: light along the top edge, shadow along the bottom
  ctx.fillStyle = "rgba(255,255,255,0.2)";
  ctx.fillRect(x, y, w, Math.max(1, h * 0.012));
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.fillRect(x, y + h - Math.max(1, h * 0.02), w, Math.max(1, h * 0.02));
  ctx.restore();
}

function fanGrille(ctx: Ctx, cx: number, cy: number, r: number) {
  ctx.fillStyle = "#0b0c0d";
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#7d848b";
  ctx.lineWidth = Math.max(1, r * 0.07);
  for (const f of [0.95, 0.68, 0.4]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * f, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = "#3a3f45";
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.2, 0, Math.PI * 2);
  ctx.fill();
}

/** Draws the rear of a rack-mounted item: power supplies, fans and ports on bare steel. */
export function drawRear(ctx: Ctx, x: number, y: number, w: number, h: number, plate: Plate) {
  const u = Math.max(1, Math.round(plate.ruHeight));
  const unit = h / u;
  const rand = seeded(plate.id + 7919);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  shade(ctx, x, y, w, h, "#a4abb2", "#7a8188");
  const pad = unit * 0.1;
  if (plate.itemClass === "passive" || plate.itemClass === "rack_pdu") {
    perforate(ctx, x + w * 0.05, y + pad, w * 0.9, h - pad * 2, unit * 0.12, "rgba(0,0,0,0.35)");
    ctx.restore();
    return;
  }
  // power supplies on the right
  const supplies = 2;
  const sw = unit * 1.9;
  const sh = Math.min(unit * 0.84, h - pad * 2);
  for (let k = 0; k < supplies; k++) {
    const stacked = u >= 2;
    const sx = x + w - pad - sw - (stacked ? 0 : k * (sw + pad));
    const sy = y + pad + (stacked ? k * (sh + pad) : 0);
    shade(ctx, sx, sy, sw, sh, "#2b2f34", "#191b1e");
    fanGrille(ctx, sx + sh * 0.5, sy + sh * 0.5, sh * 0.4);
    ctx.fillStyle = "#050506";
    ctx.fillRect(sx + sw * 0.56, sy + sh * 0.22, sw * 0.3, sh * 0.56);
    ctx.fillStyle = "#8c939a";
    for (const f of [0.62, 0.7, 0.78]) ctx.fillRect(sx + sw * f, sy + sh * 0.38, sw * 0.03, sh * 0.24);
    lamp(ctx, sx + sw * 0.93, sy + sh * 0.2, unit * 0.045, "#35d36b");
  }
  const left = x + pad * 2;
  const room = w - pad * 4 - (u >= 2 ? sw : sw * 2 + pad);
  if (plate.itemClass === "network") {
    const fans = 4;
    for (let k = 0; k < fans; k++) fanGrille(ctx, left + (room / fans) * (k + 0.5), y + h / 2, Math.min(h * 0.4, room / fans / 2.4));
  } else {
    // network and management ports
    for (let k = 0; k < 4; k++) {
      ctx.fillStyle = "#cdd2d7";
      ctx.fillRect(left + k * unit * 0.36, y + h - pad - unit * 0.34, unit * 0.32, unit * 0.3);
      ctx.fillStyle = "#040405";
      ctx.fillRect(left + k * unit * 0.36 + unit * 0.04, y + h - pad - unit * 0.3, unit * 0.24, unit * 0.2);
      lamp(ctx, left + k * unit * 0.36 + unit * 0.08, y + h - pad - unit * 0.32, unit * 0.025, "#35d36b", rand() < 0.7);
    }
    ctx.fillStyle = "#2f6fd0";
    ctx.fillRect(left + unit * 1.6, y + h - pad - unit * 0.3, unit * 0.5, unit * 0.22);
    // expansion slots above the ports, or beside them in 1U
    const slotTop = y + pad;
    const slotH = u >= 2 ? h - pad * 3 - unit * 0.36 : 0;
    if (slotH > unit * 0.4) {
      const slots = Math.max(2, Math.round(slotH / (unit * 0.5)));
      const each = slotH / slots;
      for (let k = 0; k < slots; k++) {
        shade(ctx, left, slotTop + k * each + 1, room * 0.92, each - 2, "#d5dade", "#b3b9bf");
        perforate(ctx, left + room * 0.3, slotTop + k * each + each * 0.18, room * 0.58, each * 0.64, unit * 0.1, "rgba(0,0,0,0.5)");
      }
    } else {
      perforate(ctx, left + unit * 2.4, y + pad * 1.5, room - unit * 2.6, h - pad * 3, unit * 0.11, "rgba(0,0,0,0.5)");
    }
  }
  ctx.restore();
}

export function finish(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function makeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: Ctx } {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(2, Math.round(width));
  canvas.height = Math.max(2, Math.round(height));
  return { canvas, ctx: canvas.getContext("2d")! };
}

function plateCanvas(plate: Plate, pxPerM: number, tag: boolean, rear = false): HTMLCanvasElement {
  const u = Math.max(1, Math.round(plate.ruHeight));
  const { canvas, ctx } = makeCanvas(PANEL_WIDTH_M * pxPerM, u * U_HEIGHT_M * pxPerM);
  if (rear) drawRear(ctx, 0, 0, canvas.width, canvas.height, plate);
  else drawFaceplate(ctx, 0, 0, canvas.width, canvas.height, plate, tag);
  return canvas;
}

/** Front panel of a rack-mounted item, with its asset label. */
export function faceplateTexture(plate: Plate): CanvasTexture {
  return finish(plateCanvas(plate, 1800, true));
}

/** Rear panel of a rack-mounted item. */
export function rearTexture(plate: Plate): CanvasTexture {
  return finish(plateCanvas(plate, 900, false, true));
}

// Small unlabelled fronts for the room view; a few looks per class and height are enough there.
const SMALL_PLATES = new Map<string, HTMLCanvasElement>();
function smallPlate(plate: Plate): HTMLCanvasElement {
  const u = Math.max(1, Math.round(plate.ruHeight));
  const key = `${plate.itemClass}|${u}|${plate.id % 6}`;
  let canvas = SMALL_PLATES.get(key);
  if (!canvas) {
    canvas = plateCanvas({ ...plate, id: plate.id % 6, name: "" }, 900, false);
    SMALL_PLATES.set(key, canvas);
  }
  return canvas;
}

// The small fronts again, brought down once to the size a rack front needs. Scaling them anew for every rack is what makes a big room slow to open.
const FITTED_PLATES = new Map<string, HTMLCanvasElement>();
function fittedPlate(plate: Plate, width: number, height: number): HTMLCanvasElement {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const key = `${plate.itemClass}|${Math.max(1, Math.round(plate.ruHeight))}|${plate.id % 6}|${w}x${h}`;
  let canvas = FITTED_PLATES.get(key);
  if (!canvas) {
    const made = makeCanvas(w, h);
    made.ctx.imageSmoothingQuality = "high";
    made.ctx.drawImage(smallPlate(plate), 0, 0, w, h);
    canvas = made.canvas;
    FITTED_PLATES.set(key, canvas);
  }
  return canvas;
}

/** One U of a mounting rail: three square holes. Repeated up the rail. */
export function railTexture(totalU: number): CanvasTexture {
  const { canvas, ctx } = makeCanvas(48, 72);
  shadeAcross(ctx, 0, 0, 48, 72, "#8f969d", "#6c737a");
  ctx.fillStyle = "#0a0b0c";
  for (const f of [0.143, 0.5, 0.857]) ctx.fillRect(16, 72 * f - 7, 15, 14);
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.fillRect(0, 71, 48, 1);
  const texture = finish(canvas);
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(1, totalU);
  return texture;
}

/** U numbers for the front posts, U1 at the bottom. */
export function uNumbersTexture(totalU: number, widthM: number): CanvasTexture {
  const scale = 1300;
  const unit = U_HEIGHT_M * scale;
  const { canvas, ctx } = makeCanvas(widthM * scale, totalU * unit);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 ${unit * 0.5}px ${FONT}`;
  for (let u = 1; u <= totalU; u++) {
    const cy = canvas.height - (u - 0.5) * unit;
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fillRect(canvas.width * 0.18, cy + unit / 2 - 1, canvas.width * 0.64, 1);
    ctx.fillStyle = u % 5 === 0 || u === 1 ? "#ffffff" : "#a9b0b7";
    ctx.fillText(String(u), canvas.width / 2, cy + 1);
  }
  return finish(canvas);
}

/** Vertical power strip (0U): readout at the top, outlets down its length. */
export function powerStripTexture(lengthM: number, widthM: number, seed: number): CanvasTexture {
  const scale = 1000;
  const { canvas, ctx } = makeCanvas(widthM * scale, lengthM * scale);
  const w = canvas.width;
  const h = canvas.height;
  const rand = seeded(seed);
  shadeAcross(ctx, 0, 0, w, h, "#1d2023", "#0e0f11");
  readout(ctx, w * 0.14, w * 0.5, w * 0.72, w * 0.5, (6 + rand() * 9).toFixed(1), "#ff5a4d", "#2a0b09");
  lamp(ctx, w * 0.5, w * 1.4, w * 0.07, "#35d36b");
  const first = w * 2;
  const pitch = w * 1.05;
  const count = Math.floor((h - first - w) / pitch);
  const collars = ["#3a2020", "#3a3320", "#20283a"];
  for (let k = 0; k < count; k++) {
    outlet(ctx, w * 0.16, first + k * pitch, w * 0.68, pitch * 0.74, collars[Math.floor(k / Math.max(1, Math.ceil(count / 3))) % 3]!);
  }
  return finish(canvas);
}

/** Soft round shadow for the floor under a model. */
export function contactShadowTexture(): CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);
  const g = ctx.createRadialGradient(128, 128, 20, 128, 128, 128);
  g.addColorStop(0, "rgba(2,8,18,0.62)");
  g.addColorStop(0.55, "rgba(2,8,18,0.28)");
  g.addColorStop(1, "rgba(2,8,18,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return finish(canvas);
}

export interface RackFrontOptions {
  widthM: number;
  heightM: number;
  totalU: number;
  /** Rack contents; null while they load. */
  items: ReadonlyArray<MountedPlate> | null;
  /** Pixels per metre; rooms with very many racks are drawn a little coarser. */
  scale?: number;
}

/** Front of a rack in the room view: the open frame with its rails and the equipment at its U positions. */
export function rackFrontTexture({ widthM, heightM, totalU, items, scale = 440 }: RackFrontOptions): CanvasTexture {
  const { canvas, ctx } = makeCanvas(widthM * scale, heightM * scale);
  const W = canvas.width;
  const H = canvas.height;
  shade(ctx, 0, 0, W, H, "#26292d", "#131517");
  const units = Math.max(1, totalU);
  const unit = Math.min(U_HEIGHT_M, (heightM - 0.07) / units) * scale;
  const areaH = unit * units;
  const top = (H - areaH) * 0.45;
  const panel = Math.min(PANEL_WIDTH_M, widthM - 0.07) * scale;
  const px = (W - panel) / 2;

  // the inside of the rack, darker towards the top
  shade(ctx, px - 3, top - 2, panel + 6, areaH + 4, "#030304", "#0d0e10");
  // rails
  const rail = panel * 0.034;
  for (const rx of [px, px + panel - rail]) {
    shadeAcross(ctx, rx, top, rail, areaH, "#7f868d", "#565c63");
    ctx.fillStyle = "#0a0b0c";
    for (let u = 0; u < units; u++) ctx.fillRect(rx + rail * 0.3, top + u * unit + unit * 0.35, rail * 0.4, Math.max(1, unit * 0.3));
  }
  for (const item of items ?? []) {
    if (item.uPosition === null || item.face === "back") continue;
    const ru = Math.max(1, Math.round(item.ruHeight));
    const y = top + areaH - (item.uPosition - 1 + ru) * unit;
    ctx.globalAlpha = item.status === "installed" ? 1 : 0.4;
    ctx.drawImage(fittedPlate(item, panel, ru * unit - 1), Math.round(px), Math.round(y + 0.5));
  }
  ctx.globalAlpha = 1;
  // frame edges: a lit edge on the left post, a shadow under the roof
  ctx.fillStyle = "rgba(255,255,255,0.1)";
  ctx.fillRect(0, 0, Math.max(1, W * 0.012), H);
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.fillRect(px - 3, top - 2, panel + 6, Math.max(2, unit * 0.2));
  ctx.fillStyle = "#0a0b0c";
  ctx.fillRect(0, H - Math.max(2, H * 0.012), W, Math.max(2, H * 0.012));
  return finish(canvas);
}

/** Rear door of a rack: perforated sheet in a frame. The outside has a handle. */
export function rackDoorTexture(widthM: number, heightM: number, handle = true): CanvasTexture {
  const scale = 260;
  const { canvas, ctx } = makeCanvas(widthM * scale, heightM * scale);
  const W = canvas.width;
  const H = canvas.height;
  shade(ctx, 0, 0, W, H, "#24272b", "#141618");
  const m = W * 0.07;
  shade(ctx, m, m, W - m * 2, H - m * 2, "#1a1c1f", "#101113");
  perforate(ctx, m * 1.4, m * 1.4, W - m * 2.8, H - m * 2.8, 4, "rgba(0,0,0,0.55)");
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fillRect(m, m, W - m * 2, 1);
  if (handle) shade(ctx, W - m * 2.6, H * 0.44, m * 0.9, H * 0.12, "#b5bbc1", "#7d848b");
  return finish(canvas);
}

/** Body colour of floor-standing equipment, and whether its top needs dark lettering. */
export function equipmentPaint(itemClass: string): { body: string; lightBody: boolean } {
  if (itemClass === "cabinet") return { body: "#1c1e21", lightBody: false };
  if (itemClass === "ups") return { body: "#2c3035", lightBody: false };
  if (itemClass === "crac") return { body: "#9aa0a3", lightBody: true };
  if (itemClass === "floor_pdu") return { body: "#a9afb6", lightBody: true };
  if (itemClass === "generator") return { body: "#a09d90", lightBody: true };
  return { body: "#8b939b", lightBody: false };
}

/**
 * A raised floor seen from above: one concrete tile per grid tile, each a slightly different tone with faint mottling,
 * a worn edge and a dark joint. The same room always gets the same floor.
 */
export function floorTilesTexture(cols: number, rows: number): CanvasTexture {
  const px = Math.max(24, Math.min(96, Math.floor(2048 / Math.max(cols, rows))));
  const { canvas, ctx } = makeCanvas(cols * px, rows * px);
  const rand = seeded(cols * 131 + rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * px;
      const y = r * px;
      const tone = 0.965 + rand() * 0.05;
      ctx.fillStyle = `rgb(${Math.round(203 * tone)},${Math.round(198 * tone)},${Math.round(189 * tone)})`;
      ctx.fillRect(x, y, px, px);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, px, px);
      ctx.clip();
      for (let k = 0; k < 3; k++) {
        const bx = x + rand() * px;
        const by = y + rand() * px;
        const br = px * (0.25 + rand() * 0.45);
        const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        const ink = rand() < 0.5 ? "255,255,255" : "60,54,46";
        g.addColorStop(0, `rgba(${ink},0.035)`);
        g.addColorStop(1, `rgba(${ink},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(x, y, px, px);
      }
      for (let k = 0; k < 14; k++) {
        ctx.fillStyle = rand() < 0.5 ? "rgba(255,255,255,0.10)" : "rgba(40,36,30,0.10)";
        ctx.fillRect(x + rand() * px, y + rand() * px, 1, 1);
      }
      ctx.restore();
      ctx.fillStyle = "rgba(255,255,255,0.20)";
      ctx.fillRect(x + 1, y + 1, px - 2, 1);
      ctx.fillRect(x + 1, y + 1, 1, px - 2);
      ctx.fillStyle = "rgba(40,36,30,0.14)";
      ctx.fillRect(x + 1, y + px - 2, px - 2, 1);
      ctx.fillRect(x + px - 2, y + 1, 1, px - 2);
    }
  }
  const joint = Math.max(1, Math.round(px * 0.03));
  ctx.fillStyle = "rgba(74,69,61,0.72)";
  for (let c = 0; c <= cols; c++) ctx.fillRect(Math.min(canvas.width - joint, Math.max(0, c * px - joint / 2)), 0, joint, canvas.height);
  for (let r = 0; r <= rows; r++) ctx.fillRect(0, Math.min(canvas.height - joint, Math.max(0, r * px - joint / 2)), canvas.width, joint);
  return finish(canvas);
}

/** The soft dark patch where equipment meets the floor: darkest under the body, fading out past its edges. */
export function groundShadowTexture(): CanvasTexture {
  const size = 128;
  const { canvas, ctx } = makeCanvas(size, size);
  const steps = 22;
  for (let k = 0; k < steps; k++) {
    const inset = (k / steps) * size * 0.24;
    ctx.fillStyle = `rgba(8,10,14,${0.035 + 0.012 * k})`;
    ctx.fillRect(inset, inset, size - inset * 2, size - inset * 2);
  }
  return finish(canvas);
}

/** Side of a rack: a sheet-metal panel or two with a seam between them, a lit top edge and a kick strip at the floor. */
export function sideTexture(depthM: number, heightM: number): CanvasTexture {
  const scale = 220;
  const { canvas, ctx } = makeCanvas(depthM * scale, heightM * scale);
  const W = canvas.width;
  const H = canvas.height;
  const panels = Math.max(1, Math.round(depthM / 0.6));
  const pw = W / panels;
  shade(ctx, 0, 0, W, H, "#26292d", "#15171a");
  const inset = Math.max(2, W * 0.03);
  for (let p = 0; p < panels; p++) {
    const x = p * pw;
    ctx.strokeStyle = "rgba(0,0,0,0.5)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + inset, inset, pw - inset * 2, H - inset * 2 - H * 0.03);
    ctx.fillStyle = "rgba(255,255,255,0.07)";
    ctx.fillRect(x + inset + 1, inset + 1, pw - inset * 2 - 2, 1);
  }
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  for (let p = 1; p < panels; p++) ctx.fillRect(p * pw - 1, 0, 2, H);
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.fillRect(0, H - H * 0.03, W, H * 0.03);
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  ctx.fillRect(0, 0, W, Math.max(1, H * 0.005));
  return finish(canvas);
}
