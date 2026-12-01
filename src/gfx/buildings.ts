import { Structure, Trade } from '../world/types';
import { mulberry32 } from '../world/rng';
import { PAL } from './palette';
import { OUTLINE, Pix, RGB } from './pixel';
import { ancientOak } from './nature';
import { renderModel } from './render3d';

/**
 * Pixel-art buildings, all drawn in code. Houses are assembled from a random spec
 * (size, wall material, roof material and shape, door, windows, chimneys, extras),
 * so no two houses in a village look the same. Sprites are cached per structure.
 */

type Rnd = () => number;
const ri = (r: Rnd, a: number, b: number) => a + Math.floor(r() * (b - a + 1));
const pick = <T,>(r: Rnd, a: T[]): T => a[Math.floor(r() * a.length)];
/** Stable pseudo-random value for integer coordinates (no visible repeats like x % n patterns). */
const hh = (x: number, y: number, s = 0): number => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const dk = (c: RGB, f = 0.78): RGB => [c[0] * f, c[1] * f, c[2] * f];
const lt = (c: RGB, d = 34): RGB => [Math.min(255, c[0] + d), Math.min(255, c[1] + d), Math.min(255, c[2] + d * 0.8)];

export type Theme = 'meadow' | 'forest' | 'snow' | 'desert' | 'coast' | 'town' | 'mining' | 'farm';

type WallMat = 'timber' | 'plank' | 'painted' | 'log' | 'stone' | 'adobe' | 'brick';
type RoofMat = 'tile' | 'thatch' | 'slate' | 'shingle' | 'moss' | 'flat';
type RoofForm = 'side' | 'hip' | 'cross' | 'gable';

interface Spec {
  w: number; h: number; storeys: 1 | 2;
  wall: WallMat; roof: RoofMat; form: RoofForm;
  wallTint: RGB; roofTint: RGB; shutter: RGB | null;
  arched: boolean; porch: boolean; flowers: boolean; ivy: boolean; lantern: boolean;
  chimneys: number; snow: boolean;
  sign?: 'mug' | 'anvil' | 'bag';
}

// ------------------------------------------------------------------ palettes
const ROOF_TINTS: Record<RoofMat, RGB[]> = {
  tile: [[196, 70, 52], [214, 112, 56], [168, 60, 56], [190, 96, 70]],
  thatch: [[196, 160, 86], [180, 146, 76], [206, 174, 100]],
  slate: [[86, 98, 128], [72, 82, 104], [100, 104, 120]],
  shingle: [[132, 90, 60], [112, 78, 54], [150, 104, 68]],
  moss: [[101, 116, 77], [88, 104, 69]],
  flat: [[204, 170, 120]],
};
const WALL_TINTS: Record<WallMat, RGB[]> = {
  timber: [[222, 206, 172], [210, 194, 160], [226, 214, 188]],
  plank: [[168, 118, 74], [150, 104, 66], [186, 136, 88]],
  painted: [[110, 140, 172], [204, 194, 172], [164, 92, 80], [128, 146, 118]],
  log: [[150, 104, 64], [134, 92, 58]],
  stone: [[170, 166, 160], [160, 152, 140], [182, 176, 168]],
  adobe: [[220, 184, 136], [208, 168, 120], [230, 200, 156]],
  brick: [[178, 92, 70], [160, 84, 66]],
};
const SHUTTERS: RGB[] = [[82, 105, 74], [70, 90, 150], [150, 60, 50], [120, 84, 50], [200, 170, 70]];
const BEAM: RGB = [92, 60, 40];
const GLASS: RGB = [108, 150, 196], GLASS_D: RGB = [70, 100, 146], GLINT: RGB = [236, 246, 255];

const THEMES: Record<Theme, { walls: WallMat[]; roofs: RoofMat[] }> = {
  meadow: { walls: ['timber', 'timber', 'plank', 'stone', 'painted'], roofs: ['tile', 'tile', 'thatch', 'shingle'] },
  forest: { walls: ['plank', 'log', 'timber', 'log'], roofs: ['shingle', 'moss', 'thatch'] },
  snow: { walls: ['log', 'stone', 'plank'], roofs: ['slate', 'shingle'] },
  desert: { walls: ['adobe', 'adobe', 'stone'], roofs: ['flat', 'flat', 'tile'] },
  coast: { walls: ['painted', 'plank', 'stone'], roofs: ['slate', 'tile', 'shingle'] },
  town: { walls: ['timber', 'stone', 'brick', 'timber', 'painted'], roofs: ['tile', 'slate', 'tile'] },
  mining: { walls: ['stone', 'stone', 'brick', 'plank'], roofs: ['slate', 'slate', 'shingle'] },
  farm: { walls: ['timber', 'plank', 'timber', 'stone'], roofs: ['thatch', 'thatch', 'tile', 'shingle'] },
};

/** Regional architecture: each region has its own building materials and roof colours. */
const REGION_STYLE: Record<string, { walls: WallMat[]; roofs: RoofMat[]; roofTint?: RGB[]; wallTint?: RGB[] }> = {
  oakvale: { walls: ['timber', 'timber', 'brick'], roofs: ['tile'], roofTint: [[196, 70, 52], [178, 62, 50], [204, 88, 58]] },
  birchwood: { walls: ['painted', 'painted', 'timber'], roofs: ['slate'], roofTint: [[70, 96, 150], [84, 110, 160], [60, 82, 128]], wallTint: [[236, 232, 220], [222, 218, 204], [206, 216, 226]] },
  goldwood: { walls: ['log', 'plank', 'log'], roofs: ['shingle'], roofTint: [[176, 92, 44], [156, 80, 42], [196, 112, 52]] },
  pinewood: { walls: ['log', 'log', 'plank'], roofs: ['moss', 'shingle'], roofTint: [[66, 90, 60], [58, 76, 54], [82, 70, 54]] },
  heath: { walls: ['stone', 'stone', 'timber'], roofs: ['thatch'], roofTint: [[172, 142, 82], [152, 126, 74], [186, 156, 92]] },
  fen: { walls: ['plank', 'log'], roofs: ['thatch', 'moss'], roofTint: [[128, 118, 72], [108, 106, 66]] },
  highland: { walls: ['stone', 'stone', 'plank'], roofs: ['slate', 'shingle'], roofTint: [[96, 90, 104], [80, 84, 98], [110, 96, 90]] },
  frost: { walls: ['log', 'stone'], roofs: ['slate'], roofTint: [[72, 82, 110], [90, 96, 118]] },
};

function randomSpec(r: Rnd, theme: Theme, w: number, h: number, region = ''): Spec {
  const th = THEMES[theme];
  const reg = theme !== 'desert' ? REGION_STYLE[region] : undefined;
  const local = reg && r() < 0.8;
  const wall = pick(r, local ? reg.walls : th.walls), roof = pick(r, local ? reg.roofs : th.roofs);
  const wallTint = local && reg.wallTint && wall === 'painted' ? pick(r, reg.wallTint) : pick(r, WALL_TINTS[wall]);
  const roofTint = reg?.roofTint && roof !== 'flat' ? pick(r, reg.roofTint) : pick(r, ROOF_TINTS[roof]);
  return {
    w, h, storeys: h >= 3 && r() < 0.6 ? 2 : 1,
    wall, roof, form: roof === 'flat' ? 'side' : w <= 3 ? pick(r, ['gable', 'gable', 'side', 'hip', 'cross']) : pick(r, ['side', 'hip', 'hip', 'cross', 'cross', 'gable']),
    wallTint, roofTint,
    shutter: r() < 0.55 ? pick(r, SHUTTERS) : null,
    arched: r() < 0.35, porch: r() < 0.35, flowers: r() < 0.8, ivy: r() < 0.45, lantern: r() < 0.4,
    chimneys: roof === 'flat' ? 0 : r() < 0.2 ? 2 : 1, snow: theme === 'snow',
  };
}

// ------------------------------------------------------------------ walls
function drawWall(p: Pix, x0: number, x1: number, y0: number, y1: number, s: Spec, r: Rnd): void {
  const base = s.wallTint;
  const seed = Math.floor(r() * 1e6);
  const vary = (c: RGB, v: number): RGB => [c[0] * v, c[1] * v, c[2] * (v * 0.9 + 0.1)];
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      let c = base;
      switch (s.wall) {
        case 'plank': case 'painted': {
          // boards of random length and slightly different tone, with dark seams and the odd knot
          const row = Math.floor((y - y0) / 3), ly = (y - y0) % 3;
          const shift = Math.floor(hh(row, 0, seed) * 17);
          const len = 9 + Math.floor(hh(row, 1, seed) * 10);
          const board = Math.floor((x + shift) / len), bx = (x + shift) % len;
          c = vary(base, 0.9 + hh(board, row, seed + 3) * 0.16);
          if (ly === 2) c = dk(base, 0.66);
          else if (ly === 0) c = lt(c, 6);
          if (bx === 0) c = dk(base, 0.72);
          if (hh(x, y, seed + 5) < 0.012) c = dk(base, 0.6);
          if (s.wall === 'painted' && hh(x >> 1, y >> 1, seed + 9) < 0.04) c = mix(c, [150, 120, 96], 0.5); // flaking paint
          break;
        }
        case 'log': {
          const row = Math.floor((y - y0) / 4), ly = (y - y0) % 4;
          const v = 0.9 + hh(row, 2, seed) * 0.18;
          c = ly === 0 ? lt(vary(base, v), 22) : ly === 3 ? dk(base, 0.62) : vary(base, v - (ly === 2 ? 0.06 : 0));
          if (hh(x, row, seed + 4) < 0.05 && ly > 0 && ly < 3) c = dk(c, 0.85); // cracks along the grain
          if (x === x0 || x === x1) c = ly === 3 ? dk(base, 0.55) : ly === 0 ? [214, 176, 124] : [190, 150, 102]; // log ends
          break;
        }
        case 'stone': case 'brick': {
          const brick = s.wall === 'brick';
          const bh = brick ? 3 : 4 + (Math.floor((y - y0) / 4) % 3 === 2 ? 1 : 0);
          const row = Math.floor((y - y0) / (brick ? 3 : 4)), ly = (y - y0) % (brick ? 3 : 4);
          const shift = Math.floor(hh(row, 7, seed) * 9);
          const bw = brick ? 6 : 5 + Math.floor(hh(row, 8, seed) * 4);
          const col = Math.floor((x + shift) / bw), lx = (x + shift) % bw;
          const v = 0.84 + hh(col, row, seed + 1) * 0.24;
          c = vary(base, v);
          if (!brick && hh(col, row, seed + 2) < 0.15) c = mix(c, [150, 140, 120], 0.3); // a warmer stone here and there
          if (ly === bh - 1 || lx === 0) c = dk(base, 0.62);           // mortar
          else if (ly === 0 || lx === 1) c = lt(c, 10);                 // lit top-left edge of each stone
          else if (ly === bh - 2 || lx === bw - 1) c = dk(c, 0.88);      // shaded bottom-right edge
          break;
        }
        case 'adobe':
          c = vary(base, 0.95 + hh(x >> 2, y >> 1, seed) * 0.08);
          if (hh(x, y, seed + 6) < 0.03) c = dk(base, 0.86);
          break;
        default: // timber: plaster with dark beams, gently mottled
          c = vary(base, 0.96 + hh(x >> 1, y >> 1, seed) * 0.06);
      }
      p.set(x, y, c);
    }
  if (s.wall === 'timber') {
    const bays = Math.max(1, Math.round((x1 - x0) / 14));
    for (let k = 0; k <= bays; k++) {
      const bx = Math.round(x0 + ((x1 - x0) * k) / bays);
      p.rect(bx, y0, Math.min(x1, bx + 1), y1, BEAM);
    }
    const mid = s.storeys === 2 ? Math.round((y0 + y1) / 2) : y0 + 2;
    p.rect(x0, mid, x1, mid + 1, BEAM);
    p.rect(x0, y0, x1, y0 + 1, BEAM);
    // a diagonal brace in a random bay
    if (r() < 0.7) {
      const k = ri(r, 0, bays - 1);
      const a = Math.round(x0 + ((x1 - x0) * k) / bays) + 2, b = Math.round(x0 + ((x1 - x0) * (k + 1)) / bays) - 1;
      for (let x = a; x <= b; x++) { const y = Math.round(mid + 2 + ((x - a) / Math.max(1, b - a)) * (y1 - mid - 6)); p.set(x, y, BEAM); p.set(x, y + 1, BEAM); }
    }
  }
  // stone foundation
  if (s.wall !== 'stone' && s.wall !== 'brick' && s.wall !== 'log')
    for (let x = x0; x <= x1; x++) for (let y = y1 - 2; y <= y1; y++) p.set(x, y, (x + (y % 2) * 2) % 5 === 0 ? [96, 92, 100] : y === y1 - 2 ? [168, 164, 170] : [134, 130, 140]);
  // the right-hand corner turns away from the light
  for (let y = y0; y <= y1; y++) for (let k = 0; k < 4; k++) p.set(x1 - k, y, dk(pixel(p, x1 - k, y), 0.72 + k * 0.07));
  // soft shadow under the eaves
  for (let x = x0; x <= x1; x++) { p.set(x, y0, dk(pixel(p, x, y0), 0.6)); p.set(x, y0 + 1, dk(pixel(p, x, y0 + 1), 0.78)); }
}

/**
 * Wear and tear on a wall: grime and damp rising from the ground, rain streaks, and on plastered
 * or painted walls patches where the render has fallen off and the bricks show through.
 */
function weatherWall(p: Pix, x0: number, x1: number, y0: number, y1: number, s: Spec, r: Rnd): void {
  for (let x = x0; x <= x1; x++) {
    const rise = 5 + Math.round((Math.sin(x * 0.45 + r() * 0.3) + 1) * 3.5);
    for (let k = 0; k < rise; k++) {
      const y = y1 - k;
      if (!p.alpha(x, y) || ((x + y) % 2 && k > rise - 3)) continue;
      const c = pixel(p, x, y), f = 0.6 + (k / rise) * 0.36;
      // damp and splashed mud low down, a green tinge of algae right at the foot
      p.set(x, y, k < 2 && (x * 3 + y) % 4 !== 0 ? [c[0] * 0.5 + 20, c[1] * 0.55 + 30, c[2] * 0.45 + 10] : [c[0] * f + 8, c[1] * f + 4, c[2] * f]);
    }
    // weeds growing against the wall
    if ((x * 7 + Math.floor(r() * 3)) % 9 === 0) for (let k = 0; k < 2 + Math.floor(r() * 3); k++) p.set(x, y1 - k, k % 2 ? [96, 136, 62] : [74, 112, 50]);
  }
  // rain streaks running down from the eaves
  const streaks = 2 + Math.floor(r() * 4);
  for (let k = 0; k < streaks; k++) {
    const x = x0 + 2 + Math.floor(r() * (x1 - x0 - 4)), len = 4 + Math.floor(r() * (y1 - y0) * 0.5);
    for (let y = y0 + 2; y < y0 + 2 + len && y < y1; y++) if (p.alpha(x, y) && (y % 3 || r() < 0.5)) { const c = pixel(p, x, y); p.set(x, y, [c[0] * 0.86, c[1] * 0.86, c[2] * 0.88]); }
  }
  // stone and log walls: a few discoloured blocks and a crack
  if (s.wall === 'stone' || s.wall === 'brick' || s.wall === 'log' || s.wall === 'plank') {
    for (let k = 0; k < 6; k++) {
      const x = x0 + 2 + Math.floor(r() * (x1 - x0 - 6)), y = y0 + 3 + Math.floor(r() * (y1 - y0 - 6));
      for (let yy = 0; yy < 2; yy++) for (let xx = 0; xx < 3; xx++) if (p.alpha(x + xx, y + yy)) { const c = pixel(p, x + xx, y + yy); p.set(x + xx, y + yy, k % 2 ? [c[0] * 0.8, c[1] * 0.84, c[2] * 0.8] : [c[0] * 0.92 + 14, c[1] * 0.92 + 10, c[2] * 0.9]); }
    }
    if (r() < 0.6) { let x = x0 + 4 + Math.floor(r() * (x1 - x0 - 8)); for (let y = y0 + 3; y < y0 + 3 + 6 + Math.floor(r() * 6) && y < y1; y++) { if (r() < 0.4) x += r() < 0.5 ? -1 : 1; if (p.alpha(x, y)) p.set(x, y, [60, 50, 50]); } }
  }
  // fallen render
  if (s.wall === 'timber' || s.wall === 'painted' || s.wall === 'adobe') {
    const n = 1 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) {
      const cx = x0 + 3 + Math.floor(r() * (x1 - x0 - 8)), cy = y0 + 4 + Math.floor(r() * (y1 - y0 - 10)), rw = 3 + Math.floor(r() * 3), rh = 2 + Math.floor(r() * 2);
      for (let y = -rh; y <= rh; y++) for (let x = -rw; x <= rw; x++) {
        if ((x / (rw + 0.5)) ** 2 + (y / (rh + 0.5)) ** 2 > 1 || !p.alpha(cx + x, cy + y)) continue;
        const brick = (y + cy) % 3 === 0 || (x + cx + ((y + cy) % 6 < 3 ? 0 : 2)) % 5 === 0;
        p.set(cx + x, cy + y, brick ? [120, 76, 60] : [168, 98, 74]);
      }
    }
  }
}

/** An old roof: a few slipped or missing tiles, a repaired patch in a different colour, a sagging line. */
function weatherRoof(p: Pix, x0: number, x1: number, y0: number, y1: number, s: Spec, r: Rnd): void {
  if (s.roof === 'flat') return;
  const holes = 1 + Math.floor(r() * 3);
  for (let k = 0; k < holes; k++) {
    const x = x0 + 4 + Math.floor(r() * (x1 - x0 - 8)), y = y0 + 3 + Math.floor(r() * (y1 - y0 - 6));
    if (!p.alpha(x, y)) continue;
    if (s.roof === 'thatch') { for (let i = 0; i < 4; i++) p.set(x + i, y + (i % 2), dk(s.roofTint, 0.6)); continue; }
    p.rect(x, y, x + 2, y + 1, [52, 40, 40]);                 // the gap
    p.rect(x + 1, y + 3, x + 3, y + 3, lt(s.roofTint, 18));  // the slipped tile below it
  }
  if (r() < 0.5) {
    const x = x0 + 3 + Math.floor(r() * (x1 - x0 - 12)), y = y0 + 2 + Math.floor(r() * (y1 - y0 - 6)), w = 4 + Math.floor(r() * 4);
    const tint: RGB = s.roof === 'thatch' ? lt(s.roofTint, 26) : mix(s.roofTint, [150, 110, 80], 0.45);
    for (let yy = y; yy < y + 3; yy++) for (let xx = x; xx < x + w; xx++) if (p.alpha(xx, yy)) p.set(xx, yy, (xx + yy) % 4 === 0 ? dk(tint, 0.8) : tint);
  }
}

function pixel(p: Pix, x: number, y: number): RGB {
  const i = (y * p.w + x) * 4;
  return [p.data[i], p.data[i + 1], p.data[i + 2]];
}

