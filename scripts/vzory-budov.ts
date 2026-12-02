/**
 * Buildings rendered by the game's own 3D renderer (src/gfx/render3d.ts, 32 px art, PROPORTIONS_A) as references
 * for the image generator: the game's camera (from the south and above, FORE 0.64), so the roof is seen from
 * above and fills most of the picture, the front wall is short, no side wall shows. The right size against the
 * 44 px figure too (doors taller than a person).
 *
 *   npx vite-node scripts/vzory-budov.ts      -> mapa/zdroje/vzory/predni/<name>.png (256 x 256, foot at y 250)
 *
 * Simple boxes on purpose (one volume, a gable roof: eaves towards us, or the gable end for axis 1):
 * the generator adds the detail; scripts/comfy_variants.py --ref mapa/zdroje/vzory/predni/<name>.png.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { Model, Opening, PROPORTIONS_A, RoofMat, Vol, WallMat, place, setProportions } from '../src/world/arch';import { renderModel } from '../src/gfx/render3d';
import { R, snap } from '../src/gfx/hd/palette';
import { Pix } from '../src/gfx/pixel';
import { png } from './png';

setProportions(PROPORTIONS_A);
const A = 2, CANVAS = 256, FOOT = 250;
type RGB = readonly [number, number, number];

/** base: a stone ground floor this tall under the given wall (openings above it go to the upper floor); jetty: the upper floor juts out over the front. */
interface Spec { axis?: number; base?: number; jetty?: number; w: number; d: number; h: number; rise: number; wall: WallMat; wallTint: RGB; roof: RoofMat; roofTint: RGB; open: Omit<Opening, 'vol' | 'face'>[] }
const win = (u: number, v = 9): Omit<Opening, 'vol' | 'face'> => ({ u, v, w: 8, h: 11, kind: 'window' });
const door = (u: number): Omit<Opening, 'vol' | 'face'> => ({ u, v: 0, w: 13, h: 26, kind: 'door' });

// sizes in model units (1 unit = 2 art px; the figure is 22 units tall, a storey 30)
const SPECS: Record<string, Spec> = {
  chalupa: { axis: 1, w: 60, d: 56, h: 30, rise: 30, wall: 'timber', wallTint: R.plaster[4], roof: 'thatch', roofTint: R.thatch[3], open: [win(10), door(26), win(46)] },
  'dlouhy-dum': { w: 96, d: 42, h: 30, rise: 26, wall: 'timber', wallTint: R.plaster[4], roof: 'thatch', roofTint: R.thatch[3], open: [win(10), win(28), door(46), win(66), win(80)] },
  stodola: { w: 96, d: 62, h: 40, rise: 38, wall: 'plank', wallTint: R.wood[3], roof: 'thatch', roofTint: R.thatch[2], open: [{ u: 33, v: 0, w: 30, h: 32, kind: 'bigdoor' }] },
  kovarna: { axis: 1, w: 62, d: 58, h: 32, rise: 30, wall: 'stone', wallTint: R.stone[3], roof: 'slate', roofTint: R.slate[3], open: [win(10), door(30), win(50)] },
  kulna: { w: 40, d: 30, h: 26, rise: 18, wall: 'plank', wallTint: R.wood[3], roof: 'shingle', roofTint: R.wood[3], open: [door(14)] },
  // the inspiration: a stone ground floor under a timbered upper floor and gable
  'patrovy-dum': { axis: 1, base: 30, jetty: 3, w: 64, d: 38, h: 54, rise: 28, wall: 'timber', wallTint: R.plaster[4], roof: 'shingle', roofTint: R.wood[2], open: [win(10), door(26), win(46), win(10, 38), win(28, 38), win(46, 38)] },
  'kamenny-dum': { base: 30, jetty: 3, w: 88, d: 40, h: 64, rise: 28, wall: 'timber', wallTint: R.plaster[4], roof: 'slate', roofTint: R.slate[3], open: [win(10), win(28), door(44), win(64), win(10, 38), win(28, 38), win(46, 38), win(64, 38)] },
  hospoda: { axis: 1, w: 84, d: 44, h: 54, rise: 30, wall: 'timber', wallTint: R.plaster[4], roof: 'tile', roofTint: R.tile[3], open: [win(10), win(26), { u: 35, v: 0, w: 15, h: 28, kind: 'door' }, win(56), win(70), win(10, 38), win(26, 38), win(40, 38), win(56, 38), win(70, 38)] },
};

/**
 * The renderer paints a timber gable as one flat colour; the generator then has nothing to follow and paints
 * a plain board. Draw the frame into it: rafters along the roof, a tie beam, a collar, a king post and braces,
 * lime plaster between them.
 */
function gableTimbers(c: Pix): void {
  const at = (x: number, y: number) => (y * c.w + x) * 4;
  const xs: number[] = [];
  for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) if (c.data[at(x, y) + 3] > 0) xs.push(x);
  const cx = Math.round((Math.min(...xs) + Math.max(...xs)) / 2);
  // the gable: the topmost run of one colour below the roof, down the centre column
  let g0 = -1, g1 = -1;
  for (let y = 1; y < c.h - 1; y++) {
    const i = at(cx, y), [r, g, b] = [c.data[i], c.data[i + 1], c.data[i + 2]];
    if (r === 122 && g === 69 && b === 53) { if (g0 < 0) g0 = y; g1 = y; } else if (g0 >= 0) break;
  }
  if (g0 < 0) return;
  const src = c.data.slice();
  const isG = (x: number, y: number) => { const i = at(x, y); return src[i] === 122 && src[i + 1] === 69 && src[i + 2] === 53; };
  let l = cx, r = cx;
  while (isG(l - 1, g1)) l--;
  while (isG(r + 1, g1)) r++;
  const beam = R.wood[0], plaster = R.plaster[2], h = g1 - g0, mid = g0 + Math.round(h * 0.45);
  for (let y = g0; y <= g1; y++) for (let x = l; x <= r; x++) {
    if (!isG(x, y)) continue;
    let edge = false;
    for (let d = 1; d <= 2 && !edge; d++) edge = !isG(x - d, y) || !isG(x + d, y) || !isG(x, y - d);
    const t = (y - g0) / h, tm = (mid - g0) / h, half = (r - l) / 2;
    const brace = y > mid && Math.abs(Math.abs(x - cx) - half * 0.75 * (t - tm) / (1 - tm)) < 1.6;
    const on = edge || y >= g1 - 2 || Math.abs(x - cx) <= 1 || (y >= mid && y <= mid + 1) || brace;
    const col = on ? beam : plaster, i = at(x, y);
    c.data[i] = col[0]; c.data[i + 1] = col[1]; c.data[i + 2] = col[2];
  }
}

const out = new URL('../mapa/zdroje/vzory/predni/', import.meta.url);
mkdirSync(out, { recursive: true });
for (const [name, s] of Object.entries(SPECS)) {
  const vol: Vol = { x: 0, y: 0, z: 0, w: s.w, d: s.d, h: s.h, wall: s.wall, tint: [...s.wallTint] as Vol['tint'], roof: { kind: 'gable', axis: s.axis ?? 0, rise: s.rise, over: 6, mat: s.roof, tint: [...s.roofTint] as Vol['tint'] } };
  const vols = [vol];
  if (s.base) {
    const j = s.jetty ?? 0;
    vols.push({ ...vol, z: s.base, d: s.d + j, h: s.h - s.base });
    Object.assign(vol, { h: s.base, wall: 'stone', tint: [...R.stone[4]], roof: null });
  }
  const open = s.open.map((o) => (s.base && o.v >= s.base ? { ...o, v: o.v - s.base, vol: 1, face: 0 } : { ...o, vol: 0, face: 0 }));
  const m: Model = { vols, open, angle: 0, wear: 0.3, snow: false, seed: 1, tw: 0, th: 0, mask: [], door: [0, 0], lc: [0, 0], bc: [0, 0] };
  const r = renderModel(place(m, 0), A);
  const img = snap(r.pix.outlined());
  if (img.w > CANVAS || img.h > FOOT) throw new Error(`${name}: ${img.w}x${img.h} se nevejde`);
  const c = new Pix(CANVAS, CANVAS), ox = Math.floor((CANVAS - img.w) / 2), oy = FOOT - img.h;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const i = (y * img.w + x) * 4;
    if (img.data[i + 3] > 0) c.data.set(img.data.subarray(i, i + 4), ((y + oy) * CANVAS + x + ox) * 4);
  }
  if (s.wall === 'timber' && s.axis === 1) gableTimbers(c);
  writeFileSync(new URL(`${name}.png`, out), png(c));
  console.log(`${name}: ${img.w}x${img.h}`);
}

