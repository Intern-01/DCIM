import { BufferGeometry, CanvasTexture, Float32BufferAttribute, SRGBColorSpace, Vector3 } from "three";
import type { Matrix4 } from "three";

/** Largest side of a sheet, and the free space round every picture so neighbours do not run into each other from afar. */
const SHEET = 4096;
const FREE = 8;

export interface Picture {
  id: number;
  /** What the picture shows: a picture is drawn again only when this changes. */
  key: string;
  draw: () => CanvasTexture;
}

export interface Spot {
  sheet: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Lays pictures out in lines on as few sheets as they need, tallest first. */
export function layOut(sizes: ReadonlyArray<{ w: number; h: number }>, side = SHEET, free = FREE): { spots: Spot[]; sheets: { w: number; h: number }[] } {
  const spots: Spot[] = [];
  const sheets: { w: number; h: number }[] = [];
  let [sheet, x, y, line] = [0, free, free, 0];
  for (const i of sizes.map((_, k) => k).sort((a, b) => sizes[b]!.h - sizes[a]!.h)) {
    const { w, h } = sizes[i]!;
    if (x + w + free > side && x > free) [x, y, line] = [free, y + line + free, 0];
    if (y + h + free > side && y > free) [sheet, x, y, line] = [sheet + 1, free, free, 0];
    spots[i] = { sheet, x, y, w, h };
    const size = (sheets[sheet] ??= { w: 0, h: 0 });
    size.w = Math.max(size.w, x + w + free);
    size.h = Math.max(size.h, y + h + free);
    x += w + free;
    line = Math.max(line, h);
  }
  return { spots, sheets };
}

/** Many small pictures on a few large sheets, so that all of them are drawn in a few commands. */
export class Sheets {
  textures: CanvasTexture[] = [];
  private spots = new Map<number, Spot & { key: string }>();

  /** Brings the sheets up to date. True when the pictures have moved and the quads must be made anew. */
  update(pictures: ReadonlyArray<Picture>): boolean {
    const same = pictures.length === this.spots.size && pictures.every((p) => this.spots.has(p.id));
    const changed = pictures.filter((p) => this.spots.get(p.id)?.key !== p.key);
    if (same && changed.length === 0) return false;
    const drawn = (same ? changed : pictures).map((p) => ({ p, image: p.draw().image as HTMLCanvasElement }));
    if (same && drawn.every(({ p, image }) => this.spots.get(p.id)!.w === image.width && this.spots.get(p.id)!.h === image.height)) {
      for (const { p, image } of drawn) this.paint(p, image, this.spots.get(p.id)!);
      return false;
    }
    if (same) {
      const fresh = new Map(drawn.map((d) => [d.p.id, d]));
      return this.rebuild(pictures.map((p) => fresh.get(p.id) ?? { p, image: p.draw().image as HTMLCanvasElement }));
    }
    return this.rebuild(drawn);
  }

  spot(id: number): Spot | undefined {
    return this.spots.get(id);
  }

  dispose() {
    for (const t of this.textures) t.dispose();
    this.textures = [];
    this.spots.clear();
  }

  private rebuild(drawn: ReadonlyArray<{ p: Picture; image: HTMLCanvasElement }>): true {
    this.dispose();
    const { spots, sheets } = layOut(drawn.map(({ image }) => ({ w: image.width, h: image.height })));
    this.textures = sheets.map(({ w, h }) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 8;
      return texture;
    });
    drawn.forEach(({ p, image }, i) => this.paint(p, image, spots[i]!));
    return true;
  }

  private paint(p: Picture, image: HTMLCanvasElement, spot: Spot) {
    const texture = this.textures[spot.sheet]!;
    const ctx = (texture.image as HTMLCanvasElement).getContext("2d")!;
    ctx.clearRect(spot.x, spot.y, spot.w, spot.h);
    ctx.drawImage(image, spot.x, spot.y);
    texture.needsUpdate = true;
    this.spots.set(p.id, { sheet: spot.sheet, x: spot.x, y: spot.y, w: spot.w, h: spot.h, key: p.key });
  }
}

/** Pictures of one sheet as flat faces; every face is a unit square facing +z, brought to its size and place by `place`. */
export function facesGeometry(faces: ReadonlyArray<{ spot: Spot; place: Matrix4 }>, sheet: { width: number; height: number }): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const v = new Vector3();
  faces.forEach(({ spot, place }, i) => {
    const n = new Vector3(0, 0, 1).transformDirection(place);
    const [u0, u1] = [spot.x / sheet.width, (spot.x + spot.w) / sheet.width];
    const [v0, v1] = [1 - (spot.y + spot.h) / sheet.height, 1 - spot.y / sheet.height];
    for (const [px, py, pu, pv] of [[-0.5, -0.5, u0, v0], [0.5, -0.5, u1, v0], [0.5, 0.5, u1, v1], [-0.5, 0.5, u0, v1]] as const) {
      v.set(px, py, 0).applyMatrix4(place);
      position.push(v.x, v.y, v.z);
      normal.push(n.x, n.y, n.z);
      uv.push(pu, pv);
    }
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}