// ------------------------------------------------------------------ roofs
function roofColor(s: Spec, x: number, y: number, y0: number, y1: number, plane: number): RGB {
  const base = s.roofTint;
  const t = (y - y0) / Math.max(1, y1 - y0);
  let c = mix(lt(base, 26), dk(base, 0.82), t * 0.8); // lighter near the ridge
  if (plane < 0) c = lt(c, 14); else if (plane > 0) c = dk(c, 0.82);
  const ry = y - y0;
  switch (s.roof) {
    case 'tile': {
      // rows of clay tiles, each a little different, the odd one darker or paler
      const row = Math.floor(ry / 4), off = row % 2 ? 2 : 0;
      const tile = Math.floor((x + off) / 4);
      const v = 0.93 + hh(tile, row, 11) * 0.11;
      c = [c[0] * v, c[1] * v, c[2] * v];
      if (hh(tile, row, 12) < 0.06) c = dk(c, 0.82);
      if (ry % 4 === 3) c = dk(c, 0.7);
      else if ((x + off) % 4 === 0 && ry % 4 >= 1) c = dk(c, 0.84);
      else if (ry % 4 === 0) c = lt(c, 12);
      break;
    }
    case 'slate': {
      const row = Math.floor(ry / 3), off = Math.floor(hh(row, 0, 13) * 6);
      const w = 5 + Math.floor(hh(row, 1, 13) * 3);
      const sl = Math.floor((x + off) / w);
      const v = 0.88 + hh(sl, row, 14) * 0.2;
      c = [c[0] * v, c[1] * v, c[2] * (v * 0.9 + 0.1)];
      if (ry % 3 === 2) c = dk(c, 0.72);
      else if ((x + off) % w === 0) c = dk(c, 0.82);
      break;
    }
    case 'shingle': case 'moss': {
      const row = Math.floor(ry / 3), off = Math.floor(hh(row, 2, 15) * 7);
      const w = 3 + Math.floor(hh(Math.floor((x + off) / 4), row, 16) * 3);
      const v = 0.86 + hh(Math.floor((x + off) / w), row, 17) * 0.24;
      c = [c[0] * v, c[1] * v, c[2] * v];
      if (ry % 3 === 2) c = dk(c, 0.7);
      else if ((x + off) % w === 0) c = dk(c, 0.82);
      if (s.roof === 'moss' && hh(x, y, 18) < 0.09) c = [83, 114, 68];
      break;
    }
    case 'thatch': {
      // straw bundles: streaks of random length, darker where the courses overlap
      const streak = hh(x, Math.floor(ry / (2 + Math.floor(hh(x, 0, 19) * 3))), 20);
      if (streak < 0.18) c = dk(c, 0.8);
      else if (streak > 0.84) c = lt(c, 16);
      if (ry % 6 === 5) c = dk(c, 0.84);
      break;
    }
    case 'flat':
      c = hh(x >> 1, y >> 1, 21) < 0.12 ? dk(base, 0.92) : base;
      break;
  }
  // weathering: patches of moss on shingle, tile and thatch roofs, more towards the eaves
  if (s.roof !== 'flat' && s.roof !== 'slate' && !s.snow) {
    // ragged streaks along the lower courses, never round blobs
    const m = Math.sin(x * 0.53 + Math.sin(y * 0.9) * 2) + Math.sin(x * 0.21 + y * 0.33 + 1) * 0.8 + (t - 0.6) * 3;
    const n = ((x * 73 + y * 151) % 17) / 17;
    if (t > 0.55 && m > 1.6 && n > 0.25) c = n > 0.7 ? [112, 140, 76] : [90, 116, 64];
    else if (t > 0.5 && m > 1.35 && n > 0.6) c = mix(c, [96, 126, 70], 0.45);
  }
  return c;
}

/** Side-gable or hip roof: a slope facing the viewer, ridge on top. */
function drawRoof(p: Pix, x0: number, x1: number, y0: number, y1: number, s: Spec): void {
  // side gables are not visible from the front: that roof is one plain plane; a hip roof slopes in at the ends
  const inset = s.form === 'hip' ? Math.round((y1 - y0) * 0.55) : 0;
  for (let y = y0; y <= y1; y++) {
    const t = (y - y0) / Math.max(1, y1 - y0);
    const a = x0 + Math.round(inset * (1 - t)), b = x1 - Math.round(inset * (1 - t));
    for (let x = a; x <= b; x++) {
      const plane = s.form === 'hip' && x < a + (y1 - y) * 0.6 ? -1 : s.form === 'hip' && x > b - (y1 - y) * 0.6 ? 1 : 0;
      if (s.form === 'side' && (x === a || x === b)) { p.set(x, y, x === a ? lt(s.roofTint, 45) : dk(s.roofTint, 0.5)); continue; }
      p.set(x, y, roofColor(s, x, y, y0, y1, plane));
    }
    // bargeboards: light on the left, dark on the right
    if (s.roof !== 'flat') { p.set(a, y, lt(s.roofTint, 40)); p.set(b, y, dk(s.roofTint, 0.6)); }
  }
  if (s.roof === 'flat') {
    // parapet
    for (let x = x0; x <= x1; x++) { p.set(x, y0, lt(s.wallTint, 20)); p.set(x, y0 + 1, s.wallTint); p.set(x, y1, dk(s.wallTint, 0.7)); }
    for (let y = y0; y <= y1; y++) { p.set(x0, y, lt(s.wallTint, 10)); p.set(x1, y, dk(s.wallTint, 0.8)); }
  } else {
    // ridge cap and eave line
    for (let x = x0 + inset; x <= x1 - inset; x++) { p.set(x, y0, lt(s.roofTint, 50)); p.set(x, y0 + 1, lt(s.roofTint, 24)); }
    for (let x = x0; x <= x1; x++) p.set(x, y1, dk(s.roofTint, 0.55));
  }
}

/** A gable facing the viewer, sitting on the main roof (cross-gable house). */
function drawCrossGable(p: Pix, cx: number, gw: number, yEave: number, yTop: number, s: Spec, r: Rnd): void {
  const gh = Math.round(gw / 2);
  const apex = yEave - gh;
  // its own roof running back to the main ridge: between two valleys that meet at the ridge
  const hw0 = Math.round(gw / 2) + 1;
  for (let y = yTop + 1; y <= apex + 1; y++) {
    const hw = Math.round(hw0 * (y - yTop) / Math.max(1, yEave - yTop));
    for (let x = cx - hw; x <= cx + hw; x++) {
      const plane = x < cx ? -1 : x > cx ? 1 : 0;
      let c = roofColor(s, x, y, yTop, yEave, plane);
      if (x === cx) c = lt(s.roofTint, 40);
      if (x === cx - hw || x === cx + hw) c = dk(s.roofTint, 0.6); // valleys
      p.set(x, y, c);
    }
  }
  // below the apex the gable's own roof edges run down to the eave
  for (let y = apex + 2; y <= yEave; y++) {
    const hw = Math.round(hw0 * (y - yTop) / Math.max(1, yEave - yTop));
    const g = y - apex;
    for (let x = cx - hw; x <= cx + hw; x++) {
      if (Math.abs(x - cx) <= g) continue;
      p.set(x, y, roofColor(s, x, y, yTop, yEave, x < cx ? -1 : 1));
      if (x === cx - hw || x === cx + hw) p.set(x, y, dk(s.roofTint, 0.6));
    }
  }
  // gable wall (triangle) with a little window
  for (let y = apex; y <= yEave; y++) {
    const hw = (y - apex);
    for (let x = cx - hw; x <= cx + hw; x++) {
      if (Math.abs(x - cx) >= hw - 1) p.set(x, y, Math.abs(x - cx) === hw ? dk(s.roofTint, 0.55) : lt(s.roofTint, 30));
      else p.set(x, y, s.wall === 'timber' || s.wall === 'stone' ? lt(s.wallTint, 6) : s.wallTint);
    }
  }
  if (gh >= 7) {
    const wy = yEave - Math.round(gh * 0.6);
    if (r() < 0.5) { // round window
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (x * x + y * y <= 5) p.set(cx + x, wy + y, x * x + y * y >= 4 ? BEAM : GLASS);
      p.set(cx - 1, wy - 1, GLINT);
    } else window1(p, cx - 2, wy - 2, 4, 4, null);
  }
}

// ------------------------------------------------------------------ details
/** Where the lit windows and smoking chimneys of the sprite being drawn are (sprite pixels). */
export interface SpriteMeta { w: number; h: number; windows: [number, number, number, number][]; chimneys: [number, number][] }
let collect: { windows: [number, number, number, number][]; chimneys: [number, number][] } = { windows: [], chimneys: [] };

function window1(p: Pix, x: number, y: number, w: number, h: number, shutter: RGB | null): void {
  collect.windows.push([x, y, w, h]);
  p.rect(x - 1, y - 1, x + w, y + h, [70, 48, 34]);
  p.rect(x - 2, y - 2, x + w + 1, y - 2, [96, 66, 44]);           // lintel
  p.rect(x - 2, y + h + 1, x + w + 1, y + h + 1, [176, 170, 160]); // stone sill
  p.rect(x - 1, y + h + 2, x + w, y + h + 2, [110, 104, 100]);     // its shadow
  p.rect(x, y, x + w - 1, y + h - 1, GLASS);
  for (let k = 0; k < Math.min(w, h); k++) if (k < 3) p.set(x + w - 1 - k, y + k + 1, [150, 186, 220]); // reflection
  p.rect(x, y + Math.floor(h / 2), x + w - 1, y + Math.floor(h / 2), [70, 48, 34]);
  p.rect(x + Math.floor(w / 2), y, x + Math.floor(w / 2), y + h - 1, [70, 48, 34]);
  p.set(x, y, GLINT);
  for (let k = 0; k < w; k++) p.set(x + k, y + h - 1, GLASS_D);
  if (shutter) {
    p.rect(x - 3, y - 1, x - 2, y + h, shutter); p.rect(x + w + 1, y - 1, x + w + 2, y + h, shutter);
    p.rect(x - 3, y + Math.floor(h / 2), x - 2, y + Math.floor(h / 2), dk(shutter, 0.7));
    p.rect(x + w + 1, y + Math.floor(h / 2), x + w + 2, y + Math.floor(h / 2), dk(shutter, 0.7));
  }
}

function flowerBox(p: Pix, x: number, y: number, w: number, r: Rnd): void {
  p.rect(x - 1, y, x + w, y + 1, [120, 78, 48]);
  const cols: RGB[] = [[240, 90, 110], [250, 210, 80], [250, 250, 250], [170, 120, 240]];
  for (let k = 0; k < w; k++) p.set(x + k, y - 1, k % 2 ? [88, 141, 80] : pick(r, cols));
}

const door1 = (p: Pix, x: number, yBottom: number, w: number, h: number, s: Spec) => door(p, x, yBottom, w, h, s);
function door(p: Pix, x: number, yBottom: number, w: number, h: number, s: Spec): void {
  const top = yBottom - h + 1;
  const wood: RGB = s.wall === 'plank' || s.wall === 'log' ? [96, 62, 40] : [128, 82, 50];
  // frame
  p.rect(x - 1, top - 1, x + w, yBottom, [64, 42, 30]);
  for (let y = top; y <= yBottom; y++)
    for (let xx = x; xx < x + w; xx++) {
      if (s.arched && y < top + 2) {
        const d = Math.abs(xx - (x + (w - 1) / 2));
        if (d > (w - 1) / 2 - (top + 2 - y) + 0.5) { p.set(xx, y, [64, 42, 30]); continue; }
      }
      p.set(xx, y, (xx - x) % 3 === 2 ? dk(wood, 0.75) : wood);
    }
  p.set(x + w - 2, yBottom - Math.floor(h / 2), [240, 200, 90]);
  // doorstep
  p.rect(x - 1, yBottom, x + w, yBottom, [150, 146, 150]);
}

function chimney(p: Pix, x: number, y0: number, y1: number, s: Spec): void {
  const ex = collect.chimneys.find(([cx]) => cx === x + 2);
  if (ex) ex[1] = Math.min(ex[1], y0 - 1); else collect.chimneys.push([x + 2, y0 - 1]);
  const c: RGB = s.wall === 'brick' ? [168, 84, 64] : [150, 146, 150];
  for (let y = y0; y <= y1; y++)
    for (let xx = x; xx < x + 5; xx++) {
      let col = xx === x + 4 ? dk(c, 0.72) : (y - y0) % 3 === 2 ? dk(c, 0.82) : c;
      if (xx === x) col = lt(c, 20);
      p.set(xx, y, col);
    }
  p.rect(x - 1, y0, x + 5, y0 + 1, dk(c, 0.6));
  p.rect(x, y0 - 1, x + 4, y0 - 1, [40, 36, 40]);
  if (s.snow) p.rect(x - 1, y0 - 1, x + 5, y0, PAL.sn1);
}

function snowOnRoof(p: Pix, x0: number, x1: number, y0: number, y1: number, r: Rnd): void {
  const depth = y0 + Math.round((y1 - y0) * 0.45);
  for (let x = x0; x <= x1; x++) {
    const d = depth + ((x * 7) % 5 === 0 ? ri(r, 0, 3) : 0) + Math.round(Math.sin(x * 0.7) * 1.2);
    for (let y = y0; y <= d; y++) if (p.alpha(x, y)) p.set(x, y, y === d || (x * 13 + y * 7) % 23 === 0 ? PAL.sn2 : PAL.sn1);
  }
  // icicles along the eave
  for (let x = x0 + 2; x < x1; x += ri(r, 3, 6)) { p.set(x, y1 + 1, [200, 230, 250]); if (r() < 0.5) p.set(x, y1 + 2, [200, 230, 250]); }
}

// ------------------------------------------------------------------ house
function house(r: Rnd, s: Spec, doorCenter?: number): Pix {
  const W = s.w * 16;
  const wallH = s.storeys === 2 ? 44 : 28;
  const roofH = s.roof === 'flat' ? 10 : Math.round(s.h * 16 * 0.72);
  const top = 6; // room for chimneys / spires
  const H = top + roofH + wallH - 2;
  const p = new Pix(W, H);
  const wy0 = top + roofH - 2, wy1 = H - 1;

  drawWall(p, 1, W - 2, wy0, wy1, s, r);
  // chimneys go behind the roof
  const chimneyXs: number[] = [];
  for (let k = 0; k < s.chimneys; k++) chimneyXs.push(k === 0 ? ri(r, Math.round(W * 0.58), W - 12) : ri(r, 6, Math.round(W * 0.35)));
  for (const cx of chimneyXs) chimney(p, cx, top - 2 + ri(r, 0, 3), top + Math.round(roofH * 0.5), s);
  drawRoof(p, 0, W - 1, top, top + roofH - 1, s);
  weatherRoof(p, 0, W - 1, top, top + roofH - 1, s, r);
  for (const cx of chimneyXs) chimney(p, cx, top - 2, top + 2, s); // chimney top pokes out above the ridge
  if (s.form === 'gable' && s.roof !== 'flat') drawCrossGable(p, Math.round(W / 2) - 0.5 + 0.5, W - 4 - ((W - 4) % 2), top + roofH - 1, top, s, r);
  if (s.form === 'cross' && s.roof !== 'flat') {
    const gw = Math.min(W - 10, ri(r, 14, 22));
    const gcx = pick(r, [Math.round(W / 2), Math.round(W * 0.3), Math.round(W * 0.7)]);
    drawCrossGable(p, Math.max(gw / 2 + 2, Math.min(W - gw / 2 - 3, gcx)), gw, top + roofH - 1, top, s, r);
  }
  if (s.snow) snowOnRoof(p, 0, W - 1, top, top + roofH - 1, r);

  // door and windows
  // doors sized for the 16px-tall people who use them
  const doorW = s.sign === 'mug' ? 11 : 9, doorH = s.arched ? 17 : 16;
  const dx = doorCenter !== undefined ? Math.round(doorCenter - doorW / 2) : Math.round(W / 2 - doorW / 2) + (s.w >= 4 ? pick(r, [-10, 0, 10]) : 0);
  const floorY = wy1 - 2;
  const slots: number[] = [];
  for (let x = 6; x <= W - 13; x += 14) if (x + 9 < dx - 2 || x > dx + doorW + 3) slots.push(x);
  const rowY = s.storeys === 2 ? [wy0 + 7, wy0 + 25] : [wy0 + 8];
  rowY.forEach((y, rowIdx) => {
    const xs = rowIdx === 0 && s.storeys === 2 ? Array.from({ length: Math.floor((W - 12) / 14) }, (_, k) => 7 + k * 14) : slots;
    for (const x of xs) {
      if (x + 8 > W - 4) continue;
      window1(p, x + 1, y, 6, 7, s.shutter);
      if (s.flowers && rowIdx === rowY.length - 1 && r() < 0.7) flowerBox(p, x + 1, y + 8, 6, r);
    }
  });
  door(p, dx, floorY, doorW, doorH, s);
  if (s.porch) {
    const py = floorY - doorH - 2;
    p.rect(dx - 3, py, dx + doorW + 2, py + 2, dk(s.roofTint, 0.9));
    p.rect(dx - 3, py, dx + doorW + 2, py, lt(s.roofTint, 30));
    p.rect(dx - 3, py + 3, dx - 3, floorY, BEAM); p.rect(dx + doorW + 2, py + 3, dx + doorW + 2, floorY, BEAM);
  }
  if (s.lantern) { const lx = dx + doorW + (s.porch ? 4 : 2); p.rect(lx, floorY - 9, lx + 1, floorY - 8, [250, 210, 90]); p.set(lx, floorY - 10, [40, 36, 40]); }
  weatherWall(p, 1, W - 2, wy0 + 2, wy1, s, r);
  if (s.ivy) {
    const ix = r() < 0.5 ? 2 : W - 6;
    for (let y = wy1 - 2; y > wy0 + ri(r, 2, 8); y--) for (let k = 0; k < 4; k++) if ((y * 3 + k * 5) % 4 !== 0) p.set(ix + k, y, (y + k) % 3 ? [85, 123, 69] : [124, 162, 94]);
  }
  if (s.sign) {
    const sx = dx + doorW + 4, sy = floorY - doorH - 2;
    p.rect(sx, sy, sx + 6, sy, BEAM);
    p.rect(sx + 1, sy + 1, sx + 6, sy + 7, [176, 128, 78]); p.rect(sx + 1, sy + 1, sx + 6, sy + 1, [206, 160, 100]);
    const ic: RGB = s.sign === 'mug' ? [250, 210, 80] : s.sign === 'anvil' ? [60, 60, 70] : [200, 160, 90];
    if (s.sign === 'mug') { p.rect(sx + 2, sy + 3, sx + 4, sy + 6, ic); p.set(sx + 5, sy + 4, ic); p.set(sx + 2, sy + 3, [255, 255, 255]); }
    else if (s.sign === 'anvil') { p.rect(sx + 2, sy + 3, sx + 5, sy + 4, ic); p.rect(sx + 3, sy + 5, sx + 4, sy + 6, ic); }
    else { p.rect(sx + 2, sy + 4, sx + 5, sy + 6, ic); p.set(sx + 3, sy + 3, ic); }
  }
  return p.outlined();
}


/**
 * A house turned 90 degrees: the gable end faces the viewer and the ridge runs away from us.
 * door: 'front' in the gable wall, 'left'/'right' round the side under a little porch roof,
 * 'none' for a wing of a bigger house. `pad` adds room on both sides for the side porch.
 */
