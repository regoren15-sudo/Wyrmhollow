/** Tiny pixel-art toolkit: every sprite in the game is drawn in code with these helpers. */

export type RGB = readonly [number, number, number];

export const OUTLINE: RGB = [20, 16, 28];

/**
 * A 2D canvas that also works inside a Web Worker (OffscreenCanvas there). Typed as
 * HTMLCanvasElement because only the API both share is used (getContext('2d'), drawImage...).
 */
export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  if (typeof document === 'undefined') return new OffscreenCanvas(w, h) as unknown as HTMLCanvasElement;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export class Pix {
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  constructor(readonly w: number, readonly h: number) {
    this.data = new Uint8ClampedArray(w * h * 4);
  }

  set(x: number, y: number, c: RGB, a = 255): void {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.data[i] = c[0]; this.data[i + 1] = c[1]; this.data[i + 2] = c[2]; this.data[i + 3] = a;
  }

  alpha(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.data[(y * this.w + x) * 4 + 3];
  }

  rect(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set(x, y, c);
  }

  clear(x: number, y: number): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.data[(y * this.w + x) * 4 + 3] = 0;
  }

  /** 3-tone shaded ellipse, lit from the top-left, with a dithered terminator. */
  ball(cx: number, cy: number, rx: number, ry: number, dark: RGB, mid: RGB, light: RGB): void {
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
        const r2 = nx * nx + ny * ny;
        if (r2 > 1) continue;
        let s = nx * 0.55 + ny * 0.75 + r2 * 0.25;
        if ((x + y) % 2) s += 0.08;
        this.set(x, y, s < -0.3 ? light : s < 0.38 ? mid : dark);
      }
  }

  /** Paint from an ASCII grid; '.' is transparent. */
  static from(rows: string[], pal: Record<string, RGB>): Pix {
    const p = new Pix(rows[0].length, rows.length);
    rows.forEach((r, y) => {
      for (let x = 0; x < r.length; x++) if (r[x] !== '.') p.set(x, y, pal[r[x]]);
    });
    return p;
  }

  /**
   * New image 2px larger with a 1px outline. By default the outline is "selective": each outline
   * pixel is a deep, slightly cool shade of the colour it borders, darker on the bottom-right
   * (away from the light) than on the top-left. That reads much softer than a black line while
   * keeping the silhouette clear. Pass a colour to get a plain single-colour outline instead.
   */
  outlined(col?: RGB): Pix {
    const o = new Pix(this.w + 2, this.h + 2);
    const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < this.w && y < this.h ? this.data[(y * this.w + x) * 4 + 3] : 0);
    for (let y = -1; y <= this.h; y++)
      for (let x = -1; x <= this.w; x++) {
        if (at(x, y)) continue;
        // which opaque neighbours does this outline pixel touch?
        const l = at(x - 1, y), r = at(x + 1, y), u = at(x, y - 1), d = at(x, y + 1);
        if (!l && !r && !u && !d) continue;
        if (col) { o.set(x + 1, y + 1, col); continue; }
        let sr = 0, sg = 0, sb = 0, n = 0;
        for (const [nx, ny, ok] of [[x - 1, y, l], [x + 1, y, r], [x, y - 1, u], [x, y + 1, d]] as [number, number, number][]) {
          if (!ok) continue;
          const i = (ny * this.w + nx) * 4;
          sr += this.data[i]; sg += this.data[i + 1]; sb += this.data[i + 2]; n++;
        }
        sr /= n; sg /= n; sb /= n;
        // outline below/right of the shape faces away from the light: darker
        const shadowSide = (l || u) && !(r || d);
        const litSide = (r || d) && !(l || u);
        const f = shadowSide ? 0.3 : litSide ? 0.46 : 0.36;
        let cr = sr * f * 0.92 + 6, cg = sg * f * 0.94 + 6, cb = sb * f + 14;
        // never let it get light enough to lose the silhouette
        const lum = cr * 0.3 + cg * 0.59 + cb * 0.11;
        if (lum > 62) { const k = 62 / lum; cr *= k; cg *= k; cb *= k; }
        o.set(x + 1, y + 1, [cr, cg, cb]);
      }
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const i = (y * this.w + x) * 4;
        if (this.data[i + 3]) o.set(x + 1, y + 1, [this.data[i], this.data[i + 1], this.data[i + 2]]);
      }
    return o;
  }

  flipped(): Pix {
    const o = new Pix(this.w, this.h);
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const i = (y * this.w + x) * 4, j = (y * this.w + (this.w - 1 - x)) * 4;
        for (let k = 0; k < 4; k++) o.data[j + k] = this.data[i + k];
      }
    return o;
  }

  toCanvas(): HTMLCanvasElement {
    const c = makeCanvas(this.w, this.h);
    c.getContext('2d')!.putImageData(new ImageData(this.data, this.w, this.h), 0, 0);
    return c;
  }
}

export function shade(c: RGB, f: number): RGB {
  return [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];
}
