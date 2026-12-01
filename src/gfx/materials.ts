/**
 * Hand-drawn material swatches and detail stamps for the parametric architecture.
 *
 * The 3D model decides the shapes; the look comes from small authored pixel-art tiles that are
 * laid onto each face in its own (u, v) plane, like a tileset. A swatch stores ramp steps, not
 * colours: '1'..'5' = two steps darker .. two steps lighter than the material's base. Colours come
 * from hue-shifted ramps (shadows drift towards blue-violet, lights towards warm yellow), so shade
 * is a colour, never a plain darkening.
 *
 * Swatch rows are written top to bottom as they appear on the wall (the top row is the highest v).
 */

export type RGB = readonly [number, number, number];
export type Ramp = RGB[]; // 8 steps, index 4 = base

// ------------------------------------------------------------------ hue-shifted ramps
function rgb2hsl([r, g, b]: RGB): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hsl2rgb(h: number, s: number, l: number): RGB {
  h = ((h % 360) + 360) % 360 / 360;
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [Math.round(f(h + 1 / 3) * 255), Math.round(f(h) * 255), Math.round(f(h - 1 / 3) * 255)];
}
/** Move hue h towards target by up to `by` degrees. */
function towards(h: number, target: number, by: number): number {
  const d = ((target - h + 540) % 360) - 180;
  return h + Math.sign(d) * Math.min(Math.abs(d), by);
}

const rampCache = new Map<string, Ramp>();
/** An 8-step ramp around a base colour: index 4 is the base. */
export function ramp(base: RGB): Ramp {
  const key = base.join(',');
  let r = rampCache.get(key);
  if (r) return r;
  const [h, s, l] = rgb2hsl(base);
  r = [];
  for (let i = 0; i < 8; i++) {
    const t = i - 4;
    const hh = t < 0 ? towards(h, 245, -t * 7) : towards(h, 50, t * 5);
    const ll = Math.max(0.05, Math.min(0.95, l + t * (t < 0 ? 0.075 : 0.06)));
    const ss = Math.max(0, Math.min(1, s * (t < 0 ? 1 + -t * 0.04 : 1 - t * 0.06)));
    r.push(hsl2rgb(hh, ss, ll));
  }
  rampCache.set(key, r);
  return r;
}

// ------------------------------------------------------------------ swatches
export interface Swatch { w: number; h: number; d: Int8Array }
function sw(rows: string[]): Swatch {
  const h = rows.length, w = rows[0].length, d = new Int8Array(w * h);
  rows.forEach((row, y) => { for (let x = 0; x < w; x++) d[(h - 1 - y) * w + x] = row.charCodeAt(x) - 51; });
  return { w, h, d };
}
/** Ramp offset (-2..+2) of a swatch at face position (u, v); tiles seamlessly. */
export function at(s: Swatch, u: number, v: number): number {
  const x = ((Math.floor(u) % s.w) + s.w) % s.w, y = ((Math.floor(v) % s.h) + s.h) % s.h;
  return s.d[y * s.w + x];
}

export const SW = {
  // clay barrel tiles in staggered courses: a lit lip at the bottom of each course, shade under the next
  terracotta: sw(['21122112', '32443244', '21332133', '43554355', '12211221', '44324432', '33213321', '55435543']),
  // split wooden shingles of uneven widths
  shingle: sw(['222222222222', '433143143331', '544254254442', '222222222222', '431433314331', '542544425442']),
  // flat slates, regular, crisp
  slate: sw(['222122222122', '333233333233', '444344444344', '122222122222', '233333233333', '344444344444']),
  // straw thatch: streaks and soft layered edges
  thatch: sw(['34343343', '43434434', '33443343', '44334434', '22322232', '45454554']),
  // lime plaster with faint unevenness
  plaster: sw(['33333333', '33343333', '33333323', '32333333', '33333433', '33333333', '34333332', '33333333']),
  // horizontal boards of different lengths, lit top edge
  plank: sw(['4444414444444441', '3333323333331332', '2222212222222221', '4444444444144444', '3333333333233333', '2222222222122222']),
  // round logs: highlight on top, shade under, a dark gap between
  log: sw(['4444344444443444', '3333333323333333', '3323333333332333', '1111211111111121']),
  // rubble stone in rough courses, each stone lit top-left
  stone: sw(['4444314444431444', '4333214333321433', '3222213222221322', '1111111111111111', '4431444444314444', '3321433333213333', '2221322222212222', '1111111111111111']),
  brick: sw(['444441444441', '333321333321', '111111111111', '441444441444', '321333321333', '111111111111']),
  adobe: sw(['33333333', '33433333', '33333333', '33332333', '33333333', '32333343', '33333333', '33333333']),
  // a post or beam seen side on: lit left, shaded right
  wood: sw(['4332']),
  canvas: sw(['3333', '3333', '3332', '3333']),
  // barrel staves with two iron hoops
  barrel: sw(['4332', '1111', '4332', '4332', '4332', '4332', '1111', '4332']),
};