function endHouse(r: Rnd, s: Spec, door: 'front' | 'left' | 'right' | 'none', pad = 0): Pix {
  const Wb = s.w * 16;
  const W = Wb + pad * 2;
  const wallH = s.storeys === 2 ? 40 : 26;
  const gh = Math.round(Wb * 0.36);           // height of the gable triangle
  const depth = Math.round(s.h * 16 * 0.5);   // how far back the roof runs (foreshortened)
  const top = 5;
  const H = top + depth + gh + wallH;
  const p = new Pix(W, H);
  const x0 = pad + 1, x1 = pad + Wb - 2, cx = (x0 + x1) / 2;
  const wy0 = H - wallH, wy1 = H - 1;
  const apex = wy0 - gh;
  const edge = (x: number) => wy0 - gh * (1 - Math.abs(x - cx) / ((x1 - x0) / 2 + 1)); // gable outline
  drawWall(p, x0, x1, wy0, wy1, s, r);
  // chimney behind the ridge
  if (s.chimneys) chimney(p, Math.round(cx) + ri(r, 2, 5), top + ri(r, 0, 3), apex - depth + 8, s);
  // the roof: two planes running back from the gable; courses parallel to the eaves
  const hw = (x1 - x0) / 2 + 2;
  for (let x = x0 - 2; x <= x1 + 2; x++) {
    const e = Math.round(edge(Math.min(x1 + 1, Math.max(x0 - 1, x)))) + 1;
    const dist = Math.abs(x - cx);
    const plane = x < cx - 0.5 ? -1 : x > cx + 0.5 ? 1 : 0;
    for (let y = e - depth; y <= e; y++) {
      let c = roofColor(s, y, Math.round(hw - dist), 0, Math.round(hw), plane);
      if (plane < 0) c = lt(c, 8);
      if (Math.abs(x - cx) < 0.6) c = lt(s.roofTint, 45); // ridge
      if (x === x0 - 2) c = lt(s.roofTint, 40);
      if (x === x1 + 2) c = dk(s.roofTint, 0.5);
      if (y === e - depth) c = plane < 0 ? lt(s.roofTint, 30) : dk(s.roofTint, 0.7); // far end
      p.set(x, y, c);
    }
    // bargeboard along the gable
    p.set(x, e, x < cx ? lt(s.roofTint, 40) : dk(s.roofTint, 0.55));
    p.set(x, e + 1, dk(s.roofTint, 0.45));
  }
  // gable wall
  for (let y = apex + 2; y < wy0; y++)
    for (let x = x0; x <= x1; x++) if (y > edge(x) + 1.5) p.set(x, y, s.wall === 'log' ? lt(s.wallTint, 8) : s.wall === 'timber' ? lt(s.wallTint, 4) : s.wallTint);
  if (s.wall === 'timber') for (let y = Math.round(apex + 3); y < wy0; y++) p.set(Math.round(cx), y, BEAM);
  if (s.roof === 'thatch' || s.roof === 'moss') for (let x = x0; x <= x1; x++) p.set(x, wy0, dk(s.wallTint, 0.7));
  if (s.snow) snowOnRoof(p, x0 - 2, x1 + 2, top, apex - 2, r);
  // gable window
  if (gh >= 9) { const wy = Math.round(wy0 - gh * 0.55); window1(p, Math.round(cx) - 2, wy - 2, 4, 5, null); }
  // front wall: door and windows
  const floorY = wy1 - 2, doorW = 9, doorH = s.arched ? 17 : 16;
  const dcx = Math.round(cx - doorW / 2 + 0.5);
  const winY = s.storeys === 2 ? [wy0 + 6, wy0 + 22] : [wy0 + 7];
  winY.forEach((y, k) => {
    const last = k === winY.length - 1;
    const xs = door === 'front' && last ? [x0 + 3, x1 - 9] : Wb >= 40 ? [x0 + 5, x1 - 11] : [Math.round(cx) - 3];
    for (const wx of xs) {
      if (door === 'front' && last && Wb < 40) continue;
      window1(p, wx, y, 6, 7, s.shutter);
      if (s.flowers && last && r() < 0.6) flowerBox(p, wx, y + 8, 6, r);
    }
  });
  if (door === 'front') {
    door1(p, dcx, floorY, doorW, doorH, s);
    if (s.lantern) { p.rect(dcx + doorW + 1, floorY - 9, dcx + doorW + 2, floorY - 8, [250, 210, 90]); }
  } else if (door === 'left' || door === 'right') {
    // the entrance is round the side: a small porch roof, a post, a step and a lantern show where
    const sgn = door === 'left' ? -1 : 1;
    const wx = door === 'left' ? x0 : x1;
    const py = floorY - 19;
    for (let k = 0; k <= pad + 1; k++) {
      const x = wx + sgn * k;
      for (let y = py + Math.floor(k / 3); y <= py + 3 + Math.floor(k / 3); y++) p.set(x, y, y === py + Math.floor(k / 3) ? lt(s.roofTint, 30) : roofColor(s, x, y, py, py + 4, 0));
    }
    const postX = wx + sgn * (pad - 1);
    p.rect(postX, py + 4 + Math.floor(pad / 3), postX, floorY, BEAM);
    p.rect(wx + sgn * 1, floorY - 1, wx + sgn * (pad - 2), floorY, [150, 146, 150]);
    // a sliver of the door frame at the corner
    p.rect(wx, floorY - 16, wx, floorY - 1, [64, 42, 30]);
    if (s.lantern) p.rect(wx + sgn * 2, py + 5, wx + sgn * 3, py + 6, [250, 210, 90]);
  }
  weatherWall(p, x0, x1, wy0, wy1, s, r);
  if (s.ivy) {
    const ix = r() < 0.5 ? x0 + 1 : x1 - 4;
    for (let y = wy1 - 2; y > wy0 + ri(r, 2, 8); y--) for (let k = 0; k < 3; k++) if ((y * 3 + k * 5) % 4 !== 0) p.set(ix + k, y, (y + k) % 3 ? [85, 123, 69] : [124, 162, 94]);
  }
  return p.outlined();
}

/** Paste `src` onto `dst` at (ox, oy), moving the windows/chimneys it recorded since `mark`. */
function paste(dst: Pix, src: Pix, ox: number, oy: number, mark: { w: number; c: number }): void {
  for (let y = 0; y < src.h; y++)
    for (let x = 0; x < src.w; x++) {
      const i = (y * src.w + x) * 4;
      if (src.data[i + 3]) dst.set(ox + x, oy + y, [src.data[i], src.data[i + 1], src.data[i + 2]]);
    }
  for (let k = mark.w; k < collect.windows.length; k++) { const w = collect.windows[k]; collect.windows[k] = [w[0] + ox, w[1] + oy, w[2], w[3]]; }
  for (let k = mark.c; k < collect.chimneys.length; k++) { const c = collect.chimneys[k]; collect.chimneys[k] = [c[0] + ox, c[1] + oy]; }
}

/** L-shaped house: the main block, and a gabled wing coming forward on one side. */
function lHouse(r: Rnd, s: Spec, wingLeft: boolean): Pix {
  const W = s.w * 16;
  // main block: one row shallower, its door in the inner corner
  const main: Spec = { ...s, h: s.h - 1, form: 'hip', porch: false };
  const freeL = wingLeft ? 32 : 0, freeR = wingLeft ? W : W - 32;
  const doorTile = wingLeft ? 2 + Math.floor((s.w - 2) / 2) : Math.floor((s.w - 2) / 2);
  const m0 = { w: collect.windows.length, c: collect.chimneys.length };
  const a = house(r, main, Math.min(freeR - 8, Math.max(freeL + 8, doorTile * 16 + 8)));
  const ma = { w: m0.w, c: m0.c };
  const wing: Spec = { ...s, w: 2, h: s.h, chimneys: 0, porch: false, ivy: false };
  const m1 = { w: collect.windows.length, c: collect.chimneys.length };
  const b = endHouse(r, wing, 'none');
  const H = Math.max(a.h + 16, b.h);
  const out = new Pix(W + 2, H);
  // paste main first (it is further back), then the wing in front
  const keepW = collect.windows.slice(m1.w), keepC = collect.chimneys.slice(m1.c);
  collect.windows.length = m1.w; collect.chimneys.length = m1.c;
  paste(out, a, 0, H - 16 - a.h, ma);
  const m2 = { w: collect.windows.length, c: collect.chimneys.length };
  collect.windows.push(...keepW); collect.chimneys.push(...keepC);
  const wx = wingLeft ? 0 : W - 32;
  // the main block's wall disappears behind the wing
  paste(out, b, wx, H - b.h, m2);
  // shadow where the wing meets the main wall
  const sx = wingLeft ? wx + b.w : wx - 1;
  for (let y = H - 16 - 26; y < H - 16; y++) for (let k = 0; k < 3; k++) {
    const x = wingLeft ? sx + k : sx - k;
    const i = (y * out.w + x) * 4;
    if (out.data[i + 3]) out.set(x, y, dk([out.data[i], out.data[i + 1], out.data[i + 2]], 0.7 + k * 0.1));
  }
  return out;
}

// ------------------------------------------------------------------ special buildings
function smithy(r: Rnd, theme: Theme): Pix {
  const s = randomSpec(r, theme, 4, 3);
  Object.assign(s, { wall: 'stone', wallTint: [150, 146, 140], roof: theme === 'desert' ? 'tile' : 'shingle', roofTint: [96, 84, 80], form: 'side', storeys: 1, chimneys: 0, porch: false, sign: 'anvil', flowers: false });
  const p = house(r, s);
  // open forge on the right with a glowing hearth and an anvil
  const W = p.w, H = p.h;
  const x0 = W - 26, y0 = H - 18;
  p.rect(x0, y0, W - 4, H - 3, [34, 26, 30]);
  p.rect(x0 + 2, H - 9, x0 + 10, H - 4, [120, 110, 110]);
  p.rect(x0 + 3, H - 8, x0 + 9, H - 6, [255, 140, 40]); p.rect(x0 + 4, H - 7, x0 + 8, H - 7, [255, 220, 120]);
  p.rect(x0 + 14, H - 8, x0 + 19, H - 7, [70, 70, 80]); p.rect(x0 + 15, H - 6, x0 + 17, H - 4, [70, 70, 80]);
  // big chimney
  p.rect(x0 + 2, 0, x0 + 8, y0 - 2, [120, 116, 120]); p.rect(x0 + 8, 0, x0 + 8, y0 - 2, [90, 86, 92]); p.rect(x0 + 1, 0, x0 + 9, 1, [70, 66, 72]);
  return p;
}

/** Little 7x7 pictures for hanging shop signs. */
const SIGN_ICONS: Partial<Record<Trade, [string[], Record<string, RGB>]>> = {
  general: [["..ttt..", ".t...t.", "bbbbbbb", "bBBBBBb", "bBBBBBb", "bBBBBBb", ".bbbbb."], { t: [110, 72, 44], b: [176, 128, 78], B: [206, 160, 100] }],
  armorer: [["sSSSSSs", "sSRRRSs", "sSRYRSs", "sSRRRSs", ".sSSSs.", "..sSs..", "...s..."], { s: [110, 110, 124], S: [190, 192, 204], R: [170, 40, 46], Y: [240, 200, 70] }],
  weapons: [["......s", ".....sS", "....sS.", "...sS..", "y.sS...", ".yd....", "y.y...."], { s: [150, 154, 166], S: [226, 230, 238], y: [200, 160, 60], d: [110, 72, 44] }],
  alchemist: [["..ccc..", "...c...", "..gGg..", ".gGGGg.", "gGGlGGg", "gGGGGGg", ".ggggg."], { c: [176, 128, 78], g: [60, 150, 90], G: [110, 220, 140], l: [220, 255, 220] }],
  bakery: [[".......", "..bbbb.", ".bBbBbb", "bBbBbBb", "bbbbbbb", ".ddddd.", "......."], { b: [196, 130, 60], B: [236, 186, 110], d: [140, 86, 40] }],
  butcher: [["...k...", "..rrr..", ".rRRrr.", ".rRwRr.", ".rrRrr.", "..rrw..", "....ww."], { k: [60, 60, 70], r: [170, 50, 50], R: [214, 90, 80], w: [240, 230, 214] }],
  tailor: [["s.....s", ".s...s.", "..s.s..", "...s...", "..s.s..", ".oo.oo.", ".oo.oo."], { s: [200, 204, 214], o: [170, 50, 60] }],
  jeweler: [["...w...", "..wbw..", ".wbBbw.", "wbBBBbw", ".bBBBb.", "..bBb..", "...b..."], { w: [240, 250, 255], b: [70, 130, 220], B: [140, 200, 250] }],
  books: [[".......", "rrr.bbb", "rRr.bBb", "rRr.bBb", "rRr.bBb", "rrrybbb", "...y..."], { r: [150, 40, 50], R: [214, 200, 170], b: [50, 70, 140], B: [214, 200, 170], y: [220, 180, 60] }],
  herbalist: [["...g...", "..gGg..", ".gGgGg.", "gGg.gGg", ".g.g.g.", "...d...", "...d..."], { g: [60, 120, 60], G: [120, 190, 90], d: [110, 72, 44] }],
  fletcher: [[".d.....", "d.s....", "d..s...", "d...s..", "d..s...", "d.s....", ".d....."], { d: [140, 96, 58], s: [220, 220, 200] }],
  bank: [["..yyy..", ".yYYYy.", "yYyYyYy", "yYYyYYy", "yYyYyYy", ".yYYYy.", "..yyy.."], { y: [190, 140, 40], Y: [250, 214, 90] }],
  guild: [["s.....s", ".s...s.", "..s.s..", "...Y...", "..s.s..", ".d...d.", "d.....d"], { s: [210, 214, 224], Y: [250, 200, 70], d: [110, 72, 44] }],
};

/** What is displayed in the shop window and stacked by the door. */
const SHOP_LOOK: Partial<Record<Trade, { awning: RGB | null; goods: RGB[]; wall?: WallMat; roof?: RoofMat; tint?: RGB }>> = {
  general: { awning: [204, 56, 52], goods: [[176, 128, 78], [230, 60, 60], [250, 200, 60], [120, 170, 90]] },
  armorer: { awning: [80, 84, 100], goods: [[190, 192, 204], [150, 154, 166], [170, 40, 46]], wall: 'stone' },
  weapons: { awning: [120, 40, 40], goods: [[226, 230, 238], [150, 154, 166], [110, 72, 44]], wall: 'stone' },
  alchemist: { awning: [90, 50, 130], goods: [[110, 220, 140], [220, 90, 200], [90, 170, 240], [250, 220, 90]], roof: 'slate' },
  bakery: { awning: [220, 150, 40], goods: [[236, 186, 110], [196, 130, 60], [250, 230, 190]] },
  butcher: { awning: [170, 50, 50], goods: [[214, 90, 80], [240, 230, 214], [170, 50, 50]] },
  tailor: { awning: [66, 112, 210], goods: [[200, 60, 80], [80, 120, 200], [230, 200, 90], [120, 170, 110], [240, 236, 226]] },
  jeweler: { awning: null, goods: [[250, 214, 90], [140, 200, 250], [230, 80, 120], [240, 250, 255]], wall: 'stone', tint: [196, 188, 176] },
  books: { awning: [60, 90, 70], goods: [[150, 40, 50], [50, 70, 140], [80, 120, 70], [214, 200, 170]], wall: 'timber' },
  herbalist: { awning: [82, 132, 86], goods: [[120, 190, 90], [80, 140, 70], [200, 120, 200], [250, 220, 90]], wall: 'plank' },
  fletcher: { awning: [140, 110, 60], goods: [[176, 128, 78], [220, 220, 200], [150, 40, 50]], wall: 'plank' },
  bank: { awning: null, goods: [[250, 214, 90], [190, 140, 40]], wall: 'stone', roof: 'slate', tint: [206, 200, 190] },
  guild: { awning: [150, 40, 46], goods: [[226, 230, 238], [250, 200, 70], [170, 40, 46]], wall: 'timber' },
};

function shopSign(p: Pix, sx: number, sy: number, trade: Trade): void {
  const ic = SIGN_ICONS[trade];
  // a bracket from the wall and a board hanging on two little chains
  p.rect(sx, sy, sx + 11, sy, BEAM); p.rect(sx, sy, sx, sy + 2, BEAM);
  p.set(sx + 3, sy + 1, [60, 56, 60]); p.set(sx + 9, sy + 1, [60, 56, 60]);
  p.rect(sx + 2, sy + 2, sx + 10, sy + 10, [150, 104, 62]); p.rect(sx + 2, sy + 2, sx + 10, sy + 2, [196, 150, 96]);
  p.rect(sx + 10, sy + 3, sx + 10, sy + 10, [110, 72, 44]); p.rect(sx + 2, sy + 10, sx + 10, sy + 10, [96, 62, 40]);
  if (!ic) return;
  const [rows, pal] = ic;
  rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] !== '.') p.set(sx + 3 + x, sy + 3 + y, pal[row[x]]); });
}

function shop(r: Rnd, theme: Theme, region: string, w: number, h: number, trade: Trade = 'general'): Pix {
  const look = SHOP_LOOK[trade] ?? SHOP_LOOK.general!;
  const s = randomSpec(r, theme, w, h, region);
  const big = trade === 'guild' || trade === 'bank';
  Object.assign(s, { storeys: big || r() < 0.5 ? 2 : 1, porch: false, form: s.roof === 'flat' ? 'side' : big ? 'cross' : pick(r, ['cross', 'side', 'hip'] as RoofForm[]), sign: undefined, lantern: true, flowers: !big });
  if (look.wall) { s.wall = look.wall; s.wallTint = look.tint ?? pick(r, WALL_TINTS[look.wall]); }
  if (look.roof && s.roof !== 'flat') { s.roof = look.roof; s.roofTint = pick(r, ROOF_TINTS[look.roof]); }
  const W = w * 16;
  const doorX = Math.round(W * (r() < 0.5 ? 0.3 : 0.7));
  const p = house(r, s, doorX);
  const H = p.h;
  // a wide shop window on the other side of the door, full of the trade's goods
  const wx0 = doorX < W / 2 ? doorX + 9 : 5, wx1 = doorX < W / 2 ? W - 6 : doorX - 9;
  const wy0 = H - 16, wy1 = H - 7;
  if (wx1 - wx0 >= 8) {
    collect.windows.push([wx0, wy0, wx1 - wx0 + 1, wy1 - wy0 + 1]);
    p.rect(wx0 - 1, wy0 - 1, wx1 + 1, wy1 + 1, [70, 48, 34]);
    p.rect(wx0, wy0, wx1, wy1, [48, 44, 52]);
    // two shelves with a few separate items on each, lit from the left
    for (const shelf of [wy1, wy1 - 5]) {
      p.rect(wx0, shelf, wx1, shelf, [96, 66, 44]);
      for (let x = wx0 + 1; x <= wx1 - 2; x += 3 + (x % 2)) {
        if (r() < 0.25) continue;
        const g = pick(r, look.goods), tall = r() < 0.5 ? 2 : 1;
        p.rect(x, shelf - tall, x + 1, shelf - 1, g); p.set(x, shelf - tall, lt(g, 30)); p.set(x + 1, shelf - 1, dk(g, 0.75));
      }
    }
    p.rect(wx0, wy0, wx1, wy0, [130, 166, 200]); p.set(wx0 + 1, wy0 + 1, GLINT);
    for (let x = wx0 + Math.floor((wx1 - wx0) / 2); x <= wx0 + Math.floor((wx1 - wx0) / 2); x++) p.rect(x, wy0, x, wy1, [70, 48, 34]);
    p.rect(wx0 - 2, wy1 + 2, wx1 + 2, wy1 + 2, [176, 170, 160]);
  }
  // an awning over the shop front
  if (look.awning) {
    const stripe = look.awning;
    const y = H - 27, H2 = 5;
    for (let x = 2; x < W - 2; x++) {
      const on = Math.floor((x - 2) / 4) % 2 === 0;
      const base: RGB = on ? stripe : [236, 228, 212];
      for (let k = 0; k < H2; k++) p.set(x, y + k, k === 0 ? lt(base, 24) : k < 3 ? base : dk(base, 0.86));
      const sx = (x - 2) % 4;
      if (sx === 1 || sx === 2) p.set(x, y + H2, dk(base, 0.86));
      for (let k = 2; k <= 3; k++) { const yy = y + H2 + k; if (p.alpha(x, yy)) p.set(x, yy, dk(pixel(p, x, yy), 0.8)); }
    }
    for (const x of [2, W - 3]) p.rect(x, y + 1, x, y + H2 + 3, [70, 60, 60]);
  } else {
    // stone-fronted business: pilasters and a gilded band
    for (const x of [3, W - 5]) { p.rect(x, H - 28, x + 2, H - 3, [214, 208, 198]); p.rect(x + 2, H - 28, x + 2, H - 3, [150, 146, 140]); }
    p.rect(3, H - 30, W - 4, H - 29, [220, 180, 70]);
  }
  shopSign(p, doorX < W / 2 ? doorX + 6 : doorX - 18, H - 38, trade);
  return p;
}

function chapel(r: Rnd, theme: Theme): Pix {
  const W = 48, H = 92;
  const p = new Pix(W, H);
  const stone: RGB = theme === 'desert' ? [222, 196, 150] : [176, 172, 168];
  const roofT: RGB = theme === 'snow' ? [80, 92, 120] : pick(r, [[80, 92, 120], [168, 60, 56], [96, 84, 80]] as RGB[]);
  const s: Spec = { ...randomSpec(r, theme, 3, 4), wall: 'stone', wallTint: stone, roof: 'slate', roofTint: roofT, storeys: 2 };
  // nave
  drawWall(p, 2, W - 3, 54, H - 1, s, r);
  drawRoof(p, 0, W - 1, 34, 55, s);
  if (theme === 'snow') snowOnRoof(p, 0, W - 1, 34, 55, r);
  // bell tower in front, rising above
  const tx0 = 14, tx1 = 33;
  drawWall(p, tx0, tx1, 24, H - 1, s, r);
  for (let y = 0; y <= 24; y++) {
    const hw = (y / 24) * 12;
    for (let x = Math.floor(23.5 - hw); x <= Math.ceil(23.5 + hw); x++) p.set(x, y, x < 22 ? lt(roofT, 30) : x < 25 ? roofT : dk(roofT, 0.7));
  }
  p.rect(23, 0, 24, 1, [250, 210, 80]);
  // belfry opening with the bell
  p.rect(19, 30, 28, 38, [30, 24, 34]); p.rect(22, 32, 25, 36, [220, 180, 70]); p.rect(21, 36, 26, 36, [190, 150, 50]);
  // rose window + arched door
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (x * x + y * y <= 10) p.set(23 + x, 50 + y, x * x + y * y >= 8 ? [70, 48, 34] : (x + y) % 2 ? [200, 80, 90] : [90, 130, 210]);
  door(p, 20, H - 3, 8, 14, { ...s, arched: true });
  return p.outlined();
}

