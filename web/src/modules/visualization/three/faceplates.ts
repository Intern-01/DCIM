import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three";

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
export function seeded(seed: number): () => number {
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

export function shadeAcross(ctx: Ctx, x: number, y: number, w: number, h: number, left: string, right: string) {
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, left);
  g.addColorStop(1, right);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

/** A lamp: lit ones glow. `color` is a six-digit hex colour. */
export function lamp(ctx: Ctx, x: number, y: number, r: number, color: string, on = true) {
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

// ---- device fronts, after the developer's picture: black textured metal, screwed ears, white labels, grey carriers

let grainTile: HTMLCanvasElement | null = null;
/** Fine grain of painted metal. */
function grain(ctx: Ctx, x: number, y: number, w: number, h: number) {
  if (!grainTile) {
    const made = makeCanvas(128, 128);
    const rand = seeded(11);
    for (let k = 0; k < 5200; k++) {
      made.ctx.fillStyle = rand() < 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.16)";
      made.ctx.fillRect(Math.floor(rand() * 128), Math.floor(rand() * 128), 1, 1);
    }
    grainTile = made.canvas;
  }
  const pattern = ctx.createPattern(grainTile, "repeat");
  if (!pattern) return;
  ctx.fillStyle = pattern;
  ctx.fillRect(x, y, w, h);
}

/** A part standing out of the panel: rounded, dark around it, lit along its top and left edge. */
function raised(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, top: string, bottom: string, light = 0.22) {
  const line = Math.max(1, r * 0.35);
  ctx.fillStyle = "rgba(0,0,0,0.75)";
  ctx.beginPath();
  ctx.roundRect(x - line, y - line, w + line * 2, h + line * 2.6, r + line);
  ctx.fill();
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.fillStyle = `rgba(255,255,255,${light})`;
  ctx.fillRect(x + r, y, w - r * 2, line * 0.7);
  ctx.fillStyle = `rgba(255,255,255,${light * 0.5})`;
  ctx.fillRect(x, y + r, line * 0.7, h - r * 2);
}

/** A flat place let into the panel. */
function sunken(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string) {
  const line = Math.max(1, r * 0.35);
  ctx.fillStyle = "rgba(255,255,255,0.13)";
  ctx.beginPath();
  ctx.roundRect(x, y + line * 0.8, w, h, r);
  ctx.fill();
  ctx.fillStyle = "#08090a";
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x + line, y + line * 1.5, w - line * 2, h - line * 2.2, r * 0.8);
  ctx.fill();
}

