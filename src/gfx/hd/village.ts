/**
 * Small things of village life for the 32 px art, drawn to the figure's scale (a person is 44 px):
 * chopping block with an axe, sawhorse, log pile, cart, wheelbarrow, bucket, trough, tools leaning,
 * beehives, sacks, baskets, washing line, hitching rail, grindstone, coal heap, anvil, cart wheel.
 * Same rules as everything else: palette ramps, light from the top left, dark selective outline,
 * a ground shadow thrown to the lower right.
 */
import { Pix, RGB } from '../pixel';
import { R, snap } from './palette';
import type { Sprite } from './flora';
import { ovalShadow } from './props';
import { FORE } from '../../world/arch';

type Ramp = readonly RGB[];
const at = (r: Ramp, i: number): RGB => r[Math.max(0, Math.min(r.length - 1, Math.round(i)))];

/** A box seen from the front and above: front face w×h with its bottom-left at (x, yb), top face d deep. */
function box(p: Pix, x: number, yb: number, w: number, h: number, d: number, r: Ramp, b: number): void {
  for (let y = yb - h; y < yb; y++) for (let i = 0; i < w; i++) p.set(x + i, y, at(r, b + (i === w - 1 ? -1 : 0) + (y === yb - 1 ? -1 : 0)));
  for (let y = yb - h - d; y < yb - h; y++) for (let i = 0; i < w; i++) p.set(x + i, y, at(r, b + (y === yb - h - d ? 2 : 1)));
}
/** An upright cylinder: lit on the left, its top an ellipse. */
function cyl(p: Pix, cx: number, yb: number, rx: number, h: number, r: Ramp, b: number, top?: Ramp, tb = 4): void {
  const ry = rx * FORE; // the same oblique view as the buildings
  for (let y = Math.floor(yb - h - ry); y <= yb + ry; y++)
    for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const nx = (x + 0.5 - cx) / rx;
      if (Math.abs(nx) > 1) continue;
      const e = ry * Math.sqrt(1 - nx * nx);
      if (y > yb + e || y < yb - h - e) continue;
      if (y <= yb - h + e) { p.set(x, y, at(top ?? r, tb + (Math.hypot(nx, (y + 0.5 - (yb - h)) / ry) > 0.8 ? -1 : 0))); continue; }
      p.set(x, y, at(r, b + (nx < -0.4 ? 1 : nx > 0.55 ? -2 : nx > 0.15 ? -1 : 0)));
    }
}
/** A log lying along x, lit on top, its cut end showing rings at x1. */
function logH(p: Pix, x0: number, x1: number, yc: number, rr: number): void {
  for (let x = Math.round(x0); x < x1; x++) for (let j = -rr; j <= rr; j++) { const f = (j + rr) / (2 * rr); p.set(x, Math.round(yc + j), at(R.bark, f < 0.25 ? 4 : f < 0.6 ? 3 : f < 0.85 ? 2 : 1)); }
  for (let j = -rr; j <= rr; j++) for (let i = -rr * 0.55; i <= rr * 0.55; i++) {
    const d = Math.hypot(i / (rr * 0.55), j / rr);
    if (d <= 1) p.set(Math.round(x1 + i), Math.round(yc + j), d > 0.78 ? R.bark[2] : Math.round(d * 3) % 2 ? R.wood[5] : R.wood[4]);
  }
}
/** A stick (handle, leg, post): `w` px thick, lit on its left. */
function stick(p: Pix, x0: number, y0: number, x1: number, y1: number, r: Ramp, b: number, w = 1): void {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5);
  for (let k = 0; k <= n; k++) {
    const t = k / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
    for (let j = 0; j < w; j++) p.set(Math.round(x) + j, Math.round(y), at(r, b + (j === 0 ? 1 : j === w - 1 && w > 1 ? -1 : 0)));
  }
}
/** A spoked wheel seen from the side (rx×ry): iron tyre, felloe, hub, spokes. */
function wheel(p: Pix, cx: number, cy: number, rx: number, ry: number): void {
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
    for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const d = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry);
      if (d > 1) continue;
      if (d > 0.86) p.set(x, y, R.iron[(x < cx ? 2 : 1)]);
      else if (d > 0.7) p.set(x, y, R.wood[x < cx ? 4 : 2]);
      else if (d < 0.2) p.set(x, y, R.wood[1]);
    }
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; stick(p, cx, cy, cx + Math.cos(a) * rx * 0.72, cy + Math.sin(a) * ry * 0.72, R.wood, 3); }
}
function make(w: number, h: number, draw: (p: Pix, s: number) => void, A: number, r: number, shadow: [number, number, number]): Sprite {
  const s = A / 2, p = new Pix(Math.round(w * s), Math.round(h * s));
  draw(p, s);
  const ax = Math.round(p.w / 2), ay = p.h - 2;
  return { pix: snap(p.outlined()), ax: ax + 1, ay: ay + 1, r, shadow: ovalShadow(shadow[0] * s, shadow[1] * s, shadow[2] * s, 0) };
}