// ---------------------------------------------------------------- compounds
// Buildings of several volumes joined into one block, as in a market-town street (user's inspiration):
// gable ends and eaves side by side, stone ground floors with arches and shops, timbered upper floors,
// a gallery, dormers, chimneys, roofs of different heights and colours. The canvas grows to fit.

const gable = (axis: number, rise: number, mat: RoofMat, tint: RGB, over = 5): Vol['roof'] => ({ kind: 'gable', axis, rise, over, mat, tint: [...tint] as Vol['tint'] });
const box = (x: number, y: number, z: number, w: number, d: number, h: number, wall: WallMat, tint: RGB, roof: Vol['roof'] = null, more: Partial<Vol> = {}): Vol =>
  ({ x, y, z, w, d, h, wall, tint: [...tint] as Vol['tint'], roof, ...more });
const op = (vol: number, kind: Opening['kind'], u: number, v: number, w: number, h: number, more: Partial<Opening> = {}): Opening => ({ vol, face: 0, u, v, w, h, kind, ...more });
const W = (vol: number, u: number, v = 6) => op(vol, 'window', u, v, 8, 11);
const STONE = R.stone[4], PLASTER = R.plaster[4], OAK = R.wood[2], RED = R.tile[3], RED2 = R.tile[2], DARK = R.wood[1];
const CANVAS_RED: RGB = [168, 60, 56], CANVAS_CREAM: RGB = [236, 228, 212];

/** A striped awning over a shop front (as arch.ts draws them for shops). */
const awning = (x: number, y: number, w: number, z = 20, stripe: RGB = CANVAS_RED): Vol =>
  box(x, y, z, w, 7, 1, 'canvas', CANVAS_CREAM, { kind: 'shed', axis: 0, rise: 4, over: 0, mat: 'canvas', tint: [...CANVAS_CREAM] as Vol['tint'], stripe: [...stripe] as Vol['tint'] }, { open: true });

const COMPOUNDS: Record<string, () => { vols: Vol[]; open: Opening[] }> = {
  // the inn on the square: a long hall with its eaves to the square, an arcade of stone arches below and
  // a wooden gallery above; a red gabled wing on the left, a taller dark-shingled wing with the door on the right
  hostinec: () => ({
    vols: [
      box(0, 0, 0, 48, 46, 30, 'stone', STONE), // 0 left wing, ground
      box(0, 0, 30, 48, 48, 26, 'timber', PLASTER, gable(1, 28, 'tile', RED)), // 1 left wing, upper
      box(48, 0, 0, 84, 40, 30, 'stone', STONE), // 2 hall, ground: the arcade
      box(48, 0, 30, 84, 40, 22, 'timber', PLASTER, gable(0, 24, 'tile', RED2)), // 3 hall, upper
      box(52, 40, 30, 76, 6, 2, 'wood', OAK, null, { open: true }), // 4 gallery deck
      box(52, 45, 32, 76, 1, 8, 'wood', OAK, null, { open: true }), // 5 gallery rail
      box(132, -2, 0, 54, 50, 30, 'stone', STONE), // 6 right wing, ground
      box(132, -2, 30, 54, 52, 30, 'timber', PLASTER, gable(1, 32, 'shingle', DARK)), // 7 right wing, upper
      box(80, 28, 52, 18, 10, 12, 'timber', PLASTER, gable(1, 8, 'tile', RED2, 1)), // 8 dormer
      box(168, 14, 60, 7, 7, 34, 'stone', STONE, null, { chimney: true }), // 9 chimney
      box(14, 10, 56, 6, 6, 30, 'stone', STONE, null, { chimney: true }), // 10 chimney
    ],
    open: [
      op(0, 'door', 18, 0, 13, 26), W(1, 8), W(1, 32),
      op(2, 'arch', 4, 0, 16, 24), op(2, 'arch', 24, 0, 16, 24), op(2, 'arch', 44, 0, 16, 24), op(2, 'arch', 64, 0, 16, 24),
      W(3, 8), W(3, 26), op(3, 'door', 38, 2, 10, 18), W(3, 56), W(3, 72), W(8, 5, 2),
      W(6, 6), op(6, 'door', 20, 0, 15, 28), W(6, 42), op(6, 'sign', 38, 30, 8, 8, { colors: [[200, 160, 90]] }),
      W(7, 6, 8), W(7, 22, 8), W(7, 38, 8),
    ],
  }),
  // a row of three town houses on the square, no two alike: a narrow red gable, a tall dark gable with a shop
  // and an awning, a lower house with its eaves to the street and a striped awning
  'radove-domy': () => ({
    vols: [
      box(0, 0, 0, 44, 44, 30, 'stone', STONE), // 0
      box(0, 0, 30, 44, 46, 24, 'timber', PLASTER, gable(1, 26, 'tile', RED)), // 1
      box(44, 2, 0, 52, 44, 30, 'stone', STONE), // 2
      box(44, 2, 30, 52, 46, 32, 'timber', PLASTER, gable(1, 32, 'shingle', DARK)), // 3
      awning(48, 46, 44), // 4
      box(96, 0, 0, 60, 40, 28, 'stone', STONE), // 5
      box(96, 0, 28, 60, 40, 20, 'timber', PLASTER, gable(0, 24, 'tile', RED2)), // 6
      awning(100, 40, 52, 19, [176, 140, 60]), // 7
      box(118, 28, 48, 16, 10, 11, 'timber', PLASTER, gable(1, 7, 'tile', RED2, 1)), // 8 dormer
      box(140, 12, 48, 6, 6, 28, 'stone', STONE, null, { chimney: true }), // 9
    ],
    open: [
      op(0, 'arch', 14, 0, 16, 26), W(1, 8), W(1, 28),
      op(2, 'shop', 6, 6, 22, 12, { colors: [[230, 60, 60], [250, 200, 60], [120, 170, 90]] }), op(2, 'door', 32, 0, 13, 26), W(3, 8), W(3, 22), W(3, 36),
      op(5, 'door', 8, 0, 13, 26), op(5, 'shop', 26, 6, 26, 12, { colors: [[200, 160, 90], [140, 100, 60]] }), W(6, 8, 5), W(6, 26, 5), W(6, 44, 5), W(8, 4, 1),
    ],
  }),
};

/**
 * Timber frames into every flat gable of a compound: each gable is found as a triangle of the renderer's
 * flat gable colour, its rows widening downwards from an apex.
 */
function gablesAll(c: Pix): number {
  const at = (x: number, y: number) => (y * c.w + x) * 4;
  const src = c.data.slice();
  const isG = (x: number, y: number) => x >= 0 && y >= 0 && x < c.w && y < c.h && src[at(x, y)] === 122 && src[at(x, y) + 1] === 69 && src[at(x, y) + 2] === 53 && src[at(x, y) + 3] > 0;
  const used = new Uint8Array(c.w * c.h);
  let n = 0;
  for (let y0 = 0; y0 < c.h; y0++) for (let ax = 0; ax < c.w; ax++) {
    if (used[y0 * c.w + ax] || !isG(ax, y0) || isG(ax, y0 - 1)) continue;
    // an apex: walk down while the run under it widens like a triangle
    let l = ax, r = ax;
    while (isG(l - 1, y0)) l--;
    while (isG(r + 1, y0)) r++;
    const cx = Math.round((l + r) / 2), rows: [number, number][] = [[l, r]];
    for (let y = y0 + 1; y < c.h; y++) {
      if (!isG(cx, y)) break;
      let a = cx, b = cx;
      while (isG(a - 1, y)) a--;
      while (isG(b + 1, y)) b++;
      const [pl, pr] = rows[rows.length - 1];
      if (a > pl || b < pr || pl - a > 6 || b - pr > 6) break;
      rows.push([a, b]);
    }
    for (let k = 0; k < rows.length; k++) for (let x = rows[k][0]; x <= rows[k][1]; x++) used[(y0 + k) * c.w + x] = 1;
    const h = rows.length - 1;
    if (h < 12 || rows[h][1] - rows[h][0] < 30) continue;
    n++;
    const g1 = y0 + h, mid = y0 + Math.round(h * 0.45), half = (rows[h][1] - rows[h][0]) / 2, tm = (mid - y0) / h;
    for (let k = 0; k <= h; k++) for (let x = rows[k][0]; x <= rows[k][1]; x++) {
      const y = y0 + k;
      let edge = false;
      for (let d = 1; d <= 2 && !edge; d++) edge = !isG(x - d, y) || !isG(x + d, y) || !isG(x, y - d);
      // no two gables framed alike, and none mirrored: a village carpenter set the posts where the wood allowed
      const kind = (n - 1) % 4, t = k / h, l0 = rows[h][0];
      const post = cx + Math.round(half * [0.18, 0, -0.22, 0.1][kind]);
      const diag = (side: number, from: number) => y > from && Math.abs((x - post) * side - half * 0.8 * (y - from) / (g1 - from)) < 1.6;
      let on = edge || y >= g1 - 2;
      let col: RGB = R.plaster[2];
      if (kind === 1) { // boarded up: upright boards of uneven width, one patched lighter
        const b = [0, 5, 9, 15, 19, 24, 30, 33, 38, 44, 48, 53, 59, 62, 68, 73, 77, 83, 88, 92, 97, 103, 106, 111, 117];
        const bx = x - l0, seam = b.some((s) => s === bx || s + 60 === bx || s + 120 === bx);
        col = Math.floor((bx + 7) / 23) % 3 === 1 && t > 0.5 ? R.wood[3] : R.wood[2];
        on = on || seam;
      } else if (kind === 2) { // studs at uneven spacing, a collar high up, one long brace
        on = on || [-0.62, -0.2, 0.15, 0.55].some((f) => Math.abs(x - (cx + half * f)) <= 1 && t > 0.35) || (t > 0.33 && t < 0.37) || diag(-1, y0 + Math.round(h * 0.35));
      } else { // a king post off the middle, a tie beam, and a brace on one side only
        on = on || (Math.abs(x - post) <= 1 && t > 0.15) || (y >= mid && y <= mid + 1) || diag(kind === 0 ? 1 : -1, mid);
        if (kind === 3 && y > mid + 3 && x > post + 4 && x < post + 14 && y < g1 - 6) col = R.plaster[1]; // a patch of newer plaster
      }
      if (on) col = R.wood[0];
      const i = at(x, y);
      c.data[i] = col[0]; c.data[i + 1] = col[1]; c.data[i + 2] = col[2];
    }
  }
  return n;
}