// ------------------------------------------------------------------ detail stamps
/**
 * Stamps use letters for parts: f frame, F lit frame, g glass, G dark glass, w glint, s sill,
 * S sill shade, d door board, D board joint, h handle, b iron band, k dark interior.
 */
export interface Stamp { w: number; h: number; rows: string[] }
const st = (rows: string[]): Stamp => ({ w: rows[0].length, h: rows.length, rows });

export const STAMP = {
  window4: st(['FFFFFFF', 'FwgfggF', 'FggfgGf', 'fffffff', 'FgGfGGf', 'FGGfGGf', 'fffffff']),
  window2: st(['FFFFFF', 'FwggGf', 'FgggGf', 'FgGGGf', 'FGGGGf', 'ffffff']),
  arched: st(['..FF..', '.FwgF.', 'FggggF', 'FgfgGf', 'FgfGGf', 'FGfGGf', 'ffffff']),
  door: st([
    'FFFFFFFFF', 'FdDddDddf', 'FdDddDddf', 'FbbbbbbbF', 'FdDddDddf', 'FdDddDddf', 'FdDddDddf', 'FdDddDhdf',
    'FdDddDddf', 'FdDddDddf', 'FdDddDddf', 'FbbbbbbbF', 'FdDddDddf', 'FdDddDddf', 'FdDddDddf', 'fffffffff',
  ]),
  doorArch: st([
    '..FFFFF..', '.FdDdDdf.', 'FdDddDddf', 'FdDddDddf', 'FbbbbbbbF', 'FdDddDddf', 'FdDddDddf', 'FdDddDhdf',
    'FdDddDddf', 'FdDddDddf', 'FdDddDddf', 'FbbbbbbbF', 'FdDddDddf', 'FdDddDddf', 'FdDddDddf', 'fffffffff',
  ]),
};

/** Sample a stamp scaled into a w×h rectangle; (lu, lv) with lv up from the bottom. */
export function stampAt(s: Stamp, lu: number, lv: number, w: number, h: number): string {
  const x = Math.min(s.w - 1, Math.floor((lu * s.w) / w)), y = Math.min(s.h - 1, Math.floor(((h - 1 - lv) * s.h) / h));
  return s.rows[y]?.[x] ?? '.';
}

// ------------------------------------------------------------------ fixed palettes
export const BASE = {
  frame: [104, 72, 48] as RGB,
  glass: [104, 146, 186] as RGB,
  sill: [184, 176, 162] as RGB,
  door: [138, 92, 58] as RGB,
  iron: [70, 66, 74] as RGB,
  gold: [232, 196, 92] as RGB,
  wood: [150, 104, 66] as RGB,
  beam: [112, 76, 50] as RGB,
  footing: [168, 160, 150] as RGB,
  moss: [104, 134, 78] as RGB,
  water: [52, 92, 146] as RGB,
};

// ------------------------------------------------------------------ finer art (ART > 1)
const detailCache = new Map<Swatch, Map<number, Swatch>>();
/**
 * A swatch redrawn for a finer art scale: the same courses, boards and slates at the same size in
 * the world, but each one with a lit top-left edge, a shaded lower-right edge and a little grain
 * inside, so twice the pixels show more detail instead of bigger blocks.
 */
