/**
 * Fields and kitchen gardens: ploughed earth with real furrows, and the crops as small plant sprites
 * set in rows, each with its own shape, volume and shading, drawn back to front so they overlap.
 *
 * Every field is a rectangle (the generator lays them out that way); what grows on it, how far it is
 * and which way the rows run come from its corner, so they are the same on every tile and in every
 * chunk that shows a piece of it.
 */
import { hash2, mulberry32 } from '../world/rng';
import { Pix, RGB } from './pixel';

const TILE = 16;
export type Crop = 'wheat' | 'carrot' | 'cabbage' | 'potato' | 'pumpkin';
/** 0 ploughed, 1 sown, 2 growing, 3 ripe, 4 harvested */
export type Stage = 0 | 1 | 2 | 3 | 4;
export interface Field { x0: number; y0: number; w: number; h: number; crop: Crop; stage: Stage; rows: 'h' | 'v'; garden: boolean; tone: number; key: number }

const CROPS: Crop[] = ['wheat', 'wheat', 'carrot', 'cabbage', 'potato', 'pumpkin', 'wheat'];
const GARDEN_ROWS: Crop[] = ['carrot', 'cabbage', 'potato', 'carrot', 'pumpkin', 'cabbage'];

export function fieldLook(x0: number, y0: number, x1: number, y1: number, garden: boolean, seed: number): Field {
  const w = (x1 - x0 + 1) * TILE, h = (y1 - y0 + 1) * TILE;
  const r = hash2(x0, y0, seed, 610), s2 = hash2(x0, y0, seed, 611);
  const crop = CROPS[Math.floor(r * CROPS.length)];
  const stage = (garden ? (s2 < 0.8 ? 3 : 2) : s2 < 0.13 ? 0 : s2 < 0.25 ? 1 : s2 < 0.5 ? 2 : s2 < 0.84 ? 3 : 4) as Stage;
  const rows = garden ? 'h' : w >= h ? (hash2(x0, y0, seed, 612) < 0.85 ? 'h' : 'v') : hash2(x0, y0, seed, 612) < 0.85 ? 'v' : 'h';
  return { x0: x0 * TILE, y0: y0 * TILE, w, h, crop, stage, rows, garden, tone: hash2(x0, y0, seed, 617) - 0.5, key: Math.floor(hash2(x0, y0, seed, 618) * 1e9) };
}

const shade = (c: RGB, k: number): RGB => [Math.max(0, Math.min(255, c[0] + k)), Math.max(0, Math.min(255, c[1] + k * 0.9)), Math.max(0, Math.min(255, c[2] + k * 0.7))];

// ------------------------------------------------------------------ the ground
/** How far a pixel lies inside the field, with a ragged, natural rim (negative: outside). */
function inside(f: Field, gx: number, gy: number, wobble: (x: number, y: number) => number): number {
  const lx = gx - f.x0, ly = gy - f.y0;
  const d = Math.min(lx, ly, f.w - 1 - lx, f.h - 1 - ly);
  return d + wobble(gx, gy) * 2.4;
}

/**
 * Earth of a field: ridges and furrows that wander a little, broken into clods, with pebbles; a
 * trodden headland where the plough turned, fraying into the grass. Null: grass shows.
 */
