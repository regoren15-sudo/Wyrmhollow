/**
 * Vegetation and rocks for the 32 px art. Each species has its own construction, not one blob in
 * different colours:
 *  - oak: a short thick trunk with a root flare, forking into crooked limbs; a broad, uneven crown
 *    built from leaf clusters at the limb ends, with gaps where branches show through;
 *  - birch: a slim pale trunk with dark marks, a narrow airy crown of small clusters;
 *  - spruce: tiers of drooping boughs, dark blue-green, lit on the left;
 *  - dead tree, bushes, ferns, reeds, boulders, stumps.
 *
 * Leaf clusters are small shaded balls (lit top-left, dark under the cluster above), so the crown
 * reads as foliage in clumps rather than noise. Every sprite has a dark selective outline and comes
 * with its own ground shadow (the crown's silhouette laid flat and moved away from the sun).
 */
import { Pix, RGB } from '../pixel';
import { R, snap } from './palette';

type Rnd = () => number;
export interface Sprite {
  pix: Pix;
  /** Feet of the sprite (trunk base) in its pixels. */
  ax: number; ay: number;
  /** Ground shadow: mask (1 = shadow) and where its top-left lies relative to the feet. */
  shadow?: { w: number; h: number; data: Uint8Array; dx: number; dy: number };
  /** Collision radius in tiles (0: walk through). */
  r: number;
}

/** Light comes from the top left and a little from the front (screen coordinates, y down). */
const L = (() => { const v = [-0.52, -0.66, 0.54]; const k = Math.hypot(...v); return v.map((x) => x / k); })();
/** Sun for ground shadows (ground px per px of height), the same for every object in the scene. */
export const SUN = { kx: 0.42, ky: 0.14 };

interface Blob { x: number; y: number; r: number; z: number; big: boolean; tone: number }

/**
 * Paint a canopy of leaf clusters into p. Returns the mask of painted pixels.
 * `tone` per clump lets lower or inner clumps sit deeper in shade.
 */
function canopy(p: Pix, rnd: Rnd, clumps: { x: number; y: number; r: number; z: number; tone?: number }[], pal: RGB[], leaf: number, bias = 0): Uint8Array {
  const blobs: Blob[] = [];
  for (const c of clumps) {
    blobs.push({ x: c.x, y: c.y, r: c.r * 0.9, z: c.z, big: true, tone: c.tone ?? 0 });
    const n = Math.round(((c.r * c.r) / (leaf * leaf)) * 0.75);
    for (let k = 0; k < n; k++) {
      const a = rnd() * Math.PI * 2, rim = rnd() < 0.45;
      const d = rim ? c.r * (0.78 + rnd() * 0.28) : Math.sqrt(rnd()) * c.r * 0.8;
      const bx = c.x + Math.cos(a) * d, by = c.y + Math.sin(a) * d * 0.92;
      const bz = c.z + Math.sqrt(Math.max(0, c.r * c.r - d * d)) * 0.9;
      blobs.push({ x: bx, y: by, r: leaf * (0.7 + rnd() * 0.6), z: bz, big: false, tone: c.tone ?? 0 });
    }
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of blobs) { x0 = Math.min(x0, b.x - b.r); y0 = Math.min(y0, b.y - b.r); x1 = Math.max(x1, b.x + b.r); y1 = Math.max(y1, b.y + b.r); }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2;
  const X0 = Math.max(0, Math.floor(x0)), Y0 = Math.max(0, Math.floor(y0)), X1 = Math.min(p.w - 1, Math.ceil(x1)), Y1 = Math.min(p.h - 1, Math.ceil(y1));
  const W = X1 - X0 + 1, Hh = Y1 - Y0 + 1;
  const hgt = new Float32Array(W * Hh).fill(-1e9), own = new Int32Array(W * Hh).fill(-1);
  const bigH = new Float32Array(W * Hh).fill(-1e9), bigOwn = new Int32Array(W * Hh).fill(-1);
  blobs.forEach((b, k) => {
    const reach = b.big ? b.r * 1.25 : b.r;
    for (let y = Math.max(Y0, Math.floor(b.y - reach)); y <= Math.min(Y1, Math.ceil(b.y + reach)); y++)
      for (let x = Math.max(X0, Math.floor(b.x - reach)); x <= Math.min(X1, Math.ceil(b.x + reach)); x++) {
        const dx = x + 0.5 - b.x, dy = y + 0.5 - b.y, d2 = dx * dx + dy * dy;
        const i = (y - Y0) * W + (x - X0);
        if (b.big) {
          // the mass this pixel belongs to (its light), counted a little beyond its rim
          const hb = b.z + Math.sqrt(Math.max(0, reach * reach - d2));
          if (d2 <= reach * reach && hb > bigH[i]) { bigH[i] = hb; bigOwn[i] = k; }
        }
        if (d2 > b.r * b.r) continue;
        const h = b.z + Math.sqrt(b.r * b.r - d2) * (b.big ? 0.6 : 1);
        if (h > hgt[i]) { hgt[i] = h; own[i] = k; }
      }
  });
  const mask = new Uint8Array(p.w * p.h);
  for (let y = Y0; y <= Y1; y++)
    for (let x = X0; x <= X1; x++) {
      const i = (y - Y0) * W + (x - X0), k = own[i];
      if (k < 0) continue;
      const b = blobs[k], m = blobs[bigOwn[i] >= 0 ? bigOwn[i] : k];
      // light follows the big masses of the crown...
      const mr = m.big ? m.r * 1.25 : m.r;
      const mx = (x + 0.5 - m.x) / mr, my = (y + 0.5 - m.y) / mr, mz = Math.sqrt(Math.max(0, 1 - mx * mx - my * my));
      let s = (mx * L[0] + my * L[1] + mz * L[2]) * 0.7;
      // ...the leaf clusters only add their own small roundness on top
      const nx = (x + 0.5 - b.x) / b.r, ny = (y + 0.5 - b.y) / b.r, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      s += (nx * L[0] + ny * L[1] + nz * L[2] - 0.45) * 0.28;
      // the crown's overall form: lit upper left, dark underside
      const gx = (x - cx) / rx, gy = (y - cy) / ry;
      s += -gx * 0.16 - gy * 0.3 + m.tone * 0.3 + bias - 0.08;
      // a cluster higher up throws shade on the one below it
      const up = y > Y0 ? own[i - W] : -1, ur = y > Y0 && x < X1 ? own[i - W + 1] : -1;
      if ((up >= 0 && up !== k && hgt[i - W] > hgt[i] + 1.5) || (ur >= 0 && ur !== k && hgt[i - W + 1] > hgt[i] + 2)) s -= 0.36;
      // depth: masses lower in the crown and further back sit in cooler shade
      if (m.big && m.z < 3) s -= 0.12;
      const st = s < -0.5 ? 1 : s < -0.22 ? 2 : s < 0.05 ? 3 : s < 0.3 ? 4 : s < 0.5 ? 5 : s < 0.66 ? 6 : 7;
      p.set(x, y, pal[Math.min(pal.length - 1, st)]);
      mask[y * p.w + x] = 1;
    }
  return mask;
}

