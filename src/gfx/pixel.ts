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

  /** New image 2px larger with a 1px dark outline around opaque pixels. */
  outlined(col: RGB = OUTLINE): Pix {
    const o = new Pix(this.w + 2, this.h + 2);
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++)
        if (this.alpha(x, y)) {
          o.set(x, y + 1, col); o.set(x + 2, y + 1, col); o.set(x + 1, y, col); o.set(x + 1, y + 2, col);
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