export function soilPixel(f: Field, gx: number, gy: number, seed: number, wobble: (x: number, y: number) => number): RGB | null {
  const d = inside(f, gx, gy, wobble);
  if (d < 0.6) return null;
  const hs = hash2(gx, gy, seed, 640);
  const base = shade([128, 90, 58], f.tone * 14);
  if (d < 3.6) {
    // the headland frays into the meadow: the real grass of the place shows through more and more
    // towards the rim, the earth there only a shade lighter than the field (no frame round it)
    const t = (3.6 - d) / 3;
    if (hs < t * 0.85) return null;
    return hs > 0.9 ? shade(base, 12) : shade(base, 4 + Math.round(t * 6));
  }
  if (f.garden) {
    // beds of dark, worked soil
    const ly = gy - f.y0 - 4;
    const r = ((ly % 6) + 6) % 6;
    if (r === 5) return shade(base, 18); // the little path between beds
    return r === 0 ? shade(base, -18) : hs < 0.1 ? shade(base, 4) : shade(base, -8);
  }
  const along = f.rows === 'h' ? gx - f.x0 : gy - f.y0, across0 = f.rows === 'h' ? gy - f.y0 : gx - f.x0;
  // a furrow line wanders: it steps up or down a pixel every few pixels, as the soil turned over
  const row0 = Math.floor(across0 / 4);
  const segLen = 3 + Math.floor(hash2(row0, Math.floor(along / 5), f.key, 641) * 4);
  const seg = Math.floor((along + row0 * 3) / segLen);
  const jog = Math.round(Math.sin(along * 0.045 + row0 * 1.7 + (f.key % 100)) * 0.9) + (hash2(seg, row0, f.key, 642) < 0.28 ? 1 : 0);
  const across = across0 + jog;
  const r = ((across % 4) + 4) % 4, row = Math.floor(across / 4);
  const smooth = f.stage >= 1; // sown and growing ground has softer ridges
  // the crest is a chain of clods: lit lumps of different length with darker joins between
  const lump = hash2(Math.floor((along + row * 5) / 3), row, f.key, 643);
  let c: RGB;
  if (r === 0) c = hs < 0.22 ? shade(base, -20) : shade(base, smooth ? -24 : -38); // furrow bottom, crumbs in it
  else if (r === 1) c = shade(base, lump < 0.3 ? -6 : lump < 0.75 ? (smooth ? 8 : 16) : smooth ? 14 : 26);
  else if (r === 2) c = shade(base, lump < 0.3 ? -10 : hs < 0.25 ? 0 : 6);
  else c = shade(base, smooth ? -10 : -18); // the shaded side of the ridge
  // loose clods and their shadows, a few pebbles
  const up = hash2(gx, gy - 1, seed, 640);
  if (hs < 0.04) c = shade(c, 22);
  else if (up < 0.04) c = shade(c, -20);
  if (hs > 0.996) c = [150, 146, 140];
  else if (up > 0.996) c = shade(base, -30);
  if (f.stage === 4 && f.crop === 'wheat') c = shade(c, 22); // stubble fields bleach in the sun
  return c;
}

// ------------------------------------------------------------------ plant sprites
type Rnd = () => number;
const cache = new Map<string, Pix[]>();
const OUT_K = -46; // a plant's outline is its own colour, much darker (no black lines on small crops)

function sprite(w: number, h: number, draw: (p: Pix, r: Rnd) => void, r: Rnd, outline = true): Pix {
  const p = new Pix(w, h);
  draw(p, r);
  if (!outline) return p;
  // coloured outline on the sides and bottom only, so plants stay light on top
  const out = new Pix(w, h);
  out.data.set(p.data);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (p.alpha(x, y)) continue;
    let n: RGB | null = null;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1]]) if (p.alpha(x + dx, y + dy)) { const i = ((y + dy) * w + x + dx) * 4; n = [p.data[i], p.data[i + 1], p.data[i + 2]]; break; }
    if (n) out.set(x, y, shade(n, OUT_K));
  }
  return out;
}

function variants(key: string, n: number, make: (r: Rnd, i: number) => Pix): Pix[] {
  let v = cache.get(key);
  if (!v) { v = Array.from({ length: n }, (_, i) => make(mulberry32(key.length * 7919 + i * 104729 + key.charCodeAt(0) * 31 + key.charCodeAt(key.length - 1)), i)); cache.set(key, v); }
  return v;
}

const ri = (r: Rnd, a: number, b: number) => a + Math.floor(r() * (b - a + 1));