/** A tapering limb from a to b, lit on the left. */
function limb(p: Pix, ax: number, ay: number, bx: number, by: number, w0: number, w1: number, bark: RGB[]): void {
  const len = Math.hypot(bx - ax, by - ay), n = Math.ceil(len * 2);
  for (let k = 0; k <= n; k++) {
    const t = k / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, w = w0 + (w1 - w0) * t;
    for (let j = 0; j < Math.max(1, Math.round(w)); j++) {
      const xx = Math.round(x - w / 2 + j);
      const f = j / Math.max(1, w - 1);
      p.set(xx, Math.round(y), bark[w < 2 ? 1 : f < 0.34 ? 3 : f < 0.75 ? 2 : 1]);
    }
  }
}

/** A trunk from the ground up: root flare, bark grooves in short runs, crown shade at the top. */
function trunk(p: Pix, rnd: Rnd, x: number, base: number, top: number, wb: number, wt: number, lean: number, bark: RGB[], birch = false): (y: number) => number {
  const H = base - top;
  // not a pole: a lean, a second bend higher up, and a width that swells and pinches
  const bend = (rnd() - 0.5) * wb * 0.5, bendAt = 0.35 + rnd() * 0.3;
  const cxAt = (y: number) => { const t = (base - y) / H; return x + lean * Math.sin(t * Math.PI * 0.6) + bend * Math.sin(Math.min(1, t / bendAt) * Math.PI) * (t < bendAt ? 1 : 0.4); };
  const swell = Array.from({ length: 4 }, () => (rnd() - 0.5) * 0.18);
  const knots = Array.from({ length: birch ? 0 : 1 + Math.floor(rnd() * 2) }, () => ({ t: 0.25 + rnd() * 0.55, side: rnd() < 0.5 ? -1 : 1 }));
  const grooves = Array.from({ length: Math.ceil(wb) + 6 }, () => rnd());
  for (let y = top; y <= base; y++) {
    const t = (base - y) / H;
    let w = (wb + (wt - wb) * t) * (1 + swell[Math.min(3, Math.floor(t * 4))] * Math.sin(t * Math.PI * 4));
    const flare = base - y < 9 ? Math.pow((9 - (base - y)) / 9, 2) * wb * 0.55 : 0;
    w += flare;
    const c = cxAt(y), l = Math.round(c - w / 2), r = Math.round(c + w / 2);
    for (let xx = l; xx <= r; xx++) {
      const f = (xx - l) / Math.max(1, r - l);
      let st = f < 0.25 ? 4 : f < 0.55 ? 3 : f < 0.82 ? 2 : 1;
      if (birch) {
        st = f < 0.3 ? 4 : f < 0.7 ? 3 : 2;
        const band = Math.floor((y + Math.floor(grooves[0] * 9)) / 5);
        if ((Math.sin(band * 12.9898 + grooves[1] * 7) * 43758.5453) % 1 > 0.55 && Math.abs(f - 0.3 - ((band * 0.37) % 0.5)) < 0.22) st = 0;
        if (base - y < 6 && f > 0.4) st = Math.min(st, 1); // birches are dark and rough at the foot
      } else {
        const g = grooves[((xx - Math.round(c)) & 7) % grooves.length];
        if (g < 0.42 && (y + Math.floor(g * 40)) % 11 < 8 && f > 0.12 && f < 0.9) st -= 1; // bark furrows in runs
        else if (g > 0.85 && f < 0.5 && (y + Math.floor(g * 30)) % 13 < 5) st += 1; // a lit ridge
      }
      for (const k of knots) {
        const ky = base - k.t * H, kx = c + k.side * w * 0.3;
        const d = Math.hypot(xx - kx, (y - ky) * 0.8);
        if (d < 1.1) st = Math.max(1, st - 2); else if (d < 2.2) st = Math.min(5, st + (xx < kx ? 1 : -1));
      }
      if (y - top < 5) st -= 1; // shade under the crown
      p.set(xx, y, bark[Math.max(0, Math.min(bark.length - 1, st))]);
    }
  }
  // roots: three or four reaching out over the ground, lit on top, sinking in
  const nR = birch ? 2 : 3 + Math.floor(rnd() * 2);
  for (let k = 0; k < nR; k++) {
    const side = k % 2 ? 1 : -1, len = wb * (0.5 + rnd() * 0.6) + 3, rise = 2 + rnd() * 2;
    const sx = x + side * wb * (0.25 + rnd() * 0.2), dy = k > 1 ? 1 : 0;
    for (let j = 0; j < len; j++) {
      const f = j / len, xx = Math.round(sx + side * j), yy = Math.round(base + dy - (1 - f) * rise * 0.6);
      const th = Math.max(1, Math.round((1 - f) * 3));
      for (let q = 0; q < th; q++) p.set(xx, yy - q, bark[q === th - 1 ? (side < 0 ? 4 : 3) : side < 0 ? 2 : 1]);
    }
  }
  return cxAt;
}