export const VILLAGE: Record<string, (A: number) => Sprite> = {
  /** A chopping block with the axe left in it, chips at its foot. */
  chopping: (A) => make(26, 30, (p, s) => {
    const cx = 13 * s, yb = p.h - 3;
    cyl(p, cx, yb, 6 * s, 8 * s, R.bark, 3, R.wood, 5);
    stick(p, cx + 1 * s, yb - 9 * s, cx + 10 * s, yb - 22 * s, R.wood, 4, Math.max(1, Math.round(1.5 * s)));
    for (let y = 0; y < 4 * s; y++) for (let x = 0; x < 5 * s; x++) p.set(Math.round(cx - 3 * s + x), Math.round(yb - 11 * s + y), R.iron[x === 0 || y === 0 ? 3 : 1]);
    for (const [dx, dy] of [[-9, 0], [-7, 2], [8, 1], [10, -1], [-11, -2]]) p.set(Math.round(cx + dx * s), Math.round(yb + dy), R.wood[5]);
  }, A, 0.25, [8, 3, 4]),
  /** A sawhorse with a log on it, half cut through. */
  sawhorse: (A) => make(40, 26, (p, s) => {
    const yb = p.h - 3;
    for (const x of [9, 29]) { stick(p, (x - 5) * s, yb, (x + 2) * s, yb - 14 * s, R.wood, 3, Math.round(1.5 * s)); stick(p, (x + 5) * s, yb, (x - 2) * s, yb - 14 * s, R.wood, 2, Math.round(1.5 * s)); }
    logH(p, 2 * s, 36 * s, yb - 15 * s, 3.5 * s);
    for (let y = -3.5 * s; y <= 3.5 * s; y++) p.set(Math.round(21 * s), Math.round(yb - 15 * s + y), R.wood[5]); // the saw cut
  }, A, 0.25, [15, 4, 6]),
  /** Logs from the forest stacked to season, ends to the path. */
  logpile: (A) => make(58, 30, (p, s) => {
    const yb = p.h - 3, rr = 4 * s;
    const rows = [[0, 5], [1, 4], [2, 2]];
    for (const [row, n] of rows) for (let k = 0; k < n; k++) logH(p, (4 + row * 3) * s, (40 + row * 3 + k * 2) * s, yb - rr - row * rr * 1.7 - k * 0.0, rr);
  }, A, 0.4, [24, 5, 10]),
  /** A two-wheeled cart, its shafts down, a load of barrels or hay. */
  cart: (A) => make(64, 44, (p, s) => {
    const yb = p.h - 3;
    stick(p, 2 * s, yb - 1, 18 * s, yb - 12 * s, R.wood, 3, Math.round(1.5 * s));
    stick(p, 6 * s, yb, 20 * s, yb - 10 * s, R.wood, 2, Math.round(1.5 * s));
    box(p, 16 * s, yb - 10 * s, 40 * s, 8 * s, 8 * s, R.wood, 3);
    for (const bx of [22, 34, 46]) cyl(p, bx * s, yb - 18 * s, 5 * s, 10 * s, R.wood, 3, R.wood, 4);
    wheel(p, 34 * s, yb - 9 * s, 8 * s, 9 * s);
  }, A, 0.45, [26, 6, 14]),
  /** A wheelbarrow left by the garden gate. */
  barrow: (A) => make(40, 22, (p, s) => {
    const yb = p.h - 3;
    stick(p, 26 * s, yb - 9 * s, 38 * s, yb - 3 * s, R.wood, 3, Math.round(1.5 * s));
    stick(p, 24 * s, yb - 7 * s, 36 * s, yb - 1, R.wood, 2, Math.round(1.5 * s));
    box(p, 8 * s, yb - 5 * s, 20 * s, 6 * s, 6 * s, R.wood, 3);
    for (let y = 0; y < 3 * s; y++) for (let x = 0; x < 16 * s; x++) p.set(Math.round(10 * s + x), Math.round(yb - 16 * s + y), R.dirt[3 + (x % 5 === 0 ? 1 : 0)]); // a load of earth
    wheel(p, 7 * s, yb - 5 * s, 4.5 * s, 5 * s);
  }, A, 0.25, [14, 4, 6]),
  /** A wooden bucket with iron hoops. */
  bucket: (A) => make(14, 16, (p, s) => {
    const cx = 7 * s, yb = p.h - 3;
    cyl(p, cx, yb, 4 * s, 7 * s, R.wood, 3, R.water, 3);
    for (const hy of [2, 5]) for (let x = -4 * s; x <= 4 * s; x++) p.set(Math.round(cx + x), Math.round(yb - hy * s), R.iron[x < 0 ? 2 : 1]);
  }, A, 0, [5, 2, 2]),
  /** A trough of planks with water in it. */
  trough: (A) => make(40, 18, (p, s) => {
    const yb = p.h - 3;
    box(p, 3 * s, yb, 34 * s, 7 * s, 6 * s, R.wood, 3);
    for (let y = 0; y < 3 * s; y++) for (let x = 2 * s; x < 32 * s; x++) p.set(Math.round(3 * s + x), Math.round(yb - 12 * s + y), R.water[y === 0 ? 1 : x % 9 === 0 ? 4 : 2]);
  }, A, 0.3, [16, 3, 6]),
  /** A pitchfork and a rake leaning against something. */
  tools: (A) => make(22, 44, (p, s) => {
    const yb = p.h - 3;
    stick(p, 4 * s, yb, 14 * s, yb - 38 * s, R.wood, 4, Math.round(1.5 * s));
    for (const dx of [-2, 0, 2]) stick(p, 4 * s + dx * s, yb - 1, 5 * s + dx * s, yb - 7 * s, R.iron, 2);
    stick(p, 12 * s, yb, 18 * s, yb - 36 * s, R.wood, 3, Math.round(1.5 * s));
    for (let k = -4; k <= 4; k++) p.set(Math.round(17 * s + k * s), Math.round(yb - 36 * s), R.wood[2]);
  }, A, 0, [4, 2, 6]),
  /** Straw skeps on a low bench at the edge of the garden. */
  hives: (A) => make(44, 26, (p, s) => {
    const yb = p.h - 3;
    box(p, 2 * s, yb, 40 * s, 4 * s, 4 * s, R.wood, 2);
    for (const cx of [10, 22, 34])
      for (let y = 0; y < 12 * s; y++) {
        const t = y / (12 * s), rw = 6 * s * Math.sqrt(1 - Math.pow(1 - t, 2) * 0.85);
        for (let x = -rw; x <= rw; x++) p.set(Math.round(cx * s + x), Math.round(yb - 8 * s - 12 * s + y), at(R.thatch, (y % (3 * s) === 0 ? 2 : 4) + (x < -rw * 0.3 ? 1 : x > rw * 0.5 ? -1 : 0)));
        p.set(Math.round(cx * s), Math.round(yb - 9 * s), R.ink[0]);
      }
  }, A, 0.3, [18, 4, 6]),
  /** Grain sacks leaning together. */
  sacks: (A) => make(30, 22, (p, s) => {
    const yb = p.h - 3;
    for (const [cx, h] of [[9, 14], [20, 12], [14, 9]] as const)
      for (let y = 0; y < h * s; y++) {
        const t = y / (h * s), rw = 5.5 * s * (t < 0.2 ? 0.5 + t * 2.5 : 1 - (t - 0.2) * 0.15);
        for (let x = -rw; x <= rw; x++) p.set(Math.round(cx * s + x), Math.round(yb - h * s + y), at(R.thatch, (y === 0 ? 3 : 4) + (x < -rw * 0.4 ? 1 : x > rw * 0.5 ? -1 : 0) + (t < 0.15 ? -1 : 0)));
      }
  }, A, 0.2, [10, 3, 4]),
  /** A wicker basket of apples. */
  apples: (A) => make(16, 14, (p, s) => {
    const cx = 8 * s, yb = p.h - 3;
    cyl(p, cx, yb, 5 * s, 5 * s, R.thatch, 3, R.thatch, 2);
    for (const [dx, dy] of [[-2, 0], [0, -1], [2, 0], [-1, 1], [1, 1]]) { const x = Math.round(cx + dx * s), y = Math.round(yb - 6 * s + dy * s); p.set(x, y, R.tile[4]); p.set(x + 1, y, R.tile[3]); p.set(x, y - 1, R.tile[5]); }
  }, A, 0, [5, 2, 2]),
  /** A washing line between two posts with the wash hung out. */
  washing: (A) => make(64, 50, (p, s) => {
    const yb = p.h - 3, top = yb - 40 * s;
    for (const x of [4, 58]) stick(p, x * s, yb, x * s, top, R.wood, 3, Math.round(2 * s));
    const sag = (x: number) => top + 3 * s + Math.sin(((x - 5 * s) / (52 * s)) * Math.PI) * 4 * s;
    for (let x = 6 * s; x < 58 * s; x++) p.set(Math.round(x), Math.round(sag(x)), R.thatch[2]);
    const cloths: [number, number, number, Ramp][] = [[10, 10, 14, R.thatch], [24, 12, 18, R.blue], [40, 8, 12, R.cloth], [50, 6, 10, R.thatch]];
    for (const [x0, w, h, r] of cloths)
      for (let x = 0; x < w * s; x++) {
        const y0 = Math.round(sag(x0 * s + x));
        for (let y = 0; y < h * s - (x % (4 * s) === 0 ? s : 0); y++) p.set(Math.round(x0 * s + x), y0 + y, at(r, r.length - 2 + (x < 2 * s ? 0 : x > w * s - 2 * s ? -2 : -1) + (y === 0 ? 1 : 0)));
      }
  }, A, 0, [26, 3, 14]),
  /** A hitching rail for horses by the road. */
  hitch: (A) => make(40, 26, (p, s) => {
    const yb = p.h - 3;
    for (const x of [5, 33]) stick(p, x * s, yb, x * s, yb - 17 * s, R.wood, 3, Math.round(2 * s));
    for (let y = 0; y < 2 * s; y++) for (let x = 3 * s; x < 37 * s; x++) p.set(Math.round(x), Math.round(yb - 16 * s + y), R.wood[y === 0 ? 5 : 2]);
    for (let k = 0; k < 6 * s; k++) p.set(Math.round(14 * s + Math.sin(k * 0.5) * s), Math.round(yb - 14 * s + k), R.thatch[2]); // a rope tied on
  }, A, 0.2, [16, 3, 6]),
  /** A grindstone in its wooden frame, crank at the side. */
  grindstone: (A) => make(30, 30, (p, s) => {
    const yb = p.h - 3;
    for (const x of [6, 22]) stick(p, x * s, yb, (x + 2) * s, yb - 14 * s, R.wood, 3, Math.round(1.5 * s));
    box(p, 5 * s, yb - 12 * s, 20 * s, 2 * s, 3 * s, R.wood, 3);
    for (let y = -9 * s; y <= 9 * s; y++) for (let x = -3 * s; x <= 3 * s; x++) { const d = Math.hypot(x / (3 * s), y / (9 * s)); if (d <= 1) p.set(Math.round(15 * s + x), Math.round(yb - 18 * s + y), at(R.stone, d < 0.25 ? 2 : x < 0 ? 5 : 3)); }
    stick(p, 19 * s, yb - 18 * s, 26 * s, yb - 18 * s, R.iron, 2);
    stick(p, 26 * s, yb - 18 * s, 26 * s, yb - 13 * s, R.iron, 2);
  }, A, 0.25, [10, 3, 5]),
  /** The smith's charcoal, heaped by the forge. */
  coal: (A) => make(30, 14, (p, s) => {
    const yb = p.h - 3;
    for (let y = 0; y < 9 * s; y++) { const t = y / (9 * s), rw = 13 * s * Math.sqrt(t); for (let x = -rw; x <= rw; x++) p.set(Math.round(15 * s + x), Math.round(yb - 9 * s + y), R.ink[(Math.round(x * 0.7 + y * 1.3) % 3 === 0 && x < 0 ? 2 : 1)]); }
  }, A, 0.2, [12, 3, 4]),
  /** An anvil on its stump. */
  anvil: (A) => make(26, 26, (p, s) => {
    const cx = 13 * s, yb = p.h - 3;
    cyl(p, cx, yb, 5.5 * s, 9 * s, R.bark, 3, R.wood, 4);
    box(p, cx - 5 * s, yb - 11 * s, 10 * s, 4 * s, 3 * s, R.iron, 2);
    for (let k = 0; k < 5 * s; k++) for (let y = 0; y < Math.max(1, 2 * s - k / 3); y++) p.set(Math.round(cx + 5 * s + k), Math.round(yb - 17 * s + 1 + y + k * 0.2), R.iron[2]); // the horn
    box(p, cx - 3 * s, yb - 9 * s, 6 * s, 2 * s, 0, R.iron, 1);
  }, A, 0.25, [8, 3, 4]),
  /** A cart wheel leaning against a wall, waiting for its new tyre. */
  cartwheel: (A) => make(22, 30, (p, s) => {
    const yb = p.h - 3;
    wheel(p, 11 * s, yb - 12 * s, 7 * s, 12 * s);
  }, A, 0, [6, 2, 4]),
};