/** A tuft of wheat: a few stalks, each ending in an ear lit from the upper left, with whiskers. */
function wheat(r: Rnd, green: boolean): Pix {
  const H = green ? ri(r, 6, 8) : ri(r, 8, 11), W = 7;
  return sprite(W, H, (p) => {
    const n = ri(r, 3, 4);
    for (let k = 0; k < n; k++) {
      const x = 1 + Math.floor((k * (W - 2)) / n) + ri(r, 0, 1), top = ri(r, 0, 2) + (green ? 0 : 0), lean = r() < 0.5 ? 0 : r() < 0.5 ? -1 : 1;
      const stalk: RGB = green ? (r() < 0.5 ? [94, 146, 68] : [108, 160, 76]) : r() < 0.5 ? [190, 152, 70] : [178, 140, 62];
      for (let y = top + 3; y < H; y++) p.set(x + (y < top + 5 ? lean : 0), y, y > H - 3 ? shade(stalk, -26) : stalk);
      if (green) { p.set(x, top + 1, [140, 190, 100]); p.set(x, top + 2, [120, 172, 86]); p.set(x + lean, top + 3, [108, 160, 76]); continue; }
      // the ear: three pixels high, two wide, lit left, shaded right; whiskers above
      const ex = x + lean;
      for (let y = top + 1; y <= top + 3; y++) { p.set(ex, y, y === top + 1 ? [250, 226, 148] : [234, 196, 100]); p.set(ex + 1, y, [196, 154, 66]); }
      if (r() < 0.7) p.set(ex + (r() < 0.5 ? 0 : 1), top, [238, 220, 160]);
    }
  }, r);
}

function stubble(r: Rnd): Pix {
  return sprite(7, 4, (p) => {
    for (let k = 0; k < ri(r, 3, 5); k++) { const x = ri(r, 0, 6), y = ri(r, 1, 2); p.set(x, y, [222, 196, 126]); p.set(x, y + 1, [174, 144, 84]); }
    if (r() < 0.4) { const y = 3, x = ri(r, 0, 3); for (let k = 0; k < 3; k++) p.set(x + k, y, [214, 188, 116]); } // a stray straw
  }, r, false);
}

function sprout(r: Rnd): Pix {
  return sprite(3, 3, (p) => { p.set(1, 0, [150, 200, 110]); p.set(1, 1, [112, 166, 82]); if (r() < 0.6) p.set(r() < 0.5 ? 0 : 2, 1, [126, 178, 90]); p.set(1, 2, [86, 130, 64]); }, r, false);
}

/** Carrot tops: feathery fronds in two greens, the orange shoulder at the ground. */
function carrot(r: Rnd, small: boolean): Pix {
  const H = small ? 4 : 6, W = 5;
  return sprite(W, H, (p) => {
    const fronds = small ? 2 : 3;
    for (let k = 0; k < fronds; k++) {
      const x = 1 + k, top = ri(r, 0, small ? 1 : 2);
      for (let y = top; y < H - 1; y++) {
        p.set(x + (y === top && k === 0 ? -1 : y === top && k === fronds - 1 ? 1 : 0), y, (y + k) % 2 ? [92, 148, 70] : [128, 184, 92]);
        if (!small && y === top + 1) p.set(x + (k - 1), y, [150, 200, 106]);
      }
    }
    if (!small) { p.set(2, H - 1, [232, 126, 48]); p.set(1, H - 1, [248, 164, 84]); p.set(3, H - 1, [196, 98, 36]); }
    else p.set(2, H - 1, [78, 120, 58]);
  }, r);
}

/** A cabbage: a pale round head in a ring of darker outer leaves, veined, lit from the upper left. */
function cabbage(r: Rnd, small: boolean): Pix {
  const W = small ? 5 : 8, H = small ? 4 : 7;
  return sprite(W, H, (p) => {
    const cx = (W - 1) / 2, cy = H - (small ? 2 : 3.2), R = small ? 2.1 : 3.6;
    // outer leaves
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = (x - cx) / R, dy = (y - cy) / (R * 0.78), d = dx * dx + dy * dy;
      if (d > 1) continue;
      let c: RGB = d > 0.55 ? [78, 128, 76] : [118, 168, 102];
      if (dx < -0.2 && dy < -0.1) c = shade(c, 22);
      if (dx > 0.3 && dy > 0.1) c = shade(c, -18);
      p.set(x, y, c);
    }
    if (!small) {
      // the head
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const dx = (x - cx) / 1.9, dy = (y - cy + 0.6) / 1.6;
        if (dx * dx + dy * dy <= 1) p.set(x, y, dx < 0 && dy < 0 ? [206, 232, 176] : dx > 0.3 ? [150, 194, 132] : [180, 216, 154]);
      }
      p.set(Math.round(cx), Math.round(cy) - 1, [140, 186, 126]); // a vein
      if (r() < 0.5) p.set(Math.round(cx) - 2, Math.round(cy) + 1, [62, 108, 66]);
    }
  }, r);
}