function barn(r: Rnd, theme: Theme): Pix {
  const s = randomSpec(r, theme, 5, 3);
  Object.assign(s, { wall: 'painted', wallTint: pick(r, [[168, 58, 50], [150, 70, 50], [120, 90, 60]] as RGB[]), roof: theme === 'snow' ? 'slate' : 'shingle', roofTint: [96, 74, 60], form: 'side', storeys: 2, chimneys: 0, porch: false, flowers: false, shutter: null, lantern: false });
  const p = house(r, s);
  // big double door with white cross braces, hay loft
  const cx = Math.round(p.w / 2), H = p.h;
  p.rect(cx - 10, H - 22, cx + 9, H - 3, [96, 52, 40]);
  for (const [a, b] of [[cx - 10, cx - 1], [cx, cx + 9]]) {
    for (let x = a; x <= b; x++) { const t = (x - a) / (b - a); p.set(x, H - 22 + Math.round(t * 19), [236, 230, 220]); p.set(x, H - 3 - Math.round(t * 19), [236, 230, 220]); }
    p.rect(a, H - 22, b, H - 22, [236, 230, 220]); p.rect(a, H - 3, b, H - 3, [236, 230, 220]); p.rect(a, H - 22, a, H - 3, [236, 230, 220]); p.rect(b, H - 22, b, H - 3, [236, 230, 220]);
  }
  p.rect(cx - 4, H - 33, cx + 3, H - 26, [40, 30, 30]); p.rect(cx - 3, H - 29, cx + 2, H - 26, [220, 190, 90]);
  return p;
}

/**
 * Big walled castle in 3/4 view: round corner towers with cylindrical shading, curtain walls
 * with a visible wall-walk, a courtyard with shadows, a keep with a hipped roof and a gatehouse.
 */
function bigCastle(r: Rnd): Pix {
  const W = 192, H = 200;
  const p = new Pix(W, H);
  const roofT = pick(r, [[70, 92, 176], [168, 58, 56], [84, 74, 110], [78, 106, 93]] as RGB[]);
  const STONE: RGB = pick(r, [[168, 164, 176], [176, 166, 150], [156, 160, 170]] as RGB[]);
  const shadeC = (c: RGB, f: number): RGB => [c[0] * f, c[1] * f, c[2] * f * (f < 1 ? 1.04 : 1)];

  /** Stone blocks with per-stone tone, mortar lines and a lit top edge. f = face brightness. */
  const masonry = (x0: number, y0: number, x1: number, y1: number, f: number | ((x: number) => number)) => {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const k = typeof f === 'number' ? f : f(x);
        const row = Math.floor((y - y0) / 5), off = row % 2 ? 4 : 0;
        const col = Math.floor((x + off) / 8);
        let t = k * (0.9 + (((col * 37 + row * 23) % 7) / 7) * 0.16);
        if ((y - y0) % 5 === 4 || (x + off) % 8 === 0) t = k * 0.7;
        else if ((y - y0) % 5 === 0) t = k * 1.08;
        p.set(x, y, shadeC(STONE, t));
      }
  };
  const walk = (x0: number, x1: number, y0: number, y1: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) p.set(x, y, (x * 3 + y * 5) % 11 === 0 ? shadeC(STONE, 0.86) : shadeC([196, 186, 168], 1));
  };
  const crenels = (x0: number, x1: number, y: number, f: number) => {
    for (let x = x0; x <= x1; x += 6) {
      for (let yy = y; yy < y + 4; yy++) for (let xx = x; xx < Math.min(x + 4, x1 + 1); xx++) p.set(xx, yy, shadeC(STONE, yy === y ? f * 1.15 : xx === x + 3 ? f * 0.75 : f));
    }
  };
  /** Round tower: cylinder shading, crenellated ring, conical roof with a flag. */
  const roundTower = (cx: number, top: number, bottom: number, rad: number, roofK = 2.1) => {
    for (let y = top; y <= bottom; y++)
      for (let x = cx - rad; x <= cx + rad; x++) {
        const t = (x - cx) / rad; // -1 .. 1
        const light = 1.12 - (t + 0.35) * (t + 0.35) * 0.5 - Math.max(0, t) * 0.25;
        const row = Math.floor((y - top) / 5), off = row % 2 ? 3 : 0;
        let k = light;
        if ((y - top) % 5 === 4 || ((x + off) % 7 === 0 && Math.abs(t) < 0.85)) k *= 0.72;
        p.set(x, y, shadeC(STONE, k));
      }
    // crenellated ring on top
    for (let x = cx - rad - 1; x <= cx + rad + 1; x++) for (let y = top - 3; y < top; y++) p.set(x, y, shadeC(STONE, 0.95 - ((x - cx) / rad) * 0.2));
    for (let x = cx - rad - 1; x <= cx + rad + 1; x += 4) p.rect(x, top - 6, x + 1, top - 4, shadeC(STONE, 1 - ((x - cx) / rad) * 0.25));
    // conical roof
    const rh = Math.round(rad * roofK), rt = top - 3 - rh;
    for (let y = rt; y < top - 2; y++) {
      const hw = ((y - rt) / rh) * (rad + 3);
      for (let x = Math.floor(cx - hw); x <= Math.ceil(cx + hw); x++) {
        const t = (x - cx) / Math.max(1, hw);
        let c = t < -0.35 ? lt(roofT, 40) : t < 0.25 ? roofT : dk(roofT, 0.68);
        if ((y - rt) % 4 === 3) c = dk(c, 0.84);
        p.set(x, y, c);
      }
    }
    p.rect(cx, rt - 9, cx, rt, [50, 44, 50]);
    p.rect(cx + 1, rt - 9, cx + 7, rt - 6, [214, 52, 52]); p.rect(cx + 1, rt - 6, cx + 5, rt - 6, [170, 34, 40]);
    // arrow slits
    for (const yy of [top + 10, top + 28]) if (yy + 6 < bottom) { p.rect(cx - 1, yy, cx, yy + 6, [30, 26, 34]); p.set(cx - 1, yy, [70, 64, 70]); }
  };

  // 1. courtyard
  const CY0 = 52, CY1 = 150;
  for (let y = CY0; y <= CY1; y++)
    for (let x = 24; x < W - 24; x++) {
      const row = y >> 2, off = (row & 1) * 3;
      let c: RGB = ((x + off) % 6 === 5 || (y & 3) === 3) ? [122, 116, 108] : (((Math.floor((x + off) / 6) * 13 + row * 7) % 5) < 2 ? [158, 150, 138] : [146, 140, 130]);
      p.set(x, y, c);
    }
  // 2. back wall: wall-walk on top, face below
  walk(24, W - 25, 44, 50); crenels(24, W - 25, 40, 0.95);
  masonry(24, 51, W - 25, 76, 0.86);
  // 3. keep
  const kx0 = 62, kx1 = 129;
  masonry(kx0, 30, kx1, 120, (x) => (x < kx0 + 6 ? 1.05 : x > kx1 - 8 ? 0.72 : 0.92));
  // hipped roof over the keep
  for (let y = 4; y <= 32; y++) {
    const inset = Math.round((32 - y) * 0.75);
    for (let x = kx0 - 2 + inset; x <= kx1 + 2 - inset; x++) {
      const leftSlope = x < kx0 - 2 + inset + (32 - y) * 0.9, rightSlope = x > kx1 + 2 - inset - (32 - y) * 0.9;
      let c = leftSlope ? lt(roofT, 30) : rightSlope ? dk(roofT, 0.66) : roofT;
      if ((y - 4) % 4 === 3) c = dk(c, 0.82);
      p.set(x, y, c);
    }
  }
  for (let x = kx0 + 18; x <= kx1 - 18; x++) p.set(x, 4, lt(roofT, 55));
  // dormer + chimney
  p.rect(92, 14, 100, 24, shadeC(STONE, 0.95)); p.rect(94, 17, 98, 23, [250, 214, 110]); p.rect(91, 12, 101, 14, dk(roofT, 0.8));
  // windows of the keep (lit) + banners + door with steps
  collect.windows.push([94, 17, 5, 7]);
  for (const wy of [44, 70]) for (const wx of [72, 88, 104, 118]) { collect.windows.push([wx, wy, 4, 8]); p.rect(wx - 1, wy - 1, wx + 4, wy + 8, [56, 50, 58]); p.rect(wx, wy, wx + 3, wy + 7, [250, 206, 100]); p.rect(wx, wy, wx + 3, wy, [255, 240, 180]); p.rect(wx + 1, wy + 3, wx + 2, wy + 3, [200, 150, 70]); }
  for (const bx of [66, 122]) { p.rect(bx, 52, bx + 4, 72, [190, 40, 50]); p.rect(bx + 4, 52, bx + 4, 72, [130, 24, 34]); p.rect(bx + 1, 58, bx + 3, 61, [250, 210, 80]); p.set(bx + 1, 73, [190, 40, 50]); p.set(bx + 3, 73, [190, 40, 50]); }
  p.rect(88, 96, 103, 120, [40, 30, 34]); for (let y = 90; y < 96; y++) { const hw = Math.sqrt(Math.max(0, 64 - (y - 96) ** 2)); for (let x = Math.round(95.5 - hw); x <= Math.round(95.5 + hw); x++) p.set(x, y, [40, 30, 34]); }
  p.rect(89, 98, 102, 120, [110, 72, 44]); for (let x = 91; x < 102; x += 3) p.rect(x, 98, x, 120, [80, 52, 32]);
  for (let k = 0; k < 4; k++) p.rect(84 - k * 2, 121 + k * 2, 107 + k * 2, 122 + k * 2, shadeC(STONE, 1.05 - k * 0.06));
  // courtyard shadow cast by the keep
  for (let y = 121; y < 132; y++) for (let x = kx1 + 1; x < kx1 + 14 - (y - 121); x++) p.set(x, y, shadeC(pix(p, x, y), 0.72));
  // 4. side walls running back (wall-walk seen from above + inner face)
  for (const left of [true, false]) {
    const x0 = left ? 14 : W - 37, x1 = left ? 36 : W - 15;
    walk(x0, x1, 46, 162);
    for (let y = 46; y <= 162; y += 6) { p.rect(left ? x0 : x1 - 2, y, left ? x0 + 2 : x1, y + 3, shadeC(STONE, 1.1)); }
    // inner face towards the courtyard
    const fx0 = left ? x1 + 1 : x0 - 6, fx1 = left ? x1 + 6 : x0 - 1;
    masonry(fx0, 50, fx1, 160, left ? 0.68 : 1.02);
    // shadow on the courtyard next to the left wall
    if (left) for (let y = 77; y <= CY1; y++) for (let x = fx1 + 1; x < fx1 + 6; x++) if (x < kx0 || y > 121) p.set(x, y, shadeC(pix(p, x, y), 0.76));
  }
  // shadow under the back wall
  for (let y = 77; y < 82; y++) for (let x = 43; x < W - 43; x++) if (x < kx0 || x > kx1) p.set(x, y, shadeC(pix(p, x, y), 0.8));
  // a few things in the courtyard
  for (const [bx, by] of [[46, 128], [52, 130], [150, 96], [144, 138]]) { p.rect(bx, by, bx + 4, by + 6, [160, 112, 66]); p.rect(bx, by + 2, bx + 4, by + 2, [90, 60, 40]); p.rect(bx, by, bx + 4, by, [200, 150, 96]); }
  // back towers
  roundTower(24, 34, 120, 15); roundTower(W - 25, 34, 120, 15);
  // 5. front wall: walk on top, crenels at the front edge, tall face
  walk(24, W - 25, 150, 158); crenels(24, W - 25, 156, 1.0);
  masonry(24, 160, W - 25, H - 1, 0.95);
  // base course and grass line
  for (let x = 24; x < W - 24; x++) for (let y = H - 5; y < H; y++) p.set(x, y, shadeC(STONE, y === H - 5 ? 1.1 : 0.8));
  // 6. gatehouse with two half-round towers
  const gx = W / 2;
  masonry(gx - 24, 136, gx + 23, H - 1, (x) => (x < gx - 18 ? 1.05 : x > gx + 16 ? 0.75 : 0.95));
  crenels(gx - 25, gx + 24, 132, 1.05);
  walk(gx - 24, gx + 23, 136, 140);
  roundTower(gx - 30, 142, H - 1, 10); roundTower(gx + 29, 142, H - 1, 10);
  // gate arch: deep shadow, raised portcullis, open wooden doors
  const gy0 = H - 34;
  for (let y = gy0 - 8; y < H; y++) for (let x = gx - 12; x < gx + 12; x++) {
    const inArch = y >= gy0 || (x - gx + 0.5) ** 2 + (y - gy0) ** 2 * 1.6 <= 144;
    if (inArch) p.set(x, y, y < gy0 + 6 ? [22, 18, 26] : [34, 30, 36]);
  }
  for (let x = gx - 11; x < gx + 11; x += 3) p.rect(x, gy0 - 6, x, gy0 + 4, [86, 78, 84]);
  p.rect(gx - 11, gy0 + 4, gx + 10, gy0 + 4, [86, 78, 84]);
  p.rect(gx - 14, gy0 + 6, gx - 11, H - 2, [120, 80, 48]); p.rect(gx + 10, gy0 + 6, gx + 13, H - 2, [96, 62, 38]);
  // cobbles visible through the gate
  for (let y = H - 10; y < H; y++) for (let x = gx - 9; x < gx + 9; x++) if ((x + y) % 4) p.set(x, y, [120, 114, 106]);
  // coat of arms above the gate
  p.rect(gx - 5, 146, gx + 4, 156, [190, 40, 50]); p.rect(gx - 4, 156, gx + 3, 158, [190, 40, 50]); p.rect(gx - 2, 149, gx + 1, 153, [250, 210, 80]);
  // 7. front towers (drawn last, they are closest)
  roundTower(22, 124, H - 1, 17, 1.45); roundTower(W - 23, 124, H - 1, 17, 1.45);
  return p.outlined();
}

function pix(p: Pix, x: number, y: number): RGB {
  const i = (y * p.w + x) * 4;
  return [p.data[i], p.data[i + 1], p.data[i + 2]];
}

// ------------------------------------------------------------------ small things
function tower(dark: boolean): Pix {
  const W = 22, H = dark ? 64 : 54;
  const p = new Pix(W, H);
  const body: [RGB, RGB, RGB] = dark ? [[70, 50, 90], [96, 70, 120], [124, 96, 150]] : [[118, 116, 138], [160, 158, 176], [196, 194, 206]];
  const roofT: [RGB, RGB, RGB] = dark ? [[90, 20, 110], [130, 40, 150], [180, 90, 200]] : [[90, 60, 40], [130, 90, 60], [170, 130, 90]];
  const top = 18;
  for (let y = top; y < H; y++)
    for (let x = 3; x < W - 3; x++) {
      let c = x < 7 ? body[2] : x > W - 8 ? body[0] : body[1];
      if ((y - top) % 6 === 5) c = body[0];
      else if ((x + (Math.floor((y - top) / 6) % 2) * 3) % 6 === 0) c = body[0];
      p.set(x, y, c);
    }
  for (let x = 2; x < W - 2; x += 3) p.rect(x, top - 3, x + 1, top - 1, body[1]);
  for (let y = 0; y < top - 2; y++) {
    const hw = (y / (top - 3)) * 10;
    for (let x = Math.floor(11 - hw); x < Math.ceil(11 + hw); x++) p.set(x, y, x < 9 ? roofT[2] : x < 13 ? roofT[1] : roofT[0]);
  }
  const glow: RGB = dark ? [200, 120, 255] : [250, 210, 90];
  p.rect(9, top + 6, 12, top + 12, OUTLINE); p.rect(10, top + 7, 11, top + 11, glow); collect.windows.push([10, top + 7, 2, 5]);
  if (dark) { p.rect(9, top + 22, 12, top + 28, OUTLINE); p.rect(10, top + 23, 11, top + 27, glow); }
  p.rect(8, H - 10, 13, H - 1, OUTLINE); p.rect(9, H - 9, 12, H - 1, [96, 60, 36]);
  return p.outlined();
}

function ruins(r: Rnd): Pix {
  const W = 46, H = 34;
  const p = new Pix(W, H);
  const S = { l: [196, 194, 200] as RGB, m: [160, 156, 166] as RGB, d: [118, 114, 128] as RGB, k: [88, 84, 100] as RGB };
  const moss: RGB = [107, 134, 81];
  const wall = (x0: number, x1: number, h: number) => {
    for (let x = x0; x <= x1; x++) {
      const hh = h - ((x * 7 + h) % 5 === 0 ? ri(r, 2, 6) : 0);
      for (let y = H - hh; y < H; y++) {
        let c = (y + (x % 4 < 2 ? 0 : 2)) % 4 === 0 ? S.k : x === x0 ? S.l : S.m;
        if (y === H - hh && r() < 0.5) c = moss;
        p.set(x, y, c);
      }
    }
  };
  wall(0, 13, ri(r, 16, 22));
  wall(30, 45, ri(r, 12, 18));
  for (let x = 15; x <= 28; x++) {
    const archTop = H - 28 + Math.round(Math.abs(x - 21.5) * 0.6);
    for (let y = archTop; y < archTop + 4; y++) p.set(x, y, (x + y) % 4 ? S.m : S.k);
  }
  for (const cx of [15, 27]) for (let y = H - 26; y < H; y++) { p.set(cx, y, S.l); p.set(cx + 1, y, S.m); p.set(cx + 2, y, S.d); }
  for (let i = 0; i < 7; i++) { const x = ri(r, 2, W - 4), y = H - ri(r, 1, 3); p.rect(x, y, x + 2, y + 1, S.d); p.set(x, y, S.l); }
  for (let i = 0; i < 8; i++) { const x = ri(r, 1, W - 2), y = ri(r, H - 18, H - 2); if (p.alpha(x, y)) p.set(x, y, moss); }
  return p.outlined();
}

function cave(): Pix {
  const p = new Pix(30, 24);
  p.ball(15, 18, 15, 15, PAL.r0, PAL.r1, PAL.r2);
  for (let x = 0; x < 30; x++) p.clear(x, 23);
  for (let y = 7; y < 23; y++) for (let x = 0; x < 30; x++) {
    const nx = (x + 0.5 - 15) / 8, ny = (y + 0.5 - 16) / 9;
    if (y >= 16 ? Math.abs(nx) <= 1 : nx * nx + ny * ny <= 1) p.set(x, y, Math.abs(nx) > 0.75 ? OUTLINE : [10, 6, 14]);
  }
  p.set(12, 16, [255, 70, 40]); p.set(18, 16, [255, 70, 40]);
  for (const [a, b] of [[4, 12], [24, 9], [26, 15], [7, 7]]) p.set(a, b, PAL.r3);
  return p.outlined();
}

function well(): Pix {
  const W = 26, H = 30;
  const p = new Pix(W, H);
  // round stone curb in 3/4 view
  for (let y = 16; y < H; y++) for (let x = 1; x < W - 1; x++) {
    const nx = (x + 0.5 - W / 2) / (W / 2 - 1);
    const rim = 16 + Math.round((1 - Math.sqrt(Math.max(0, 1 - nx * nx))) * 3);
    if (y < rim) continue;
    const row = Math.floor((y - 16) / 4), u = (x + row * 3) % 6;
    let c: RGB = nx < -0.4 ? [184, 180, 178] : nx > 0.5 ? [118, 114, 122] : [150, 146, 150];
    if ((y - 16) % 4 === 3 || u === 0) c = [96, 92, 100];
    p.set(x, y, c);
  }
  // dark water inside the rim
  for (let x = 4; x < W - 4; x++) { p.set(x, 17, [30, 46, 80]); p.set(x, 18, [40, 66, 110]); }
  p.rect(3, 16, W - 4, 16, [200, 196, 190]);
  // posts and a little shingled roof with a winch and bucket
  p.rect(3, 6, 4, 17, [120, 78, 48]); p.rect(W - 5, 6, W - 4, 17, [96, 62, 40]);
  for (let y = 0; y < 7; y++) { const hw = 4 + y * 1.5; for (let x = Math.floor(W / 2 - hw); x <= Math.ceil(W / 2 - 1 + hw); x++) p.set(x, y, y === 6 ? [130, 40, 36] : (x + y * 2) % 4 === 0 ? [168, 52, 44] : x < W / 2 ? [214, 76, 58] : [180, 60, 48]); }
  p.rect(5, 9, W - 6, 9, [110, 72, 44]);
  p.rect(12, 10, 12, 13, [80, 70, 60]); p.rect(10, 13, 14, 15, [120, 84, 52]); p.rect(10, 13, 14, 13, [160, 120, 76]);
  return p.outlined();
}

function statue(): Pix {
  const p = new Pix(16, 30);
  p.rect(1, 22, 14, 29, [150, 146, 150]); p.rect(1, 22, 14, 23, [190, 186, 190]); p.rect(12, 22, 14, 29, [116, 112, 120]);
  const b: RGB = [131, 147, 137], bl: RGB = [172, 192, 178], bd: RGB = [80, 110, 104];
  p.rect(6, 2, 9, 6, b); p.set(6, 2, bl);
  p.rect(5, 7, 10, 16, b); p.rect(5, 7, 6, 16, bl); p.rect(9, 7, 10, 16, bd);
  p.rect(5, 17, 6, 21, b); p.rect(9, 17, 10, 21, bd);
  p.rect(11, 0, 11, 14, [200, 200, 210]); p.rect(10, 9, 12, 9, [180, 150, 60]); // raised sword
  return p.outlined();
}