/** A shadow from a canopy mask: the silhouette laid flat on the ground and pushed away from the sun. */
function shadowFrom(mask: Uint8Array, w: number, h: number, ax: number, _ay: number, heightOf: (y: number) => number, trunkW: number): Sprite['shadow'] {
  // the crown as a body around its centre height: laid flat (squashed) and moved along the sun
  let sy = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) { sy += y; n++; }
  if (!n) return undefined;
  const cy = sy / n, hc = heightOf(cy);
  const pts: [number, number][] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) pts.push([Math.round(x - ax + SUN.kx * hc), Math.round((y - cy) * 0.5 + SUN.ky * hc)]);
  // the trunk's stripe from the foot to under the crown
  for (let z = 0; z < hc; z++) for (let k = -Math.floor(trunkW / 2); k <= Math.floor(trunkW / 2); k++) pts.push([Math.round(k + SUN.kx * z), Math.round(SUN.ky * z)]);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const sw = x1 - x0 + 1, sh = y1 - y0 + 1, data = new Uint8Array(sw * sh);
  for (const [x, y] of pts) data[(y - y0) * sw + (x - x0)] = 1;
  const out = data.slice();
  for (let y = 1; y < sh - 1; y++) for (let x = 1; x < sw - 1; x++) if (!data[y * sw + x] && data[(y - 1) * sw + x] && data[(y + 1) * sw + x]) out[y * sw + x] = 1;
  return { w: sw, h: sh, data: out, dx: x0, dy: y0 };
}

/**
 * A tree from a finished picture (external PNG, already outlined and in the palette) with the foot of its
 * trunk at (ax, ay): the ground shadow is built like for the drawn trees, from the crown (the rows above
 * the trunk, where the silhouette gets wide) and a trunk stripe.
 */
export function treeFromImage(p: Pix, ax: number, ay: number, r = 0.4): Sprite {
  const widths: number[] = [];
  for (let y = 0; y < p.h; y++) { let n = 0; for (let x = 0; x < p.w; x++) if (p.data[(y * p.w + x) * 4 + 3] > 127) n++; widths.push(n); }
  const widest = Math.max(...widths);
  let crownBottom = ay;
  while (crownBottom > 0 && widths[crownBottom] < widest * 0.35) crownBottom--;
  const trunk = widths.slice(crownBottom + 1, ay - 2).filter((n) => n > 0).sort((a, b) => a - b);
  const trunkW = trunk.length ? trunk[trunk.length >> 1] : 4;
  const mask = new Uint8Array(p.w * p.h);
  for (let y = 0; y <= crownBottom; y++) for (let x = 0; x < p.w; x++) if (p.data[(y * p.w + x) * 4 + 3] > 127) mask[y * p.w + x] = 1;
  return { pix: p, ax, ay, shadow: shadowFrom(mask, p.w, p.h, ax, ay, (y) => ay - y, trunkW), r };
}

function finish(p: Pix, ax: number, ay: number, mask: Uint8Array | null, heightOf: (y: number) => number, trunkW: number, r: number): Sprite {
  const shadow = mask ? shadowFrom(mask, p.w, p.h, ax, ay, heightOf, trunkW) : undefined;
  return { pix: snap(p.outlined()), ax: ax + 1, ay: ay + 1, shadow, r };
}