export function detail(s: Swatch, A: number): Swatch {
  if (A === 1) return s;
  let byA = detailCache.get(s);
  if (!byA) detailCache.set(s, (byA = new Map()));
  const hit = byA.get(A);
  if (hit) return hit;
  const W = s.w * A, H = s.h * A, d = new Int8Array(W * H);
  const src = (x: number, y: number) => s.d[(((y % s.h) + s.h) % s.h) * s.w + (((x % s.w) + s.w) % s.w)];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const cx = Math.floor(x / A), cy = Math.floor(y / A), bx = x % A, by = y % A; // by: 0 = lowest row (v runs up)
      const o = src(cx, cy);
      let v = o;
      if (bx === 0 && src(cx - 1, cy) < o) v += 1; // lit left edge
      if (by === A - 1 && src(cx, cy + 1) < o) v += 1; // lit top edge
      if (bx === A - 1 && src(cx + 1, cy) < o) v -= 1; // shaded right edge
      if (by === 0 && src(cx, cy - 1) < o) v -= 1; // shaded bottom edge
      const h = (Math.imul(x * 374761393 + y * 668265263, 1274126177) >>> 0) / 4294967296;
      if (o > -2 && h < 0.1) v -= 1; else if (h > 0.93) v += 1; // grain
      d[y * W + x] = Math.max(-2, Math.min(2, v));
    }
  const out = { w: W, h: H, d };
  byA.set(A, out);
  return out;
}

/** A window drawn pixel by pixel at any size: frame lit on the top and left, mullion and transom, panes with a glint. */
export function windowArt(x: number, y: number, W: number, H: number): string {
  // y counts from the bottom (v up)
  const t = Math.max(1, Math.round(W / 8));
  if (x < t || y >= H - t) return 'F';
  if (x >= W - t || y < t) return 'f';
  const mx = Math.floor(W / 2), my = Math.floor(H / 2);
  if (x === mx || (W > 9 && x === mx - 1) || y === my) return 'f';
  const px = x < mx ? x - t : x - mx - 1, py = y < my ? my - 1 - y : H - t - 1 - y; // position inside the pane from its top-left
  if (px + py <= 1 && px <= 1) return 'w';
  return px + py > Math.min(W, H) / 3 ? 'G' : 'g';
}

/** A plank door drawn pixel by pixel: frame, boards with joints, two iron straps with nails, a ring handle. */
export function doorArt(x: number, y: number, W: number, H: number): string {
  if (x === 0 || y === H - 1) return 'F';
  if (x === W - 1) return 'f';
  const band = (k: number) => Math.abs(y - Math.round(H * k)) <= 0;
  if (band(0.22) || band(0.72)) return (x % 3 === 1) ? 'h' : 'b';
  if ((x - 1) % 4 === 3) return 'D';
  if (x === W - 4 && Math.abs(y - Math.round(H * 0.45)) <= 1) return 'h';
  return 'd';
}

// ------------------------------------------------------------------ authored swatches for the 32 px art
/**
 * At ART > 1 the materials are not the 16 px swatches made finer, but drawn for that size: fewer,
 * bigger shapes (straw courses with a lit lip, shingles of uneven width, boards with joints, stones
 * of different sizes) and calm flat areas between them, with little or no single-pixel grain.
 * Values are ramp offsets like the 16 px swatches (v runs up: row 0 is the lowest).
 */