function windmill(): Pix {
  const W = 40, H = 60;
  const p = new Pix(W, H);
  for (let y = 22; y < H; y++) {
    const hw = 8 + (y - 22) * 0.12;
    for (let x = Math.floor(20 - hw); x <= Math.ceil(19 + hw); x++) {
      let c: RGB = x < 16 ? [236, 226, 206] : x > 23 ? [190, 176, 156] : [220, 208, 186];
      if ((y - 22) % 6 === 5) c = [170, 156, 136];
      p.set(x, y, c);
    }
  }
  for (let y = 14; y < 24; y++) { const hw = (y - 14) * 1.1 + 1; for (let x = Math.floor(20 - hw); x <= Math.ceil(19 + hw); x++) p.set(x, y, x < 19 ? [204, 130, 50] : [150, 90, 36]); }
  p.rect(17, H - 10, 22, H - 1, [96, 60, 36]); p.rect(18, 34, 21, 38, OUTLINE); p.rect(19, 35, 20, 37, GLASS);
  const hub = { x: 19.5, y: 19 };
  for (const [ax, ay] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    for (let k = 2; k < 19; k++) {
      const x = Math.round(hub.x + ax * k), y = Math.round(hub.y + ay * k);
      p.set(x, y, [110, 72, 44]);
      if (k > 5) { p.set(x - ax, y, [240, 236, 226]); p.set(x, y - ay, [222, 216, 204]); }
    }
  }
  p.rect(18, 18, 21, 20, [80, 52, 32]);
  return p.outlined();
}

function lighthouse(): Pix {
  const W = 18, H = 56;
  const p = new Pix(W, H);
  for (let y = 16; y < H; y++) {
    const hw = 5 + (y - 16) * 0.08;
    const red = Math.floor((y - 16) / 8) % 2 === 0;
    for (let x = Math.floor(9 - hw); x <= Math.ceil(8 + hw); x++) {
      const base: RGB = red ? [204, 56, 52] : [240, 240, 236];
      p.set(x, y, x > 10 ? dk(base, 0.8) : x < 7 ? lt(base, 10) : base);
    }
  }
  p.rect(3, 14, 14, 15, [60, 60, 70]);
  p.rect(5, 7, 12, 13, OUTLINE); p.rect(6, 8, 11, 12, [255, 236, 120]); collect.windows.push([6, 8, 6, 5]); p.set(6, 8, [255, 255, 230]);
  for (let y = 0; y < 7; y++) { const hw = y * 1.2; for (let x = Math.floor(8.5 - hw); x <= Math.ceil(8.5 + hw); x++) p.set(x, y, x < 9 ? [204, 56, 52] : [150, 36, 40]); }
  p.rect(7, H - 7, 10, H - 1, [96, 60, 36]);
  return p.outlined();
}

function militaryTent(r: Rnd): Pix {
  const flag: RGB = pick(r, [[190, 40, 50], [60, 90, 170]] as RGB[]);
  const W = 30, H = 24;
  const p = new Pix(W, H);
  const cloth: RGB = [236, 230, 214], clothD: RGB = [196, 186, 168];
  for (let y = 5; y < H; y++) {
    const hw = 2 + (y - 5) * 0.72;
    for (let x = Math.floor(15 - hw); x <= Math.ceil(14 + hw); x++) {
      const stripe = Math.floor((x - 15 + 40) / 4) % 2 === 0;
      const base = stripe ? flag : x < 15 ? cloth : clothD;
      p.set(x, y, x >= 15 ? dk(base, stripe ? 0.8 : 1) : base);
    }
  }
  // dark opening
  for (let y = 13; y < H; y++) { const hw = (y - 13) * 0.45; for (let x = Math.floor(15 - hw); x <= Math.ceil(14 + hw); x++) p.set(x, y, [40, 30, 34]); }
  p.rect(14, 0, 15, 5, [110, 72, 44]);
  p.rect(16, 0, 20, 2, flag); p.set(20, 3, flag);
  return p.outlined();
}

function banditTent(r: Rnd, tiles = 1): Pix {
  const tones: [RGB, RGB][] = [[[96, 84, 72], [66, 58, 52]], [[110, 70, 60], [76, 48, 44]], [[84, 92, 70], [58, 64, 50]], [[120, 104, 80], [86, 74, 58]]];
  const [l, d] = tones[ri(r, 0, 3)];
  if (tiles >= 2) return bigBanditTent(r, l, d);
  const p = new Pix(26, 19);
  for (let y = 0; y < 19; y++) { const hw = 1 + y * 0.66; for (let x = Math.floor(13 - hw); x <= Math.ceil(12 + hw); x++) p.set(x, y, (x * 3 + y * 5) % 17 === 0 ? dk(l, 0.8) : x < 13 ? l : d); }
  // patches sewn on
  p.rect(7, 12, 9, 14, [150, 120, 80]); p.rect(16, 9, 18, 11, [120, 110, 120]);
  // open flap with warm firelight inside
  for (let y = 9; y < 19; y++) { const hw = (y - 9) * 0.42; for (let x = Math.floor(13 - hw); x <= Math.ceil(12 + hw); x++) p.set(x, y, y > 15 ? [250, 170, 70] : y > 12 ? [200, 110, 50] : [90, 50, 40]); }
  p.rect(12, 0, 13, 1, [110, 72, 44]); p.rect(14, 0, 17, 2, BANDIT_RED);
  return p.outlined();
}

/** A wider ridge tent for two or three. */
function bigBanditTent(r: Rnd, l: RGB, d: RGB): Pix {
  const W = 36, H = 22;
  const p = new Pix(W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const e = Math.abs(x - 18) * 0.62 + (x > 18 ? 0 : 0);
      if (y < 4 + e * 0.25 || x < 1 || x > W - 2 || y < e - 6) continue;
      let c: RGB = x < 18 ? l : d;
      if ((x * 3 + y * 5) % 19 === 0) c = dk(c, 0.82);
      p.set(x, y, c);
    }
  for (let y = 9; y < H; y++) { const hw = (y - 9) * 0.5; for (let x = Math.floor(18 - hw); x <= Math.ceil(17 + hw); x++) p.set(x, y, y > 17 ? [250, 170, 70] : y > 13 ? [200, 110, 50] : [80, 46, 40]); }
  p.rect(5, 12, 8, 14, [150, 120, 80]);
  p.rect(17, 0, 18, 4, [110, 72, 44]);
  void r;
  return p.outlined();
}

function tent(r: Rnd): Pix {
  const tones: [RGB, RGB][] = [[[196, 170, 120], [150, 124, 84]], [[127, 137, 98], [92, 101, 69]], [[170, 90, 70], [120, 60, 50]]];
  const [l, d] = tones[ri(r, 0, 2)];
  const p = new Pix(24, 18);
  for (let y = 0; y < 18; y++) { const hw = 1 + y * 0.65; for (let x = Math.floor(12 - hw); x <= Math.ceil(11 + hw); x++) p.set(x, y, x < 12 ? l : d); }
  for (let y = 8; y < 18; y++) { const hw = (y - 8) * 0.4; for (let x = Math.floor(12 - hw); x <= Math.ceil(11 + hw); x++) p.set(x, y, OUTLINE); }
  p.rect(11, 0, 12, 1, [110, 72, 44]);
  return p.outlined();
}

const strings = (rows: string[], pal: Record<string, RGB>) => Pix.from(rows, pal).outlined();
const WOOD = { W: [176, 128, 78] as RGB, w: [214, 170, 110] as RGB, d: [110, 72, 44] as RGB, k: [70, 46, 30] as RGB };

function prop(kind: string, r: Rnd): Pix {
  switch (kind) {
    case 'barrel':
      return strings([".dddd.", "dwWWWd", "kkkkkk", "dWWWWd", "dWWWWd", "kkkkkk", "dWWWWd", ".dddd."], { ...WOOD });
    case 'crate':
      return strings(["wwwwwww", "wdWWWdw", "wWdWdWw", "wWWdWWw", "wWdWdWw", "wdWWWdw", "kkkkkkk"], { ...WOOD });
    case 'hay':
      return strings([".yYyYyY.", "yYyyYyyY", "YyYyYYyY", "yyYyyYyy", "kYyYYyYk", ".kkkkkk."], { y: [226, 190, 90], Y: [196, 160, 70], k: [150, 116, 50] });
    case 'woodpile':
      return strings(["..oOoOo..", ".oOoOoOo.", "oOoOoOoOo", "ddddddddd"], { o: [214, 170, 110], O: [130, 86, 52], d: [90, 60, 40] });
    case 'bench':
      return strings(["WWWWWWWWWW", "dddddddddd", "d.......d.", "d.......d."], { ...WOOD });
    case 'lamp':
      return strings([".kkk.", "kyYyk", "kYyYk", ".kkk.", "..k..", "..k..", "..k..", "..k..", "..k..", ".kkk."], { k: [44, 40, 48], y: [255, 220, 110], Y: [250, 180, 60] });
    case 'cart':
      return strings(["..WWWWWWWW..", "..wwwwwwww..", "..dddddddd..", "kdddddddddkk", "..kOk..kOk..", "..kkk..kkk.."], { ...WOOD, O: [150, 110, 70] });
    case 'flowers': {
      const cols: RGB[] = [[240, 90, 110], [250, 210, 80], [250, 250, 250], [170, 120, 240], [250, 140, 60]];
      const p = new Pix(14, 7);
      for (let i = 0; i < 9; i++) { const x = ri(r, 1, 12), y = ri(r, 0, 4); p.set(x, y + 1, [77, 122, 69]); p.set(x, y, pick(r, cols)); }
      p.rect(0, 5, 13, 6, [110, 76, 50]);
      return p.outlined();
    }
  }
  return new Pix(1, 1);
}

function campfire(): Pix {
  return strings([
    ".....Y......",
    "....YOY.....",
    "...YORrY....",
    "...ORRrO....",
    "..LOrRROL...",
    ".LLlLLlLLL..",
    "..LLlLLlL...",
  ], { Y: [255, 230, 120], O: [250, 150, 50], R: [230, 70, 40], r: [255, 200, 90], L: [120, 80, 50], l: [80, 50, 32] });
}

function stall(r: Rnd): Pix {
  const p = new Pix(16, 20);
  const stripe = pick(r, [[204, 56, 52], [66, 112, 210], [82, 132, 86]] as RGB[]);
  for (let x = 0; x < 16; x++) for (let y = 0; y < 5; y++) p.set(x, y, Math.floor(x / 3) % 2 ? stripe : [240, 236, 226]);
  for (let x = 0; x < 16; x += 3) p.set(x, 5, Math.floor(x / 3) % 2 ? stripe : [240, 236, 226]);
  p.rect(1, 5, 1, 19, WOOD.d); p.rect(14, 5, 14, 19, WOOD.d);
  p.rect(0, 12, 15, 14, [160, 110, 66]); p.rect(0, 14, 15, 14, WOOD.d);
  const goods: RGB[] = [[230, 60, 60], [250, 200, 60], [135, 181, 99], [240, 140, 60]];
  for (let x = 2; x < 14; x += 2) { p.set(x, 11, goods[(x / 2) % goods.length]); p.set(x + 1, 11, dk(goods[(x / 2) % goods.length])); }
  return p.outlined();
}

function sign(): Pix {
  return strings([
    "WWWWWWWWWWW.",
    "WwwwwwwwwwWW",
    "WwkwkkwkwwWW",
    "WWWWWWWWWWW.",
    ".....PP.....",
    ".....PP.....",
    ".....PP.....",
    ".....PP.....",
  ], { W: [196, 140, 80], w: [226, 180, 116], k: [90, 56, 36], P: [120, 78, 48] });
}

function fence(tiles: number, r: Rnd): Pix {
  const W = tiles * 16;
  const p = new Pix(W, 10);
  const rail: RGB = [168, 122, 74], railD: RGB = [128, 90, 56];
  const broken = r() < 0.45 ? 2 + Math.floor(r() * (W - 8)) : -99;
  for (let x = 0; x < W; x++) {
    if (Math.abs(x - broken) < 3) { if (x === broken - 2) p.set(x, 4, railD); continue; } // a snapped rail hanging down
    p.set(x, 3 + (x > W * 0.6 && r() < 0.02 ? 1 : 0), (x * 7) % 9 === 0 ? railD : rail);
    p.set(x, 6, (x * 5) % 11 === 0 ? railD : rail);
  }
  for (let x = 1; x < W; x += 7) {
    if (r() < 0.1) continue; // a missing post
    const lean = r() < 0.2 ? (r() < 0.5 ? -1 : 1) : 0, h = r() < 0.15 ? 2 : 0;
    for (let y = h; y <= 9; y++) { const dx = y < 4 ? lean : 0; p.set(x + dx, y, [190, 146, 94]); p.set(x + 1 + dx, y, [146, 102, 62]); }
    if (r() < 0.3) p.set(x, 8, [96, 126, 66]); // weeds at the foot
  }
  return p.outlined();
}

function boat(r: Rnd): Pix {
  const p = new Pix(28, 11);
  const wood = pick(r, [[150, 100, 56], [120, 80, 46], [170, 120, 70]] as RGB[]);
  for (let y = 3; y < 11; y++) {
    const inset = Math.max(0, y - 6) * 2;
    for (let x = inset; x < 28 - inset; x++) p.set(x, y, y === 3 ? lt(wood, 40) : y < 7 ? wood : dk(wood, 0.62));
  }
  p.rect(3, 4, 24, 5, dk(wood, 0.5));
  p.rect(13, 0, 14, 3, [110, 72, 44]);
  return p.outlined();
}

// ------------------------------------------------------------------ village trades
function fishRack(r: Rnd): Pix {
  const p = new Pix(32, 22);
  const post: RGB = [110, 72, 44];
  for (const x of [2, 29]) p.rect(x, 3, x + 1, 21, post);
  for (const y of [4, 11]) p.rect(1, y, 31, y, [140, 96, 58]);
  for (const y of [4, 11]) for (let x = 4; x < 29; x += ri(r, 3, 4)) {
    // hanging fish: silver body, darker back, tail
    const len = ri(r, 4, 6);
    p.rect(x, y + 1, x, y + len, [176, 186, 196]); p.set(x + 1, y + 2, [120, 136, 150]); p.set(x, y + len + 1, [90, 104, 120]);
  }
  return p.outlined();
}

function nets(r: Rnd): Pix {
  const p = new Pix(20, 22);
  p.rect(1, 2, 2, 21, [110, 72, 44]); p.rect(17, 2, 18, 21, [110, 72, 44]); p.rect(1, 3, 18, 3, [140, 96, 58]);
  for (let y = 4; y < 18; y++) for (let x = 3; x < 17; x++) {
    const sag = Math.round(Math.sin(((x - 3) / 13) * Math.PI) * 2);
    if (y > 15 + sag) continue;
    if ((x + y) % 3 === 0 || (x - y + 30) % 3 === 0) p.set(x, y, [176, 160, 120]);
  }
  for (let x = 4; x < 17; x += 4) p.rect(x, 15 + Math.round(Math.sin(((x - 3) / 13) * Math.PI) * 2), x + 1, 16 + Math.round(Math.sin(((x - 3) / 13) * Math.PI) * 2), r() < 0.5 ? [220, 80, 60] : [240, 220, 120]);
  return p.outlined();
}

function mine(): Pix {
  const p = new Pix(40, 32);
  p.ball(20, 26, 20, 20, PAL.r0, PAL.r1, PAL.r2);
  for (let x = 0; x < 40; x++) p.clear(x, 31);
  // tunnel with timber frame
  p.rect(11, 10, 28, 31, [20, 14, 22]);
  p.rect(9, 8, 30, 10, [120, 80, 48]); p.rect(9, 8, 30, 8, [170, 120, 72]);
  p.rect(9, 11, 11, 31, [110, 72, 44]); p.rect(28, 11, 30, 31, [90, 58, 36]);
  p.rect(13, 12, 26, 13, [60, 40, 30]);
  // rails disappearing into the dark
  for (let y = 18; y < 31; y += 3) p.rect(13, y, 26, y, [90, 64, 44]);
  p.rect(15, 16, 15, 30, [150, 150, 160]); p.rect(24, 16, 24, 30, [150, 150, 160]);
  // lantern
  p.rect(31, 12, 32, 14, [250, 210, 90]); p.set(31, 11, [40, 36, 40]);
  for (const [a, b] of [[4, 14], [35, 18], [6, 22], [37, 26]]) p.set(a, b, PAL.r3);
  return p.outlined();
}

function minecart(r: Rnd): Pix {
  const ore: RGB = pick(r, [[230, 190, 70], [120, 170, 230], [200, 110, 80], [170, 170, 180]] as RGB[]);
  const p = new Pix(18, 13);
  p.rect(1, 3, 16, 9, [110, 104, 116]); p.rect(1, 3, 16, 3, [170, 166, 176]); p.rect(14, 3, 16, 9, [86, 80, 92]);
  for (let x = 3; x < 15; x += 2) for (let y = 0; y < 3; y++) if ((x + y) % 3 !== 0) p.set(x, y + 1 - (x % 4 === 1 ? 1 : 0), (x + y) % 2 ? ore : [120, 116, 120]);
  for (const x of [3, 12]) { p.rect(x, 9, x + 2, 11, [50, 46, 54]); p.set(x + 1, 10, [150, 146, 156]); }
  return p.outlined();
}

function orePile(r: Rnd): Pix {
  const ore: RGB = pick(r, [[240, 200, 80], [110, 170, 240], [220, 110, 90]] as RGB[]);
  const p = new Pix(18, 11);
  p.ball(9, 11, 9, 9, PAL.r0, PAL.r1, PAL.r2);
  for (let x = 0; x < 18; x++) p.clear(x, 10);
  for (let i = 0; i < 9; i++) { const x = ri(r, 2, 15), y = ri(r, 3, 9); if (p.alpha(x, y)) { p.set(x, y, ore); if (r() < 0.5) p.set(x + 1, y, lt(ore, 40)); } }
  return p.outlined();
}

function stable(r: Rnd, theme: Theme): Pix {
  const s = randomSpec(r, theme, 4, 3);
  Object.assign(s, { wall: 'plank', wallTint: pick(r, [[150, 104, 66], [130, 92, 60], [168, 118, 74]] as RGB[]), form: 'side', storeys: 1, chimneys: 0, porch: false, flowers: false, shutter: null, lantern: true, ivy: false });
  const p = house(r, s);
  // replace the front with three open stalls with half doors and horse heads
  const H = p.h, W = p.w;
  const y0 = H - 16;
  for (let k = 0; k < 3; k++) {
    const x0 = 4 + k * 19;
    p.rect(x0, y0, x0 + 15, H - 3, [40, 30, 28]);
    p.rect(x0, H - 9, x0 + 15, H - 3, [140, 96, 58]); p.rect(x0, H - 9, x0 + 15, H - 9, [180, 130, 80]);
    for (let x = x0; x <= x0 + 15; x += 5) p.rect(x, H - 9, x, H - 3, [100, 66, 40]);
    if (k !== 1 || r() < 0.6) {
      const coat: RGB = pick(r, [[120, 80, 50], [70, 50, 40], [200, 190, 170], [150, 110, 70]] as RGB[]);
      p.rect(x0 + 5, y0 + 2, x0 + 9, H - 10, coat); p.rect(x0 + 4, y0 + 4, x0 + 6, y0 + 7, coat);
      p.set(x0 + 6, y0 + 3, [20, 16, 20]); p.rect(x0 + 8, y0 + 1, x0 + 9, y0 + 2, dk(coat, 0.7));
    } else p.rect(x0 + 2, H - 14, x0 + 13, H - 10, [220, 190, 90]); // hay
  }
  void W;
  return p;
}