/** Broadleaf tree (oak-like). size ~1: about 2.7× a person tall at 32 px tiles. A = art scale. */
export function oak(rnd: Rnd, A: number, size = 1, autumn = false): Sprite {
  const s = (A / 2) * size;
  const W = Math.round(150 * s), H = Math.round(168 * s);
  const p = new Pix(W, H);
  const ax = Math.round(W / 2 + (rnd() - 0.5) * 8 * s), ay = H - 3;
  const forkY = ay - Math.round((50 + rnd() * 10) * s);
  const cxAt = trunk(p, rnd, ax, ay, forkY, 13 * s, 9 * s, (rnd() - 0.5) * 8 * s, R.bark);
  const fx = cxAt(forkY);
  const clumps: { x: number; y: number; r: number; z: number; tone?: number }[] = [];
  // limbs: crooked, spreading unevenly, each forking once; the crown masses hang at their ends
  const nL = 3 + Math.floor(rnd() * 3);
  const skew = (rnd() - 0.5) * 0.5;
  // each oak its own habit: broad and spreading, tall and oval, or lopsided
  const habit = rnd(), wide = habit < 0.4 ? 1.25 : habit < 0.75 ? 0.85 : 1.05, tall = habit < 0.4 ? 0.85 : habit < 0.75 ? 1.2 : 1;
  for (let k = 0; k < nL; k++) {
    const a = -Math.PI / 2 + skew + (k / (nL - 1) - 0.5) * (2 + rnd() * 0.5) + (rnd() - 0.5) * 0.35;
    const len = (28 + rnd() * 22) * s;
    const mx = fx + Math.cos(a) * len * 0.5 * wide + (rnd() - 0.5) * 6 * s, my = forkY + Math.sin(a) * len * 0.5 * tall;
    const ex = fx + Math.cos(a) * len * wide, ey = forkY + Math.sin(a) * len * 0.8 * tall - 6 * s;
    limb(p, fx, forkY, mx, my, 7 * s, 4.5 * s, R.bark);
    limb(p, mx, my, ex, ey, 4.5 * s, 2 * s, R.bark);
    const a2 = a + (rnd() < 0.5 ? -0.7 : 0.7);
    const sx = mx + Math.cos(a2) * len * 0.45, sy = my + Math.sin(a2) * len * 0.4;
    limb(p, mx, my, sx, sy, 3 * s, 1.5 * s, R.bark);
    const side = Math.abs(Math.cos(a));
    clumps.push({ x: ex, y: ey, r: (17 + rnd() * 7) * s, z: 8 - side * 8, tone: -side * 0.15 });
    clumps.push({ x: sx, y: sy + 4 * s, r: (11 + rnd() * 5) * s, z: 0, tone: -0.35 });
  }
  // the dome over the fork, and a few masses filling the shape out unevenly
  clumps.push({ x: fx + (rnd() - 0.5) * 12 * s, y: forkY - 48 * s * tall, r: (20 + rnd() * 5) * s, z: 14 });
  for (let k = 0; k < 3; k++) clumps.push({ x: fx + (rnd() - 0.5) * 56 * s * wide, y: forkY - (24 + rnd() * 26) * s * tall, r: (13 + rnd() * 6) * s, z: 6 + rnd() * 6, tone: -0.05 });
  for (const c of clumps) { c.x = Math.max(c.r + 3, Math.min(W - c.r - 3, c.x)); c.y = Math.max(c.r + 3, c.y); }
  const pal = autumn ? R.autumn.concat([R.autumn[5], R.autumn[5]]) : R.oak;
  const crown = new Pix(W, H);
  const mask = canopy(crown, rnd, clumps, pal, 3.2 * s);
  // one or two small openings low in the crown where a limb shows through
  const gaps = 1 + Math.floor(rnd() * 2);
  for (let g = 0; g < gaps; g++) {
    const c = clumps[Math.floor(rnd() * nL) * 2];
    const gx = (c.x + fx) / 2, gy = c.y + c.r * 0.55, gr = (1.6 + rnd()) * s;
    for (let y = Math.floor(gy - gr); y <= gy + gr; y++)
      for (let x = Math.floor(gx - gr * 2); x <= gx + gr * 2; x++) {
        if (((x - gx) / 2) ** 2 + (y - gy) ** 2 > gr * gr || x < 0 || y < 0 || x >= W || y >= H || !mask[y * W + x]) continue;
        mask[y * W + x] = 0;
      }
  }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (mask[y * W + x]) { const i = (y * W + x) * 4; p.set(x, y, [crown.data[i], crown.data[i + 1], crown.data[i + 2]]); }
      else if (!p.alpha(x, y) && y < forkY && isInside(mask, W, H, x, y)) p.set(x, y, pal[1]);
    }
  // twigs: a few bare tips poking out of the crown's edge, mostly on the shaded side and below
  for (let k = 0; k < 5; k++) {
    const c = clumps[Math.floor(rnd() * clumps.length)], a = (rnd() < 0.7 ? 0.2 : -2.6) + rnd() * 1.6;
    let tx = c.x + Math.cos(a) * c.r * 0.8, ty = c.y + Math.sin(a) * c.r * 0.8;
    for (let j = 0; j < 7 * s; j++) {
      tx += Math.cos(a) * 0.9; ty += Math.sin(a) * 0.9 - 0.15;
      const xi = Math.round(tx), yi = Math.round(ty);
      if (xi < 1 || yi < 1 || xi >= W - 1 || yi >= H - 1) break;
      if (!mask[yi * W + xi]) p.set(xi, yi, R.bark[j < 3 ? 1 : 2]);
    }
  }
  return finish(p, ax, ay, mask, (y) => Math.max(0, ay - y), 11 * s, 0.34);
}