// ---------------------------------------------------------------- scenes
// A building with its piece of the world: the trodden earth round it and the things of daily life (barrels,
// sacks, firewood, a chopping block...). The generator paints it all at once, so light, wear and style hold
// together; the game cuts the picture apart again along the volumes of this render (<name>-skupiny.png):
// the earth under the figures, the house as a building, every thing sorted by its own foot.
type Group = 'zem' | 'dum' | string;
/**
 * objects: what each group of things is in the game (a kind from src/world/objects.ts, which knows its verbs
 * and use point), so the player and NPCs can use them; glow: volumes that give light (a forge hearth).
 */
interface Scene { parts: [Group, Vol][]; open: Opening[]; objects?: Record<string, string>; glow?: number[] }
const EARTH: RGB = [122, 94, 66], LOG: RGB = [120, 84, 54], SACK: RGB = [200, 184, 150], BARREL: RGB = [164, 112, 66];
const barrel = (x: number, y: number, h = 14): Vol => box(x, y, 0, 10, 10, h, 'barrel', BARREL, null, { round: 10 });
const SCENES: Record<string, () => Scene> = {
  // an L-shaped cottage: the main house with its eaves to us, a gabled wing coming forward on the right,
  // a lean-to woodshed on the left; round it a yard of bare earth and its clutter
  'chalupa-dvur': () => ({
    parts: [
      // the earth: overlapping low slabs, so its edge is ragged and not a rectangle
      ['zem', box(-34, 30, 0, 150, 52, 1, 'adobe', EARTH)], ['zem', box(-20, 78, 0, 84, 16, 1, 'adobe', EARTH)],
      ['zem', box(60, 80, 0, 44, 10, 1, 'adobe', EARTH)], ['zem', box(-44, 40, 0, 14, 30, 1, 'adobe', EARTH)], ['zem', box(112, 50, 0, 14, 22, 1, 'adobe', EARTH)],
      ['dum', box(0, 0, 0, 72, 40, 30, 'timber', PLASTER, gable(0, 24, 'thatch', R.thatch[3]))], // 1 main house
      ['dum', box(50, 34, 0, 34, 38, 28, 'timber', PLASTER, gable(1, 20, 'thatch', R.thatch[3]))], // 2 wing, forward
      ['dum', box(-26, 6, 0, 26, 30, 20, 'plank', R.wood[3], { kind: 'shed', axis: 3, rise: 10, over: 3, mat: 'shingle', tint: [...R.wood[2]] as Vol['tint'] })], // 3 lean-to
      ['dum', box(14, 12, 40, 7, 7, 22, 'stone', STONE, null, { chimney: true })], // chimney
      ['drevo', box(-26, 38, 0, 22, 8, 11, 'log', LOG)],
      ['sud1', barrel(-30, 54)], ['sud2', barrel(-18, 58)], ['sud3', barrel(-25, 68, 12)],
      ['pytle', box(18, 50, 0, 8, 7, 7, 'canvas', SACK, null, { round: 8 })], ['pytle', box(25, 53, 0, 8, 7, 6, 'canvas', SACK, null, { round: 8 })],
      ['lavice', box(4, 42, 0, 20, 4, 5, 'wood', OAK)],
      ['spalek', box(30, 70, 0, 7, 7, 6, 'wood', LOG, null, { round: 8 })],
      ['bedny', box(92, 56, 0, 12, 12, 11, 'plank', [190, 146, 96])], ['bedny', box(94, 58, 11, 8, 8, 7, 'plank', [176, 132, 86])],
      ['koryto', box(94, 80, 0, 18, 7, 6, 'wood', OAK)],
    ],
    // volumes 0-4 are the earth: the main house is 5, the wing 6, the lean-to 7
    open: [
      op(5, 'door', 24, 0, 13, 26), W(5, 8), W(5, 40, 8),
      W(6, 6), W(6, 20), op(7, 'door', 8, 0, 11, 18),
    ],
    objects: { lavice: 'bench', spalek: 'chopping', sud1: 'barrel', sud2: 'barrel', sud3: 'barrel', drevo: 'firewood', koryto: 'trough', bedny: 'crates', pytle: 'sacks' },
  }),
  // the smithy: a stone house with its gable to us and, built on at its side, an open forge shed on posts:
  // a pent roof, the hearth inside with its chimney through the roof; the anvil, the quench tub, coal and
  // firewood out on sooty earth
  'kovarna-dvur': () => ({
    parts: [
      ['dum', box(0, 0, 0, 56, 44, 32, 'stone', R.stone[3], gable(1, 30, 'slate', R.slate[3]))], // 0 house
      ['dum', box(56, 22, 0, 54, 4, 26, 'plank', R.wood[2])], // 1 back wall of the shed (forward enough to show under the roof)
      ['dum', box(56, 42, 0, 3, 3, 26, 'wood', OAK, null, { open: true })], // 2-4 posts
      ['dum', box(82, 42, 0, 3, 3, 26, 'wood', OAK, null, { open: true })],
      ['dum', box(107, 42, 0, 3, 3, 26, 'wood', OAK, null, { open: true })],
      ['dum', box(54, 4, 26, 58, 44, 1, 'wood', OAK, { kind: 'shed', axis: 0, rise: 10, over: 3, mat: 'shingle', tint: [...R.wood[1]] as Vol['tint'] }, { open: true })], // 5 pent roof
      ['dum', box(66, 27, 0, 22, 13, 11, 'stone', R.stone[2])], // 6 hearth
      ['dum', box(72, 28, 11, 9, 9, 46, 'stone', R.stone[2], null, { chimney: true })], // 7 forge chimney
      ['dum', box(18, 18, 50, 6, 6, 22, 'stone', STONE, null, { chimney: true })], // 8 house chimney
      ['kovadlina', box(70, 52, 0, 8, 8, 6, 'wood', LOG, null, { round: 8 })], ['kovadlina', box(66, 53, 6, 14, 5, 5, 'stone', [70, 70, 80])],
      ['kad', box(92, 54, 0, 13, 13, 8, 'barrel', BARREL, null, { round: 12 })],
      ['uhli', box(94, 28, 0, 12, 12, 5, 'stone', [44, 42, 48], null, { round: 10 })],
      ['pytle', box(-14, 50, 0, 8, 7, 7, 'canvas', SACK, null, { round: 8 })], ['pytle', box(-7, 54, 0, 8, 7, 6, 'canvas', SACK, null, { round: 8 })],
      ['drevo', box(-18, 30, 0, 14, 10, 12, 'log', LOG)],
      ['zem', box(-26, 36, 0, 150, 40, 1, 'adobe', [96, 80, 64])], ['zem', box(-12, 74, 0, 96, 14, 1, 'adobe', [96, 80, 64])],
      ['zem', box(84, 74, 0, 30, 8, 1, 'adobe', [96, 80, 64])], ['zem', box(112, 30, 0, 16, 34, 1, 'adobe', [96, 80, 64])],
    ],
    open: [op(0, 'door', 22, 0, 13, 26), W(0, 6), W(0, 42)],
    objects: { kovadlina: 'anvil', kad: 'quench', uhli: 'coal', pytle: 'sacks', drevo: 'firewood' },
    glow: [6], // the hearth
  }),
  // the smithy at a bigger scale against the figure (user, 2 Dec 2026: the world should feel bigger, a building
  // drawn with more pixels): the masses about 1.5 times, doors, windows and things at the figure's size. A deeper
  // stone house with a tall steep roof, a lean-to store on its left, the open forge shed on its right
  'kovarna-velka': () => ({
    parts: [
      ['dum', box(0, 0, 0, 84, 64, 38, 'stone', R.stone[3], gable(1, 48, 'slate', R.slate[3]))], // 0 house
      ['dum', box(-28, 16, 0, 28, 40, 22, 'plank', R.wood[3], { kind: 'shed', axis: 3, rise: 10, over: 3, mat: 'shingle', tint: [...R.wood[2]] as Vol['tint'] })], // 1 lean-to
      ['dum', box(84, 30, 0, 78, 4, 30, 'plank', R.wood[2])], // 2 back wall of the shed
      ['dum', box(84, 62, 0, 4, 4, 30, 'wood', OAK, null, { open: true })], // 3-5 posts
      ['dum', box(121, 62, 0, 4, 4, 30, 'wood', OAK, null, { open: true })],
      ['dum', box(158, 62, 0, 4, 4, 30, 'wood', OAK, null, { open: true })],
      ['dum', box(82, 6, 30, 82, 64, 1, 'wood', OAK, { kind: 'shed', axis: 0, rise: 14, over: 3, mat: 'shingle', tint: [...R.wood[1]] as Vol['tint'] }, { open: true })], // 6 pent roof
      ['dum', box(98, 38, 0, 28, 15, 12, 'stone', R.stone[2])], // 7 hearth
      ['dum', box(106, 40, 12, 10, 10, 64, 'stone', R.stone[2], null, { chimney: true })], // 8 forge chimney
      ['dum', box(27, 27, 62, 8, 8, 34, 'stone', STONE, null, { chimney: true })], // 9 house chimney
      ['kovadlina', box(104, 74, 0, 8, 8, 6, 'wood', LOG, null, { round: 8 })], ['kovadlina', box(100, 75, 6, 14, 5, 5, 'stone', [70, 70, 80])],
      ['kad', box(132, 76, 0, 13, 13, 8, 'barrel', BARREL, null, { round: 12 })],
      ['uhli', box(138, 38, 0, 12, 12, 5, 'stone', [44, 42, 48], null, { round: 10 })],
      ['pytle', box(4, 68, 0, 8, 7, 7, 'canvas', SACK, null, { round: 8 })], ['pytle', box(11, 72, 0, 8, 7, 6, 'canvas', SACK, null, { round: 8 })],
      ['drevo', box(-26, 60, 0, 16, 10, 12, 'log', LOG)],
      ['zem', box(-40, 52, 0, 214, 44, 1, 'adobe', [96, 80, 64])], ['zem', box(-20, 94, 0, 130, 16, 1, 'adobe', [96, 80, 64])],
      ['zem', box(120, 94, 0, 40, 10, 1, 'adobe', [96, 80, 64])], ['zem', box(162, 40, 0, 16, 44, 1, 'adobe', [96, 80, 64])],
      ['zem', box(84, 34, 0, 78, 18, 1, 'adobe', [96, 80, 64])],
    ],
    open: [op(0, 'door', 35, 0, 13, 26), W(0, 12), W(0, 64), op(1, 'door', 9, 0, 11, 18)],
    objects: { kovadlina: 'anvil', kad: 'quench', uhli: 'coal', pytle: 'sacks', drevo: 'firewood' },
    glow: [7], // the hearth
  }),
  // the town gate: two houses and, over the lane between them, a gatehouse room on a stone lintel; the lane
  // runs through the passage as earth (the ground layer, walkable). A narrow red gable
  // on the left, a tall dark-shingled house on the right, the gate room with its eaves to us and a little
  // ridge turret; a handcart, barrels and hay by the walls
  brana: () => ({
    parts: [
      ['dum', box(0, 0, 0, 46, 44, 30, 'stone', STONE)], // 0 left house, ground
      ['dum', box(0, 0, 30, 46, 46, 24, 'timber', PLASTER, gable(1, 26, 'tile', RED))], // 1 left house, upper
      ['dum', box(46, 0, 0, 4, 44, 26, 'stone', R.stone[3])], // 2 left jamb of the passage
      ['dum', box(82, 0, 0, 4, 44, 26, 'stone', R.stone[3])], // 3 right jamb
      ['dum', box(46, 0, 26, 40, 44, 6, 'stone', R.stone[3])], // 4 lintel over the passage
      ['dum', box(46, 0, 32, 40, 46, 22, 'timber', PLASTER, gable(0, 22, 'shingle', DARK))], // 5 gate room
      ['dum', box(86, -2, 0, 50, 48, 30, 'stone', STONE)], // 6 right house, ground
      ['dum', box(86, -2, 30, 50, 50, 32, 'timber', PLASTER, gable(1, 32, 'shingle', DARK))], // 7 right house, upper
      ['dum', box(60, 18, 54, 12, 10, 14, 'timber', PLASTER, gable(1, 10, 'tile', RED2, 1))], // 8 turret on the gate roof
      ['dum', box(120, 14, 62, 7, 7, 30, 'stone', STONE, null, { chimney: true })], // 9 chimney
      // the lane: in the shade of the vault through the passage, then out into the light in front
      ['zem', box(50, 0, 0, 32, 30, 1, 'adobe', [36, 30, 30])], ['zem', box(50, 30, 0, 32, 14, 1, 'adobe', [70, 56, 44])],
      ['zem', box(36, 44, 0, 62, 30, 1, 'adobe', EARTH)], ['zem', box(46, 72, 0, 40, 14, 1, 'adobe', EARTH)],
      ['zem', box(-10, 46, 0, 50, 12, 1, 'adobe', EARTH)], ['zem', box(96, 50, 0, 40, 12, 1, 'adobe', EARTH)],
      ['vozik', box(-6, 50, 0, 22, 10, 8, 'plank', [176, 132, 86])],
      ['sud1', barrel(98, 52)], ['sud2', barrel(108, 54, 12)],
      ['seno', box(122, 52, 0, 14, 10, 9, 'canvas', [214, 186, 110], null, { round: 10 })],
      ['lavice', box(20, 46, 0, 18, 4, 5, 'wood', OAK)],
    ],
    open: [
      op(0, 'door', 16, 0, 13, 26), W(1, 8), W(1, 28),
      W(5, 6, 4), W(5, 26, 4), op(5, 'sign', 17, 6, 6, 8, { colors: [[200, 60, 50]] }),
      W(6, 6), op(6, 'shop', 22, 6, 22, 12, { colors: [[120, 170, 90], [200, 160, 90]] }), W(7, 8, 8), W(7, 24, 8), W(7, 38, 8),
    ],
    objects: { lavice: 'bench', sud1: 'barrel', sud2: 'barrel', seno: 'hay', vozik: 'cart' },
  }),
  // the mill by the brook: a stone and timber mill house with its gable to us, a low wheel house built on at its
  // right, and in front of that the water wheel standing in the millrace, which runs off to the brook on the
  // right; flour sacks by the door, a spare millstone, a cart and barrels on the trodden earth
  mlyn: () => {
    const wheel: [Group, Vol][] = [];
    // the wheel faces us: a disc of planks stepped out of slices, half in the race
    for (let z = 0; z < 32; z += 4) {
      const dz = z + 2 - 13, hw = Math.sqrt(Math.max(0, 18 * 18 - dz * dz));
      if (hw > 2) wheel.push(['dum', box(Math.round(76 - hw), 48, z, Math.round(hw * 2), 4, 4, 'wood', [176, 128, 80])]);
    }
    // paddles round the rim, standing out towards us, and the hub
    for (let a = 0; a < 12; a++) {
      const t = (a / 12) * Math.PI * 2, px = 76 + Math.cos(t) * 17, pz = 13 + Math.sin(t) * 17;
      if (pz > 0) wheel.push(['dum', box(Math.round(px - 2), 47, Math.round(pz - 2), 4, 6, 4, 'wood', R.wood[0])]);
    }
    wheel.push(['dum', box(72, 46, 10, 8, 6, 7, 'wood', R.wood[0])]);
    return {
      parts: [
        ['dum', box(0, 0, 0, 56, 46, 30, 'stone', STONE)], // 0 mill house, ground
        ['dum', box(0, 0, 30, 56, 48, 26, 'timber', PLASTER, gable(1, 30, 'shingle', DARK))], // 1 upper
        ['dum', box(56, 6, 0, 40, 38, 16, 'plank', R.wood[3], { kind: 'shed', axis: 0, rise: 12, over: 2, mat: 'shingle', tint: [...R.wood[2]] as Vol['tint'] })], // 2 wheel house
        ['dum', box(36, 18, 56, 7, 7, 24, 'stone', STONE, null, { chimney: true })], // 3 chimney
        ['dum', box(52, 46, 0, 60, 12, 1, 'adobe', [66, 104, 132])], // 4 the millrace (water: blocks)
        ['dum', box(104, 30, 0, 18, 28, 1, 'adobe', [66, 104, 132])], // 5 its run-off to the brook
        ...wheel,
        ['pytle', box(-12, 50, 0, 8, 7, 7, 'canvas', SACK, null, { round: 8 })], ['pytle', box(-4, 52, 0, 8, 7, 7, 'canvas', SACK, null, { round: 8 })], ['pytle', box(-9, 57, 0, 8, 7, 6, 'canvas', SACK, null, { round: 8 })],
        ['kamen', box(30, 56, 0, 16, 16, 4, 'stone', R.stone[2], null, { round: 16 })],
        ['vuz', box(-30, 40, 0, 14, 24, 8, 'plank', [176, 132, 86])],
        ['sud', barrel(40, 48)],
        ['zem', box(-34, 38, 0, 90, 40, 1, 'adobe', EARTH)], ['zem', box(-20, 76, 0, 60, 12, 1, 'adobe', EARTH)],
        ['zem', box(50, 58, 0, 56, 14, 1, 'adobe', EARTH)], ['zem', box(-40, 20, 0, 12, 30, 1, 'adobe', EARTH)],
      ],
      open: [op(0, 'door', 20, 0, 14, 26), W(0, 4), W(1, 8), W(1, 32), W(2, 6, 10)],
      objects: { pytle: 'flour', kamen: 'millstone', sud: 'barrel', vuz: 'cart' },
    };
  },
  // a wayside chapel at the edge of the village: a small whitewashed stone chapel with its gable to the road
  // and a wooden belfry beside it; on its left a little graveyard inside a low stone wall, crosses and stones
  kaple: () => {
    const cross = (x: number, y: number, h = 12): [Group, Vol][] => [
      [`kriz${x}`, box(x, y, 0, 2, 2, h, 'wood', R.wood[1])], [`kriz${x}`, box(x - 3, y, h - 5, 8, 2, 2, 'wood', R.wood[1])]];
    const stone = (x: number, y: number): [Group, Vol] => [`hrob${x}`, box(x, y, 0, 6, 3, 8, 'stone', R.stone[3])];
    return {
      parts: [
        ['dum', box(30, 0, 0, 36, 54, 26, 'stone', R.plaster[4], gable(1, 26, 'slate', R.slate[3]))], // 0 chapel
        ['dum', box(66, 30, 0, 14, 14, 62, 'plank', R.wood[2], gable(1, 16, 'shingle', DARK, 2))], // 1 belfry, over the chapel's ridge
        ['dum', box(0, 6, 0, 30, 3, 6, 'stone', STONE)], // 2 graveyard wall: back
        ['dum', box(0, 6, 0, 3, 48, 6, 'stone', STONE)], // 3 left
        ['dum', box(0, 51, 0, 11, 3, 6, 'stone', STONE)], ['dum', box(19, 51, 0, 11, 3, 6, 'stone', STONE)], // 4-5 front, the gap is the gate
        ...cross(9, 20), ...cross(21, 16, 14), ...cross(14, 34), stone(5, 28), stone(20, 40), stone(23, 26),
        ['zem', box(3, 9, 0, 27, 42, 1, 'adobe', [96, 108, 62])], // the graveyard's grass
        ['zem', box(-4, 54, 0, 84, 14, 1, 'adobe', EARTH)], ['zem', box(38, 66, 0, 22, 10, 1, 'adobe', EARTH)], ['zem', box(66, 38, 0, 16, 16, 1, 'adobe', EARTH)],
      ],
      open: [op(0, 'door', 12, 0, 12, 24), W(0, 3, 8), W(0, 27, 8), op(1, 'window', 3, 48, 8, 10), op(1, 'door', 3, 0, 8, 18)],
      objects: { kriz9: 'grave', kriz21: 'grave', kriz14: 'grave', hrob5: 'grave', hrob20: 'grave', hrob23: 'grave' },
    };
  },

  // ---- the bigger scale (user, 2 Dec 2026, after the big smithy): masses about 1.5 times, walls a little
  // taller, doors, windows and things at the figure's size. Every roofed open space (a gate's passage) is deep
  // enough to walk through.

  // the homestead: the main house with its eaves to us, a gabled wing coming forward on the right, a lean-to
  // woodshed on the left; its yard in front
  'chalupa-velka': () => ({
    parts: [
      ['dum', box(0, 0, 0, 104, 56, 36, 'timber', PLASTER, gable(0, 34, 'thatch', R.thatch[3]))], // 0 main house
      ['dum', box(76, 48, 0, 48, 52, 34, 'timber', PLASTER, gable(1, 30, 'thatch', R.thatch[3]))], // 1 wing, forward
      ['dum', box(-36, 14, 0, 36, 40, 22, 'plank', R.wood[3], { kind: 'shed', axis: 3, rise: 12, over: 3, mat: 'shingle', tint: [...R.wood[2]] as Vol['tint'] })], // 2 lean-to
      ['dum', box(24, 20, 60, 8, 8, 32, 'stone', STONE, null, { chimney: true })], // 3 chimney
      ['drevo', box(-34, 58, 0, 30, 9, 13, 'log', LOG)],
      ['sud1', barrel(-48, 70)], ['sud2', barrel(-36, 75)], ['sud3', barrel(-44, 86, 12)],
      ['pytle', box(58, 66, 0, 8, 7, 7, 'canvas', SACK, null, { round: 8 })], ['pytle', box(64, 70, 0, 8, 7, 6, 'canvas', SACK, null, { round: 8 })],
      ['lavice', box(4, 62, 0, 20, 4, 5, 'wood', OAK)],
      ['spalek', box(54, 88, 0, 8, 8, 7, 'wood', LOG, null, { round: 8 })],
      ['bedny', box(132, 80, 0, 12, 12, 11, 'plank', [190, 146, 96])], ['bedny', box(134, 82, 11, 8, 8, 7, 'plank', [176, 132, 86])],
      ['koryto', box(128, 106, 0, 20, 7, 6, 'wood', OAK)],
      ['zem', box(-58, 54, 0, 212, 52, 1, 'adobe', EARTH)], ['zem', box(-36, 104, 0, 132, 16, 1, 'adobe', EARTH)],
      ['zem', box(124, 40, 0, 30, 80, 1, 'adobe', EARTH)], ['zem', box(-66, 64, 0, 12, 34, 1, 'adobe', EARTH)],
    ],
    open: [op(0, 'door', 30, 0, 13, 26), W(0, 10), W(0, 54), W(1, 8), W(1, 30), op(2, 'door', 12, 0, 11, 18)],
    objects: { lavice: 'bench', spalek: 'chopping', sud1: 'barrel', sud2: 'barrel', sud3: 'barrel', drevo: 'firewood', koryto: 'trough', bedny: 'crates', pytle: 'sacks' },
  }),

  // the mill: a tall stone and timber mill house with its gable to us, the wheel house on its right and the
  // big water wheel in the millrace in front of it, the race running off to the brook on the right
  'mlyn-velky': () => {
    const wheel: [Group, Vol][] = [];
    const cx = 112, R0 = 26, zc = 20;
    for (let z = 0; z < 44; z += 5) {
      const dz = z + 2.5 - zc, hw = Math.sqrt(Math.max(0, R0 * R0 - dz * dz));
      if (hw > 3) wheel.push(['dum', box(Math.round(cx - hw), 66, z, Math.round(hw * 2), 5, 5, 'wood', [176, 128, 80])]);
    }
    for (let a = 0; a < 16; a++) {
      const t = (a / 16) * Math.PI * 2, px = cx + Math.cos(t) * (R0 - 1), pz = zc + Math.sin(t) * (R0 - 1);
      if (pz > 0) wheel.push(['dum', box(Math.round(px - 2), 65, Math.round(pz - 2), 5, 7, 5, 'wood', R.wood[0])]);
    }
    wheel.push(['dum', box(cx - 6, 64, zc - 5, 12, 8, 10, 'wood', R.wood[0])]);
    return {
      parts: [
        ['dum', box(0, 0, 0, 80, 64, 34, 'log', LOG)], // 0 mill house, ground
        ['dum', box(0, 0, 34, 80, 66, 30, 'timber', PLASTER, gable(1, 44, 'shingle', DARK))], // 1 upper
        ['dum', box(80, 12, 0, 62, 50, 22, 'plank', R.wood[3], { kind: 'shed', axis: 0, rise: 16, over: 3, mat: 'shingle', tint: [...R.wood[2]] as Vol['tint'] })], // 2 wheel house
        ['dum', box(54, 26, 78, 8, 8, 32, 'stone', STONE, null, { chimney: true })], // 3 chimney
        ['dum', box(76, 62, 0, 88, 18, 1, 'adobe', [66, 104, 132])], // 4 the millrace (water: blocks)
        ['dum', box(154, 34, 0, 26, 46, 1, 'adobe', [66, 104, 132])], // 5 its run-off to the brook
        ...wheel,
        ['pytle', box(-18, 70, 0, 8, 7, 7, 'canvas', SACK, null, { round: 8 })], ['pytle', box(-8, 72, 0, 8, 7, 7, 'canvas', SACK, null, { round: 8 })], ['pytle', box(-14, 79, 0, 8, 7, 6, 'canvas', SACK, null, { round: 8 })],
        ['kamen', box(34, 78, 0, 22, 22, 5, 'stone', R.stone[2], null, { round: 22 })],
        ['vuz', box(-50, 56, 0, 20, 34, 10, 'plank', [176, 132, 86])],
        ['sud', barrel(60, 68)],
        ['zem', box(-58, 56, 0, 136, 58, 1, 'adobe', EARTH)], ['zem', box(-36, 112, 0, 100, 16, 1, 'adobe', EARTH)],
        ['zem', box(70, 80, 0, 90, 22, 1, 'adobe', EARTH)], ['zem', box(-64, 26, 0, 14, 46, 1, 'adobe', EARTH)],
      ],
      open: [op(0, 'door', 32, 0, 14, 26), W(0, 8), W(0, 60), W(1, 12), W(1, 36), W(1, 60), W(2, 10, 8)],
      objects: { pytle: 'flour', kamen: 'millstone', sud: 'barrel', vuz: 'cart' },
    };
  },

  // the town gate: two houses and, over the lane between them, the gate room on a stone lintel; the passage
  // is two and a half tiles wide and runs through the whole depth, so the lane goes under it
  'brana-velka': () => ({
    parts: [
      ['dum', box(0, 0, 0, 64, 60, 34, 'log', LOG)], // 0 left house, ground
      ['dum', box(0, 0, 34, 64, 62, 28, 'timber', PLASTER, gable(1, 36, 'thatch', R.thatch[3]))], // 1 left house, upper
      ['dum', box(64, 0, 0, 6, 60, 30, 'wood', OAK)], // 2 left jamb of the passage
      ['dum', box(110, 0, 0, 6, 60, 30, 'wood', OAK)], // 3 right jamb
      ['dum', box(64, 0, 30, 52, 60, 8, 'wood', OAK)], // 4 lintel over the passage
      ['dum', box(64, 0, 38, 52, 62, 26, 'timber', PLASTER, gable(0, 28, 'shingle', DARK))], // 5 gate room
      ['dum', box(116, -2, 0, 72, 64, 34, 'log', LOG)], // 6 right house, ground
      ['dum', box(116, -2, 34, 72, 66, 34, 'timber', PLASTER, gable(1, 42, 'shingle', DARK))], // 7 right house, upper
      ['dum', box(82, 24, 64, 16, 12, 18, 'timber', PLASTER, gable(1, 12, 'shingle', R.wood[2], 1))], // 8 turret on the gate roof
      ['dum', box(166, 18, 76, 8, 8, 34, 'stone', STONE, null, { chimney: true })], // 9 chimney
      ['zem', box(70, 0, 0, 40, 40, 1, 'adobe', [36, 30, 30])], ['zem', box(70, 40, 0, 40, 20, 1, 'adobe', [70, 56, 44])],
      ['zem', box(50, 60, 0, 80, 40, 1, 'adobe', EARTH)], ['zem', box(62, 98, 0, 56, 18, 1, 'adobe', EARTH)],
      ['zem', box(-14, 62, 0, 70, 16, 1, 'adobe', EARTH)], ['zem', box(130, 66, 0, 58, 16, 1, 'adobe', EARTH)],
      ['vozik', box(-8, 66, 0, 28, 12, 10, 'plank', [176, 132, 86])],
      ['sud1', barrel(134, 68)], ['sud2', barrel(146, 72, 12)],
      ['seno', box(164, 68, 0, 18, 12, 11, 'canvas', [214, 186, 110], null, { round: 12 })],
      ['lavice', box(42, 64, 0, 18, 4, 5, 'wood', OAK)],
    ],
    open: [
      op(0, 'door', 24, 0, 13, 26), W(1, 10), W(1, 40),
      W(5, 8, 4), W(5, 36, 4), op(5, 'sign', 24, 6, 6, 8, { colors: [[200, 60, 50]] }),
      W(6, 8), op(6, 'shop', 28, 6, 26, 12, { colors: [[120, 170, 90], [200, 160, 90]] }), W(6, 60),
      W(7, 10, 8), W(7, 32, 8), W(7, 54, 8),
    ],
    objects: { lavice: 'bench', sud1: 'barrel', sud2: 'barrel', seno: 'hay', vozik: 'cart' },
  }),

  // the wayside chapel: a whitewashed stone chapel with its gable to the road, a tall wooden belfry beside it,
  // on its left the graveyard inside a low stone wall
  'kaple-velka': () => {
    const cross = (x: number, y: number, h = 13): [Group, Vol][] => [
      [`kriz${x}`, box(x, y, 0, 2, 2, h, 'wood', R.wood[1])], [`kriz${x}`, box(x - 3, y, h - 5, 8, 2, 2, 'wood', R.wood[1])]];
    const stone = (x: number, y: number): [Group, Vol] => [`hrob${x}`, box(x, y, 0, 6, 3, 8, 'stone', R.stone[3])];
    return {
      parts: [
        ['dum', box(44, 0, 0, 54, 80, 32, 'stone', R.plaster[4], gable(1, 40, 'slate', R.slate[3]))], // 0 chapel
        ['dum', box(98, 44, 0, 20, 20, 90, 'plank', R.wood[2], gable(1, 22, 'shingle', DARK, 2))], // 1 belfry
        ['dum', box(0, 8, 0, 44, 4, 7, 'stone', STONE)], // 2 graveyard wall: back
        ['dum', box(0, 8, 0, 4, 72, 7, 'stone', STONE)], // 3 left
        ['dum', box(0, 76, 0, 16, 4, 7, 'stone', STONE)], ['dum', box(28, 76, 0, 16, 4, 7, 'stone', STONE)], // 4-5 front, the gap is the gate
        ...cross(12, 30), ...cross(30, 24, 15), ...cross(20, 52), ...cross(36, 60, 12), stone(7, 44), stone(28, 40), stone(10, 64),
        ['zem', box(4, 12, 0, 40, 64, 1, 'adobe', [96, 108, 62])], // the graveyard's grass
        ['zem', box(-6, 80, 0, 126, 18, 1, 'adobe', EARTH)], ['zem', box(56, 96, 0, 32, 14, 1, 'adobe', EARTH)], ['zem', box(98, 64, 0, 22, 18, 1, 'adobe', EARTH)],
      ],
      open: [op(0, 'door', 20, 0, 14, 28), W(0, 5, 10), W(0, 41, 10), op(1, 'window', 6, 70, 8, 10), op(1, 'door', 5, 0, 10, 20)],
      objects: { kriz12: 'grave', kriz30: 'grave', kriz20: 'grave', kriz36: 'grave', hrob7: 'grave', hrob28: 'grave', hrob10: 'grave' },
    };
  },

  // the inn on the square: a long hall with its eaves to us, its upper floor jutting out over an arcade of
  // stone piers that one walks under (two tiles deep, nothing in the way), a red gabled wing on the left,
  // a taller dark-shingled wing with the door on the right
  'hostinec-velky': () => ({
    parts: [
      // grown, not drawn: the old low thatched house on the left with a woodshed leaning on it, the hall
      // added later with its arcade posts where the beams fell, the newer taller wing standing forward
      ['dum', box(0, 4, 0, 62, 60, 30, 'log', LOG)], // 0 left wing, ground
      ['dum', box(0, 4, 30, 62, 62, 24, 'timber', PLASTER, gable(1, 34, 'thatch', R.thatch[3]))], // 1 left wing, upper
      ['dum', box(72 - 10, 0, 0, 130, 22, 34, 'log', LOG)], // 2 hall, ground: the back of the arcade
      ['dum', box(63, 58, 0, 6, 6, 34, 'wood', OAK, null, { open: true })], // 3-7 the arcade's posts, unevenly set
      ['dum', box(96, 58, 0, 7, 6, 34, 'wood', OAK, null, { open: true })],
      ['dum', box(121, 58, 0, 6, 6, 34, 'wood', OAK, null, { open: true })],
      ['dum', box(158, 58, 0, 7, 6, 34, 'wood', OAK, null, { open: true })],
      ['dum', box(186, 58, 0, 6, 6, 34, 'wood', OAK, null, { open: true })],
      ['dum', box(62, 0, 34, 130, 64, 24, 'timber', PLASTER, gable(0, 30, 'shingle', R.wood[2]))], // 8 hall, upper, over the arcade
      ['dum', box(192, -2, 0, 72, 76, 36, 'log', LOG)], // 9 right wing, ground, standing forward
      ['dum', box(192, -2, 36, 72, 78, 32, 'timber', PLASTER, gable(1, 46, 'shingle', DARK))], // 10 right wing, upper
      ['dum', box(148, 42, 58, 20, 14, 12, 'timber', PLASTER, gable(1, 8, 'shingle', R.wood[2], 1))], // 11 dormer, off the middle
      ['dum', box(206, 24, 86, 8, 8, 34, 'stone', STONE, null, { chimney: true })], // 12 chimney
      ['dum', box(92, 14, 70, 7, 7, 26, 'stone', STONE, null, { chimney: true })], // 13 chimney
      ['dum', box(-22, 14, 0, 22, 44, 20, 'plank', R.wood[3], { kind: 'shed', axis: 3, rise: 10, over: 3, mat: 'shingle', tint: [...R.wood[2]] as Vol['tint'] })], // 14 woodshed
      ['dum', box(198, 74, 26, 24, 8, 1, 'wood', OAK, { kind: 'shed', axis: 0, rise: 5, over: 1, mat: 'shingle', tint: [...R.wood[2]] as Vol['tint'] }, { open: true })], // 15 canopy over the door
      ['lavice', box(8, 74, 0, 24, 4, 5, 'wood', OAK)],
      ['sud1', barrel(226, 84)], ['sud2', barrel(238, 87, 12)],
      ['pytle', box(250, 84, 0, 8, 7, 7, 'canvas', SACK, null, { round: 8 })], ['pytle', box(257, 87, 0, 8, 7, 6, 'canvas', SACK, null, { round: 8 })],
      ['vuz', box(276, 54, 0, 22, 34, 10, 'plank', [176, 132, 86])],
      ['koryto', box(-30, 76, 0, 20, 7, 6, 'wood', OAK)],
      ['zem', box(62, 22, 0, 130, 42, 1, 'adobe', [70, 56, 44])], // the arcade's floor, in shade
      ['zem', box(-40, 64, 0, 354, 40, 1, 'adobe', EARTH)], ['zem', box(0, 102, 0, 280, 14, 1, 'adobe', EARTH)],
    ],
    open: [
      op(0, 'door', 36, 0, 13, 26), op(0, 'window', 8, 10, 10, 10), W(1, 8, 6), op(1, 'window', 40, 10, 6, 8),
      op(2, 'window', 10, 10, 10, 10), op(2, 'door', 70, 0, 14, 26), W(2, 108), op(2, 'sign', 90, 18, 8, 8, { colors: [[200, 160, 90]] }),
      W(8, 6), W(8, 24), op(8, 'window', 66, 6, 10, 11), W(8, 112), W(11, 6, 1),
      op(9, 'door', 10, 0, 15, 28), W(9, 44), op(9, 'window', 58, 12, 7, 8), W(10, 12, 9), op(10, 'window', 44, 6, 10, 13),
    ],
    objects: { lavice: 'bench', sud1: 'barrel', sud2: 'barrel', pytle: 'sacks', vuz: 'cart', koryto: 'trough' },
  }),

  // a row of three houses on the square, grown one against the other: a low thatched house with a lean-to,
  // a tall log house whose upper floor juts out, its shop under a striped awning, a plank house with its
  // eaves to the street, the dormer and the chimney where they were needed, not where they look tidy
  'radove-domy-velke': () => ({
    parts: [
      ['dum', box(0, 4, 0, 60, 58, 30, 'timber', PLASTER)], // 0
      ['dum', box(0, 4, 30, 60, 60, 22, 'timber', PLASTER, gable(1, 32, 'thatch', R.thatch[3]))], // 1
      ['dum', box(60, 0, 0, 80, 62, 32, 'log', LOG)], // 2
      ['dum', box(60, 0, 32, 80, 68, 36, 'timber', PLASTER, gable(1, 48, 'shingle', DARK))], // 3 jutting out
      ['dum', awning(78, 64, 48, 22)], // 4 only over the shop
      ['dum', box(140, 2, 0, 88, 58, 30, 'plank', R.wood[3])], // 5
      ['dum', box(140, 2, 30, 88, 58, 22, 'timber', PLASTER, gable(0, 30, 'shingle', R.wood[2]))], // 6
      ['dum', awning(176, 60, 46, 20, [176, 140, 60])], // 7
      ['dum', box(196, 42, 52, 18, 14, 12, 'timber', PLASTER, gable(1, 8, 'shingle', R.wood[2], 1))], // 8 dormer, off to the right
      ['dum', box(156, 18, 52, 8, 8, 38, 'stone', STONE, null, { chimney: true })], // 9
      ['dum', box(-20, 18, 0, 20, 40, 18, 'plank', R.wood[2], { kind: 'shed', axis: 3, rise: 9, over: 3, mat: 'shingle', tint: [...R.wood[2]] as Vol['tint'] })], // 10 lean-to
      ['dum', box(80, 20, 84, 7, 7, 30, 'stone', STONE, null, { chimney: true })], // 11
      ['lavice', box(14, 68, 0, 22, 4, 5, 'wood', OAK)],
      ['bedny', box(118, 76, 0, 12, 12, 11, 'plank', [190, 146, 96])], ['bedny', box(120, 78, 11, 8, 8, 7, 'plank', [176, 132, 86])],
      ['sud', barrel(134, 78)],
      ['pytle', box(222, 68, 0, 8, 7, 7, 'canvas', SACK, null, { round: 8 })], ['pytle', box(229, 71, 0, 8, 7, 6, 'canvas', SACK, null, { round: 8 })],
      ['zem', box(-20, 60, 0, 272, 38, 1, 'adobe', EARTH)], ['zem', box(10, 96, 0, 210, 14, 1, 'adobe', EARTH)],
    ],
    open: [
      op(0, 'door', 34, 0, 13, 26), op(0, 'window', 8, 10, 9, 9), W(1, 8, 4), op(1, 'window', 40, 10, 6, 7),
      op(2, 'shop', 20, 6, 26, 12, { colors: [[230, 60, 60], [250, 200, 60], [120, 170, 90]] }), op(2, 'door', 58, 0, 13, 26), op(2, 'window', 6, 12, 7, 8),
      W(3, 12, 10), op(3, 'window', 48, 6, 11, 13),
      op(5, 'door', 14, 0, 13, 26), op(5, 'shop', 40, 6, 34, 12, { colors: [[200, 160, 90], [140, 100, 60]] }), W(6, 8, 5), op(6, 'window', 30, 7, 6, 8), W(6, 70, 4), W(8, 5, 1),
      op(10, 'door', 6, 0, 10, 17),
    ],
    objects: { lavice: 'bench', bedny: 'crates', sud: 'barrel', pytle: 'sacks' },
  }),

  // the farm's barn: long, with its eaves to the yard, a deep thatched roof and the big double doors
  'stodola-velka': () => ({
    parts: [
      ['dum', box(0, 0, 0, 136, 80, 40, 'plank', R.wood[3], gable(0, 54, 'thatch', R.thatch[2]))], // 0
      ['dum', box(-30, 20, 0, 30, 50, 22, 'plank', R.wood[2], { kind: 'shed', axis: 3, rise: 12, over: 3, mat: 'shingle', tint: [...R.wood[2]] as Vol['tint'] })], // 1 lean-to
      ['zem', box(-36, 70, 0, 200, 24, 1, 'adobe', EARTH)],
    ],
    open: [{ vol: 0, face: 0, u: 50, v: 0, w: 36, h: 36, kind: 'bigdoor' }, W(0, 14, 14), W(0, 108, 14), op(1, 'door', 10, 0, 11, 18)],
  }),

  // the farmhouse: a long low house with its eaves to us, the dwelling, the byre on the right with its own
  // door, a thick thatched roof with two chimneys
  'dlouhy-dum-velky': () => ({
    parts: [
      ['dum', box(0, 0, 0, 144, 56, 34, 'timber', PLASTER, gable(0, 38, 'thatch', R.thatch[3]))], // 0
      ['dum', box(28, 20, 64, 8, 8, 30, 'stone', STONE, null, { chimney: true })], // 1
      ['dum', box(92, 20, 64, 8, 8, 26, 'stone', STONE, null, { chimney: true })], // 2
      ['zem', box(-20, 54, 0, 184, 22, 1, 'adobe', EARTH)],
    ],
    open: [W(0, 10), op(0, 'door', 30, 0, 13, 26), W(0, 52), W(0, 76), op(0, 'door', 100, 0, 15, 26), W(0, 126)],
  }),
};