function sawmill(r: Rnd): Pix {
  const W = 64, H = 46;
  const p = new Pix(W, H);
  const roofT: RGB = pick(r, [[112, 78, 54], [96, 84, 80], [130, 90, 60]] as RGB[]);
  // open shed: roof on posts
  for (let y = 2; y < 20; y++) for (let x = 0; x < W; x++) {
    let c = mix(lt(roofT, 26), dk(roofT, 0.8), (y - 2) / 18);
    if ((y - 2) % 3 === 2) c = dk(c, 0.75); else if ((x + (y >> 1) * 3) % 6 === 0) c = dk(c, 0.85);
    p.set(x, y, c);
  }
  for (let x = 0; x < W; x++) { p.set(x, 2, lt(roofT, 50)); p.set(x, 19, dk(roofT, 0.55)); }
  for (const x of [3, 30, 58]) p.rect(x, 20, x + 2, H - 1, [110, 72, 44]);
  p.rect(0, 20, W - 1, H - 1, [60, 48, 40]);
  for (const x of [3, 30, 58]) p.rect(x, 20, x + 2, H - 1, [110, 72, 44]);
  // big circular saw and a log on the bench
  for (let y = -9; y <= 9; y++) for (let x = -9; x <= 9; x++) { const d = x * x + y * y; if (d <= 81) p.set(18 + x, 30 + y, d > 64 ? ((x + y) % 2 ? [220, 224, 230] : [150, 154, 164]) : d < 4 ? [80, 80, 90] : [190, 194, 204]); }
  p.rect(8, 38, 54, 41, [150, 104, 60]); p.rect(8, 38, 54, 38, [190, 140, 80]);
  p.rect(26, 33, 55, 37, [176, 128, 78]); for (let x = 27; x < 55; x += 4) p.set(x, 35, [140, 96, 58]);
  for (let y = 33; y <= 37; y++) p.set(55, y, [214, 176, 120]);
  // sawdust
  for (let i = 0; i < 16; i++) p.set(ri(r, 6, 58), ri(r, 42, 45), [230, 200, 150]);
  return p.outlined();
}

function logPile(r: Rnd): Pix {
  const p = new Pix(32, 15);
  const rows = [[0, 5], [1, 4], [2, 3]];
  for (const [row, n] of rows) {
    for (let k = 0; k < n; k++) {
      const cx = 4 + row * 3 + k * 6, cy = 12 - row * 5;
      for (let y = -2; y <= 2; y++) for (let x = -3; x <= 3; x++) {
        const d = x * x * 0.7 + y * y;
        if (d > 6) continue;
        p.set(cx + x, cy + y, d > 4 ? [110, 72, 44] : d > 1.5 ? [214, 170, 110] : [180, 130, 78]);
      }
    }
  }
  void r;
  return p.outlined();
}

function scarecrow(r: Rnd): Pix {
  const shirt = pick(r, [[180, 60, 50], [70, 110, 170], [119, 135, 82]] as RGB[]);
  return strings([
    "...hhhh...",
    "..hhhhhh..",
    "hhhhhhhhhh",
    "...sSSs...",
    "...SeSe...",
    "..rrrrrr..",
    "yrrrrrrrry",
    "y.rrrrrr.y",
    "...rrrr...",
    "....pp....",
    "....pp....",
    "....pp....",
    "....pp....",
    "....pp....",
  ], { h: [196, 160, 86], s: [230, 200, 150], S: [214, 180, 130], e: [40, 30, 30], r: shirt, y: [226, 190, 90], p: [120, 80, 48] });
}

function fenceV(tiles: number): Pix {
  const H = tiles * 16;
  const p = new Pix(7, H);
  for (let y = 0; y < H; y++) { p.set(1, y, [176, 128, 78]); p.set(5, y, [176, 128, 78]); }
  for (let y = 1; y < H; y += 7) { p.rect(2, y, 4, y + 3, [196, 150, 96]); p.rect(4, y, 4, y + 3, [150, 104, 62]); }
  return p.outlined();
}


// ------------------------------------------------------------------ castle garrison
const STONE = { l: [200, 196, 190] as RGB, m: [166, 162, 158] as RGB, d: [126, 122, 124] as RGB, k: [92, 88, 96] as RGB, top: [214, 208, 196] as RGB };

/** Stone curtain wall running east-west: a walkway on top, battlements on the outer edge. */
function curtainWall(tiles: number): Pix {
  const W = tiles * 16, H = 30;
  const p = new Pix(W, H);
  for (let x = 0; x < W; x++) {
    // walkway seen from above
    for (let y = 6; y < 11; y++) p.set(x, y, y === 6 ? STONE.l : STONE.top);
    // front face, staggered blocks
    for (let y = 11; y < H; y++) {
      const row = Math.floor((y - 11) / 5), bx = (x + (row % 2) * 4) % 8;
      let c = (y - 11) % 5 === 4 || bx === 0 ? STONE.d : STONE.m;
      if (y === 11) c = STONE.l;
      if (y >= H - 3) c = (x + y) % 2 ? STONE.d : STONE.k;
      p.set(x, y, c);
    }
    // battlements along the front
    if (x % 6 < 4) for (let y = 1; y < 7; y++) p.set(x, y, y === 1 ? STONE.l : x % 6 === 3 ? STONE.d : STONE.m);
  }
  for (let x = 3; x < W; x += 11) { p.set(x, 18, STONE.k); p.set(x, 19, STONE.k); } // arrow slits
  // moss at the foot
  for (let x = 0; x < W; x += 3) if ((x * 7) % 5 < 2) p.set(x, H - 4, [107, 134, 81]);
  return p.outlined();
}

/** The same wall running north-south: we see its long top and its southern end. */
function curtainWallV(tiles: number): Pix {
  const W = 14, H = tiles * 16 + 14;
  const p = new Pix(W, H);
  for (let y = 0; y < H - 14; y++)
    for (let x = 0; x < W; x++) {
      let c = x < 3 || x > 10 ? ((y % 6) < 4 ? (x < 3 ? STONE.l : STONE.d) : STONE.k) : STONE.top;
      if (x === 3 || x === 10) c = STONE.m;
      p.set(x, y, c);
    }
  for (let y = H - 14; y < H; y++)
    for (let x = 0; x < W; x++) {
      const bx = (x + (Math.floor((y - H + 14) / 5) % 2) * 4) % 8;
      p.set(x, y, y === H - 14 ? STONE.l : (y - H + 14) % 5 === 4 || bx === 0 ? STONE.d : x > 10 ? STONE.d : STONE.m);
    }
  return p.outlined();
}

/** Square stone tower that caps wall corners and flanks the gate. */
function watchtower(r: Rnd): Pix {
  const W = 22, H = 50;
  const p = new Pix(W, H);
  const flag: RGB = pick(r, [[190, 40, 50], [60, 90, 170]] as RGB[]);
  for (let y = 12; y < H; y++)
    for (let x = 1; x < W - 1; x++) {
      const row = Math.floor((y - 12) / 5), bx = (x + (row % 2) * 4) % 8;
      let c = x < 5 ? STONE.l : x > W - 6 ? STONE.d : STONE.m;
      if ((y - 12) % 5 === 4 || bx === 0) c = dk(c, 0.82);
      p.set(x, y, c);
    }
  // overhanging top with battlements
  p.rect(0, 9, W - 1, 13, STONE.top); p.rect(0, 13, W - 1, 13, STONE.d);
  for (let x = 0; x < W; x += 4) p.rect(x, 5, x + 1, 9, x < 6 ? STONE.l : STONE.m);
  p.rect(9, 22, 11, 28, OUTLINE); p.rect(10, 23, 10, 27, [250, 210, 90]); collect.windows.push([10, 23, 1, 5]);
  p.rect(10, 0, 10, 8, [90, 60, 40]); p.rect(11, 0, 16, 3, flag); p.rect(11, 4, 14, 4, flag);
  return p.outlined();
}

function guardhouse(r: Rnd, theme: Theme, region: string): Pix {
  const s = randomSpec(r, theme, 3, 2, region);
  Object.assign(s, { wall: 'stone', wallTint: [168, 162, 156], roof: 'slate', roofTint: pick(r, [[96, 66, 64], [80, 88, 112]] as RGB[]), form: 'hip', storeys: 1, chimneys: 1, porch: false, flowers: false, ivy: false, lantern: true, shutter: [150, 40, 46], arched: true });
  const p = house(r, s);
  // a shield with the castle colours beside the door
  const H = p.h;
  p.rect(6, H - 15, 10, H - 11, [190, 40, 50]); p.rect(7, H - 11, 9, H - 10, [190, 40, 50]); p.set(8, H - 13, [250, 210, 80]);
  return p;
}

/** Covered supply wagon. */
function wagon(r: Rnd): Pix {
  const W = 34, H = 24;
  const p = new Pix(W, H);
  const cover: RGB = pick(r, [[236, 226, 200], [214, 204, 176], [226, 214, 186]] as RGB[]);
  // canvas hoops
  for (let y = 0; y < 12; y++)
    for (let x = 4; x < 30; x++) {
      const nx = (x - 17) / 13, top = 12 - Math.sqrt(Math.max(0, 1 - nx * nx * 0.35)) * 11;
      if (y < top) continue;
      let c = x < 12 ? lt(cover, 12) : x > 24 ? dk(cover, 0.85) : cover;
      if ((x - 4) % 7 === 0) c = dk(cover, 0.72);
      p.set(x, y + 1, c);
    }
  p.rect(10, 6, 23, 11, dk(cover, 0.55)); // open back
  if (r() < 0.6) { p.rect(12, 8, 15, 11, WOOD.W); p.rect(17, 7, 21, 11, [196, 160, 86]); }
  p.rect(2, 13, 31, 17, WOOD.W); p.rect(2, 13, 31, 13, WOOD.w); p.rect(2, 17, 31, 17, WOOD.d);
  p.rect(0, 15, 2, 15, WOOD.d); // shaft
  for (const cx of [8, 25]) {
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
      const d = x * x + y * y;
      if (d > 18) continue;
      if (d > 10) p.set(cx + x, 19 + y, [70, 46, 30]);
      else if (d < 2) p.set(cx + x, 19 + y, [60, 40, 26]);
      else if (x === 0 || y === 0) p.set(cx + x, 19 + y, [140, 96, 58]);
    }
  }
  return p.outlined();
}

function weaponRack(): Pix {
  return strings([
    ".s....s....s.",
    ".s....s....s.",
    "sSs..sSs..sSs",
    ".k....k....k.",
    "WWWWWWWWWWWWW",
    ".k..rr.k..k..",
    ".k.rRRrk..k..",
    ".k.rRyRk..k..",
    "WWWrRRrWWWWWW",
    ".d..rr.....d.",
    ".d.........d.",
    ".d.........d.",
  ], { ...WOOD, s: [214, 218, 228], S: [150, 154, 166], r: [170, 40, 46], R: [200, 60, 60], y: [250, 210, 80] });
}

function target(): Pix {
  const p = new Pix(16, 22);
  p.rect(3, 12, 4, 21, WOOD.d); p.rect(11, 12, 12, 21, WOOD.d);
  for (let y = 0; y < 15; y++) for (let x = 0; x < 16; x++) {
    const d = Math.hypot(x - 7.5, (y - 7) * 1.05);
    if (d > 7.5) continue;
    p.set(x, y, d > 6.4 ? [196, 160, 86] : d > 4.6 ? [236, 230, 214] : d > 2.8 ? [200, 50, 50] : d > 1.4 ? [236, 230, 214] : [200, 50, 50]);
  }
  p.set(9, 5, WOOD.k); p.set(10, 4, WOOD.k); p.set(11, 3, [236, 230, 214]); // an arrow
  return p.outlined();
}

function banner(r: Rnd): Pix {
  const flag: RGB = pick(r, [[190, 40, 50], [60, 90, 170], [190, 40, 50]] as RGB[]);
  const p = new Pix(12, 40);
  p.rect(2, 2, 3, 39, [90, 60, 40]); p.rect(1, 0, 4, 1, [250, 210, 80]);
  for (let y = 4; y < 22; y++) for (let x = 4; x < 11; x++) {
    if (y > 18 && Math.abs(x - 7) < y - 18) continue; // swallowtail
    p.set(x, y, x < 6 ? lt(flag, 20) : flag);
  }
  p.rect(6, 9, 8, 13, [250, 210, 80]); p.set(7, 14, [250, 210, 80]);
  return p.outlined();
}

function banditBanner(): Pix {
  const p = new Pix(12, 40);
  p.rect(2, 2, 3, 39, [90, 60, 40]); p.rect(1, 0, 4, 1, [200, 200, 210]);
  for (let y = 4; y < 22; y++) for (let x = 4; x < 11; x++) { if (y > 18 && (x + y) % 2 === 0) continue; p.set(x, y, x < 6 ? lt(BANDIT_RED, 20) : BANDIT_RED); }
  for (let k = 0; k < 5; k++) { p.set(5 + k, 8 + k, [230, 226, 220]); p.set(9 - k, 8 + k, [230, 226, 220]); }
  return p.outlined();
}

// ------------------------------------------------------------------ regional landmarks
function menhir(r: Rnd, theme: string): Pix {
  const sand = theme === 'sand';
  const tone: [RGB, RGB, RGB] = sand ? [[150, 116, 80], [200, 166, 116], [230, 204, 156]] : [[100, 100, 110], [146, 146, 152], [186, 186, 190]];
  const W = ri(r, 9, 12), H = ri(r, 20, 28);
  const p = new Pix(W, H);
  const lean = r() < 0.5 ? -1 : 1;
  for (let y = 0; y < H; y++) {
    const t = y / H, hw = (W / 2) * (0.55 + Math.min(1, t * 2.2) * 0.45);
    const cx = W / 2 + lean * (1 - t) * 1.5;
    for (let x = Math.floor(cx - hw); x < Math.ceil(cx + hw); x++) {
      const f = (x - (cx - hw)) / (hw * 2);
      p.set(x, y, f < 0.3 ? tone[2] : f > 0.72 ? tone[0] : tone[1]);
    }
  }
  if (!sand) for (let i = 0; i < 6; i++) { const x = ri(r, 1, W - 2), y = ri(r, H - 9, H - 1); if (p.alpha(x, y)) p.set(x, y, [107, 134, 81]); }
  // carved spiral
  if (r() < 0.6) { const y = Math.floor(H * 0.4); p.set(W / 2 - 1, y, tone[0]); p.set(W / 2, y - 1, tone[0]); p.set(W / 2 + 1, y, tone[0]); p.set(W / 2, y + 1, tone[0]); }
  return p.outlined();
}

function shrine(r: Rnd): Pix {
  const roofT: RGB = pick(r, [[168, 60, 56], [96, 84, 80], [176, 92, 44]] as RGB[]);
  const p = new Pix(16, 30);
  p.rect(7, 13, 8, 29, WOOD.d); p.rect(7, 13, 7, 29, WOOD.W);
  p.rect(3, 6, 12, 14, WOOD.W); p.rect(4, 7, 11, 13, [70, 46, 30]);
  // little figure and a candle in the niche
  p.rect(6, 8, 9, 12, [214, 206, 188]); p.rect(7, 7, 8, 7, [236, 220, 190]); p.set(10, 12, [255, 220, 110]);
  for (let y = 0; y < 6; y++) { const hw = 1 + y * 1.4; for (let x = Math.floor(7.5 - hw); x <= Math.ceil(7.5 + hw); x++) p.set(x, y, x < 8 ? lt(roofT, 20) : roofT); }
  // flowers left as offerings
  p.set(4, 28, [240, 90, 110]); p.set(11, 29, [250, 210, 80]); p.set(5, 29, [77, 122, 69]); p.set(10, 28, [77, 122, 69]);
  return p.outlined();
}

function cairn(r: Rnd, big: boolean): Pix {
  const W = big ? 34 : 18, H = big ? 30 : 18;
  const p = new Pix(W, H);
  const rows = big ? 6 : 4;
  for (let row = 0; row < rows; row++) {
    const n = rows - row, sw = Math.floor((W - 2) / rows);
    for (let k = 0; k < n; k++) {
      const cx = (W - n * sw) / 2 + k * sw + sw / 2 + (r() - 0.5) * 2, cy = H - 4 - row * (big ? 4.4 : 3.6);
      const tone: [RGB, RGB, RGB] = pick(r, [[[100, 98, 108], [146, 144, 150], [186, 184, 186]], [[92, 96, 100], [130, 136, 138], [176, 180, 178]]] as [RGB, RGB, RGB][]);
      for (let y = -3; y <= 3; y++) for (let x = -sw / 2; x <= sw / 2; x++) {
        const d = (x / (sw / 2)) ** 2 + (y / 3) ** 2;
        if (d > 1) continue;
        p.set(Math.round(cx + x), Math.round(cy + y), d > 0.7 ? tone[0] : x + y < -1 ? tone[2] : tone[1]);
      }
    }
  }
  if (big) { p.rect(16, 0, 17, 6, WOOD.d); p.rect(18, 1, 22, 2, [190, 40, 50]); p.rect(18, 3, 20, 3, [190, 40, 50]); }
  return p.outlined();
}

function obelisk(r: Rnd, small: boolean): Pix {
  const W = 12, H = small ? 20 : 44;
  const p = new Pix(W, H);
  const l: RGB = [236, 212, 160], m: RGB = [210, 180, 126], d: RGB = [160, 126, 86];
  for (let y = 0; y < H; y++) {
    const hw = y < 4 ? y * 0.9 : 3.6 + (y / H) * 1.6;
    for (let x = Math.floor(6 - hw); x < Math.ceil(6 + hw); x++) p.set(x, y, x < 5 ? l : x > 6 ? d : m);
  }
  if (small) for (let x = 0; x < W; x++) for (let y = 0; y < 5; y++) if (y < (x * 3) % 5) p.clear(x, y); // broken top
  for (let y = 8; y < H - 4; y += 4) { p.set(5, y, d); p.set(6, y, d); if (r() < 0.5) p.set(5, y + 1, d); } // glyphs
  p.rect(1, H - 3, W - 2, H - 1, d); p.rect(1, H - 3, W - 2, H - 3, m);
  return p.outlined();
}

function totem(r: Rnd): Pix {
  const paint: RGB = pick(r, [[190, 60, 50], [60, 110, 170], [230, 180, 60]] as RGB[]);
  const W = 14, H = 34;
  const p = new Pix(W, H);
  p.rect(3, 4, 10, H - 1, WOOD.W); p.rect(3, 4, 4, H - 1, WOOD.w); p.rect(9, 4, 10, H - 1, WOOD.d);
  // stacked carved faces
  for (let k = 0; k < 3; k++) {
    const y = 6 + k * 9;
    p.rect(5, y, 6, y + 1, OUTLINE); p.rect(8, y, 9, y + 1, OUTLINE);
    p.rect(5, y + 4, 8, y + 5, k === 1 ? paint : OUTLINE);
    p.rect(3, y + 7, 10, y + 7, paint);
  }
  // wings / horns on top
  p.rect(0, 2, 3, 4, paint); p.rect(10, 2, 13, 4, paint); p.rect(5, 0, 8, 3, WOOD.w);
  return p.outlined();
}


/**
 * Let a building go to ruin: holes in the roof showing bare rafters, boarded-up windows, the door
 * gone, cracks, and weeds and ivy taking over. Works on any finished building sprite.
 */