/** Round holes in staggered rows, each with a lit lower rim. */
function holes(ctx: Ctx, x: number, y: number, w: number, h: number, pitch: number, size = 0.36) {
  const p = Math.max(pitch, 3);
  const r = p * size;
  const cols = Math.max(1, Math.floor((w - p * 0.5) / p));
  const rows = Math.max(1, Math.floor(h / (p * 0.87)));
  const x0 = x + (w - (cols - 0.5) * p) / 2;
  const y0 = y + (h - (rows - 1) * p * 0.87) / 2;
  for (const [shift, color] of [[p * 0.09, "rgba(255,255,255,0.16)"], [0, "#040505"]] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let row = 0; row < rows; row++) {
      for (let c = 0; c < cols; c++) {
        const cx = x0 + c * p + (row % 2 ? p / 2 : 0);
        const cy = y0 + row * p * 0.87 + shift;
        ctx.moveTo(cx + r, cy);
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }
}

/** Steel screw with a star socket. */
function screw(ctx: Ctx, cx: number, cy: number, r: number) {
  ctx.fillStyle = "#060707";
  ctx.beginPath();
  ctx.arc(cx, cy + r * 0.12, r * 1.3, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
  g.addColorStop(0, "#f4f5f6");
  g.addColorStop(0.7, "#b4b9bd");
  g.addColorStop(1, "#7a8085");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#2b2f33";
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = (k * Math.PI) / 5 - Math.PI / 2;
    const at = r * (k % 2 ? 0.26 : 0.56);
    ctx.lineTo(cx + Math.cos(a) * at, cy + Math.sin(a) * at);
  }
  ctx.closePath();
  ctx.fill();
}

const EAR = 0.034;
/** Where the drives or ports start and end, as a share of the width. */
const FROM = 0.157;
const TO = 0.866;

/** Panel of a device: ears with two screws for each U, and the black front between them. */
function chassis(ctx: Ctx, x: number, y: number, w: number, h: number, unit: number) {
  const ear = w * EAR;
  const gap = unit * 0.02;
  ctx.fillStyle = "#050606";
  ctx.fillRect(x, y, w, h);
  for (const ex of [x, x + w - ear]) {
    raised(ctx, ex + gap, y + gap, ear - gap * 2, h - gap * 2, unit * 0.04, "#34373a", "#212325", 0.25);
    for (let sy = y; sy < y + h - unit * 0.5; sy += unit) for (const f of [0.23, 0.77]) screw(ctx, ex + ear / 2, sy + f * unit, unit * 0.082);
  }
  raised(ctx, x + ear + gap, y + gap, w - ear * 2 - gap * 2, h - gap * 2, unit * 0.045, "#2d3032", "#1d1f21", 0.28);
  if (unit >= 40) grain(ctx, x + gap, y + gap, w - gap * 2, h - gap * 2);
}

/** White label with the item's name. */
function assetTag(ctx: Ctx, x: number, y: number, w: number, unit: number, text: string) {
  if (!text) return;
  const h = unit * 0.34;
  ctx.fillStyle = "rgba(0,0,0,0.7)";
  ctx.beginPath();
  ctx.roundRect(x - unit * 0.012, y - unit * 0.008, w + unit * 0.024, h + unit * 0.03, unit * 0.045);
  ctx.fill();
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, "#f3f4f5");
  g.addColorStop(1, "#d6d9db");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, unit * 0.035);
  ctx.fill();
  ctx.fillStyle = "#15181a";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let size = h * 0.66;
  ctx.font = `600 ${size}px ${FONT}`;
  const width = ctx.measureText(text).width;
  if (width > w * 0.9) {
    size = (size * w * 0.9) / width;
    ctx.font = `600 ${size}px ${FONT}`;
  }
  ctx.fillText(text, x + w / 2, y + h / 2 + size * 0.05);
}

const TAG_X = 0.0515;
const TAG_W = 0.097;

/** One place for a drive. An empty one is closed by a plain or a punched cover. */
function driveBay(ctx: Ctx, x: number, y: number, w: number, h: number, unit: number, rand: () => number, filled: boolean, activity: string) {
  const r = unit * 0.03;
  const pitch = unit * 0.062;
  const tall = h > w * 1.4;
  const wide = w > h * 1.4;
  if (!filled) {
    sunken(ctx, x, y, w, h, r, "#191b1d");
    if (tall || rand() < 0.35) holes(ctx, x + unit * 0.03, y + unit * 0.04, w - unit * 0.06, h - unit * 0.08, pitch, 0.38);
    return;
  }
  const active = rand() < 0.95;
  const fault = rand() < 0.03;
  const led = Math.max(1, unit * 0.032);
  ctx.fillStyle = "#070808";
  ctx.fillRect(x, y, w, h);
  const i = unit * 0.022;
  raised(ctx, x + i, y + i, w - i * 2, h - i * 2, r, "#4a4d50", "#303336", 0.3);
  if (tall) {
    // status lights at the top, latch at the bottom
    raised(ctx, x + i, y + i, w - i * 2, unit * 0.22, r, "#3d4043", "#2c2f31", 0.3);
    lamp(ctx, x + w * 0.27, y + unit * 0.14, led, activity, active);
    if (fault) lamp(ctx, x + w * 0.68, y + unit * 0.14, led, "#f5a623");
    holes(ctx, x + w * 0.12, y + unit * 0.3, w * 0.76, h - unit * 0.68, pitch);
    raised(ctx, x + i, y + h - unit * 0.33, w - i * 2, unit * 0.33 - i, r, "#686c70", "#4b4f53", 0.4);
    sunken(ctx, x + w * 0.36, y + h - unit * 0.28, w * 0.28, unit * 0.11, r * 0.5, "#56595d");
    return;
  }
  // handle at the right
  const handle = wide ? unit * 0.24 : w * 0.2;
  const hx = x + w - i - handle - unit * 0.03;
  raised(ctx, hx, y + i * 1.4, handle, h - i * 2.8, r, "#74787c", "#4c5054", 0.45);
  if (!wide) sunken(ctx, hx + handle * 0.12, y + h * 0.42, handle * 0.76, h * 0.42, r * 0.5, "#54585c");
  const lx = x + unit * (wide ? 0.11 : 0.1);
  if (wide) {
    lamp(ctx, lx, y + h * 0.28, led, activity, active);
    if (fault) lamp(ctx, lx, y + h * 0.7, led, "#f5a623");
    else sunken(ctx, lx - unit * 0.025, y + h * 0.48, unit * 0.05, h * 0.34, r * 0.4, "#1a1c1e");
    holes(ctx, x + unit * 0.19, y + h * 0.16, hx - x - unit * 0.24, h * 0.68, pitch);
  } else {
    lamp(ctx, lx, y + unit * 0.14, led, activity, active);
    holes(ctx, x + unit * 0.06, y + h * 0.26, hx - x - unit * 0.1, h * 0.56, unit * 0.08);
  }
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

/** Power button with its lit ring. */
function powerButton(ctx: Ctx, cx: number, cy: number, r: number) {
  ctx.fillStyle = "#0b0c0d";
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#b9bec2";
  ctx.lineWidth = Math.max(1, r * 0.13);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "#5fe04a";
  ctx.lineWidth = Math.max(1, r * 0.14);
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.36, -Math.PI * 0.32, Math.PI * 1.32);
  ctx.stroke();
  ctx.fillStyle = "#5fe04a";
  ctx.fillRect(cx - r * 0.06, cy - r * 0.46, r * 0.12, r * 0.4);
}