const outS = new URL('../mapa/zdroje/vzory/sceny/', import.meta.url);
mkdirSync(outS, { recursive: true });
for (const [name, make] of Object.entries(SCENES)) {
  const { parts, open, objects = {}, glow = [] } = make();
  const vols = parts.map((p) => p[1]);
  const groups = [...new Set(parts.map((p) => p[0]))];
  const m: Model = { vols, open, angle: 0, wear: 0.35, snow: false, seed: 3, tw: 0, th: 0, mask: [], door: [0, 0], lc: [0, 0], bc: [0, 0] };
  const r = renderModel(place(m, 0), A);
  const img = snap(r.pix.outlined());
  const cw = Math.ceil((img.w + 16) / 32) * 32, ch = Math.ceil((img.h + 12) / 32) * 32, foot = ch - 6;
  const c = new Pix(cw, ch), lab = new Pix(cw, ch), ox = Math.floor((cw - img.w) / 2), oy = foot - img.h;
  // group of every pixel: from the volume it shows; outline and straws take a neighbour's
  const gOf = new Int16Array(cw * ch).fill(-1);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const i = (y * img.w + x) * 4;
    if (!img.data[i + 3]) continue;
    const k = ((y + oy) * cw + x + ox);
    c.data.set(img.data.subarray(i, i + 4), k * 4);
    const sx = x - 1, sy = y - 1, v = sx >= 0 && sy >= 0 && sx < r.pix.w && sy < r.pix.h ? r.volAt![sy * r.pix.w + sx] : -1;
    if (v >= 0) gOf[k] = groups.indexOf(parts[v][0]);
  }
  for (let pass = 0; pass < 4; pass++) for (let k = 0; k < cw * ch; k++) {
    if (gOf[k] >= 0 || !c.data[k * 4 + 3]) continue;
    for (const n of [k - 1, k + 1, k - cw, k + cw]) if (n >= 0 && n < cw * ch && gOf[n] >= 0) { gOf[k] = gOf[n]; break; }
  }
  for (let k = 0; k < cw * ch; k++) if (gOf[k] >= 0) lab.data.set([gOf[k] * 16, 0, 0, 255], k * 4);
  gablesAll(c);
  writeFileSync(new URL(`${name}.png`, outS), png(c));
  writeFileSync(new URL(`${name}-skupiny.png`, outS), png(lab));
  // Split for the generator (decision of 2 Dec 2026: the earth is never painted): the building alone, rendered
  // on its own so nothing of it is hidden behind a barrel, and the things alone, cut from the scene render. Both
  // on the scene's canvas, so the game puts them back where the labels say; the earth is only the labels' 'zem'.
  const di = groups.indexOf('dum'), zi = groups.indexOf('zem');
  {
    const sidx = parts.map((p, i) => (p[0] === 'dum' ? i : -1)).filter((i) => i >= 0);
    const sm: Model = { ...m, vols: sidx.map((i) => vols[i]), open: open.filter((o) => sidx.includes(o.vol)).map((o) => ({ ...o, vol: sidx.indexOf(o.vol) })) };
    const sImg = snap(renderModel(place(sm, 0), A).pix.outlined());
    // where it sits: the offset that lays it best over the scene's own 'dum' pixels (the roofs are never hidden)
    const isDum = (k: number) => gOf[k] === di;
    let best = [0, 0], bestScore = -1e9;
    let lx = cw, ly = ch, sx0 = sImg.w, sy0 = sImg.h;
    for (let k = 0; k < cw * ch; k++) if (isDum(k)) { lx = Math.min(lx, k % cw); ly = Math.min(ly, Math.floor(k / cw)); }
    for (let k = 0; k < sImg.w * sImg.h; k++) if (sImg.data[k * 4 + 3]) { sx0 = Math.min(sx0, k % sImg.w); sy0 = Math.min(sy0, Math.floor(k / sImg.w)); }
    for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
      const ox2 = lx - sx0 + dx, oy2 = ly - sy0 + dy;
      let score = 0;
      for (let y = 0; y < sImg.h; y += 2) for (let x = 0; x < sImg.w; x += 2) {
        if (!sImg.data[(y * sImg.w + x) * 4 + 3]) continue;
        const X = x + ox2, Y = y + oy2;
        score += X >= 0 && Y >= 0 && X < cw && Y < ch && isDum(Y * cw + X) ? 1 : -0.3;
      }
      if (score > bestScore) { bestScore = score; best = [ox2, oy2]; }
    }
    const st = new Pix(cw, ch);
    for (let y = 0; y < sImg.h; y++) for (let x = 0; x < sImg.w; x++) {
      const i = (y * sImg.w + x) * 4, X = x + best[0], Y = y + best[1];
      if (sImg.data[i + 3] && X >= 0 && Y >= 0 && X < cw && Y < ch) st.data.set(sImg.data.subarray(i, i + 4), (Y * cw + X) * 4);
    }
    gablesAll(st);
    writeFileSync(new URL(`${name}-stavba.png`, outS), png(st));
    const things = new Pix(cw, ch);
    for (let k = 0; k < cw * ch; k++) if (gOf[k] >= 0 && gOf[k] !== di && gOf[k] !== zi) things.data.set(c.data.subarray(k * 4, k * 4 + 4), k * 4);
    writeFileSync(new URL(`${name}-veci.png`, outS), png(things));
  }
  // the house's footprint (tiles, solid mask, door) for a scene that stands on its own: only what stands on the
  // ground blocks, so a passage under an upper floor stays open
  const idx = parts.map((p, i) => (p[0] === 'dum' ? i : -1)).filter((i) => i >= 0);
  const fm: Model = { ...m, vols: idx.map((i) => ({ ...vols[i], open: vols[i].open || vols[i].z > 0 })), open: open.filter((o) => idx.includes(o.vol)).map((o) => ({ ...o, vol: idx.indexOf(o.vol) })) };
  const fp = place(fm, 0);
  // sockets in picture pixels: chimney tops (smoke), the middle of every glowing volume as seen (light)
  const chimneys = r.chimneys.map(([x, y]) => [x + 1 + ox, y + 1 + oy]);
  const glows = glow.map((gi) => {
    let sx = 0, sy = 0, n = 0;
    for (let k = 0; k < r.pix.w * r.pix.h; k++) if (r.volAt![k] === gi) { sx += k % r.pix.w; sy += Math.floor(k / r.pix.w); n++; }
    return n ? [Math.round(sx / n) + 1 + ox, Math.round(sy / n) + 1 + oy] : null;
  }).filter(Boolean);
  writeFileSync(new URL(`${name}.json`, outS), JSON.stringify({ size: [cw, ch], anchor: [Math.round(cw / 2), foot], groups, labels: `${name}-skupiny.png (R = 16 × index)`, tiles: [fp.tw, fp.th], mask: fp.mask, door: fp.door, objects, chimneys, glows, windows: r.windows.map(([x, y, ww, hh]) => [x + 1 + ox, y + 1 + oy, ww, hh]) }));
  console.log(`${name}: ${img.w}x${img.h} na ${cw}x${ch}, skupiny ${groups.join(', ')}`);
}