/** A potato plant: a bushy mound of leaves, sometimes with small pale flowers. */
function potato(r: Rnd, small: boolean): Pix {
  const W = small ? 5 : 7, H = small ? 4 : 6;
  return sprite(W, H, (p) => {
    const blobs = small ? 3 : 5;
    for (let k = 0; k < blobs; k++) {
      const bx = ri(r, 1, W - 2), by = ri(r, small ? 1 : 1, H - 2);
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = bx + dx, y = by + dy;
        if (x < 0 || x >= W || y < 0 || y >= H) continue;
        p.set(x, y, dy < 0 || dx < 0 ? [112, 156, 80] : y >= H - 2 ? [64, 102, 52] : [88, 132, 66]);
      }
    }
    if (!small && r() < 0.55) { const x = ri(r, 1, W - 2); p.set(x, 0, r() < 0.5 ? [240, 236, 220] : [200, 176, 220]); p.set(x, 1, [214, 200, 120]); }
  }, r);
}

/** A pumpkin plant: broad leaves on a vine, and (when ripe) a ribbed pumpkin beside them. */
function pumpkin(r: Rnd, small: boolean, fruit: boolean): Pix {
  const W = 9, H = small ? 4 : 7;
  return sprite(W, H, (p) => {
    // two or three big leaves
    for (let k = 0; k < (small ? 2 : 3); k++) {
      const lx = ri(r, 0, small ? 5 : 4), ly = small ? 0 : ri(r, 0, 1);
      for (let y = 0; y < 3; y++) for (let x = 0; x < 4; x++) {
        if ((x === 0 || x === 3) && (y === 0 || y === 2)) continue;
        p.set(lx + x, ly + y, y === 0 ? [128, 176, 88] : x === 3 ? [70, 112, 54] : [98, 146, 70]);
      }
    }
    if (!fruit || small) return;
    // the pumpkin: five wide, four high, ribbed, a highlight upper left, a stalk
    const fx = ri(r, 2, 4), fy = H - 4;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 5; x++) {
      if ((x === 0 || x === 4) && (y === 0 || y === 3)) continue;
      let c: RGB = x === 1 || x === 3 ? [214, 112, 36] : [236, 138, 48];
      if (y === 0 && x <= 2) c = [252, 180, 92];
      if (y === 3 || x === 4) c = [182, 88, 30];
      p.set(fx + x, fy + y, c);
    }
    p.set(fx + 2, fy - 1, [96, 116, 52]);
  }, r);
}

const LEFTOVER = (r: Rnd) => sprite(3, 2, (p) => { p.set(0, 1, [84, 124, 64]); p.set(1, 0, [104, 146, 72]); if (r() < 0.5) p.set(2, 1, [70, 108, 56]); }, r, false);

/** Sprite variants for a crop at a stage (null: nothing grows yet). */
function plants(crop: Crop, stage: Stage): Pix[] | null {
  if (stage === 0) return null;
  if (stage === 1) return variants('sprout', 6, (r) => sprout(r));
  if (crop === 'wheat') return stage === 4 ? variants('stubble', 8, (r) => stubble(r)) : variants(`wheat${stage}`, 10, (r) => wheat(r, stage === 2));
  if (stage === 4) return variants('leftover', 4, (r) => LEFTOVER(r));
  const small = stage === 2;
  switch (crop) {
    case 'carrot': return variants(`carrot${stage}`, 8, (r) => carrot(r, small));
    case 'cabbage': return variants(`cabbage${stage}`, 8, (r) => cabbage(r, small));
    case 'potato': return variants(`potato${stage}`, 8, (r) => potato(r, small));
    case 'pumpkin': return variants(`pumpkin${stage}`, 8, (r, i) => pumpkin(r, small, i % 3 === 0));
  }
}

