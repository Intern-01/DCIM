import { CanvasTexture, SRGBColorSpace } from "three";

const FONT = '"Segoe UI", "Open Sans", Helvetica, Arial, sans-serif';

function painted(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A screen of a control room: charts on a dark ground. */
export function screenTexture(): CanvasTexture {
  return painted(384, 216, (c) => {
    c.fillStyle = "#0c1a26";
    c.fillRect(0, 0, 384, 216);
    c.fillStyle = "#1f7fc0";
    c.fillRect(0, 0, 384, 14);
    c.fillStyle = "#132737";
    for (const [x, y, w, h] of [[10, 24, 232, 112], [252, 24, 122, 52], [252, 84, 122, 52], [10, 146, 364, 60]] as const) c.fillRect(x, y, w, h);
    c.lineWidth = 3;
    [["#41c98a", 96, 12], ["#f0b03a", 72, 16]].forEach(([ink, base, sway], k) => {
      c.strokeStyle = String(ink);
      c.beginPath();
      for (let x = 0; x <= 220; x += 11) c.lineTo(16 + x, Number(base) + 16 + Math.sin(x / 23 + k * 2) * Number(sway) + Math.sin(x / 9) * 4);
      c.stroke();
    });
    c.fillStyle = "#41c98a";
    [22, 34, 28, 40, 30, 36, 25, 38, 44, 31, 27, 35].forEach((h, k) => c.fillRect(20 + k * 29.5, 200 - h, 18, h));
    c.font = `600 26px ${FONT}`;
    c.fillText("24.1", 264, 60);
    c.fillStyle = "#f0b03a";
    c.fillText("71%", 264, 120);
  });
}

/** Name plate and warning sign on the door of a battery cabinet or a switchboard. */
export function doorPlateTexture(text: string): CanvasTexture {
  return painted(256, 128, (c) => {
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, 256, 128);
    c.fillStyle = "#f3c614";
    c.fillRect(0, 0, 84, 128);
    c.fillStyle = "#17191b";
    c.beginPath();
    c.moveTo(48, 26);
    c.lineTo(26, 70);
    c.lineTo(41, 70);
    c.lineTo(33, 104);
    c.lineTo(60, 56);
    c.lineTo(44, 56);
    c.closePath();
    c.fill();
    c.textAlign = "center";
    c.textBaseline = "middle";
    let size = 46;
    do c.font = `700 ${size}px ${FONT}`;
    while (c.measureText(text).width > 156 && --size > 12);
    c.fillText(text, 170, 66);
  });
}