const outC = new URL('../mapa/zdroje/vzory/slozene/', import.meta.url);
mkdirSync(outC, { recursive: true });
for (const [name, make] of Object.entries(COMPOUNDS)) {
  const { vols, open } = make();
  const m: Model = { vols, open, angle: 0, wear: 0.3, snow: false, seed: 2, tw: 0, th: 0, mask: [], door: [0, 0], lc: [0, 0], bc: [0, 0] };
  const placed = place(m, 0);
  const r = renderModel(placed, A);
  const img = snap(r.pix.outlined());
  const cw = Math.ceil((img.w + 16) / 32) * 32, ch = Math.ceil((img.h + 12) / 32) * 32, foot = ch - 6;
  const c = new Pix(cw, ch), ox = Math.floor((cw - img.w) / 2), oy = foot - img.h;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const i = (y * img.w + x) * 4;
    if (img.data[i + 3] > 0) c.data.set(img.data.subarray(i, i + 4), ((y + oy) * cw + x + ox) * 4);
  }
  const g = gablesAll(c);
  writeFileSync(new URL(`${name}.png`, outC), png(c));
  writeFileSync(new URL(`${name}.json`, outC), JSON.stringify({ size: [cw, ch], anchor: [Math.round(cw / 2), foot], tiles: [placed.tw, placed.th], mask: placed.mask, door: placed.door, chimneys: r.chimneys.map(([x, y]) => [x + 1 + ox, y + 1 + oy]), windows: r.windows.map(([x, y, ww, hh]) => [x + 1 + ox, y + 1 + oy, ww, hh]) }));
  console.log(`${name}: ${img.w}x${img.h} na ${cw}x${ch}, štítů s trámy ${g}, půdorys ${placed.tw}x${placed.th}`);
}