function drawComputer(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate, rand: () => number, tag: boolean, kind: "server" | "storage") {
  const u = p.ruHeight;
  const unit = h / u;
  chassis(ctx, x, y, w, h, unit);
  if (tag) assetTag(ctx, x + w * TAG_X, y + unit * 0.12, w * TAG_W, unit, p.name);
  // health lamps: under the label in 1U, at the bottom in anything taller
  const led = unit * 0.036;
  const lit = rand() < 0.75;
  lamp(ctx, x + w * 0.0625, y + (u > 1 ? h - unit * 0.24 : unit * 0.64), led, "#58e035");
  lamp(ctx, x + w * (u > 1 ? 0.0815 : 0.0625), y + (u > 1 ? h - unit * 0.24 : unit * 0.81), led, "#2f9bff", lit);

  // power button and two USB ports
  powerButton(ctx, x + w * 0.905, y + unit * 0.48, unit * 0.15);
  if (kind === "server") for (const f of [0.34, 0.57]) sunken(ctx, x + w * 0.936, y + unit * f, w * 0.026, unit * 0.055, unit * 0.025, "#c3c7ca");

  // drives
  const { rows, cols } = bayLayout(kind, u, rand());
  const bx = x + w * FROM;
  const bw = w * (TO - FROM);
  const by = y + unit * 0.075;
  const bh = h - unit * 0.15;
  sunken(ctx, bx, by, bw, bh, unit * 0.03, "#0e0f10");
  const pad = unit * 0.03;
  const gap = unit * 0.03;
  const each = (bw - pad * 2 - gap * (cols - 1)) / cols;
  const tall = (bh - pad * 2 - gap * (rows - 1)) / rows;
  const fill = kind === "storage" ? 0.96 : 0.82;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) driveBay(ctx, bx + pad + c * (each + gap), by + pad + r * (tall + gap), each, tall, unit, rand, rand() < fill, kind === "storage" ? "#2f9bff" : "#58e035");
  }
}

/** Network socket in its frame. */
function socket(ctx: Ctx, x: number, y: number, w: number, h: number, unit: number) {
  const r = unit * 0.014;
  raised(ctx, x, y, w, h, r, "#54585b", "#3a3d40", 0.35);
  const bx = Math.max(1, w * 0.17);
  ctx.fillStyle = "#1d1f21";
  ctx.fillRect(x + bx * 0.7, y + h * 0.12, w - bx * 1.4, h * 0.74);
  shade(ctx, x + bx, y + h * 0.17, w - bx * 2, h * 0.62, "#020303", "#101213");
}