function dilapidate(p: Pix, r: Rnd): Pix {
  const W = p.w, H = p.h;
  const dark: RGB = [34, 26, 26], rafter: RGB = [110, 76, 48], board: RGB = [140, 104, 66];
  // roof holes with rafters
  const holes = 2 + Math.floor(r() * 2);
  for (let k = 0; k < holes; k++) {
    const cx = 6 + Math.floor(r() * (W - 12)), cy = 8 + Math.floor(r() * Math.max(1, H * 0.35)), rw = 3 + Math.floor(r() * 4), rh = 2 + Math.floor(r() * 3);
    for (let y = -rh; y <= rh; y++) for (let x = -rw; x <= rw; x++) {
      if ((x / (rw + 0.5)) ** 2 + (y / (rh + 0.5)) ** 2 + (r() - 0.5) * 0.3 > 1 || !p.alpha(cx + x, cy + y)) continue;
      p.set(cx + x, cy + y, (cx + x) % 4 === 0 ? rafter : dark);
    }
  }
  // boarded windows: find the glass and nail planks across it
  const glass = (x: number, y: number) => { const i = (y * W + x) * 4; return p.data[i + 3] && p.data[i + 2] > 120 && p.data[i + 2] > p.data[i] + 40 && p.data[i + 2] > p.data[i + 1] + 15; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (glass(x, y)) p.set(x, y, (y % 3 === 0) ? board : (x + y) % 5 === 0 ? [100, 74, 48] : dark);
  // the door is gone: darkness behind the frame
  for (let y = Math.floor(H * 0.6); y < H - 2; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const c = [p.data[i], p.data[i + 1], p.data[i + 2]];
    if (p.data[i + 3] && Math.abs(c[0] - 128) < 18 && Math.abs(c[1] - 82) < 16 && Math.abs(c[2] - 50) < 14) p.set(x, y, dark);
  }
  // weeds, nettles and ivy everywhere at the foot and climbing up
  for (let x = 1; x < W - 1; x++) {
    const hgt = Math.floor(r() * 6) + ((x * 7) % 5 === 0 ? 8 : 0);
    for (let k = 0; k < hgt; k++) if (p.alpha(x, H - 2 - k)) p.set(x, H - 2 - k, (x + k) % 3 ? [78, 112, 52] : [110, 146, 66]);
  }
  for (let k = 0; k < 4; k++) {
    const x0 = Math.floor(r() * W), len = 6 + Math.floor(r() * 18);
    let x = x0;
    for (let y = H - 3; y > H - 3 - len; y--) { if (r() < 0.35) x += r() < 0.5 ? -1 : 1; if (p.alpha(x, y)) { p.set(x, y, [86, 120, 60]); if (r() < 0.5 && p.alpha(x + 1, y)) p.set(x + 1, y, [116, 150, 70]); } }
  }
  return p;
}

function brokenCart(): Pix {
  return strings([
    "...........WWW......",
    "..WWWWWWWW.www......",
    ".wwwwwwwwwkddd......",
    ".dddddddddd.........",
    "kddddddddddkk.......",
    "..kOk.....k..kkk....",
    "..kkk.......kOOOk...",
    "............kOkOk...",
    ".............kkk....",
  ], { ...WOOD, O: [150, 110, 70] });
}

function debris(r: Rnd): Pix {
  const p = new Pix(22, 10);
  for (let k = 0; k < 5; k++) {
    const x = ri(r, 0, 14), y = ri(r, 2, 8), len = ri(r, 5, 8), slope = r() < 0.5 ? 0 : 1;
    for (let i = 0; i < len; i++) { p.set(x + i, y - Math.floor(i * slope / 3), WOOD.W); p.set(x + i, y + 1 - Math.floor(i * slope / 3), WOOD.d); }
  }
  // a broken barrel on its side
  p.rect(14, 3, 20, 8, WOOD.W); p.rect(14, 3, 14, 8, WOOD.k); p.rect(17, 3, 17, 8, WOOD.k); p.rect(18, 3, 20, 5, [0, 0, 0]);
  for (let y = 3; y <= 5; y++) for (let x = 18; x <= 20; x++) p.clear(x, y);
  p.set(2, 9, [96, 126, 66]); p.set(10, 9, [96, 126, 66]);
  return p.outlined();
}

// ------------------------------------------------------------------ homesteads
/** Small lean-to shed with a plank door and tools. */
function shed(r: Rnd, theme: Theme, region: string): Pix {
  const sp = randomSpec(r, theme, 2, 1, region);
  const roofT = sp.roof === 'flat' ? sp.roofTint : sp.roofTint;
  const W = 30, H = 26;
  const p = new Pix(W, H);
  const wood: RGB = pick(r, [[150, 104, 66], [130, 92, 60], [168, 118, 74]] as RGB[]);
  // mono-pitch roof sloping to the front
  for (let y = 0; y < 9; y++) for (let x = 0; x < W; x++) {
    let c = mix(lt(roofT, 24), dk(roofT, 0.8), y / 9);
    if (y % 3 === 2) c = dk(c, 0.8);
    p.set(x, y, c);
  }
  for (let x = 0; x < W; x++) p.set(x, 8, dk(roofT, 0.5));
  for (let y = 9; y < H; y++) for (let x = 1; x < W - 1; x++) {
    let c = (x % 5 === 0) ? dk(wood, 0.75) : wood;
    if (x > W - 5) c = dk(c, 0.75);
    p.set(x, y, c);
  }
  p.rect(4, 12, 13, H - 1, dk(wood, 0.62)); p.rect(5, 13, 12, H - 1, dk(wood, 0.85)); // door
  for (let y = 13; y < H; y += 4) p.rect(5, y, 12, y, dk(wood, 0.6));
  p.set(11, 19, [200, 170, 80]);
  // a rake and a scythe leaning on it
  p.rect(19, 10, 19, H - 1, WOOD.d); p.rect(17, 10, 21, 10, [150, 150, 160]);
  p.rect(24, 12, 24, H - 1, WOOD.d); p.rect(22, 11, 25, 11, [180, 184, 194]); p.set(21, 12, [180, 184, 194]);
  return p.outlined();
}

function laundry(r: Rnd): Pix {
  const p = new Pix(30, 20);
  p.rect(1, 2, 1, 19, WOOD.d); p.rect(28, 2, 28, 19, WOOD.d);
  for (let x = 1; x <= 28; x++) p.set(x, 3 + Math.round(Math.sin(((x - 1) / 27) * Math.PI) * 2), [200, 196, 186]);
  const cloth: RGB[] = [[236, 232, 222], [110, 150, 196], [200, 90, 80], [230, 200, 110], [150, 180, 130]];
  let x = 4;
  while (x < 25) {
    const w = ri(r, 3, 6), h = ri(r, 5, 9), c = pick(r, cloth);
    const y0 = 4 + Math.round(Math.sin(((x + w / 2 - 1) / 27) * Math.PI) * 2);
    p.rect(x, y0, x + w - 1, y0 + h, c); p.rect(x + w - 1, y0, x + w - 1, y0 + h, dk(c, 0.8)); p.rect(x, y0, x + w - 1, y0, lt(c, 20));
    x += w + ri(r, 1, 2);
  }
  return p.outlined();
}

function chopBlock(): Pix {
  return strings([
    "........ss..",
    ".......sS...",
    "......dS....",
    ".....d......",
    "..WwwwwwW...",
    ".WwoOoOowW..",
    ".WkwwwwwkW..",
    ".WWdWWdWWW.o",
    ".WWdWWdWWWoO",
    "..kkkkkkk..o",
  ], { ...WOOD, s: [200, 204, 214], S: [140, 144, 156], o: [214, 170, 110], O: [176, 128, 78] });
}

function wheelbarrow(): Pix {
  return strings([
    "..ggggggg.......",
    ".gGGGGGGGgddd...",
    ".gwwwwwwwg...dd.",
    "..ggggggg.......",
    "...k..kkk.......",
    "..kOk.k.........",
    "..kkk...........",
  ], { g: [110, 104, 100], G: [196, 160, 86], w: [150, 104, 66], d: WOOD.d, k: [60, 46, 36], O: [150, 110, 70] });
}

function beehive(): Pix {
  return strings([
    "...yYYy...",
    "..yYyyYy..",
    ".YyyYYyyY.",
    ".kkkkkkkk.",
    ".yYyyYyyY.",
    ".YyyYYyyY.",
    ".kkkkkkkk.",
    ".yYyk.yyY.",
    ".dd....dd.",
    ".d......d.",
  ], { y: [226, 190, 100], Y: [196, 156, 74], k: [150, 110, 50], d: WOOD.d });
}

function coop(r: Rnd): Pix {
  const roofT: RGB = pick(r, [[168, 60, 56], [112, 78, 54], [96, 84, 80]] as RGB[]);
  const p = new Pix(20, 20);
  for (let y = 0; y < 7; y++) { const hw = 3 + y * 1.1; for (let x = Math.floor(10 - hw); x <= Math.ceil(9 + hw); x++) p.set(x, y, x < 10 ? lt(roofT, 16) : roofT); }
  p.rect(3, 7, 16, 16, WOOD.W); for (let x = 3; x <= 16; x += 3) p.rect(x, 7, x, 16, WOOD.d);
  p.rect(8, 11, 11, 16, [40, 30, 28]);
  p.rect(4, 17, 4, 19, WOOD.d); p.rect(15, 17, 15, 19, WOOD.d);
  // ramp
  for (let k = 0; k < 4; k++) p.set(12 + k, 16 + k, WOOD.w);
  return p.outlined();
}

function tools(): Pix {
  return strings([
    "sss.....S.",
    "..d....SS.",
    "..d...d...",
    "..d..d..w.",
    "..d.d...w.",
    "..dd....w.",
    "..d.....w.",
    "kkkkkkkkkk",
  ], { s: [180, 184, 194], S: [200, 204, 214], d: WOOD.d, w: WOOD.W, k: [90, 70, 50] });
}

// ------------------------------------------------------------------ places to explore
function pillar(r: Rnd, theme: string): Pix {
  const sand = theme === 'sand';
  const l: RGB = sand ? [236, 212, 160] : [200, 198, 204], m: RGB = sand ? [206, 176, 124] : [164, 160, 170], d: RGB = sand ? [156, 124, 86] : [118, 114, 128];
  const H = ri(r, 14, 34), broken = r() < 0.7;
  const p = new Pix(14, H);
  p.rect(1, H - 4, 12, H - 1, m); p.rect(1, H - 4, 12, H - 4, l);
  for (let y = 4; y < H - 4; y++) for (let x = 3; x <= 10; x++) p.set(x, y, x < 5 ? l : x > 8 ? d : (x === 7 ? d : m));
  if (broken) for (let x = 3; x <= 10; x++) for (let y = 4; y < 4 + ((x * 5) % 4) + 1; y++) p.clear(x, y);
  else { p.rect(1, 0, 12, 3, m); p.rect(1, 0, 12, 0, l); }
  for (let i = 0; i < 4; i++) { const x = ri(r, 3, 10), y = ri(r, H - 10, H - 2); if (p.alpha(x, y)) p.set(x, y, [107, 134, 81]); }
  return p.outlined();
}

function chest(r: Rnd): Pix {
  const old = r() < 0.5;
  const wood: RGB = old ? [120, 84, 56] : [160, 100, 56], band: RGB = old ? [110, 104, 100] : [220, 180, 70];
  return strings([
    ".wwwwwwwwwww.",
    "wWWWWWWWWWWWw",
    "bbbbbbbbbbbbb",
    "wWWWWyyWWWWWd",
    "wWWWWykWWWWWd",
    "bbbbbbbbbbbbb",
    "wWWWWWWWWWWWd",
    "ddddddddddddd",
  ], { w: lt(wood, 30), W: wood, d: dk(wood, 0.6), b: band, y: [250, 220, 100], k: [40, 30, 20] });
}

/** Sharpened stakes of uneven height, bark-shaded, bound by two rope/plank bands. */
function stakes(p: Pix, x0: number, x1: number, yTop: number, yBot: number, seed: number): void {
  for (let x = x0; x <= x1; x += 3) {
    const top = yTop + ((x * 7 + seed) % 4);
    const c: RGB = (x * 5 + seed) % 3 === 0 ? [140, 98, 60] : [122, 84, 52];
    for (let y = top; y <= yBot; y++) {
      p.set(x, y, lt(c, 22)); p.set(x + 1, y, c); p.set(x + 2, y, dk(c, 0.72));
      if ((y * 3 + x) % 9 === 0) p.set(x + 1, y, dk(c, 0.8)); // bark
    }
    // pointed tip
    p.set(x, top, [0, 0, 0], 0); p.set(x + 2, top, [0, 0, 0], 0); p.set(x + 1, top - 1, [196, 160, 110]);
    p.set(x + 1, top, [176, 132, 86]);
  }
  for (const by of [yTop + 8, yBot - 5]) for (let x = x0; x <= x1 + 2; x++) { p.set(x, by, [92, 64, 42]); p.set(x, by + 1, [70, 48, 32]); }
}

function palisade(tiles: number): Pix {
  const W = tiles * 16 + 2, H = 30;
  const p = new Pix(W, H);
  stakes(p, 0, W - 3, 2, H - 1, tiles * 3);
  return p.outlined();
}

function palisadeV(tiles: number): Pix {
  // a north-south run: the stakes seen one behind another, tops in a ragged line
  const W = 10, H = tiles * 16 + 16;
  const p = new Pix(W, H);
  for (let y = 0; y < H - 14; y += 3) {
    const c: RGB = (y * 5) % 3 === 0 ? [140, 98, 60] : [122, 84, 52];
    for (let x = 1; x < W - 1; x++) p.set(x, y + 2, x < 3 ? lt(c, 22) : x > W - 4 ? dk(c, 0.72) : c);
    p.set(1 + (y % 4), y + 1, [196, 160, 110]); p.set(2 + (y % 4), y + 1, [176, 132, 86]);
  }
  stakes(p, 0, W - 3, H - 16, H - 1, tiles);
  return p.outlined();
}

// ------------------------------------------------------------------ bandit camp
const BANDIT_RED: RGB = [150, 40, 44];

function gateArch(): Pix {
  const W = 50, H = 46;
  const p = new Pix(W, H);
  for (const x of [1, W - 6]) { p.rect(x, 8, x + 4, H - 1, [110, 74, 46]); p.rect(x, 8, x, H - 1, [150, 104, 64]); p.rect(x + 4, 8, x + 4, H - 1, [80, 54, 34]); }
  p.rect(0, 5, W - 1, 10, [126, 86, 54]); p.rect(0, 5, W - 1, 5, [170, 122, 76]); p.rect(0, 10, W - 1, 10, [80, 54, 34]);
  for (const x of [6, W - 8]) p.rect(x, 2, x + 1, 4, [126, 86, 54]); // pegs
  // ragged red cloth with crossed blades
  for (let y = 11; y < 24; y++) for (let x = 19; x < 31; x++) { if (y > 20 && (x + y) % 3 === 0) continue; p.set(x, y, x < 22 ? lt(BANDIT_RED, 20) : BANDIT_RED); }
  for (let k = 0; k < 7; k++) { p.set(22 + k, 13 + k, [230, 226, 220]); p.set(28 - k, 13 + k, [230, 226, 220]); }
  // rope lashings
  for (const x of [3, W - 4]) { p.set(x - 1, 11, [200, 180, 130]); p.set(x, 12, [200, 180, 130]); p.set(x + 1, 11, [200, 180, 130]); }
  return p.outlined();
}

function torch(): Pix {
  return strings([
    "..Y..",
    ".YOY.",
    ".ORO.",
    "..R..",
    ".kkk.",
    "..d..",
    "..d..",
    "..W..",
    "..d..",
    "..d..",
    "..W..",
    "..d..",
    "..d..",
    ".ddd.",
  ], { ...WOOD, Y: [255, 230, 120], O: [250, 150, 50], R: [220, 70, 40], k: [60, 50, 50] });
}

function lookout(): Pix {
  const W = 36, H = 66;
  const p = new Pix(W, H);
  // stilts and cross bracing
  for (const x of [3, W - 6]) { p.rect(x, 22, x + 2, H - 1, [110, 74, 46]); p.rect(x, 22, x, H - 1, [150, 104, 64]); }
  for (let k = 0; k < 24; k++) { p.set(5 + k, 28 + k, [92, 62, 40]); p.set(W - 7 - k, 28 + k, [92, 62, 40]); }
  // platform with plank walls
  p.rect(0, 16, W - 1, 28, [140, 98, 60]);
  for (let x = 0; x < W; x += 4) p.rect(x, 16, x, 28, [100, 68, 42]);
  p.rect(0, 28, W - 1, 29, [80, 54, 34]); p.rect(0, 16, W - 1, 16, [180, 132, 84]);
  // the lookout himself
  p.rect(15, 9, 20, 15, [70, 60, 56]); p.rect(16, 6, 19, 9, [214, 170, 130]); p.rect(15, 5, 20, 6, [60, 40, 40]);
  // red canvas roof
  for (let y = 0; y < 7; y++) for (let x = 2 + Math.round(y * -0.3); x < W - 2; x++) p.set(x, y, y === 0 ? lt(BANDIT_RED, 30) : (x + y) % 5 === 0 ? dk(BANDIT_RED, 0.8) : BANDIT_RED);
  for (const x of [2, W - 3]) p.rect(x, 7, x, 16, [110, 74, 46]);
  // ladder
  for (let y = 30; y < H; y++) { p.set(W - 13, y, [150, 110, 70]); p.set(W - 9, y, [150, 110, 70]); if (y % 4 === 0) p.rect(W - 12, y, W - 10, y, [130, 92, 58]); }
  // torch on the corner
  p.rect(1, 12, 1, 16, [90, 60, 40]); p.set(1, 11, [250, 150, 50]); p.set(1, 10, [255, 230, 120]);
  return p.outlined();
}

function bonfire(): Pix {
  const W = 30, H = 26;
  const p = new Pix(W, H);
  // ring of stones
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2, x = Math.round(15 + Math.cos(a) * 12), y = Math.round(19 + Math.sin(a) * 5);
    p.rect(x - 1, y - 1, x + 1, y, [150, 146, 150]); p.set(x - 1, y - 1, [190, 186, 186]); p.set(x + 1, y, [96, 92, 100]);
  }
  // logs and flames
  for (let k = 0; k < 9; k++) { p.set(9 + k, 21 - (k >> 2), [110, 72, 44]); p.set(20 - k, 21 - (k >> 2), [90, 58, 36]); }
  const fl: [number, number, RGB][] = [];
  for (let y = 4; y < 20; y++) { const hw = Math.max(0, (y - 4) * 0.42 - (y > 16 ? (y - 16) * 0.8 : 0)); for (let x = Math.round(15 - hw); x <= Math.round(15 + hw); x++) fl.push([x, y, y < 9 ? [255, 236, 140] : Math.abs(x - 15) < hw * 0.45 ? [255, 210, 90] : y < 14 ? [250, 150, 50] : [220, 80, 40]]); }
  for (const [x, y, c] of fl) p.set(x, y, c);
  p.set(12, 2, [250, 150, 50]); p.set(18, 1, [255, 210, 90]); p.set(16, 0, [250, 150, 50]); // sparks
  // a spit on two forked sticks, a pot warming at the edge
  p.rect(3, 9, 3, 20, [90, 64, 44]); p.rect(26, 9, 26, 20, [90, 64, 44]); p.set(2, 8, [90, 64, 44]); p.set(4, 8, [90, 64, 44]); p.set(25, 8, [90, 64, 44]); p.set(27, 8, [90, 64, 44]);
  p.rect(3, 9, 26, 9, [120, 90, 60]);
  p.rect(23, 17, 28, 21, [56, 52, 58]); p.rect(23, 17, 28, 17, [110, 106, 112]); p.set(24, 18, [150, 146, 150]);
  return p.outlined();
}

function logSeat(): Pix {
  return strings([
    ".wwwwwwwwwwwo.",
    "wWWWWWWWWWWWoO",
    "wWdWWWWWdWWWOo",
    ".kkkkkkkkkkko.",
  ], { ...WOOD, o: [214, 170, 110], O: [176, 128, 78] });
}

function campTable(): Pix {
  return strings([
    "......r..g.....",
    "..yy.rRr.gg.bb.",
    "WWWWWWWWWWWWWWW",
    "wwwwwwwwwwwwwww",
    "dddddddddddddd.",
    ".d...........d.",
    ".d...........d.",
    ".d...........d.",
  ], { ...WOOD, r: [220, 60, 50], R: [180, 40, 40], g: [60, 130, 80], y: [240, 210, 120], b: [150, 110, 70] });
}

function hideRack(r: Rnd): Pix {
  const p = new Pix(30, 24);
  p.rect(1, 3, 2, 23, WOOD.d); p.rect(27, 3, 28, 23, WOOD.d); p.rect(0, 3, 29, 4, WOOD.W);
  const hides: RGB[] = [[196, 160, 120], [150, 100, 70], [220, 200, 170], [120, 80, 60]];
  let x = 4;
  while (x < 24) {
    const w = ri(r, 4, 6), c = pick(r, hides);
    for (let y = 5; y < 5 + ri(r, 9, 13); y++) for (let k = 0; k < w; k++) if (!(y > 13 && (k === 0 || k === w - 1))) p.set(x + k, y, k === 0 ? lt(c, 16) : k === w - 1 ? dk(c, 0.8) : c);
    x += w + 1;
  }
  return p.outlined();
}

function altar(): Pix {
  const p = new Pix(28, 18);
  const l: RGB = [200, 198, 204], m: RGB = [160, 156, 166], d: RGB = [118, 114, 128];
  p.rect(0, 10, 27, 17, m); p.rect(0, 10, 27, 10, l); p.rect(24, 10, 27, 17, d);
  p.rect(3, 4, 24, 10, m); p.rect(3, 4, 24, 4, l); p.rect(21, 4, 24, 10, d);
  // carved runes, glowing faintly
  for (const x of [7, 11, 15, 19]) { p.set(x, 7, [120, 200, 230]); p.set(x + 1, 6, [120, 200, 230]); }
  // offerings: candle stubs
  p.rect(6, 1, 6, 3, [236, 230, 210]); p.set(6, 0, [255, 210, 90]); p.rect(20, 1, 20, 3, [236, 230, 210]); p.set(20, 0, [255, 210, 90]);
  for (const [x, y] of [[2, 15], [12, 16], [22, 13]]) p.set(x, y, [107, 134, 81]);
  return p.outlined();
}