const hq = (a: number, b: number, s: number): number => {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(s | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function make(w: number, h: number, f: (x: number, y: number) => number): Swatch {
  const d = new Int8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = Math.max(-3, Math.min(3, Math.round(f(x, y))));
  return { w, h, d };
}
/** Runs of uneven widths along a course: returns [start, width] of the run holding x. */
function runs(w: number, minW: number, maxW: number, seed: number): number[] {
  const starts: number[] = [];
  let x = 0;
  while (x < w) { starts.push(x); x += minW + Math.floor(hq(x, seed, 7) * (maxW - minW + 1)); }
  // the last run wraps into the first: make it end exactly at w
  return starts;
}
function runOf(starts: number[], w: number, x: number): [number, number] {
  let k = starts.length - 1;
  while (k > 0 && starts[k] > x) k--;
  const end = k + 1 < starts.length ? starts[k + 1] : w;
  return [starts[k], end - starts[k]];
}

const HD_SW = new Map<Swatch, Swatch>();
function hd(): void {
  if (HD_SW.size) return;
  // thatch: staggered bundles of straw, each with a rounded lit foot and a few darker strands,
  // tucked under the course above
  const thRuns = [0, 1, 2, 3].map((c) => runs(64, 4, 7, 20 + c));
  HD_SW.set(SW.thatch, make(64, 32, (x, y) => {
    const course = Math.floor(y / 8), f = (y % 8) / 8, xs = (x + course * 23) % 64;
    const [s0, wd] = runOf(thRuns[course], 64, xs), k = xs - s0;
    if (f < 0.13 && (k === 0 || k === wd - 1)) return -1; // rounded foot of the bundle
    let v = f < 0.26 ? 1 : f > 0.84 ? -1 : 0;
    if (k === wd - 1 && f < 0.84) v -= 1;
    if (f >= 0.26 && f < 0.84 && hq(xs, course, 12) < 0.2) v -= 1;
    const t = hq(s0, course, 13);
    return v + (t < 0.18 ? -1 : t > 0.9 ? 1 : 0);
  }));
  // wooden shingles: courses of 7, shingles 5–9 wide, lit left edge, dark gap, shade under the course above
  const shRuns = [0, 1, 2, 3].map((c) => runs(60, 5, 9, 30 + c));
  HD_SW.set(SW.shingle, make(60, 28, (x, y) => {
    const course = Math.floor(y / 7), f = (y % 7) / 7, xs = (x + course * 13) % 60;
    const [s0, wd] = runOf(shRuns[course], 60, xs), k = xs - s0;
    if (k === wd - 1) return -2;
    let v = f < 0.15 ? 1 : f > 0.8 ? -1 : 0;
    if (k === 0) v += 1;
    const t = hq(s0, course, 31);
    return v + (t < 0.2 ? -1 : t > 0.9 ? 1 : 0);
  }));
  // slate: flat, regular, cool
  const slRuns = [0, 1, 2, 3].map((c) => runs(56, 6, 10, 40 + c));
  HD_SW.set(SW.slate, make(56, 24, (x, y) => {
    const course = Math.floor(y / 6), f = (y % 6) / 6, xs = (x + course * 17) % 56;
    const [s0, wd] = runOf(slRuns[course], 56, xs), k = xs - s0;
    if (k === wd - 1 || f > 0.84) return -2;
    const t = hq(s0, course, 41);
    return (f < 0.18 ? 1 : 0) + (t < 0.25 ? -1 : 0);
  }));
  // clay barrel tiles: rounded columns, lit lip of each course, a few darker tiles in small groups
  HD_SW.set(SW.terracotta, make(48, 24, (x, y) => {
    const course = Math.floor(y / 8), f = (y % 8) / 8, xs = (x + (course % 2) * 3) % 48, col = Math.floor(xs / 6), k = xs % 6;
    let v = [-2, 1, 1, 0, 0, -1][k];
    if (f < 0.2) v += 1; else if (f > 0.84) v = -2;
    if (hq(col >> 1, course, 51) < 0.2) v -= 1;
    return v;
  }));
  // horizontal boards of 5–6 px with staggered butt joints
  const boardH = [6, 5, 6, 5, 6]; // 28 rows
  const bStarts = boardH.map((_, k) => boardH.slice(0, k).reduce((a, b) => a + b, 0));
  const plankRuns = boardH.map((_, k) => runs(64, 18, 34, 60 + k));
  HD_SW.set(SW.plank, make(64, 28, (x, y) => {
    let b = 0;
    while (b + 1 < boardH.length && bStarts[b + 1] <= y) b++;
    const yy = y - bStarts[b], bh = boardH[b];
    if (yy === 0) return -2; // the gap under the board
    const [s0, wd] = runOf(plankRuns[b], 64, x), k = x - s0;
    if (k === wd - 1) return -2;
    let v = yy === bh - 1 ? 1 : yy === 1 ? -1 : 0;
    if (k === 0) v += 1;
    const t = hq(s0, b, 61);
    v += t < 0.25 ? -1 : t > 0.88 ? 1 : 0;
    if (hq(x >> 1, y, 62) < 0.012) v -= 1; // a knot now and then
    return v;
  }));
  // round logs, 7 px: gap, shade, body, lit top
  HD_SW.set(SW.log, make(64, 28, (x, y) => {
    const k = y % 7, row = Math.floor(y / 7);
    let v = [-2, -1, 0, 0, 1, 1, 0][k];
    if (k > 1 && hq(x >> 2, row * 7 + k, 71) < 0.08) v -= 1;
    return v;
  }));
  // rubble stone: courses of 6–9 px, stones 7–14 wide with rounded corners, lit top-left, mortar between
  const stH = [8, 6, 9, 7, 8, 6];
  const stStarts = stH.map((_, k) => stH.slice(0, k).reduce((a, b) => a + b, 0));
  const stRuns = stH.map((_, k) => runs(64, 7, 14, 80 + k));
  HD_SW.set(SW.stone, make(64, 44, (x, y) => {
    let c = 0;
    while (c + 1 < stH.length && stStarts[c + 1] <= y) c++;
    const yy = y - stStarts[c], ch = stH[c], xs = (x + c * 11) % 64;
    const [s0, wd] = runOf(stRuns[c], 64, xs), k = xs - s0;
    const edgeX = k === 0 || k === wd - 1, edgeY = yy === 0 || yy === ch - 1;
    if (k === wd - 1 || yy === 0) return -2; // mortar
    if (edgeX && edgeY) return -2; // rounded corner
    let v = yy === ch - 2 || k === 1 ? 1 : yy === 1 || k === wd - 2 ? -1 : 0;
    const t = hq(s0, c, 81);
    v += t < 0.3 ? -1 : t > 0.8 ? 1 : 0;
    return v;
  }));
  // brick: regular courses, a little uneven in tone
  HD_SW.set(SW.brick, make(48, 20, (x, y) => {
    const c = Math.floor(y / 5), yy = y % 5, xs = (x + (c % 2) * 6) % 48, k = xs % 12;
    if (yy === 0 || k === 11) return -2;
    const t = hq(Math.floor(xs / 12), c, 91);
    return (yy === 4 ? 1 : 0) + (t < 0.25 ? -1 : t > 0.85 ? 1 : 0);
  }));
  // lime plaster: calm, a few soft stains and a crack or two, nothing per pixel
  const blot = (x: number, y: number, sc: number, salt: number) => {
    const gx = x / sc, gy = y / sc, x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const W2 = 64 / sc;
    const g = (a: number, b: number) => hq(((a % W2) + W2) % W2, ((b % W2) + W2) % W2, salt);
    return g(x0, y0) * (1 - u) * (1 - v) + g(x0 + 1, y0) * u * (1 - v) + g(x0, y0 + 1) * (1 - u) * v + g(x0 + 1, y0 + 1) * u * v;
  };
  const plaster = make(64, 64, (x, y) => {
    const b = blot(x, y, 16, 101) * 0.7 + blot(x, y, 8, 102) * 0.3;
    let v = b < 0.3 ? -1 : b > 0.78 ? 1 : 0;
    // a hairline crack
    if (Math.abs(x - 40 - Math.round((y - 20) * 0.4)) < 1 && y > 20 && y < 31 && hq(x, y, 103) < 0.8) v = -1;
    return v;
  });
  HD_SW.set(SW.plaster, plaster);
  HD_SW.set(SW.adobe, plaster);
}

/** The authored 32 px swatch for a material, or the 16 px one made finer when none is drawn. */
export function swatchFor(s: Swatch, A: number): Swatch {
  if (A === 1) return s;
  hd();
  return HD_SW.get(s) ?? detail(s, A);
}
