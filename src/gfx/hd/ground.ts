/**
 * Ground at finer art scale (first piece of the 32 px terrain): meadow grass with blades, tufts,
 * flowers and pebbles; trodden paths and yards with soft edges, ruts and grit. Grass and earth keep
 * their size in the world; at ART = 2 they simply get twice the pixels for their detail.
 *
 * Prototype for the sample scene; the full terrain (water, cliffs, every biome) follows the same
 * pattern later.
 */
import { Noise2D } from '../../world/noise';
import { hash2 } from '../../world/rng';
import { Paving, World } from '../../world/types';
import { Pix, RGB } from '../pixel';

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sh = (c: RGB, k: number): RGB => [Math.max(0, Math.min(255, c[0] + k)), Math.max(0, Math.min(255, c[1] + k)), Math.max(0, Math.min(255, c[2] + k * 0.8))];

const GRASS_A: RGB = [96, 142, 64], GRASS_B: RGB = [116, 158, 72], GRASS_DRY: RGB = [138, 156, 82];
const EARTH: RGB = [158, 120, 82], EARTH_D: RGB = [128, 94, 64], YARD: RGB = [168, 132, 92];

/** Paint the ground of tiles x0..x1, y0..y1 at art scale A (pixels per logical unit). */
export function paintGround(w: World, x0: number, y0: number, x1: number, y1: number, A: number): Pix {
  const T = 16 * A, W = (x1 - x0 + 1) * T, H = (y1 - y0 + 1) * T;
  const p = new Pix(W, H);
  const n = new Noise2D(w.seed + 31), n2 = new Noise2D(w.seed + 32);
  const px = 1 / A; // one art pixel in logical units: noise frequencies stay tied to the world
  // how much of a "way" (path, road, yard) lies under a point: smooth between tile centres
  const way = (pv: number) => pv === Paving.Road || pv === Paving.Path || pv === Paving.Yard || pv === Paving.Plaza;
  const wayAt = (tx: number, ty: number) => (tx < 0 || ty < 0 || tx >= w.size || ty >= w.size ? 0 : way(w.paving[ty * w.size + tx]) ? 1 : 0);
  const yardAt = (tx: number, ty: number) => (tx < 0 || ty < 0 || tx >= w.size || ty >= w.size ? 0 : w.paving[ty * w.size + tx] === Paving.Yard ? 1 : 0);
  const smooth = (f: (x: number, y: number) => number, gx: number, gy: number) => {
    const fx = gx - 0.5, fy = gy - 0.5, xa = Math.floor(fx), ya = Math.floor(fy);
    let u = fx - xa, v = fy - ya; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    return f(xa, ya) * (1 - u) * (1 - v) + f(xa + 1, ya) * u * (1 - v) + f(xa, ya + 1) * (1 - u) * v + f(xa + 1, ya + 1) * u * v;
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const lx = (x0 * T + x) * px, ly = (y0 * T + y) * px; // logical units
      const gx = lx / 16, gy = ly / 16; // tiles
      const h = hash2(x0 * T + x, y0 * T + y, w.seed, 700), hUp = hash2(x0 * T + x, y0 * T + y - 1, w.seed, 700);
      // meadow: broad patches of lusher and drier grass
      const patch = n.fbm(gx * 0.18, gy * 0.18, 3), fine = n2.noise(lx * 0.09, ly * 0.09);
      let c = mix(GRASS_A, GRASS_B, Math.max(0, Math.min(1, 0.5 + patch * 0.9)));
      if (patch < -0.35) c = mix(c, GRASS_DRY, Math.min(1, (-0.35 - patch) * 2));
      c = sh(c, Math.round(fine * 7));
      // blades: a lit tip with its shaded stem under it, here and there a dark gap
      if (h < 0.07) c = sh(c, 26);
      else if (hUp < 0.07) c = sh(c, 9);
      else if (h > 0.955) c = sh(c, -20);
      // the way, fraying into the grass
      const t = smooth(wayAt, gx, gy) + n.noise(lx * 0.12, ly * 0.12) * 0.28 + n2.noise(lx * 0.4, ly * 0.4) * 0.08;
      if (t > 0.42) {
        const yard = smooth(yardAt, gx, gy) > 0.5;
        let e = yard ? YARD : EARTH;
        e = sh(e, Math.round(n2.noise(lx * 0.05, ly * 0.05) * 10));
        if (t < 0.55) e = h < (t - 0.42) * 6 ? e : mix(c, e, 0.5); // worn grass at the rim
        else {
          // ruts and trodden middle: darker streaks along the way, grit and small stones
          if (!yard && n.noise(lx * 0.02 + 40, ly * 0.2) > 0.42) e = mix(e, EARTH_D, 0.6);
          if (h < 0.05) e = sh(e, 22);
          else if (hUp < 0.05) e = sh(e, -16);
          if (h > 0.992) e = [150, 146, 140];
          else if (hUp > 0.992) e = sh(EARTH_D, -20);
          if (t < 0.7 && h > 0.97) e = sh(c, 4); // a tuft surviving on the edge
        }
        c = e;
      }
      p.set(x, y, c);
    }
  // tufts, flowers and pebbles on the grass, placed on a coarse grid with jitter
  const cell = 6 * A;
  for (let cy = 0; cy < H; cy += cell)
    for (let cx = 0; cx < W; cx += cell) {
      const gx = x0 * T + cx, gy = y0 * T + cy, r = hash2(gx, gy, w.seed, 710);
      const ax = cx + Math.floor(hash2(gx, gy, w.seed, 711) * cell), ay = cy + Math.floor(hash2(gx, gy, w.seed, 712) * cell);
      const tx = Math.floor((x0 * T + ax) / T), ty = Math.floor((y0 * T + ay) / T);
      if (tx >= 0 && ty >= 0 && tx < w.size && ty < w.size && (w.paving[ty * w.size + tx] || w.solid[ty * w.size + tx])) continue;
      if (r < 0.28) tuft(p, ax, ay, A, hash2(gx, gy, w.seed, 713));
      else if (r < 0.34) flower(p, ax, ay, A, hash2(gx, gy, w.seed, 714));
      else if (r < 0.36) pebble(p, ax, ay, A);
    }
  return p;
}