/** Is (x, y) enclosed by mask pixels left, right and above? (a gap inside the crown) */
function isInside(mask: Uint8Array, W: number, H: number, x: number, y: number): boolean {
  let l = false, r = false, u = false;
  for (let k = 1; k < 14 && !l; k++) l = x - k >= 0 && !!mask[y * W + x - k];
  for (let k = 1; k < 14 && !r; k++) r = x + k < W && !!mask[y * W + x + k];
  for (let k = 1; k < 14 && !u; k++) u = y - k >= 0 && !!mask[(y - k) * W + x];
  void H;
  return l && r && u;
}

/** Birch: slim, pale, an airy crown that lets the light through. */
export function birch(rnd: Rnd, A: number, size = 1): Sprite {
  const s = (A / 2) * size;
  const W = Math.round(78 * s), H = Math.round(150 * s);
  const p = new Pix(W, H);
  const ax = Math.round(W / 2), ay = H - 3, top = Math.round(26 * s);
  const cxAt = trunk(p, rnd, ax, ay, top, 6 * s, 3 * s, (rnd() - 0.5) * 8 * s, R.birchBark, true);
  const clumps: { x: number; y: number; r: number; z: number; tone?: number }[] = [];
  const n = 10 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) {
    // clumps hang either side of the trunk on thin drooping twigs, leaving the white trunk in view
    const t = k / (n - 1), y = top + 8 * s + t * 72 * s, side = k % 2 ? 1 : -1;
    const r = (7 + rnd() * 3) * s * (0.8 + t * 0.4);
    const x = cxAt(y) + side * (r * 0.85 + (2 + rnd() * 6) * s * (0.5 + t * 0.6));
    limb(p, cxAt(y + 6 * s), y + 6 * s, x, y + 4 * s, 2 * s, 1, R.bark);
    clumps.push({ x, y: y + 4 * s, r, z: 5 - t * 5, tone: -t * 0.25 });
  }
  clumps.push({ x: cxAt(top), y: top + 5 * s, r: 7 * s, z: 7 });
  for (const c of clumps) { c.x = Math.max(c.r + 2, Math.min(W - c.r - 2, c.x)); c.y = Math.max(c.r + 2, c.y); }
  const crown = new Pix(W, H);
  const mask = canopy(crown, rnd, clumps, R.birch.concat([R.birch[5]]), 2.4 * s, 0.05);
  // airy: small openings where the trunk and the light show through
  for (let g = 0; g < 4; g++) {
    const c = clumps[Math.floor(rnd() * clumps.length)];
    const gx = c.x + (rnd() - 0.5) * c.r, gy = c.y + (rnd() - 0.2) * c.r * 0.8, gr = (1.1 + rnd() * 0.8) * s;
    for (let y = Math.floor(gy - gr); y <= gy + gr; y++) for (let x = Math.floor(gx - gr * 1.5); x <= gx + gr * 1.5; x++) if (((x - gx) / 1.5) ** 2 + (y - gy) ** 2 <= gr * gr && x >= 0 && y >= 0 && x < W && y < H) mask[y * W + x] = 0;
  }
  for (let i = 0; i < W * H; i++) if (mask[i]) { const x = i % W, y = (i / W) | 0, j = i * 4; p.set(x, y, [crown.data[j], crown.data[j + 1], crown.data[j + 2]]); }
  return finish(p, ax, ay, mask, (y) => Math.max(0, ay - y), 4 * s, 0.22);
}

/** Spruce: tiers of drooping boughs, the lowest widest, each tier shading the one under it. */
export function spruce(rnd: Rnd, A: number, size = 1): Sprite {
  const s = (A / 2) * size;
  const W = Math.round(66 * s), H = Math.round(150 * s);
  const p = new Pix(W, H);
  const ax = Math.round(W / 2), ay = H - 3, top = Math.round(4 * s), skirt = ay - Math.round(12 * s);
  trunk(p, rnd, ax, ay, skirt - 10 * s, 6 * s, 4 * s, 0, R.bark);
  const mask = new Uint8Array(W * H);
  const tiers = 7 + Math.floor(rnd() * 2);
  const pal = R.pine;
  for (let k = 0; k < tiers; k++) {
    const t0 = k / tiers, t1 = (k + 1.55) / tiers;
    const yt = top + (skirt - top) * t0 * 0.92, yb = top + (skirt - top) * Math.min(1, t1);
    const half = (5 + 27 * Math.pow((k + 1) / tiers, 0.9)) * s;
    const tipW = 5 * s, phase = rnd() * tipW;
    for (let y = Math.floor(yt); y <= Math.ceil(yb); y++)
      for (let x = Math.floor(ax - half - 2); x <= Math.ceil(ax + half + 2); x++) {
        const dx = x + 0.5 - ax, ad = Math.abs(dx);
        const f = (y - yt) / (yb - yt);
        if (f < 0) continue;
        // the bough outline: widening downwards, a drooping saw-tooth at the bottom
        const wAt = half * Math.pow(Math.min(1, f * 1.15), 0.75);
        const tooth = ((ad + phase) % tipW) / tipW;
        const bottom = yb - Math.abs(tooth - 0.5) * 2 * 3.2 * s - (ad / half) * -2 * s;
        if (ad > wAt || y > bottom) continue;
        // shade: lit left, dark right, dark at the top of the tier (under the one above), needles as down-slanting strokes
        let v = -dx / half * 0.55 + (f - 0.5) * 0.5 + (k / tiers) * -0.15;
        const stroke = ((y - yt) - ad * 0.55 + phase * 3) % (3 * s);
        if (stroke < 1) v += dx < 0 ? 0.3 : -0.25;
        if (f < 0.18 && k > 0) v -= 0.5;
        if (y > bottom - 1.5) v += dx < 0 ? 0.35 : 0.1; // lit tips
        const st = v < -0.55 ? 0 : v < -0.25 ? 1 : v < 0.05 ? 2 : v < 0.3 ? 3 : v < 0.55 ? 4 : 5;
        p.set(x, y, pal[st]);
        mask[y * W + x] = 1;
      }
  }
  return finish(p, ax, ay, mask, (y) => Math.max(0, ay - y), 5 * s, 0.26);
}