function networkPort(ctx: Ctx, x: number, y: number, w: number, h: number, unit: number, upper: boolean, rand: () => number) {
  const light = h * 0.17;
  socket(ctx, x, upper ? y + light : y, w, h - light, unit);
  const ly = upper ? y : y + h - light * 0.7;
  const linked = rand() < 0.62;
  ctx.fillStyle = linked ? "#58e035" : "#1b2219";
  ctx.fillRect(x + w * 0.1, ly, w * 0.3, light * 0.62);
  ctx.fillStyle = linked && rand() < 0.2 ? "#f5a623" : "#25221a";
  ctx.fillRect(x + w * 0.6, ly, w * 0.3, light * 0.62);
}

function drawNetwork(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate, rand: () => number, tag: boolean) {
  const u = p.ruHeight;
  const unit = h / u;
  chassis(ctx, x, y, w, h, unit);
  if (tag) assetTag(ctx, x + w * TAG_X, y + unit * 0.12, w * TAG_W, unit, p.name);
  for (let k = 0; k < 3; k++) lamp(ctx, x + w * (0.0625 + k * 0.016), y + unit * 0.72, unit * 0.034, k === 2 && rand() < 0.1 ? "#f5a623" : "#58e035");
  // console port
  socket(ctx, x + w * 0.119, y + unit * 0.58, w * 0.026, unit * 0.28, unit);

  // 24 ports across, two rows for each U, in blocks of six
  const px = x + w * FROM;
  const right = x + w * 0.848;
  const blockGap = w * 0.011;
  const cell = (right - px - blockGap * 3) / 24;
  const rowH = unit * 0.4;
  for (let r = 0; r < u * 2; r++) {
    const ry = y + Math.floor(r / 2) * unit + unit * (r % 2 ? 0.52 : 0.08);
    for (let c = 0; c < 24; c++) networkPort(ctx, px + c * cell + Math.floor(c / 6) * blockGap, ry, cell * 0.92, rowH, unit, r % 2 === 0, rand);
  }
  // uplink cages
  for (let r = 0; r < u * 2; r++) {
    for (let c = 0; c < 2; c++) {
      const cy = y + Math.floor(r / 2) * unit + unit * (r % 2 ? 0.54 : 0.14);
      raised(ctx, x + w * (0.862 + c * 0.05), cy, w * 0.044, unit * 0.32, unit * 0.015, "#a9aeb2", "#7b8084", 0.5);
      ctx.fillStyle = rand() < 0.5 ? "#070808" : "#34383b";
      ctx.fillRect(x + w * (0.862 + c * 0.05) + w * 0.004, cy + unit * 0.05, w * 0.036, unit * 0.22);
    }
  }
}