function blend(p: Pix, x: number, y: number, c: RGB): void { if (x >= 0 && y >= 0 && x < p.w && y < p.h) p.set(x, y, c); }

/** A tuft of grass: a few blades fanning out, lit on the left, with a shaded foot. */
function tuft(p: Pix, x: number, y: number, A: number, h: number): void {
  const blades = 3 + Math.floor(h * 3), H = 3 * A + Math.floor(h * 3);
  for (let k = 0; k < blades; k++) {
    const lean = k - (blades - 1) / 2, top = H - Math.abs(lean);
    for (let j = 0; j < top; j++) {
      const bx = Math.round(x + lean * (j / top) * 1.5), by = y - j;
      blend(p, bx, by, j === top - 1 ? [168, 200, 104] : lean < 0 ? [126, 170, 80] : [92, 136, 62]);
    }
  }
  for (let k = -2; k <= 2; k++) blend(p, x + k, y + 1, [70, 110, 52]);
}
function flower(p: Pix, x: number, y: number, A: number, h: number): void {
  const pal: RGB[][] = [[[244, 240, 226], [220, 200, 120]], [[240, 210, 90], [200, 150, 60]], [[178, 150, 220], [130, 100, 170]], [[226, 106, 96], [170, 70, 70]]];
  const [petal, mid] = pal[Math.floor(h * pal.length)];
  for (let k = 0; k < 2 * A; k++) blend(p, x, y + k, [92, 136, 62]); // stem
  blend(p, x - 1, y, petal); blend(p, x + 1, y, petal); blend(p, x, y - 1, petal); blend(p, x, y + 1, sh(petal, -30)); blend(p, x, y, mid);
}
function pebble(p: Pix, x: number, y: number, A: number): void {
  for (let j = 0; j < A + 1; j++) for (let i = 0; i < A + 2; i++) blend(p, x + i, y + j, i === 0 && j === 0 ? [196, 190, 184] : j === A ? [96, 92, 90] : [150, 146, 142]);
}