/** Row pitch across and spacing along the row, per crop (pixels): sized to the hero (16 px tall). */
const SPACING: Record<Crop, [number, number]> = { wheat: [4, 3], carrot: [5, 4], cabbage: [8, 8], potato: [6, 6], pumpkin: [9, 8] };

/**
 * Draw the plants of a field into a chunk image (origin ox, oy in world pixels): in rows, each plant
 * a little different, back to front so the nearer ones overlap, each with a soft shadow at its foot.
 */
export function drawPlants(p: Pix, f: Field, ox: number, oy: number, seed: number, wobble: (x: number, y: number) => number): void {
  // only the part of the field this chunk can show (plants reach up into the tile above)
  const x0 = Math.max(f.x0, ox - 12), x1 = Math.min(f.x0 + f.w, ox + p.w + 12), y0 = Math.max(f.y0, oy - 4), y1 = Math.min(f.y0 + f.h, oy + p.h + 14);
  if (x0 >= x1 || y0 >= y1) return;
  const list: { x: number; y: number; img: Pix }[] = [];
  const inset = f.garden ? 4 : 5;
  const rowsAcross = f.rows === 'h';
  for (let rowIdx = 0; ; rowIdx++) {
    const crop = f.garden ? GARDEN_ROWS[(rowIdx + (f.key % 6)) % GARDEN_ROWS.length] : f.crop;
    const [pitch, step] = f.garden ? [6, SPACING[crop][1]] : SPACING[crop];
    const across = inset + 2 + rowIdx * pitch;
    if (across > (rowsAcross ? f.h : f.w) - inset) break;
    const imgs = plants(crop, f.stage);
    if (!imgs) continue;
    const off = (rowIdx % 2) * Math.floor(step / 2);
    for (let a = inset + off; a < (rowsAcross ? f.w : f.h) - inset; a += step) {
      const gx0 = rowsAcross ? f.x0 + a : f.x0 + across, gy0 = rowsAcross ? f.y0 + across : f.y0 + a;
      const h = hash2(gx0, gy0, seed, 650);
      if (h < (f.stage === 4 ? 0.35 : 0.06)) continue; // a gap here and there
      const jx = Math.floor(hash2(gx0, gy0, seed, 651) * 3) - 1, jy = Math.floor(hash2(gx0, gy0, seed, 652) * 2);
      const gx = gx0 + jx, gy = gy0 + jy;
      if (gx < x0 - 8 || gx > x1 + 8 || gy < y0 || gy > y1) continue;
      if (inside(f, gx, gy, wobble) < 3) continue; // nothing grows on the headland
      const img = imgs[Math.floor(hash2(gx0, gy0, seed, 653) * imgs.length)];
      list.push({ x: gx - (img.w >> 1), y: gy - img.h + 1, img });
    }
  }
  list.sort((a, b) => a.y + a.img.h - (b.y + b.img.h) || a.x - b.x);
  const d = p.data;
  for (const it of list) {
    const bx = it.x - ox, by = it.y - oy, footY = by + it.img.h;
    // a soft shadow to the lower right of the foot (light comes from the upper left)
    for (let x = 1; x < it.img.w; x++) {
      const px = bx + x, py = footY;
      if (px < 0 || py < 0 || px >= p.w || py >= p.h) continue;
      const i = (py * p.w + px) * 4;
      d[i] = d[i] * 0.78; d[i + 1] = d[i + 1] * 0.76; d[i + 2] = d[i + 2] * 0.8;
    }
    const s = it.img;
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const j = (y * s.w + x) * 4;
      if (!s.data[j + 3]) continue;
      const px = bx + x, py = by + y;
      if (px < 0 || py < 0 || px >= p.w || py >= p.h) continue;
      const i = (py * p.w + px) * 4;
      d[i] = s.data[j]; d[i + 1] = s.data[j + 1]; d[i + 2] = s.data[j + 2]; d[i + 3] = 255;
    }
  }
}