/** Patch panel: four blocks of six sockets for each U, with a writing strip over each block. */
function drawPatchPanel(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate, tag: boolean) {
  const unit = h / p.ruHeight;
  chassis(ctx, x, y, w, h, unit);
  if (tag) assetTag(ctx, x + w * 0.0435, y + unit * 0.31, w * 0.103, unit, p.name);
  const block = w * 0.183;
  for (let row = 0; row < p.ruHeight; row++) {
    const ry = y + row * unit;
    for (let b = 0; b < 4; b++) {
      const bx = x + w * (FROM + b * 0.2035);
      raised(ctx, bx, ry + unit * 0.11, block, unit * 0.17, unit * 0.012, "#eceeef", "#cfd2d4", 0.6);
      ctx.fillStyle = "#0a0b0c";
      ctx.fillRect(bx - unit * 0.01, ry + unit * 0.36, block + unit * 0.02, unit * 0.52);
      const cell = block / 6;
      for (let c = 0; c < 6; c++) socket(ctx, bx + c * cell + cell * 0.04, ry + unit * 0.385, cell * 0.92, unit * 0.46, unit);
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

/** Dark display of a power strip. It shows no figure: a made-up one could pass for a reading. */
export function blankDisplay(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = "#050506";
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  ctx.fillStyle = "#2a0b09";
  ctx.fillRect(x, y, w, h);
}

function drawPowerStrip(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate, tag: boolean) {
  const unit = h / p.ruHeight;
  chassis(ctx, x, y, w, h, unit);
  if (tag) assetTag(ctx, x + w * TAG_X, y + unit * 0.12, w * TAG_W, unit, p.name);
  blankDisplay(ctx, x + w * 0.06, y + h - unit * 0.44, unit * 0.82, unit * 0.3);
  const count = 10;
  const cell = (w * 0.8) / count;
  for (let row = 0; row < p.ruHeight; row++) {
    for (let c = 0; c < count; c++) outlet(ctx, x + w * FROM + c * cell + cell * 0.12, y + row * unit + unit * 0.14, cell * 0.76, unit * 0.72, c < count / 2 ? "#2b2f33" : "#3a3320");
  }
}

function drawUps(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate, rand: () => number, tag: boolean) {
  const unit = h / p.ruHeight;
  chassis(ctx, x, y, w, h, unit);
  if (tag) assetTag(ctx, x + w * TAG_X, y + unit * 0.12, w * TAG_W, unit, p.name);
  const dw = Math.min(w * 0.22, unit * 2.4);
  const dh = Math.min(h - unit * 0.3, unit * 1.2);
  const dx = x + w / 2 - dw / 2;
  const dy = y + (h - dh) / 2;
  const top = y + unit * 0.12;
  holes(ctx, x + w * FROM, top, dx - x - w * FROM - unit * 0.2, h - unit * 0.24, unit * 0.075);
  holes(ctx, dx + dw + unit * 0.2, top, x + w * 0.88 - dx - dw - unit * 0.2, h - unit * 0.24, unit * 0.075);
  sunken(ctx, dx - unit * 0.06, dy - unit * 0.05, dw + unit * 0.12, dh + unit * 0.1, unit * 0.04, "#0b0c0d");
  shade(ctx, dx, dy, dw, dh * 0.7, "#123a63", "#0b2443");
  ctx.fillStyle = "#8fd0ff";
  const lit = 3 + Math.floor(rand() * 4);
  for (let k = 0; k < 6; k++) {
    ctx.globalAlpha = k < lit ? 1 : 0.2;
    ctx.fillRect(dx + dw * (0.08 + k * 0.145), dy + dh * 0.14, dw * 0.1, dh * 0.4);
  }
  ctx.globalAlpha = 1;
  for (let k = 0; k < 4; k++) {
    ctx.fillStyle = "#5d6165";
    ctx.beginPath();
    ctx.arc(dx + dw * (0.14 + k * 0.24), dy + dh * 0.87, Math.min(dh * 0.09, dw * 0.06), 0, Math.PI * 2);
    ctx.fill();
  }
  powerButton(ctx, x + w * 0.92, y + unit * 0.48, unit * 0.15);
}

function drawBlank(ctx: Ctx, x: number, y: number, w: number, h: number, p: Plate, tag: boolean) {
  const unit = h / p.ruHeight;
  chassis(ctx, x, y, w, h, unit);
  if (tag) assetTag(ctx, x + w * 0.0435, y + unit * 0.31, w * 0.103, unit, p.name);
  holes(ctx, x + w * FROM, y + unit * 0.16, w * 0.795, h - unit * 0.32, unit * 0.085, 0.34);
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
  else if (p.itemClass === "rack_pdu") drawPowerStrip(ctx, x, y, w, h, p, tag);
  else if (p.itemClass === "ups") drawUps(ctx, x, y, w, h, p, rand, tag);
  else drawBlank(ctx, x, y, w, h, p, tag);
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
  return finish(plateCanvas(plate, 2800, true));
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
    canvas = plateCanvas({ ...plate, id: plate.id % 6 }, 900, false);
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

/** Vertical power strip (0U): dark display at the top, outlets down its length. */
export function powerStripTexture(lengthM: number, widthM: number): CanvasTexture {
  const scale = 1000;
  const { canvas, ctx } = makeCanvas(widthM * scale, lengthM * scale);
  const w = canvas.width;
  const h = canvas.height;
  shadeAcross(ctx, 0, 0, w, h, "#1d2023", "#0e0f11");
  blankDisplay(ctx, w * 0.14, w * 0.5, w * 0.72, w * 0.5);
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