/** Village notice board: a little roof over pinned notices. */
function board(r: Rnd): Pix {
  const p = new Pix(18, 26);
  p.rect(2, 6, 3, 25, WOOD.d); p.rect(14, 6, 15, 25, WOOD.d);
  for (let y = 0; y < 5; y++) { const hw = 6 + y * 0.8; for (let x = Math.floor(8.5 - hw); x <= Math.ceil(8.5 + hw); x++) p.set(x, y, y === 0 ? [150, 104, 62] : x < 9 ? [130, 90, 56] : [104, 70, 44]); }
  p.rect(1, 6, 16, 16, WOOD.W); p.rect(1, 6, 16, 6, WOOD.w); p.rect(1, 16, 16, 16, WOOD.d);
  const paper: RGB[] = [[240, 236, 220], [230, 220, 190], [250, 246, 236]];
  for (const [x, y, w, h] of [[3, 8, 4, 5], [8, 7, 3, 4], [12, 9, 3, 5], [8, 12, 3, 3]]) {
    const c = pick(r, paper);
    p.rect(x, y, x + w - 1, y + h - 1, c); p.set(x + 1, y, [190, 50, 50]);
    for (let yy = y + 1; yy < y + h; yy += 2) p.rect(x, yy, x + w - 2, yy, dk(c, 0.75));
  }
  return p.outlined();
}

/** Round stone fountain with a jet of water, for a town square. */
function fountain(): Pix {
  const W = 34, H = 30;
  const p = new Pix(W, H);
  const st: RGB[] = [[206, 200, 192], [168, 162, 158], [126, 122, 124]];
  for (let y = 12; y < H; y++) for (let x = 0; x < W; x++) {
    const nx = (x + 0.5 - W / 2) / (W / 2), ny = (y + 0.5 - 21) / 8.5;
    if (nx * nx + ny * ny > 1) continue;
    const inner = (nx / 0.82) ** 2 + ((y + 0.5 - 20) / 6.5) ** 2 <= 1;
    if (inner) { p.set(x, y, (x + y) % 5 === 0 ? [120, 180, 230] : y < 17 ? [70, 130, 200] : [52, 104, 176]); continue; }
    p.set(x, y, y > 25 ? st[2] : nx < -0.5 ? st[0] : nx > 0.5 ? st[2] : st[1]);
  }
  // central pillar and bowl
  p.rect(15, 5, 18, 19, st[1]); p.rect(15, 5, 15, 19, st[0]); p.rect(18, 5, 18, 19, st[2]);
  p.rect(11, 4, 22, 6, st[1]); p.rect(11, 4, 22, 4, st[0]);
  // water jet falling both ways
  for (let k = 0; k < 6; k++) { p.set(16, 3 - Math.min(3, k), [200, 230, 255]); p.set(10 - Math.floor(k / 2), 6 + k, [170, 214, 250]); p.set(23 + Math.floor(k / 2), 6 + k, [170, 214, 250]); }
  p.set(17, 0, [240, 250, 255]);
  return p.outlined();
}

function tombstone(r: Rnd): Pix {
  const p = new Pix(12, 16);
  const tone: RGB[] = [[170, 168, 176], [140, 138, 148], [104, 100, 112]];
  if (r() < 0.5) { // rounded headstone
    for (let y = 0; y < 14; y++) for (let x = 1; x < 11; x++) { if (y < 3 && Math.hypot(x - 5.5, y - 3) > 4.6) continue; p.set(x, y, x < 3 ? tone[0] : x > 8 ? tone[2] : tone[1]); }
    p.rect(4, 5, 7, 5, tone[2]); p.rect(4, 8, 7, 8, tone[2]);
  } else { // cross
    p.rect(5, 0, 6, 13, tone[1]); p.rect(2, 3, 9, 4, tone[1]); p.set(5, 0, tone[0]); p.rect(2, 3, 2, 4, tone[0]);
  }
  p.rect(0, 13, 11, 15, [96, 120, 72]);
  return p.outlined();
}


// ------------------------------------------------------------------ curved fortifications
/**
 * One stake of a palisade: a sharpened log with bark shading lit from the left, two lashings at
 * fixed heights above its foot (so neighbouring stakes join into bands that follow the curve).
 */
function stakeWood(v: number, flags: number): Pix {
  const r = mulberry32(v * 7919 + 13);
  if (flags & 1) { // fallen: lying in the grass
    const len = 12 + Math.floor(r() * 6);
    const p = new Pix(len, 4);
    const c: RGB = pick(r, [[134, 94, 58], [118, 82, 52], [146, 104, 64]] as RGB[]);
    for (let x = 0; x < len; x++) { p.set(x, 0, lt(c, 18)); p.set(x, 1, c); p.set(x, 2, dk(c, 0.75)); }
    p.set(len - 1, 0, [0, 0, 0], 0); p.set(len - 1, 2, [0, 0, 0], 0); p.set(len - 1, 1, [196, 160, 110]);
    for (let x = 1; x < len; x += 5) p.set(x, 3, [84, 124, 62]);
    return p.outlined();
  }
  const w = 3 + (r() < 0.45 ? 1 : 0);
  const h = 17 + Math.floor(r() * 5) + (flags & 4 ? 5 : 0);
  const p = new Pix(w + 2, h);
  const base: RGB = pick(r, [[134, 94, 58], [118, 82, 52], [146, 104, 64], [126, 92, 60], [110, 80, 54]] as RGB[]);
  const lean = flags & 2 ? (r() < 0.5 ? -1 : 1) : 0;
  for (let y = 0; y < h; y++) {
    const off = lean && y < h * 0.55 ? lean * (y < h * 0.3 ? 2 : 1) : 0;
    for (let k = 0; k < w; k++) {
      let c: RGB = k === 0 ? lt(base, 20) : k === w - 1 ? dk(base, 0.7) : base;
      if (hh(k, y, v) < 0.12) c = dk(c, 0.85); // bark
      if (y >= h - 2) c = dk(c, 0.72); // damp foot
      p.set(1 + k + off, y, c);
    }
  }
  // pointed, pale-cut tip
  for (let k = 0; k < w; k++) p.set(1 + k + (lean ? lean * 2 : 0), 0, [0, 0, 0], 0);
  p.set(1 + Math.floor(w / 2) + (lean ? lean * 2 : 0), 0, [200, 166, 116]);
  p.set(1 + (lean ? lean * 2 : 0), 1, [180, 142, 96]);
  // lashings
  for (const by of [h - 6, h - 14]) for (let k = 0; k < w + 2; k++) { p.set(k, by, [74, 54, 36]); p.set(k, by + 1, [58, 42, 30]); }
  return p.outlined();
}

/** One block of a curved stone curtain wall: face, walkway lip, and every other one a merlon. */
function stakeStone(v: number, flags: number): Pix {
  const w = 6, merlon = v % 2 === 0, h = 30 + (merlon ? 5 : 0);
  const p = new Pix(w, h);
  const S: RGB[] = [[204, 198, 190], [170, 164, 160], [134, 130, 132], [100, 96, 104]];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const yy = y - (merlon ? 0 : 0);
      let c = S[1];
      if (y < (merlon ? 5 : 0)) c = x === 0 ? S[0] : x === w - 1 ? S[2] : S[1];          // merlon
      else if (y < (merlon ? 9 : 4)) c = y === (merlon ? 5 : 0) ? S[0] : [214, 206, 192]; // walkway seen from above
      else {
        const row = Math.floor((yy + (v % 3)) / 5);
        c = hh(Math.floor((x + row * 3 + v) / 4), row, 77) < 0.5 ? S[1] : [176, 168, 160];
        if ((yy + (v % 3)) % 5 === 4) c = S[3];
        if (x === w - 1) c = dk(c, 0.82);
        if (y > h - 4) c = dk(c, 0.75);
        if (hh(x, y, v + 9) < 0.03) c = [107, 134, 81]; // moss in the joints
      }
      p.set(x, y, c);
    }
  if (v % 7 === 3) { p.set(2, 16, S[3]); p.set(2, 17, S[3]); p.set(3, 16, S[3]); } // arrow slit
  void flags;
  return p;
}

// ------------------------------------------------------------------ bandit camp furniture
function commandTent(r: Rnd): Pix {
  const W = 50, H = 38;
  const p = new Pix(W, H);
  const cloth: RGB = pick(r, [[150, 40, 44], [110, 70, 56], [96, 84, 72]] as RGB[]);
  const trim: RGB = [214, 186, 120];
  // ridge tent seen at an angle: big roof, a front gable with the flap open
  for (let y = 6; y < H; y++)
    for (let x = 0; x < W; x++) {
      const roofEdge = 6 + Math.abs(x - 25) * 0.45;
      if (y < roofEdge && y < 22) continue;
      if (y < 22) { // roof planes
        let c: RGB = x < 25 ? lt(cloth, 14) : dk(cloth, 0.8);
        if ((x + Math.floor(y / 2)) % 9 === 0) c = dk(c, 0.85);
        p.set(x, y, c);
      } else if (x >= 3 && x <= W - 4) { // walls
        let c: RGB = x < 25 ? dk(cloth, 0.92) : dk(cloth, 0.72);
        if (y === 22) c = trim;
        p.set(x, y, c);
      }
    }
  // front gable with the opening glowing from a lamp inside
  for (let y = 12; y < H; y++) { const hw = (y - 12) * 0.55; for (let x = Math.floor(25 - hw); x <= Math.ceil(24 + hw); x++) p.set(x, y, y > 26 ? [250, 170, 70] : y > 20 ? [200, 110, 50] : [70, 40, 36]); }
  for (let y = 12; y < H; y++) { const hw = (y - 12) * 0.55; p.set(Math.floor(25 - hw) - 1, y, trim); p.set(Math.ceil(24 + hw) + 1, y, dk(trim, 0.7)); }
  // poles and a pennant
  p.rect(24, 0, 25, 7, [96, 62, 40]); p.rect(26, 0, 31, 3, cloth); p.rect(26, 4, 28, 4, cloth);
  return p.outlined();
}

function sacks(r: Rnd): Pix {
  const p = new Pix(18, 12);
  const sack = (cx: number, cy: number, rw: number, rhh: number) => {
    const c: RGB = pick(r, [[196, 172, 124], [176, 150, 104], [210, 190, 140]] as RGB[]);
    for (let y = -rhh; y <= rhh; y++) for (let x = -rw; x <= rw; x++) if ((x / rw) ** 2 + (y / rhh) ** 2 <= 1) p.set(cx + x, cy + y, x + y < -1 ? lt(c, 18) : x + y > 2 ? dk(c, 0.78) : c);
    p.set(cx, cy - rhh - 1, dk(c, 0.7)); p.set(cx - 1, cy - rhh, dk(c, 0.6));
  };
  sack(5, 7, 4, 4); sack(12, 8, 4, 3); sack(9, 4, 3, 3);
  return p.outlined();
}

function workbench(r: Rnd): Pix {
  return strings([
    "....s........k.",
    "...sS..ddd..kk.",
    "WWWWWWWWWWWWWWW",
    "wwwwwwwwwwwwwww",
    "d.d.........d.d",
    "d.d..oOo....d.d",
    "d.d..OoO....d.d",
    "d.d.........d.d",
  ], { ...WOOD, s: [200, 204, 214], S: [140, 144, 156], k: [70, 60, 60], o: [214, 170, 110], O: [176, 128, 78] });
  void r;
}

function cage(r: Rnd): Pix {
  const p = new Pix(16, 18);
  p.rect(0, 0, 15, 1, WOOD.W); p.rect(0, 16, 15, 17, WOOD.d);
  for (let x = 0; x < 16; x += 3) p.rect(x, 2, x, 15, x % 6 ? [96, 92, 100] : WOOD.d);
  // something (someone?) inside
  if (r() < 0.5) { p.rect(6, 9, 9, 15, [170, 120, 90]); p.rect(6, 6, 9, 9, [220, 180, 140]); }
  else { p.rect(5, 12, 10, 15, [120, 100, 80]); p.set(10, 11, [120, 100, 80]); }
  for (let x = 0; x < 16; x += 3) p.rect(x, 2, x, 15, x % 6 ? [110, 106, 116] : WOOD.d);
  return p.outlined();
}

function leanTo(r: Rnd): Pix {
  const W = 30, H = 22;
  const p = new Pix(W, H);
  const roof: RGB = pick(r, [[120, 100, 70], [96, 110, 70], [140, 110, 80]] as RGB[]);
  for (let y = 0; y < 10; y++) for (let x = 0; x < W; x++) { let c: RGB = mix(lt(roof, 20), dk(roof, 0.8), y / 10); if ((x * 3 + y) % 7 === 0) c = dk(c, 0.8); p.set(x, y, c); }
  p.rect(0, 9, W - 1, 9, dk(roof, 0.5));
  for (const x of [2, W - 4]) p.rect(x, 10, x + 1, H - 1, WOOD.d);
  p.rect(4, 14, W - 6, H - 1, [60, 48, 40]);
  p.rect(6, 17, 12, H - 1, [176, 128, 78]); p.rect(15, 18, 22, H - 1, [196, 172, 124]); // crates and a sack in the dry
  return p.outlined();
}

function meatRack(r: Rnd): Pix {
  const p = new Pix(22, 20);
  p.rect(1, 2, 2, 19, WOOD.d); p.rect(19, 2, 20, 19, WOOD.d); p.rect(0, 2, 21, 3, WOOD.W);
  for (let x = 4; x < 18; x += 4) { const len = 5 + Math.floor(r() * 4); p.rect(x, 4, x + 1, 4 + len, [150, 60, 50]); p.set(x, 4 + len, [110, 40, 36]); p.set(x + 1, 5, [214, 120, 100]); }
  return p.outlined();
}

// ------------------------------------------------------------------ registry
export class BuildingSprites {
  private cache = new Map<string, HTMLCanvasElement>();
  private metas = new Map<string, SpriteMeta>();

  /** Window rectangles and chimney tops of a structure's sprite. */
  meta(s: Structure): SpriteMeta {
    this.get(s);
    return this.metas.get(this.key(s))!;
  }

  private key(s: Structure): string {
    if (s.model) return `${s.kind}:${s.w}x${s.h}:m${s.model.seed}:${s.model.angle.toFixed(3)}:${s.ruined ? 'R' : ''}`;
    return `${s.kind}:${s.w}x${s.h}:${s.variant}:${s.theme ?? ''}:${s.form ?? ''}:${s.ruined ? 'R' : ''}:${s.trade ?? ''}`;
  }

  private stakes = new Map<number, HTMLCanvasElement>();
  /** Sprite for one post of a curved palisade or stone wall. */
  stake(kind: number, variant: number, flags: number): HTMLCanvasElement {
    const key = kind * 100000 + (variant % 64) * 16 + (flags & 7);
    let c = this.stakes.get(key);
    if (!c) { c = (kind === 1 ? stakeStone(variant % 64, flags) : stakeWood(variant % 64, flags)).toCanvas(); this.stakes.set(key, c); }
    return c;
  }

  get(s: Structure): HTMLCanvasElement {
    const key = this.key(s);
    let c = this.cache.get(key);
    if (c) return c;
    const r = mulberry32(s.variant * 7919 + s.kind.length * 131 + s.w * 17 + s.h);
    collect = { windows: [], chimneys: [] };
    const [themeName, region = ''] = (s.theme ?? 'meadow').split('|');
    const theme = (THEMES[themeName as Theme] ? themeName : 'meadow') as Theme;
    let p: Pix;
    if (s.model) {
      try {
        const out = renderModel(s.model);
        if (s.kind !== 'stall' && s.kind !== 'tent') collect.windows.push(...out.windows);
        collect.chimneys.push(...out.chimneys);
        p = out.pix.outlined();
      } catch (e) {
        // a broken model must never stall the map: draw nothing rather than stop painting
        console.warn('building render failed', s.kind, e);
        p = new Pix(1, 1);
      }
    } else switch (s.kind) {
      case 'house': {
        const sp = randomSpec(r, theme, s.w, s.h, region);
        if (sp.roof === 'flat') { p = house(r, sp); break; }
        if (s.form === 'L' || s.form === 'R') p = lHouse(r, sp, s.form === 'L');
        else if (s.form) p = endHouse(r, sp, s.form === 'endL' ? 'left' : s.form === 'endR' ? 'right' : 'front', s.form === 'end' ? 0 : 9);
        else p = house(r, sp);
        break;
      }
      case 'inn': {
        const sp = randomSpec(r, theme, s.w, s.h, region);
        Object.assign(sp, { storeys: 2, form: sp.roof === 'flat' ? 'side' : 'cross', sign: 'mug', porch: true, lantern: true });
        p = house(r, sp);
        break;
      }
      case 'smithy': p = smithy(r, theme); break;
      case 'shop': p = shop(r, theme, region, s.w, s.h, s.trade); break;
      case 'fountain': p = fountain(); break;
      case 'chapel': p = chapel(r, theme); break;
      case 'barn': p = barn(r, theme); break;
      case 'castle': p = bigCastle(r); break;
      case 'tower': p = tower(false); break;
      case 'darktower': p = tower(true); break;
      case 'ruins': p = ruins(r); break;
      case 'cave': p = cave(); break;
      case 'well': p = well(); break;
      case 'statue': p = statue(); break;
      case 'windmill': p = windmill(); break;
      case 'lighthouse': p = lighthouse(); break;
      case 'tent': p = themeName === 'military' ? militaryTent(r) : themeName === 'bandit' ? banditTent(r, s.w) : tent(r); break;
      case 'wall': p = curtainWall(s.w); break;
      case 'wallv': p = curtainWallV(s.h); break;
      case 'watchtower': p = watchtower(r); break;
      case 'guardhouse': p = guardhouse(r, theme, region); break;
      case 'wagon': p = wagon(r); break;
      case 'weaponrack': p = weaponRack(); break;
      case 'target': p = target(); break;
      case 'banner': p = themeName === 'bandit' ? banditBanner() : banner(r); break;
      case 'menhir': p = menhir(r, themeName); break;
      case 'shrine': p = shrine(r); break;
      case 'cairn': p = cairn(r, s.w > 1); break;
      case 'obelisk': p = obelisk(r, s.variant % 2 === 1); break;
      case 'totem': p = totem(r); break;
      case 'oldoak': p = ancientOak(r); break;
      case 'shed': p = shed(r, theme, region); break;
      case 'laundry': p = laundry(r); break;
      case 'chopblock': p = chopBlock(); break;
      case 'wheelbarrow': p = wheelbarrow(); break;
      case 'beehive': p = beehive(); break;
      case 'coop': p = coop(r); break;
      case 'tools': p = tools(); break;
      case 'pillar': p = pillar(r, themeName); break;
      case 'chest': p = chest(r); break;
      case 'palisade': p = palisade(s.w); break;
      case 'palisadev': p = palisadeV(s.h); break;
      case 'altar': p = altar(); break;
      case 'tombstone': p = tombstone(r); break;
      case 'board': p = board(r); break;
      case 'brokencart': p = brokenCart(); break;
      case 'commandtent': p = commandTent(r); break;
      case 'sacks': p = sacks(r); break;
      case 'workbench': p = workbench(r); break;
      case 'cage': p = cage(r); break;
      case 'leanto': p = leanTo(r); break;
      case 'meatrack': p = meatRack(r); break;
      case 'debris': p = debris(r); break;
      case 'gatearch': p = gateArch(); break;
      case 'torch': p = torch(); break;
      case 'lookout': p = lookout(); break;
      case 'bonfire': p = bonfire(); break;
      case 'logseat': p = logSeat(); break;
      case 'table': p = campTable(); break;
      case 'hiderack': p = hideRack(r); break;
      case 'campfire': p = campfire(); break;
      case 'stall': p = stall(r); break;
      case 'sign': p = sign(); break;
      case 'fence': p = fence(s.w, r); break;
      case 'boat': p = boat(r); break;
      case 'fishrack': p = fishRack(r); break;
      case 'nets': p = nets(r); break;
      case 'mine': p = mine(); break;
      case 'minecart': p = minecart(r); break;
      case 'ore': p = orePile(r); break;
      case 'stable': p = stable(r, theme); break;
      case 'sawmill': p = sawmill(r); break;
      case 'logpile': p = logPile(r); break;
      case 'scarecrow': p = scarecrow(r); break;
      case 'fencev': p = fenceV(s.h); break;
      default: p = prop(s.kind, r);
    }
    if (s.ruined) p = dilapidate(p, r);
    c = p.toCanvas();
    this.cache.set(key, c);
    // outlined sprites are shifted by one pixel
    const o = 1; // every sprite is outlined, which shifts it by one pixel
    this.metas.set(key, {
      w: c.width, h: c.height,
      windows: collect.windows.map(([x, y, w, h]) => [x + o, y + o, w, h] as [number, number, number, number]),
      chimneys: collect.chimneys.map(([x, y]) => [x + o, y + o] as [number, number]),
    });
    return c;
  }
}
