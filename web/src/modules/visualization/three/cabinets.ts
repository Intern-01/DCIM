import type { CanvasTexture } from "three";

import { finish, makeCanvas, shade, slats } from "./faceplates";
import type { Ctx } from "./faceplates";

/** Paint of floor equipment. `top` and `bottom` are the same paint in drawn covers, which fall off a little towards the floor. */
export interface Finish {
  body: string;
  top: string;
  bottom: string;
  light: boolean;
  metal: number;
}
export const UPS_FINISH: Finish = { body: "#1b1d20", top: "#26292d", bottom: "#191b1e", light: false, metal: 0.35 };
export const PDU_FINISH: Finish = { body: "#959a9a", top: "#999e9e", bottom: "#8e9393", light: true, metal: 0.08 };
export const COOLING_FINISH: Finish = { body: "#868c8f", top: "#8a9093", bottom: "#7e8487", light: true, metal: 0.08 };
export const GENERATOR_FINISH: Finish = { body: "#918e80", top: "#959284", bottom: "#868376", light: true, metal: 0.08 };

const FONT = '"Segoe UI", "Open Sans", "Helvetica Neue", Helvetica, Arial, sans-serif';

/** Punched sheet: round holes in staggered rows, each with a lit lower rim. Drawn from one small tile, so it costs little at any size. */
function punched(ctx: Ctx, x: number, y: number, w: number, h: number, pitch: number, sheet: string, hole: string, rim: string) {
  const p = Math.max(5, Math.round(pitch));
  const row = Math.round(p * 0.87);
  const { canvas, ctx: t } = makeCanvas(p, row * 2);
  t.fillStyle = sheet;
  t.fillRect(0, 0, p, row * 2);
  const r = p * 0.36;
  const spots = [
    [p / 2, row / 2],
    [0, row * 1.5],
    [p, row * 1.5],
  ] as const;
  for (const [cx, cy] of spots) {
    t.fillStyle = rim;
    t.beginPath();
    t.arc(cx, cy + Math.max(0.6, p * 0.07), r, 0, Math.PI * 2);
    t.fill();
    t.fillStyle = hole;
    t.beginPath();
    t.arc(cx, cy, r, 0, Math.PI * 2);
    t.fill();
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = ctx.createPattern(canvas, "repeat")!;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/** A pressed-in field: dark along the top and left, lit along the bottom and right. */
function recess(ctx: Ctx, x: number, y: number, w: number, h: number, t: number, dark = 0.6, lit = 0.16) {
  ctx.fillStyle = `rgba(0,0,0,${dark})`;
  ctx.fillRect(x, y, w, t);
  ctx.fillRect(x, y, t, h);
  ctx.fillStyle = `rgba(255,255,255,${lit})`;
  ctx.fillRect(x, y + h - t * 0.6, w, t * 0.6);
  ctx.fillRect(x + w - t * 0.6, y, t * 0.6, h);
}

/** Door of the UPS: punched steel in a folded frame. A band at `band` (metres from the top, height) stays solid for the display. */
export function upsDoorTexture(widthM: number, heightM: number, scale: number, band?: { top: number; height: number }): CanvasTexture {
  const { canvas, ctx } = makeCanvas(widthM * scale, heightM * scale);
  const W = canvas.width;
  const H = canvas.height;
  shade(ctx, 0, 0, W, H, "#26292d", "#191b1e");
  const m = 0.042 * scale;
  const field = (y: number, h: number) => {
    punched(ctx, m, y, W - m * 2, h, 0.0095 * scale, "#24272b", "#020203", "rgba(255,255,255,0.13)");
    // what lies behind the sheet is darker towards the top
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, "rgba(0,0,0,0.42)");
    g.addColorStop(0.18, "rgba(0,0,0,0.1)");
    g.addColorStop(1, "rgba(0,0,0,0.22)");
    ctx.fillStyle = g;
    ctx.fillRect(m, y, W - m * 2, h);
    recess(ctx, m, y, W - m * 2, h, Math.max(1, 0.003 * scale));
  };
  if (band) {
    const top = band.top * scale;
    const bottom = top + band.height * scale;
    if (top - m > m) field(m, top - m);
    field(bottom, H - m - bottom);
  } else field(m, H - m * 2);
  return finish(canvas);
}

/** Touch screen of the UPS: the power path from mains to load with the bypass above it. No figures, as the live ones are beside the drawing. */
export function upsScreenTexture(): CanvasTexture {
  const { canvas, ctx } = makeCanvas(640, 400);
  shade(ctx, 0, 0, 640, 400, "#16202b", "#0d141c");
  ctx.fillStyle = "#1f2d3b";
  ctx.fillRect(0, 0, 640, 44);
  ctx.fillRect(0, 352, 640, 48);
  ctx.font = `600 20px ${FONT}`;
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#d4dee8";
  ctx.textAlign = "left";
  ctx.fillText("System overview", 18, 23);
  ctx.textAlign = "center";
  for (const [i, name] of ["Home", "Status", "Events", "Service"].entries()) {
    ctx.fillStyle = i === 0 ? "#34516b" : "#263645";
    ctx.fillRect(12 + i * 156, 360, 148, 32);
    ctx.fillStyle = "#d4dee8";
    ctx.font = `500 16px ${FONT}`;
    ctx.fillText(name, 86 + i * 156, 377);
  }
  const line = "#49c27d";
  ctx.lineWidth = 5;
  ctx.strokeStyle = line;
  ctx.beginPath();
  ctx.moveTo(30, 200);
  ctx.lineTo(610, 200);
  ctx.moveTo(320, 200);
  ctx.lineTo(320, 290);
  ctx.stroke();
  ctx.strokeStyle = "#5b6b7a";
  ctx.beginPath();
  ctx.moveTo(80, 200);
  ctx.lineTo(80, 100);
  ctx.lineTo(560, 100);
  ctx.lineTo(560, 200);
  ctx.stroke();
  const block = (cx: number, cy: number, name: string, on = true) => {
    ctx.fillStyle = "#101922";
    ctx.fillRect(cx - 62, cy - 30, 124, 60);
    ctx.lineWidth = 3;
    ctx.strokeStyle = on ? line : "#5b6b7a";
    ctx.strokeRect(cx - 62, cy - 30, 124, 60);
    ctx.fillStyle = on ? "#eaf2f8" : "#93a2b0";
    ctx.font = `600 18px ${FONT}`;
    ctx.fillText(name, cx, cy + 1);
  };
  block(320, 100, "Bypass", false);
  block(195, 200, "Rectifier");
  block(445, 200, "Inverter");
  block(320, 300, "Battery");
  return finish(canvas);
}

/** Meter of the PDU: a small monochrome display with one load bar per phase. */
export function pduMeterTexture(): CanvasTexture {
  const { canvas, ctx } = makeCanvas(400, 220);
  shade(ctx, 0, 0, 400, 220, "#b9c9b4", "#a3b59f");
  ctx.fillStyle = "#1d2a20";
  ctx.font = `600 30px ${FONT}`;
  ctx.textBaseline = "middle";
  for (const [i, name] of ["L1", "L2", "L3"].entries()) {
    const y = 48 + i * 62;
    ctx.fillText(name, 22, y);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#1d2a20";
    ctx.strokeRect(78, y - 17, 296, 34);
    for (let k = 0; k < 14; k++) if (k < 6 - (i % 2)) ctx.fillRect(83 + k * 20.6, y - 12, 16, 24);
  }
  return finish(canvas);
}

/** One moulded-case breaker, its handle thrown towards the middle of the board. */
function breaker(ctx: Ctx, x: number, y: number, w: number, h: number, left: boolean) {
  shade(ctx, x, y, w, h, "#2f3337", "#131517");
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.fillRect(x, y, w, Math.max(1, h * 0.06));
  ctx.fillStyle = "rgba(0,0,0,0.7)";
  ctx.fillRect(x, y + h - Math.max(1, h * 0.07), w, Math.max(1, h * 0.07));
  // the slot the handle moves in, and the handle with its lit end
  const sx = left ? x + w * 0.42 : x + w * 0.2;
  const sw = w * 0.38;
  ctx.fillStyle = "#060708";
  ctx.fillRect(sx, y + h * 0.2, sw, h * 0.6);
  const hx = left ? sx + sw * 0.42 : sx;
  shade(ctx, hx, y + h * 0.14, sw * 0.58, h * 0.68, "#5a6067", "#23262a");
  ctx.fillStyle = "rgba(255,255,255,0.3)";
  ctx.fillRect(hx, y + h * 0.14, sw * 0.58, Math.max(1, h * 0.06));
  // rating label
  ctx.fillStyle = "#c9ccc9";
  ctx.fillRect(left ? x + w * 0.1 : x + w * 0.72, y + h * 0.28, w * 0.18, h * 0.4);
}

/** What is behind the window of the PDU: panel boards with a main breaker over two columns of branch breakers. */
export function breakerBoardTexture(widthM: number, heightM: number, scale: number): CanvasTexture {
  const { canvas, ctx } = makeCanvas(widthM * scale, heightM * scale);
  const W = canvas.width;
  const H = canvas.height;
  shade(ctx, 0, 0, W, H, "#7d8387", "#686e72");
  const boards = Math.max(1, Math.round(widthM / 0.32));
  const bw = W / boards;
  for (let b = 0; b < boards; b++) {
    const x = b * bw + bw * 0.06;
    const w = bw * 0.88;
    const y = H * 0.025;
    const h = H * 0.95;
    // dead front: a grey steel cover with screws in its corners
    shade(ctx, x, y, w, h, "#a7adb0", "#8f9598");
    recess(ctx, x, y, w, h, Math.max(1, 0.002 * scale), 0.25, 0.4);
    ctx.fillStyle = "#4e5458";
    for (const sx of [0.045, 0.955]) for (const sy of [0.018, 0.982]) {
      ctx.beginPath();
      ctx.arc(x + w * sx, y + h * sy, Math.max(1.2, 0.004 * scale), 0, Math.PI * 2);
      ctx.fill();
    }
    // main breaker
    const mw = w * 0.4;
    const mh = Math.min(h * 0.17, 0.17 * scale);
    const mx = x + (w - mw) / 2;
    const my = y + h * 0.035;
    shade(ctx, mx, my, mw, mh, "#2b2f33", "#111315");
    recess(ctx, mx, my, mw, mh, 1, 0.2, 0.2);
    ctx.fillStyle = "#060708";
    ctx.fillRect(mx + mw * 0.34, my + mh * 0.22, mw * 0.32, mh * 0.52);
    shade(ctx, mx + mw * 0.38, my + mh * 0.18, mw * 0.24, mh * 0.3, "#70777e", "#2c3034");
    ctx.fillStyle = "#c9ccc9";
    ctx.fillRect(mx + mw * 0.2, my + mh * 0.8, mw * 0.6, mh * 0.12);
    // branch breakers either side of the bus cover, circuit numbers outside
    const top = my + mh + h * 0.03;
    const pole = 0.0254 * scale;
    const rows = Math.max(1, Math.floor((y + h * 0.96 - top) / pole));
    const cw = w * 0.34;
    const cx = x + w / 2;
    ctx.fillStyle = "#50565a";
    ctx.fillRect(cx - cw - 2, top - 2, cw * 2 + 4, rows * pole + 4);
    ctx.font = `600 ${pole * 0.42}px ${FONT}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    for (let r = 0; r < rows; r++) {
      const ry = top + r * pole;
      for (const left of [true, false]) {
        const bx = left ? cx - cw : cx + w * 0.012;
        // the last ways are spares, closed with blank plates
        if (r >= rows - 3 - (left ? 0 : 2)) {
          shade(ctx, bx, ry + 1, cw - w * 0.012, pole - 2, "#989ea1", "#868c8f");
        } else breaker(ctx, bx, ry + 0.8, cw - w * 0.012, pole - 1.6, left);
        const nx = left ? cx - cw - w * 0.075 : cx + cw + w * 0.075;
        ctx.fillStyle = "#e9ebe9";
        ctx.fillRect(nx - w * 0.05, ry + pole * 0.2, w * 0.1, pole * 0.6);
        ctx.fillStyle = "#33383c";
        ctx.fillText(String(r * 2 + (left ? 1 : 2)), nx, ry + pole * 0.53);
      }
    }
  }
  // the opening shades its upper edge
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.12);
  g.addColorStop(0, "rgba(0,0,0,0.55)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H * 0.12);
  return finish(canvas);
}

/** Sheet-metal cover with pressed louvres; `share` is the part of its height they take, from the bottom margin up. */
export function louvreTexture(widthM: number, heightM: number, scale: number, paint: Finish, share: number): CanvasTexture {
  const light = paint.light;
  const { canvas, ctx } = makeCanvas(widthM * scale, heightM * scale);
  const W = canvas.width;
  const H = canvas.height;
  shade(ctx, 0, 0, W, H, paint.top, paint.bottom);
  const pitch = 0.022 * scale;
  const margin = 0.055 * scale;
  const columns = Math.max(1, Math.round(widthM / 0.42));
  const gap = 0.03 * scale;
  const w = (W - margin * 2 - gap * (columns - 1)) / columns;
  const bottom = H - margin;
  const count = Math.floor((H * share - margin) / pitch);
  for (let c = 0; c < columns; c++) {
    const x = margin + c * (w + gap);
    for (let k = 0; k < count; k++) {
      const y = bottom - (k + 1) * pitch;
      // each one bulges: lit on top, falling into shade, with a dark mouth under its lip
      const g = ctx.createLinearGradient(0, y, 0, y + pitch * 0.62);
      g.addColorStop(0, light ? "rgba(255,255,255,0.5)" : "rgba(255,255,255,0.17)");
      g.addColorStop(0.45, light ? "rgba(255,255,255,0.05)" : "rgba(255,255,255,0.03)");
      g.addColorStop(1, light ? "rgba(70,78,84,0.4)" : "rgba(0,0,0,0.4)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(x, y, w, pitch * 0.62, pitch * 0.25);
      ctx.fill();
      ctx.fillStyle = light ? "rgba(18,22,26,0.86)" : "rgba(0,0,0,0.9)";
      ctx.beginPath();
      ctx.roundRect(x + pitch * 0.12, y + pitch * 0.6, w - pitch * 0.24, pitch * 0.17, pitch * 0.08);
      ctx.fill();
    }
  }
  return finish(canvas);
}

/** Exhaust fan in its opening: seven swept blades round a hub, under a thin wire guard. */
function roofFan(ctx: Ctx, cx: number, cy: number, r: number) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = "#050607";
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  for (let k = 0; k < 7; k++) {
    ctx.save();
    ctx.rotate((k / 7) * Math.PI * 2);
    const g = ctx.createLinearGradient(0, -r * 0.35, 0, r * 0.35);
    g.addColorStop(0, "#2b2f33");
    g.addColorStop(1, "#0c0e0f");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(r * 0.24, -r * 0.1);
    ctx.quadraticCurveTo(r * 0.6, -r * 0.42, r * 0.93, -r * 0.2);
    ctx.lineTo(r * 0.9, r * 0.24);
    ctx.quadraticCurveTo(r * 0.55, r * 0.02, r * 0.24, r * 0.12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = "#1c1f22";
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(126,133,140,0.55)";
  ctx.lineWidth = Math.max(0.8, r * 0.014);
  for (let k = 1; k <= 9; k++) {
    ctx.beginPath();
    ctx.arc(0, 0, r * (0.14 + k * 0.094), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.lineWidth = Math.max(1, r * 0.03);
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.14, Math.sin(a) * r * 0.14);
    ctx.lineTo(Math.cos(a) * r * 1.08, Math.sin(a) * r * 1.08);
    ctx.stroke();
    ctx.fillStyle = "#6d747b";
    ctx.beginPath();
    ctx.arc(Math.cos(a) * r * 1.12, Math.sin(a) * r * 1.12, r * 0.035, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export type Roof = "fans" | "vent" | "plain";

/** Top of a cabinet: exhaust fans under guards, a punched vent with a gland plate, or closed panels with a gland plate. */
export function roofTexture(kind: Roof, paint: Finish, widthM: number, depthM: number, scale: number): CanvasTexture {
  const { canvas, ctx } = makeCanvas(widthM * scale, depthM * scale);
  const W = canvas.width;
  const H = canvas.height;
  if (kind === "fans") {
    shade(ctx, 0, 0, W, H, "#1c1e21", "#24272b");
    const size = 0.25 * scale;
    const cols = Math.max(1, Math.floor((W - size * 0.2) / (size * 1.12)));
    const rows = Math.max(1, Math.floor((H - size * 0.4) / (size * 1.12)));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx = W / 2 + (c - (cols - 1) / 2) * size * 1.12;
        const cy = H / 2 + (r - (rows - 1) / 2) * size * 1.12;
        shade(ctx, cx - size / 2, cy - size / 2, size, size, "#2c3034", "#1d2023");
        roofFan(ctx, cx, cy, size * 0.44);
      }
    }
  } else {
    shade(ctx, 0, 0, W, H, paint.bottom, paint.top);
    if (kind === "vent") {
      punched(ctx, W * 0.1, H * 0.52, W * 0.8, H * 0.38, 0.011 * scale, paint.bottom, "#15181a", "rgba(255,255,255,0.35)");
      recess(ctx, W * 0.1, H * 0.52, W * 0.8, H * 0.38, 1, 0.3, 0.5);
    } else {
      const sheets = Math.max(1, Math.round(widthM / 0.9));
      for (let k = 0; k < sheets; k++) recess(ctx, (k + 0.03) * (W / sheets), H * 0.5, (W / sheets) * 0.94, H * 0.44, 1.5, 0.3, 0.4);
    }
    shade(ctx, W * 0.1, H * 0.1, W * 0.8, H * 0.32, "#8b9193", "#7e8486");
    recess(ctx, W * 0.1, H * 0.1, W * 0.8, H * 0.32, 1.5, 0.35, 0.5);
    ctx.strokeStyle = "rgba(40,46,50,0.55)";
    ctx.lineWidth = 1.4;
    for (let c = 0; c < 5; c++) {
      ctx.beginPath();
      ctx.arc(W * (0.2 + c * 0.15), H * 0.26, H * 0.055, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  return finish(canvas);
}

/** The maker's name in plain lettering, on nothing; the drawing is as wide as the name. */
export function makerTexture(name: string, ink: string): CanvasTexture {
  const font = `600 72px ${FONT}`;
  const ruler = makeCanvas(2, 2).ctx;
  ruler.font = font;
  const { canvas, ctx } = makeCanvas(ruler.measureText(name).width + 12, 96);
  ctx.fillStyle = ink;
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.fillText(name, 6, 50);
  return finish(canvas);
}

/** Yellow electrical hazard label. */
export function hazardTexture(): CanvasTexture {
  const { canvas, ctx } = makeCanvas(160, 144);
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(80, 14);
  ctx.lineTo(148, 130);
  ctx.lineTo(12, 130);
  ctx.closePath();
  ctx.fillStyle = "#f2c011";
  ctx.strokeStyle = "#15171a";
  ctx.lineWidth = 12;
  ctx.stroke();
  ctx.fill();
  ctx.fillStyle = "#15171a";
  ctx.beginPath();
  ctx.moveTo(88, 44);
  ctx.lineTo(64, 88);
  ctx.lineTo(80, 88);
  ctx.lineTo(72, 120);
  ctx.lineTo(98, 76);
  ctx.lineTo(82, 76);
  ctx.closePath();
  ctx.fill();
  return finish(canvas);
}

/** Plinth with cable and air slots. */
export function plinthTexture(widthM: number, heightM: number): CanvasTexture {
  const { canvas, ctx } = makeCanvas(widthM * 400, heightM * 400);
  shade(ctx, 0, 0, canvas.width, canvas.height, "#0b0c0d", "#16181a");
  slats(ctx, canvas.width * 0.08, canvas.height * 0.3, canvas.width * 0.84, canvas.height * 0.45, canvas.height * 0.16, "rgba(0,0,0,0.9)", "rgba(255,255,255,0.1)");
  return finish(canvas);
}

/** A plain door or cover: sheet metal folded in along its edge, a little duller towards the floor. */
export function panelTexture(widthM: number, heightM: number, scale: number, paint: Finish): CanvasTexture {
  const { canvas, ctx } = makeCanvas(widthM * scale, heightM * scale);
  const W = canvas.width;
  const H = canvas.height;
  shade(ctx, 0, 0, W, H, paint.top, paint.bottom);
  const m = 0.045 * scale;
  const t = Math.max(1, 0.004 * scale);
  ctx.fillStyle = "rgba(20,24,28,0.3)";
  ctx.fillRect(m, m, W - m * 2, t);
  ctx.fillRect(m, m, t, H - m * 2);
  ctx.fillStyle = "rgba(255,255,255,0.26)";
  ctx.fillRect(m, H - m - t, W - m * 2, t);
  ctx.fillRect(W - m - t, m, t, H - m * 2);
  return finish(canvas);
}

/** Pleated air filters behind the return grille of a cooling unit. */
export function filterTexture(widthM: number, heightM: number, scale: number): CanvasTexture {
  const { canvas, ctx } = makeCanvas(widthM * scale, heightM * scale);
  const W = canvas.width;
  const H = canvas.height;
  const pleat = 0.018 * scale;
  for (let x = 0; x < W; x += pleat) {
    const g = ctx.createLinearGradient(x, 0, x + pleat, 0);
    g.addColorStop(0, "#3d4346");
    g.addColorStop(0.5, "#777e80");
    g.addColorStop(1, "#2f3437");
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, pleat + 1, H);
  }
  // the hood above keeps the top of the filters in the dark
  shade(ctx, 0, 0, W, H, "rgba(0,0,0,0.6)", "rgba(0,0,0,0.25)");
  return finish(canvas);
}

/** Screen of the cooling unit: the way of the air through filter, coil and fan. No figures, as the live ones are beside the drawing. */
export function coolingScreenTexture(): CanvasTexture {
  const { canvas, ctx } = makeCanvas(640, 400);
  shade(ctx, 0, 0, 640, 400, "#98a4ab", "#87949c");
  ctx.fillStyle = "#28506b";
  ctx.fillRect(0, 0, 640, 52);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = `600 24px ${FONT}`;
  ctx.fillText("Cooling", 20, 27);
  ctx.fillStyle = "#49c27d";
  ctx.beginPath();
  ctx.arc(608, 26, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#5c6b75";
  ctx.strokeRect(110, 100, 420, 180);
  const arrow = (x: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, 182, 46, 16);
    ctx.beginPath();
    ctx.moveTo(x + 46, 168);
    ctx.lineTo(x + 74, 190);
    ctx.lineTo(x + 46, 212);
    ctx.closePath();
    ctx.fill();
  };
  arrow(26, "#b5533c");
  arrow(542, "#2f7fb5");
  // filter, coil, fan
  ctx.strokeStyle = "#5c6b75";
  ctx.beginPath();
  for (let k = 0; k <= 8; k++) ctx.lineTo(k % 2 ? 196 : 164, 112 + k * 19.5);
  ctx.stroke();
  ctx.strokeStyle = "#2f7fb5";
  ctx.lineWidth = 6;
  ctx.beginPath();
  for (let k = 0; k <= 6; k++) {
    ctx.lineTo(k % 2 ? 340 : 270, 122 + k * 23);
    ctx.lineTo(k % 2 ? 270 : 340, 122 + k * 23);
  }
  ctx.stroke();
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#5c6b75";
  ctx.beginPath();
  ctx.arc(446, 190, 50, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#5c6b75";
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 - Math.PI / 2;
    ctx.beginPath();
    ctx.ellipse(446 + Math.cos(a) * 23, 190 + Math.sin(a) * 23, 23, 11, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.textAlign = "center";
  ctx.font = `600 18px ${FONT}`;
  for (const [i, name] of ["Status", "Values", "Alarms", "Settings"].entries()) {
    ctx.fillStyle = i === 0 ? "#28506b" : "#75838c";
    ctx.fillRect(12 + i * 156, 336, 148, 50);
    ctx.fillStyle = i === 0 ? "#ffffff" : "#22303a";
    ctx.fillText(name, 86 + i * 156, 362);
  }
  return finish(canvas);
}

/** Control panel of the generator: a small display, its keys, two meters and the key switch. */
export function generatorPanelTexture(): CanvasTexture {
  const { canvas, ctx } = makeCanvas(640, 460);
  shade(ctx, 0, 0, 640, 460, "#34383c", "#212427");
  recess(ctx, 14, 14, 612, 432, 3, 0.4, 0.15);
  shade(ctx, 40, 44, 270, 160, "#050606", "#0b0c0d");
  shade(ctx, 54, 58, 242, 132, "#a9b9a2", "#93a58d");
  ctx.fillStyle = "#1d2a20";
  ctx.font = `600 22px ${FONT}`;
  ctx.textBaseline = "middle";
  ctx.fillText("Generator", 68, 82);
  for (let k = 0; k < 3; k++) {
    ctx.fillRect(68, 106 + k * 26, 150 - k * 34, 10);
    ctx.fillRect(238, 106 + k * 26, 44, 10);
  }
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 5; c++) {
      shade(ctx, 40 + c * 56, 226 + r * 50, 46, 38, "#5c6369", "#41474c");
      ctx.fillStyle = "rgba(255,255,255,0.25)";
      ctx.fillRect(40 + c * 56, 226 + r * 50, 46, 2);
    }
  }
  // meters
  for (const cx of [410, 540]) {
    ctx.fillStyle = "#0a0b0c";
    ctx.beginPath();
    ctx.arc(cx, 112, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e6e8e4";
    ctx.beginPath();
    ctx.arc(cx, 112, 49, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#1a1c1e";
    ctx.lineWidth = 2;
    for (let k = 0; k <= 10; k++) {
      const a = Math.PI * (0.8 + k * 0.14);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 34, 112 + Math.sin(a) * 34);
      ctx.lineTo(cx + Math.cos(a) * 43, 112 + Math.sin(a) * 43);
      ctx.stroke();
    }
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, 112);
    ctx.lineTo(cx - 24, 134);
    ctx.stroke();
  }
  // lamps and the key switch
  for (const [i, color] of ["#2f8f5b", "#5a4a1c", "#4a1f1c"].entries()) {
    ctx.fillStyle = "#0a0b0c";
    ctx.beginPath();
    ctx.arc(382 + i * 44, 232, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(382 + i * 44, 232, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#9aa1a7";
  ctx.beginPath();
  ctx.arc(555, 270, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#17191b";
  ctx.beginPath();
  ctx.arc(555, 270, 25, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#c3c8cc";
  ctx.fillRect(550, 246, 10, 48);
  // breaker flap
  shade(ctx, 372, 330, 222, 92, "#2a2d30", "#17191b");
  recess(ctx, 372, 330, 222, 92, 2, 0.5, 0.18);
  return finish(canvas);
}