/** A dead tree: grey trunk and bare crooked branches. */
export function deadTree(rnd: Rnd, A: number, size = 1): Sprite {
  const s = (A / 2) * size;
  const W = Math.round(80 * s), H = Math.round(110 * s);
  const p = new Pix(W, H);
  const ax = Math.round(W / 2), ay = H - 3, fork = ay - Math.round(36 * s);
  const grey = [R.stone[0], R.stone[1], R.stone[2], R.stone[3], R.stone[4], R.stone[5]] as RGB[];
  const cxAt = trunk(p, rnd, ax, ay, fork, 8 * s, 5 * s, (rnd() - 0.5) * 6 * s, grey);
  const branch = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
    const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len;
    limb(p, x, y, ex, ey, w, Math.max(1, w * 0.6), grey);
    if (depth > 0) { branch(ex, ey, a - 0.5 - rnd() * 0.3, len * 0.65, w * 0.6, depth - 1); branch(ex, ey, a + 0.4 + rnd() * 0.3, len * 0.6, w * 0.6, depth - 1); }
  };
  branch(cxAt(fork), fork, -Math.PI / 2 - 0.5, 22 * s, 4 * s, 2);
  branch(cxAt(fork), fork, -Math.PI / 2 + 0.6, 20 * s, 4 * s, 2);
  branch(cxAt(fork + 10 * s), fork + 10 * s, -0.3, 14 * s, 2.5 * s, 1);
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) mask[i] = p.data[i * 4 + 3] ? 1 : 0;
  return finish(p, ax, ay, mask, (y) => Math.max(0, ay - y), 6 * s, 0.25);
}

/** A bush: a few low leaf clumps sitting on the ground, optional berries or blossom. */
export function bush(rnd: Rnd, A: number, size = 1, berries?: RGB): Sprite {
  const s = (A / 2) * size;
  const W = Math.round(46 * s), H = Math.round(34 * s);
  const p = new Pix(W, H);
  const ax = Math.round(W / 2), ay = H - 2;
  const clumps = [
    { x: ax - 9 * s, y: ay - 10 * s, r: 9 * s, z: 2, tone: -0.1 },
    { x: ax + 9 * s, y: ay - 10 * s, r: 9 * s, z: 1, tone: -0.25 },
    { x: ax + (rnd() - 0.5) * 4 * s, y: ay - 17 * s, r: 11 * s, z: 6 },
  ];
  if (rnd() < 0.6) clumps.push({ x: ax + (rnd() < 0.5 ? -13 : 13) * s, y: ay - 7 * s, r: 7 * s, z: 0, tone: -0.3 });
  const mask = canopy(p, rnd, clumps, R.oak, 3 * s, 0.02);
  // the base sits in its own shade
  for (let x = 0; x < W; x++) for (let k = 1; k <= 2; k++) { const y = ay - k + 1; if (mask[y * W + x]) p.set(x, y, R.oak[1]); }
  if (berries) for (let k = 0; k < 9; k++) {
    const x = Math.round(ax + (rnd() - 0.5) * 30 * s), y = Math.round(ay - 6 * s - rnd() * 16 * s);
    if (mask[y * W + x] && mask[y * W + x + 1]) { p.set(x, y, berries); p.set(x + 1, y, berries); p.set(x, y - 1, [Math.min(255, berries[0] + 50), Math.min(255, berries[1] + 50), Math.min(255, berries[2] + 40)]); }
  }
  return finish(p, ax, ay, mask, (y) => Math.max(0, ay - y), 0, 0.22);
}

/** A fern: arching fronds with little leaflets. */
export function fern(rnd: Rnd, A: number): Sprite {
  const s = A / 2;
  const W = Math.round(34 * s), H = Math.round(22 * s);
  const p = new Pix(W, H);
  const ax = Math.round(W / 2), ay = H - 2;
  const n = 5 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) {
    const a = -Math.PI / 2 + (k / (n - 1) - 0.5) * 2.6;
    const len = (11 + rnd() * 5) * s;
    for (let t = 0; t < len; t++) {
      const f = t / len, droop = f * f * 6 * s;
      const x = Math.round(ax + Math.cos(a) * t), y = Math.round(ay - 2 + Math.sin(a) * t * 0.9 + droop);
      const lit = Math.cos(a) < 0.1;
      p.set(x, y, R.oak[lit ? 4 : 3]);
      if (t % 2 === 0 && f > 0.15 && f < 0.9) { p.set(x, y - 1, R.oak[lit ? 5 : 4]); p.set(x + (Math.cos(a) > 0 ? 1 : -1), y + 1, R.oak[2]); }
    }
  }
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) mask[i] = p.data[i * 4 + 3] ? 1 : 0;
  return finish(p, ax, ay, mask, (y) => Math.max(0, ay - y) * 0.5, 0, 0);
}

/** Reeds by the water: tall blades, a few brown heads. */
export function reeds(rnd: Rnd, A: number): Sprite {
  const s = A / 2;
  const W = Math.round(24 * s), H = Math.round(36 * s);
  const p = new Pix(W, H);
  const ax = Math.round(W / 2), ay = H - 2;
  const n = 7 + Math.floor(rnd() * 5);
  for (let k = 0; k < n; k++) {
    const bx = ax + (rnd() - 0.5) * 16 * s, h = (16 + rnd() * 16) * s, lean = (rnd() - 0.5) * 6 * s;
    for (let t = 0; t < h; t++) { const f = t / h; p.set(Math.round(bx + lean * f * f), ay - t, R.dry[f > 0.8 ? 3 : bx < ax ? 2 : 1]); }
    if (rnd() < 0.35) for (let t = 0; t < 4 * s; t++) { const x = Math.round(bx + lean * 0.8), y = Math.round(ay - h + 2 + t); p.set(x, y, R.wood[2]); p.set(x + 1, y, R.wood[1]); }
  }
  return finish(p, ax, ay, null, () => 0, 0, 0);
}

/** A boulder: a few fused lumps with flat facets, moss on the lit top. */
export function boulder(rnd: Rnd, A: number, size = 1): Sprite {
  const s = (A / 2) * size;
  const W = Math.round(40 * s), H = Math.round(30 * s);
  const p = new Pix(W, H);
  const ax = Math.round(W / 2), ay = H - 3;
  const lumps = [{ x: ax - 3 * s, y: ay - 10 * s, rx: 15 * s, ry: 11 * s }, { x: ax + 7 * s, y: ay - 7 * s, rx: 10 * s, ry: 8 * s }];
  if (rnd() < 0.5) lumps.push({ x: ax - 11 * s, y: ay - 5 * s, rx: 7 * s, ry: 5 * s });
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let best = -1, nx = 0, ny = 0;
      for (const l of lumps) {
        const dx = (x + 0.5 - l.x) / l.rx, dy = (y + 0.5 - l.y) / l.ry, d = 1 - dx * dx - dy * dy;
        if (d > 0 && l.y + Math.sqrt(d) * l.ry > best) { best = l.y + Math.sqrt(d) * l.ry; nx = dx; ny = dy; }
      }
      if (best < 0 || y > ay) continue;
      // faceted: the normal snapped to a few directions
      const a = Math.round(Math.atan2(ny, nx) / (Math.PI / 3)) * (Math.PI / 3), r = Math.min(1, Math.hypot(nx, ny));
      const fx = Math.cos(a) * (r > 0.45 ? r : 0), fy = Math.sin(a) * (r > 0.45 ? r : 0);
      const v = -fx * 0.6 - fy * 0.75 + 0.1;
      let st = v < -0.45 ? 1 : v < -0.05 ? 2 : v < 0.3 ? 3 : v < 0.6 ? 4 : 5;
      const moss = fy < -0.3 && fx < 0.4 && ((x * 7 + y * 13) % 11) < 8;
      p.set(x, y, moss ? R.oak[st + 1] : R.stone[st]);
      if (y >= ay - 1) p.set(x, y, R.stone[1]);
      mask[y * W + x] = 1;
    }
  return finish(p, ax, ay, mask, (y) => Math.max(0, ay - y) * 0.7, 0, 0.3 * size);
}

/** A stump with its rings showing. */
export function stump(rnd: Rnd, A: number): Sprite {
  const s = A / 2;
  const W = Math.round(22 * s), H = Math.round(18 * s);
  const p = new Pix(W, H);
  const ax = Math.round(W / 2), ay = H - 2, rw = 8 * s, top = ay - 9 * s;
  for (let y = Math.round(top); y <= ay; y++) for (let x = Math.round(ax - rw); x <= ax + rw; x++) { const f = (x - ax + rw) / (2 * rw); p.set(x, y, R.bark[f < 0.3 ? 4 : f < 0.7 ? 3 : 1]); }
  for (let y = -4 * s; y <= 4 * s; y++) for (let x = -rw; x <= rw; x++) {
    const d = Math.hypot(x / rw, y / (4 * s));
    if (d <= 1) p.set(Math.round(ax + x), Math.round(top + y), d > 0.85 ? R.bark[2] : Math.round(d * 4 + rnd() * 0.3) % 2 ? R.wood[5] : R.wood[4]);
  }
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) mask[i] = p.data[i * 4 + 3] ? 1 : 0;
  return finish(p, ax, ay, mask, (y) => Math.max(0, ay - y), 0, 0.2);
}

/** A haystack: a rounded heap of straw (the canopy method in straw colours), darker at its foot. */
export function haystack(rnd: Rnd, A: number): Sprite {
  const s = A / 2;
  const W = Math.round(46 * s), H = Math.round(40 * s);
  const p = new Pix(W, H);
  const ax = Math.round(W / 2), ay = H - 2;
  const mask = canopy(p, rnd, [{ x: ax, y: ay - 14 * s, r: 16 * s, z: 6 }, { x: ax - 8 * s, y: ay - 9 * s, r: 11 * s, z: 2 }, { x: ax + 9 * s, y: ay - 9 * s, r: 11 * s, z: 1, tone: -0.2 }], R.thatch.concat([R.thatch[6]]), 2.2 * s, 0.1);
  for (let k = 0; k < 14; k++) { const x = Math.round(ax + (rnd() - 0.5) * 30 * s), y = Math.round(ay - 4 * s - rnd() * 22 * s); if (mask[y * W + x]) { p.set(x, y, R.thatch[6]); p.set(x + 1, y + 1, R.thatch[2]); } }
  for (let x = 0; x < W; x++) if (mask[(ay - 1) * W + x]) { p.set(x, ay - 1, R.thatch[1]); p.set(x, ay, R.thatch[0]); }
  return finish(p, ax, ay, mask, (y) => Math.max(0, ay - y), 0, 0.35);
}

/** A woodpile: split logs stacked against a wall, their ends showing rings. */
export function woodpile(rnd: Rnd, A: number): Sprite {
  const s = A / 2;
  const W = Math.round(40 * s), H = Math.round(26 * s);
  const p = new Pix(W, H);
  const ax = Math.round(W / 2), ay = H - 2, r = 3.2 * s;
  const rows = 3;
  for (let row = 0; row < rows; row++) {
    const n = 5 - row, y = ay - r - row * r * 1.7;
    for (let k = 0; k < n; k++) {
      const x = ax + (k - (n - 1) / 2) * r * 2.1 + (rnd() - 0.5) * s;
      for (let j = -Math.ceil(r); j <= r; j++)
        for (let i = -Math.ceil(r); i <= r; i++) {
          const d = Math.hypot(i, j) / r;
          if (d > 1) continue;
          const lit = i + j < -r * 0.5;
          p.set(Math.round(x + i), Math.round(y + j), d > 0.78 ? R.bark[lit ? 3 : 1] : d < 0.3 ? R.wood[4] : R.wood[lit ? 6 : 5]);
        }
    }
  }
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) mask[i] = p.data[i * 4 + 3] ? 1 : 0;
  return finish(p, ax, ay, mask, (y) => Math.max(0, ay - y), 0, 0.3);
}

/** A cabbage or similar leafy crop. */
export function cabbage(rnd: Rnd, A: number): Sprite {
  const s = A / 2;
  const W = Math.round(16 * s), H = Math.round(12 * s);
  const p = new Pix(W, H);
  const ax = Math.round(W / 2), ay = H - 2;
  const mask = canopy(p, rnd, [{ x: ax, y: ay - 4 * s, r: 5 * s, z: 2 }], R.birch, 1.8 * s, 0.1);
  return finish(p, ax, ay, mask, () => 2, 0, 0);
}

/** A fallen log, moss on its back, the cut end showing its rings. */
export function fallenLog(rnd: Rnd, A: number): Sprite {
  const s = A / 2;
  const W = Math.round(52 * s), H = Math.round(18 * s);
  const p = new Pix(W, H);
  const ax = Math.round(W / 2), ay = H - 2, r = 5 * s, x0 = 3 * s, x1 = W - 8 * s;
  for (let x = Math.round(x0); x < x1; x++)
    for (let j = -r; j <= r; j++) {
      const y = Math.round(ay - r + j), f = (j + r) / (2 * r);
      let st = f < 0.25 ? 4 : f < 0.55 ? 3 : f < 0.85 ? 2 : 1;
      if ((x * 7 + Math.floor(j)) % 9 === 0) st -= 1;
      const moss = f < 0.3 && ((x >> 2) * 13) % 7 < 4;
      p.set(x, y, moss ? R.oak[st + 1] : R.bark[st]);
    }
  for (let j = -r; j <= r; j++) for (let i = -r * 0.5; i <= r * 0.5; i++) {
    const d = Math.hypot(i / (r * 0.5), j / r);
    if (d <= 1) p.set(Math.round(x1 + i), Math.round(ay - r + j), d > 0.8 ? R.bark[2] : Math.round(d * 3 + rnd() * 0.2) % 2 ? R.wood[5] : R.wood[4]);
  }
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) mask[i] = p.data[i * 4 + 3] ? 1 : 0;
  return finish(p, ax, ay, mask, (y) => Math.max(0, ay - y), 0, 0.3);
}
