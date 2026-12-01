import { Noise2D } from '../world/noise';
import { hash2 } from '../world/rng';
import { Biome, Deco, Paving, RoadLine, Structure, World, biomeAt, decoAt, isWaterBiome, levelAt, pavingAt, rampAt } from '../world/types';
import { BuildingSprites } from './buildings';
import { OUTLINE, Pix, RGB, makeCanvas } from './pixel';
import { NatureSprites, mountainPal } from './nature';
import { backEdge, groundShadowCached } from './render3d';
import { PAL } from './palette';

export const TILE = 16;
export const CHUNK = 16; // tiles per chunk side
export const CHUNK_PX = TILE * CHUNK;

const isWet = (b: number) => isWaterBiome(b) || b === Biome.Ford;

const noiseCache = new Map<number, Noise2D>();
function texNoise(seed: number): Noise2D {
  let nz = noiseCache.get(seed);
  if (!nz) { nz = new Noise2D(seed ^ 0x5bd1e995); noiseCache.set(seed, nz); }
  return nz;
}

function baseLandColor(b: number, gx: number, gy: number, seed: number): RGB {
  const nz = texNoise(seed);
  const n = (nz.noise(gx * 0.05, gy * 0.05) * 1.3 + nz.noise(gx * 0.14 + 50, gy * 0.14) * 0.6) * 1.6;
  const odd = (gx + gy) & 1;
  const h = hash2(gx, gy, seed, 3);
  switch (b) {
    case Biome.Grass: {
      // warm, sunny meadow grass drawn as short blades: a dark stalk with a lit tip above it
      // blades gather in patches; between them the turf is calm
      const bp = 0.012 + 0.07 * Math.max(0, Math.min(1, nz.noise(gx * 0.035 + 17, gy * 0.035 - 9) * 1.4 + 0.3));
      const blade = hash2(gx, gy + 1, seed, 41) < bp, tip = hash2(gx, gy + 2, seed, 41) < bp;
      let c: RGB = n > 1.0 || (n > 0.65 && !odd) ? [120, 164, 70] : n < -1.25 || (n < -0.95 && odd) ? [90, 134, 62] : [106, 150, 66];
      if (blade) c = [c[0] * 0.78, c[1] * 0.82, c[2] * 0.8];
      else if (tip) c = [Math.min(255, c[0] + 26), Math.min(255, c[1] + 22), c[2] + 6];
      return c;
    }
    case Biome.Forest: {
      const bp = 0.01 + 0.06 * Math.max(0, Math.min(1, nz.noise(gx * 0.035 + 17, gy * 0.035 - 9) * 1.4 + 0.3));
      const blade = hash2(gx, gy + 1, seed, 41) < bp, tip = hash2(gx, gy + 2, seed, 41) < bp;
      let c: RGB = n > 1.0 || (n > 0.65 && !odd) ? [96, 140, 66] : n < -1.1 || (n < -0.8 && odd) ? [60, 98, 52] : [78, 120, 58];
      if (blade) c = [c[0] * 0.8, c[1] * 0.82, c[2] * 0.82];
      else if (tip) c = [c[0] + 20, c[1] + 18, c[2] + 4];
      return c;
    }
    case Biome.Hills:
      if (h < 0.04) return PAL.r2;
      if (n > 0.9 || (n > 0.55 && !odd)) return [168, 164, 110];
      if (n < -1.1 || (n < -0.8 && odd)) return [118, 116, 84];
      return [146, 142, 98];
    case Biome.Swamp: {
      const m = Math.sin(gx * 0.11 + gy * 0.07) + Math.cos(gy * 0.13 - gx * 0.09 + Math.sin(gx * 0.05));
      if (m < -1.2) return h < 0.08 ? [133, 156, 146] : [52, 80, 88];
      if (m < -1.05) return [40, 60, 54];
      if (n > 0.9 || (n > 0.6 && !odd)) return [100, 113, 76];
      return n < -0.9 && odd ? [67, 78, 62] : [83, 95, 67];
    }
    case Biome.Desert: {
      const dune = Math.sin(gx * 0.22 + gy * 0.55 + Math.sin(gx * 0.05) * 3);
      if (dune > 0.88) return [204, 168, 100];
      if (dune > 0.7 && odd) return [214, 180, 110];
      return h < 0.03 ? [244, 222, 160] : [228, 196, 126];
    }
    case Biome.Sand:
      return h < 0.1 ? PAL.sb : PAL.sa;
    case Biome.Snow:
      if (n > 0.9 || (n > 0.6 && !odd)) return PAL.sn2;
      return h < 0.01 ? [255, 255, 255] : PAL.sn1;
    case Biome.Mountain: {
      const r = Math.sin(gx * 0.3 + Math.sin(gy * 0.2) * 2) + Math.cos(gy * 0.27);
      if (h < 0.03) return PAL.r0;
      if (r > 0.9 || (r > 0.5 && odd)) return PAL.r2;
      return PAL.r1;
    }
  }
  return PAL.g1;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const bayer = (x: number, y: number) => BAYER[(y & 3) * 4 + (x & 3)];

/** Land colour plus large, dithered patches of drier and lusher ground so textures never repeat. */
function landColor(b: number, gx: number, gy: number, seed: number): RGB {
  const c = baseLandColor(b, gx, gy, seed);
  if (b !== Biome.Grass && b !== Biome.Forest && b !== Biome.Hills && b !== Biome.Swamp && b !== Biome.Desert) return c;
  const nz = texNoise(seed);
  const m = nz.noise(gx * 0.011 + 300, gy * 0.011 - 120) * 1.7 + nz.noise(gx * 0.03 - 70, gy * 0.03) * 0.5;
  // quantise into steps with ordered dithering: patches stay pixel-art crisp
  const d = Math.max(-2, Math.min(2, Math.floor(m * 2 + bayer(gx, gy)))) / 2;
  if (!d) return c;
  return [c[0] + d * 10, c[1] + d * (d > 0 ? 5 : 7), c[2] - d * 4];
}

/** Each region kind tints its grass a little: golden woods warm, pine woods dark, heaths brownish purple... */
export const REGION_TINT: Record<string, RGB> = {
  oakvale: [-8, 4, -8], birchwood: [10, 12, -2], goldwood: [24, 10, -16], pinewood: [-14, -8, 2], heath: [14, -10, 6],
  fen: [-4, -6, -8], dunes: [20, 10, -10], frost: [-6, 2, 14], highland: [4, -4, 4],
};

/** Region tint at a pixel, with a ragged, dithered border between regions. */
function regionTint(w: World, gx: number, gy: number): RGB | null {
  if (!w.regions?.length) return null;
  const nz = texNoise(w.seed);
  const jx = nz.noise(gx * 0.02 + 900, gy * 0.02) * 22 + (bayer(gx, gy) - 0.5) * 10;
  const jy = nz.noise(gx * 0.02, gy * 0.02 - 900) * 22 + (bayer(gy, gx) - 0.5) * 10;
  const tx = Math.min(w.size - 1, Math.max(0, Math.floor((gx + jx) / TILE))), ty = Math.min(w.size - 1, Math.max(0, Math.floor((gy + jy) / TILE)));
  const r = w.region[ty * w.size + tx];
  return r === 255 ? null : REGION_TINT[w.regions[r].kind] ?? null;
}

/** Rocky mountain ground: strata cracks, scree, lichen low down and snowfields up high. */
function mountainGround(gx: number, gy: number, level: number, seed: number): RGB {
  const nz = texNoise(seed);
  const m = mountainPal(gx >> 4, gy >> 4, seed);
  const n = nz.noise(gx * 0.07, gy * 0.07) + nz.noise(gx * 0.22 + 13, gy * 0.22) * 0.5;
  const snowN = nz.noise(gx * 0.035 - 50, gy * 0.035 + 20) + (level - 5.3) * 0.7;
  if (snowN > bayer(gx, gy) * 0.4) {
    if (n > 0.9) return m.light; // rock poking through the snow
    return n < -0.5 || ((gx * 7 + gy * 3) % 29 === 0) ? PAL.sn2 : PAL.sn1;
  }
  const crack = Math.abs(nz.noise(gx * 0.045 + 77, gy * 0.13 - 5));
  if (crack < 0.035) return m.crack;
  if (crack < 0.06) return m.dark;
  const h = hash2(gx, gy, seed, 520);
  if (h < 0.025) return m.hi;               // scree
  if (level <= 3 && nz.noise(gx * 0.1 + 300, gy * 0.1) > 0.45 && bayer(gx, gy) < 0.6) return [104, 118, 82]; // lichen and tufts
  const t = n + bayer(gx, gy) * 0.3;
  return t > 0.75 ? m.light : t < -0.45 ? m.dark : m.mid;
}

function waterColor(b: number, gx: number, gy: number, seed = 0): RGB {
  // irregular deeper patches and current streaks (no repeating pattern)
  const nz = texNoise(seed);
  const n = nz.noise(gx * 0.022 + 200, gy * 0.03 - 50) * 1.4 + nz.noise(gx * 0.07, gy * 0.05 + 77) * 0.5;
  const t = n + bayer(gx, gy) * 0.35;
  if (b === Biome.Deep) return t < -0.45 ? [24, 44, 100] : t > 0.75 ? [36, 66, 132] : PAL.w0;
  if (t < -0.75) return PAL.w0;
  if (t > 0.9) return [56, 108, 188];
  return PAL.w1;
}

function bankColor(b: number): RGB {
  if (b === Biome.Mountain || b === Biome.Hills) return PAL.r0;
  if (b === Biome.Sand || b === Biome.Desert) return PAL.sb;
  if (b === Biome.Snow) return [150, 166, 196];
  return PAL.d0;
}

/**
 * Biome per pixel for a square region. Each pixel blends the four nearest tile centres
 * (smoothstep-weighted, so corners round off) after a small noise warp that makes borders wavy.
 * A tile's own centre always keeps its own biome, so visuals stay true to collisions.
 */
function smoothField(w: World, get: (tx: number, ty: number) => number, gx0: number, gy0: number, size: number): Uint8Array {
  const out = new Uint8Array(size * size);
  const nz = texNoise(w.seed);
  // warp is smooth, so evaluate it on a 2px grid
  const half = (size >> 1) + 2;
  const warpX = new Float32Array(half * half), warpY = new Float32Array(half * half);
  for (let j = 0; j < half; j++)
    for (let i = 0; i < half; i++) {
      const x = gx0 + i * 2, y = gy0 + j * 2;
      warpX[j * half + i] = nz.noise(x * 0.045 + 11, y * 0.045) * 0.34 + nz.noise(x * 0.16, y * 0.16 + 5) * 0.1;
      warpY[j * half + i] = nz.noise(x * 0.045, y * 0.045 - 13) * 0.34 + nz.noise(x * 0.16 + 9, y * 0.16) * 0.1;
    }
  const cand = [0, 0, 0, 0], wt = [0, 0, 0, 0];
  // per tile: its value, and whether its whole 3x3 neighbourhood shares it (then no blending is needed)
  const tx0 = Math.floor(gx0 / TILE), ty0 = Math.floor(gy0 / TILE);
  const tn = Math.ceil((gx0 + size) / TILE) - tx0 + 1;
  const tval = new Int16Array(tn * tn), tflat = new Uint8Array(tn * tn);
  for (let j = 0; j < tn; j++)
    for (let i = 0; i < tn; i++) {
      const tx = tx0 + i, ty = ty0 + j, own = get(tx, ty);
      tval[j * tn + i] = own;
      let same = 1;
      for (let dy = -1; dy <= 1 && same; dy++) for (let dx = -1; dx <= 1; dx++) if (get(tx + dx, ty + dy) !== own) { same = 0; break; }
      tflat[j * tn + i] = same;
    }
  for (let y = 0; y < size; y++) {
    const gy = gy0 + y;
    const ty = Math.floor(gy / TILE), tj = (ty - ty0) * tn;
    for (let x = 0; x < size; x++) {
      const gx = gx0 + x;
      const tx = Math.floor(gx / TILE);
      const own = tval[tj + tx - tx0];
      // fast path: tile and all neighbours share the value
      if (tflat[tj + tx - tx0]) {
        out[y * size + x] = own;
        continue;
      }
      // the middle of every tile always shows the tile's real biome (what you can walk on)
      const lx = gx - tx * TILE - 7.5, ly = gy - ty * TILE - 7.5;
      if (lx * lx + ly * ly < 22) { out[y * size + x] = own; continue; }
      const k = (y >> 1) * half + (x >> 1);
      const fx = gx / TILE - 0.5 + warpX[k], fy = gy / TILE - 0.5 + warpY[k];
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      let u = fx - x0, v = fy - y0;
      u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      let n = 0;
      const addW = (b: number, ww: number) => {
        for (let i = 0; i < n; i++) if (cand[i] === b) { wt[i] += ww; return; }
        cand[n] = b; wt[n] = ww; n++;
      };
      addW(get(x0, y0), (1 - u) * (1 - v));
      addW(get(x0 + 1, y0), u * (1 - v));
      addW(get(x0, y0 + 1), (1 - u) * v);
      addW(get(x0 + 1, y0 + 1), u * v);
      let best = 0;
      for (let i = 1; i < n; i++) if (wt[i] > wt[best]) best = i;
      out[y * size + x] = cand[best];
    }
  }
  return out;
}

const CLIFF_H = 14; // height of a cliff face in pixels
const SIDE_W = 6; // width of an east/west cliff wall

interface RockTone { lip: RGB; light: RGB; mid: RGB; dark: RGB; crack: RGB }
// lowland terraces are banks of rounded field stones, mossy grey
const ROCK_EARTH: RockTone = { lip: [196, 192, 180], light: [168, 164, 156], mid: [136, 132, 130], dark: [100, 96, 100], crack: [52, 46, 54] };
const ROCK_SAND: RockTone = { lip: [236, 200, 140], light: [214, 168, 110], mid: [188, 140, 90], dark: [150, 104, 66], crack: [112, 74, 50] };
const ROCK_SNOW: RockTone = { lip: [240, 246, 252], light: [170, 180, 204], mid: [136, 146, 172], dark: [98, 106, 134], crack: [70, 74, 100] };
const ROCK_GREY: RockTone = { lip: PAL.r3, light: PAL.r2, mid: PAL.r1, dark: PAL.r0, crack: [44, 38, 52] };

function rockFor(b: number): RockTone {
  if (b === Biome.Sand || b === Biome.Desert) return ROCK_SAND;
  if (b === Biome.Snow) return ROCK_SNOW;
  if (b === Biome.Mountain || b === Biome.Hills) return ROCK_GREY;
  return ROCK_EARTH;
}

/**
 * Cliffs between height steps. South-facing edges get a full rock face (or stairs / a waterfall),
 * the other edges a dark outline, and the ground below a face gets a short shadow.
 */
function drawCliffs(p: Pix, w: World, ox: number, oy: number, fb: (x: number, y: number) => number, lv: (x: number, y: number) => number): void {
  const N = CHUNK_PX;
  const MAXH = 22;
  // mountain walls are much taller than the steps between meadows
  const faceH = (top: number) => (top === Biome.Mountain ? 20 : CLIFF_H);
  const sideW = (top: number) => (top === Biome.Mountain ? 8 : SIDE_W);
  const rock = (top: number, gx: number, gy: number): RockTone => {
    if (top !== Biome.Mountain) return rockFor(top);
    const m = mountainPal(gx >> 4, gy >> 4, w.seed);
    return { lip: m.hi, light: m.light, mid: m.mid, dark: m.dark, crack: m.crack };
  };
  // pass 1: which pixels are cliff faces, and how far below the edge they are
  const face = new Uint8Array((N + 2) * N), fh = new Uint8Array((N + 2) * N);
  const F = (x: number, y: number) => (x < -1 || x > N ? 0 : face[y * (N + 2) + x + 1]);
  // tiles with no height change anywhere near them need no cliff work at all
  const T = CHUNK + 2;
  const busy = new Uint8Array(T * T);
  const ctx0 = Math.floor(ox / TILE) - 1, cty0 = Math.floor(oy / TILE) - 1;
  let any = false;
  for (let j = 0; j < T; j++)
    for (let i = 0; i < T; i++) {
      const tx = ctx0 + i, ty = cty0 + j, L = levelAt(w, tx, ty);
      let b = 0;
      for (let dy = -3; dy <= 1 && !b; dy++) for (let dx = -1; dx <= 1; dx++) if (levelAt(w, tx + dx, ty + dy) !== L) { b = 1; break; }
      busy[j * T + i] = b;
      if (b) any = true;
    }
  if (!any) return;
  const isBusy = (x: number, y: number) => busy[(((oy + y) >> 4) - cty0) * T + (((ox + x) >> 4) - ctx0)];
  for (let y = 0; y < N; y++)
    for (let x = -1; x <= N; x++) {
      if (!isBusy(x, y)) continue;
      const L = lv(x, y);
      for (let k = 1; k <= MAXH; k++)
        if (lv(x, y - k) > L) {
          const hgt = faceH(fb(x, y - k));
          if (k <= hgt) { face[y * (N + 2) + x + 1] = k; fh[y * (N + 2) + x + 1] = hgt; }
          break;
        }
    }
  const shadeTo = (x: number, y: number, f: number) => {
    const i = (y * N + x) * 4;
    p.set(x, y, [p.data[i] * f, p.data[i + 1] * f, p.data[i + 2] * f * 1.05]);
  };
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      if (!isBusy(x, y)) continue;
      const gx = ox + x, gy = oy + y;
      const k = F(x, y);
      const L = lv(x, y);
      if (k) {
        const H = fh[y * (N + 2) + x + 1];
        const top = fb(x, y - k);
        const edgeRow = gy - k + 1;
        const stairs = rampAt(w, gx >> 4, (edgeRow + 6) >> 4) && levelAt(w, gx >> 4, (edgeRow + 6) >> 4) === L;
        if (isWet(top)) {
          // waterfall
          const streak = (gx * 7 + (gy >> 1)) % 5;
          p.set(x, y, k === 1 ? PAL.w3 : k === H ? [255, 255, 255] : streak === 0 ? [255, 255, 255] : streak < 3 ? PAL.w3 : PAL.w2);
          continue;
        }
        if (stairs) {
          const lx = gx & 15;
          const step = (k - 1) % 4;
          let c: RGB = step === 0 ? [206, 200, 190] : step === 1 ? PAL.r3 : step === 2 ? PAL.r2 : [70, 62, 74];
          if (step < 3 && (lx * 7 + Math.floor((k - 1) / 4) * 5) % 9 === 0) c = PAL.r1; // joints between slabs
          if (lx <= 1 || lx >= 14) c = lx === 0 || lx === 15 ? OUTLINE : step === 0 ? PAL.r2 : PAL.r0;
          p.set(x, y, c);
          continue;
        }
        const t = rock(top, gx, gy);
        const h = hash2(gx, gy, w.seed, 500);
        let c: RGB = t.mid;
        if (top !== Biome.Mountain) {
          // a wall of stacked, rounded stones: lit top-left, dark bottom-right, dark joints, moss
          const row = Math.floor((k - 1) / 5), sy = (k - 1) % 5;
          const shift = Math.floor(hash2(row, gx >> 6, w.seed, 507) * 7) + row * 4;
          const sw = 6 + Math.floor(hash2(Math.floor((gx + shift) / 7), row, w.seed, 508) * 3);
          const u = (gx + shift) % sw;
          if (k === H) c = OUTLINE;
          else if (sy === 4 || u === 0) c = t.crack;
          else if (sy === 0 || u === 1) c = (sy === 0 && u === 1) ? t.lip : t.light;
          else if (sy === 3 || u === sw - 1) c = t.dark;
          else c = h < 0.15 ? t.light : h > 0.85 ? t.dark : t.mid;
          if (k > H - 3 && c !== OUTLINE && c !== t.crack) c = t.dark; // darker at the foot
          const mossy = top === Biome.Grass || top === Biome.Forest || top === Biome.Swamp;
          if (mossy && row === 0 && sy <= 2 && c !== t.crack && hash2(gx >> 1, row, w.seed, 509) < 0.35) c = sy === 0 ? [104, 150, 80] : [84, 124, 68];
          if (mossy && k <= 1 + Math.floor(hash2(gx, 1, w.seed, 502) * 3)) c = k === 1 ? PAL.g1 : PAL.g0;
          if (top === Biome.Snow && k <= 1 + Math.floor(hash2(gx, 1, w.seed, 503) * 3)) c = PAL.sn1;
          p.set(x, y, c);
          continue;
        }
        const crackCol = hash2(gx, 0, w.seed, 501) < (top === Biome.Mountain ? 0.26 : 0.18);
        // big rock walls get ledges; shade darkens towards the foot
        const ledge = top === Biome.Mountain && k > 3 && k < H - 3 && (k + (hash2(gx >> 2, 7, w.seed, 505) * 4 | 0)) % 7 === 0;
        if (k === 1) c = t.lip;
        else if (k === H) c = OUTLINE;
        else if (k >= H - 1) c = t.dark;
        else if (ledge) c = L + 1 >= 6 && hash2(gx, gy, w.seed, 506) < 0.6 ? PAL.sn1 : t.lip;
        else if (crackCol && k > 2) c = t.crack;
        else if ((gx + (k >> 1)) % 6 === 0) c = t.light;
        else if (h < 0.12 || k > H * 0.7 && h < 0.4) c = t.dark;
        else if (h > 0.9) c = t.light;
        // snow hanging over the lip of high walls
        if (L + 1 >= 6 && k <= 1 + Math.floor(hash2(gx, 1, w.seed, 503) * 3)) c = PAL.sn1;
        p.set(x, y, c);
        continue;
      }
      // east/west walls: a strip of rock on the lower side of the edge
      let sideL = 0, sideR = 0;
      for (let s = 1; s <= 8; s++) {
        if (!sideL && lv(x - s, y) > L) sideL = s;
        if (!sideR && lv(x + s, y) > L) sideR = s;
      }
      const side = sideL && (!sideR || sideL <= sideR) ? sideL : sideR;
      const hiB = side ? fb(sideL === side ? x - side : x + side, y) : 0;
      const SW = side ? sideW(hiB) : 0;
      if (side && side <= SW && !isWet(fb(x, y))) {
        const t = rock(hiB, gx, gy);
        const lit = side === sideR; // wall facing west catches the light
        let c: RGB;
        if (side === SW) c = OUTLINE;
        else if (side === 1) c = (hiB === Biome.Grass || hiB === Biome.Forest) && (gy & 3) === 0 ? PAL.g0 : lit ? t.lip : t.light;
        else if (side === SW - 1) c = lit ? t.mid : t.dark;
        else c = lit ? (side < SW / 2 ? t.light : t.mid) : (side < SW / 2 ? t.mid : t.dark);
        if (side > 1 && side < SW && hash2(gx, gy, w.seed, 504) < 0.1) c = t.crack;
        if (hiB !== Biome.Mountain && side > 1 && side < SW) {
          // stacked stones seen end-on: joints every few pixels down the wall
          const sy = (gy + Math.floor(hash2(gx >> 3, 3, w.seed, 510) * 5)) % 5;
          c = sy === 4 ? t.crack : sy === 0 ? (lit ? t.lip : t.light) : sy === 3 ? t.dark : lit ? t.light : t.mid;
          if ((hiB === Biome.Grass || hiB === Biome.Forest) && side === 2 && hash2(gx, gy >> 2, w.seed, 511) < 0.3) c = [84, 124, 68];
        }
        // stairs cut into a side wall
        if (rampAt(w, gx >> 4, gy >> 4) && levelAt(w, gx >> 4, gy >> 4) === L && side < SW) c = (gy % 3 === 0) ? PAL.r0 : gy % 3 === 1 ? PAL.r3 : PAL.r2;
        p.set(x, y, c);
        continue;
      }
      // a higher wall to the west throws a short shadow eastwards
      for (let s = 1; s <= 10; s++) if (lv(x - s, y) > L) { if (s > sideW(fb(x - s, y))) shadeTo(x, y, s - sideW(fb(x - s, y)) <= 2 ? 0.78 : 0.88); break; }
      // shadow cast below a face
      for (let k2 = 1; k2 <= MAXH + 4; k2++) if (lv(x, y - k2) > L) {
        const hh = faceH(fb(x, y - k2));
        if (k2 > hh && k2 <= hh + 4) shadeTo(x, y, k2 <= hh + 2 ? 0.66 : 0.8);
        break;
      }
      // outline next to higher ground or beside a face
      if (lv(x - 1, y) > L || lv(x + 1, y) > L || lv(x, y + 1) > L || F(x - 1, y) || F(x + 1, y)) p.set(x, y, OUTLINE);
      // light rim on the upper edge of a plateau
      else if (lv(x, y - 1) < L || lv(x - 1, y) < L || lv(x + 1, y) < L) shadeTo(x, y, 1.18);
    }
}

const alphaCache = new WeakMap<HTMLCanvasElement, Uint8Array>();
/** Opaque mask of a sprite (cached), used to cast silhouette shadows. */
function alphaOf(img: HTMLCanvasElement): Uint8Array {
  let a = alphaCache.get(img);
  if (!a) {
    const d = img.getContext('2d')!.getImageData(0, 0, img.width, img.height).data;
    a = new Uint8Array(img.width * img.height);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] > 0 ? 1 : 0;
    alphaCache.set(img, a);
  }
  return a;
}

const stakeIndex = new WeakMap<World, Map<string, number[]>>();
/** Forget the spatial indexes built over a world's structures, posts and roads (after more of it loaded). */
export function invalidateWorldIndexes(w: World): void {
  stakeIndex.delete(w); structIndex.delete(w); roadIndex.delete(w);
}
/** Indices of the stakes whose sprite may reach into chunk (cx, cy). */
function stakesNear(w: World, cx: number, cy: number): number[] {
  if (!w.stakes?.length) return [];
  let idx = stakeIndex.get(w);
  if (!idx) {
    idx = new Map();
    w.stakes.forEach((st, k) => {
      const x0 = Math.floor((st[0] - 1) / CHUNK), x1 = Math.floor((st[0] + 1) / CHUNK);
      const y0 = Math.floor((st[1] - 0.5) / CHUNK), y1 = Math.floor((st[1] + 3) / CHUNK);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const key = `${x},${y}`;
        if (!idx!.has(key)) idx!.set(key, []);
        idx!.get(key)!.push(k);
      }
    });
    stakeIndex.set(w, idx);
  }
  return idx.get(`${cx},${cy}`) ?? [];
}

// ------------------------------------------------------------------ man-made ground

const structIndex = new WeakMap<World, Map<string, Structure[]>>();
/** Structures whose sprite may reach into chunk (cx, cy). */
function structuresNear(w: World, cx: number, cy: number): Structure[] {
  let idx = structIndex.get(w);
  if (!idx) {
    idx = new Map();
    for (const st of w.structures) {
      const x0 = Math.floor((st.x - 3) / CHUNK), x1 = Math.floor((st.x + st.w + 3) / CHUNK);
      const y0 = Math.floor((st.y - 5) / CHUNK), y1 = Math.floor((st.y + st.h + 1) / CHUNK);
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const k = `${x},${y}`;
          if (!idx.has(k)) idx.set(k, []);
          idx.get(k)!.push(st);
        }
    }
    structIndex.set(w, idx);
  }
  return idx.get(`${cx},${cy}`) ?? [];
}

const COBBLE: RGB[] = [[176, 168, 156], [160, 152, 142], [190, 182, 168], [168, 156, 140]];
const MORTAR: RGB = [116, 108, 100];
const PLANK: RGB = [152, 102, 58], PLANK_D: RGB = [100, 62, 38], PLANK_L: RGB = [206, 152, 92], POST: RGB = [110, 70, 40];

// ------------------------------------------------------------------ roads as smooth curves

interface Seg { ax: number; ay: number; bx: number; by: number; hwA: number; hwB: number; kind: number }
const KIND: Record<RoadLine['kind'], number> = { road: 0, track: 1, path: 2 };
const roadIndex = new WeakMap<World, Map<string, Seg[]>>();

/** Chaikin corner cutting that keeps anchor points (bridges, ends) exactly in place. */
function smoothLine(pts: [number, number][], anchor: boolean[], rounds: number): [number, number][] {
  let p = pts, a = anchor;
  for (let r = 0; r < rounds; r++) {
    const np: [number, number][] = [p[0]], na: boolean[] = [true];
    for (let i = 0; i < p.length - 1; i++) {
      const [x0, y0] = p[i], [x1, y1] = p[i + 1];
      if (a[i] && a[i + 1]) { np.push([x1, y1]); na.push(true); continue; }
      if (!a[i] || i === 0) { np.push([x0 * 0.75 + x1 * 0.25, y0 * 0.75 + y1 * 0.25]); na.push(false); }
      np.push([x0 * 0.25 + x1 * 0.75, y0 * 0.25 + y1 * 0.75]); na.push(false);
      if (a[i + 1]) { np.push([x1, y1]); na.push(true); }
    }
    if (!a[p.length - 1]) { np.push(p[p.length - 1]); na.push(true); }
    p = np; a = na;
  }
  return p;
}

function roadSegsNear(w: World, cx: number, cy: number): Seg[] {
  let idx = roadIndex.get(w);
  if (!idx) {
    idx = new Map();
    const nz = texNoise(w.seed);
    for (const line of w.roads ?? []) {
      const pts = line.pts.map(([x, y]) => [x * TILE + 8, y * TILE + 8] as [number, number]);
      const anchor = line.pts.map(([x, y], i) => {
        if (i === 0 || i === line.pts.length - 1) return true;
        const near = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const v = pavingAt(w, x + dx, y + dy); return v === Paving.Bridge || v === Paving.Dock; });
        return near;
      });
      const sm = smoothLine(pts, anchor, 4);
      // gentle meander away from fixed points
      let s = 0;
      const out: [number, number, number][] = [];
      for (let i = 0; i < sm.length; i++) {
        const [x, y] = sm[i];
        if (i) s += Math.hypot(x - sm[i - 1][0], y - sm[i - 1][1]);
        const prev = sm[Math.max(0, i - 1)], next = sm[Math.min(sm.length - 1, i + 1)];
        const dx = next[0] - prev[0], dy = next[1] - prev[1], l = Math.hypot(dx, dy) || 1;
        const fixed = anchor.some((an, k) => an && Math.hypot(pts[k][0] - x, pts[k][1] - y) < 20);
        const m = fixed ? 0 : nz.noise(s * 0.018 + line.pts[0][0], 3.7) * 4;
        const base = line.kind === 'path' ? 3.4 : line.kind === 'track' ? 6.2 : 7.6;
        const hw = base + nz.noise(s * 0.035, line.pts[0][1] * 0.1 + 9) * (line.kind === 'path' ? 1 : 2.2);
        out.push([x - (dy / l) * m, y + (dx / l) * m, hw]);
      }
      for (let i = 0; i < out.length - 1; i++) {
        const [ax, ay, hwA] = out[i], [bx, by, hwB] = out[i + 1];
        const seg: Seg = { ax, ay, bx, by, hwA, hwB, kind: KIND[line.kind] };
        const pad = Math.max(hwA, hwB) + 3;
        const x0 = Math.floor((Math.min(ax, bx) - pad) / CHUNK_PX), x1 = Math.floor((Math.max(ax, bx) + pad) / CHUNK_PX);
        const y0 = Math.floor((Math.min(ay, by) - pad) / CHUNK_PX), y1 = Math.floor((Math.max(ay, by) + pad) / CHUNK_PX);
        for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
          const k = `${xx},${yy}`;
          if (!idx.has(k)) idx.set(k, []);
          idx.get(k)!.push(seg);
        }
      }
    }
    roadIndex.set(w, idx);
  }
  return idx.get(`${cx},${cy}`) ?? [];
}

function drawRoads(p: Pix, w: World, cx: number, cy: number, wetAt: (x: number, y: number) => boolean): void {
  const segs = roadSegsNear(w, cx, cy);
  if (!segs.length) return;
  const N = CHUNK_PX, ox = cx * CHUNK_PX, oy = cy * CHUNK_PX;
  const seed = w.seed, nz = texNoise(seed);
  // per pixel: how far inside the nearest road we are (negative = inside), its distance, half width and kind
  const m = new Float32Array(N * N).fill(99), dd = new Float32Array(N * N), hw = new Float32Array(N * N), kd = new Uint8Array(N * N), upper = new Uint8Array(N * N);
  for (const g of segs) {
    const pad = Math.max(g.hwA, g.hwB) + 2;
    const x0 = Math.max(0, Math.floor(Math.min(g.ax, g.bx) - pad - ox)), x1 = Math.min(N - 1, Math.ceil(Math.max(g.ax, g.bx) + pad - ox));
    const y0 = Math.max(0, Math.floor(Math.min(g.ay, g.by) - pad - oy)), y1 = Math.min(N - 1, Math.ceil(Math.max(g.ay, g.by) + pad - oy));
    const vx = g.bx - g.ax, vy = g.by - g.ay, l2 = vx * vx + vy * vy || 1;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + ox + 0.5, py = y + oy + 0.5;
        const t = Math.max(0, Math.min(1, ((px - g.ax) * vx + (py - g.ay) * vy) / l2));
        const d = Math.hypot(px - (g.ax + vx * t), py - (g.ay + vy * t));
        const h = g.hwA + (g.hwB - g.hwA) * t;
        const v = d - h - (g.kind === 2 ? 0 : 0.6); // roads win over footpaths where they meet
        const i = y * N + x;
        if (v < m[i]) { m[i] = v; dd[i] = d; hw[i] = h; kd[i] = g.kind; upper[i] = py < g.ay + vy * t - 0.5 ? 1 : 0; }
      }
  }
  const worn: RGB = [150, 142, 98];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const v = m[i] + nz.noise((x + ox) * 0.3, (y + oy) * 0.3) * 0.9; // ragged edges
      if (v > 1.6) continue;
      const gx = x + ox, gy = y + oy;
      const pv = pavingAt(w, gx >> 4, gy >> 4);
      if (wetAt(x, y) || pv === Paving.Field || pv === Paving.Garden || pv === Paving.Pasture || pv === Paving.Rail || pv === Paving.Bridge || pv === Paving.Dock) continue;
      const j = i * 4;
      const cur: RGB = [p.data[j], p.data[j + 1], p.data[j + 2]];
      const blend = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      const h = hash2(gx, gy, seed, 611), b = bayer(gx, gy);
      const kind = kd[i], d = dd[i], half = hw[i];
      let c: RGB | null = null;
      if (v > 0) {
        // trampled fringe: grass worn thin, fading out
        if (b < (1.6 - v) / 1.6 * 0.55) c = blend(cur, worn, 0.45);
      } else if (kind === 2) {
        // footpath: bare earth in the middle, trodden grass on the sides
        if (d < half * 0.5 + (h < 0.3 ? 0.6 : 0)) c = h < 0.06 ? PAL.d1 : h < 0.09 ? [170, 160, 148] : PAL.d2;
        else c = b < 0.6 ? blend(cur, worn, 0.6) : blend(cur, PAL.d2, 0.35);
      } else {
        const patch = nz.noise(gx * 0.08 + 90, gy * 0.08);
        c = patch > 0.35 ? [176, 130, 84] : patch < -0.35 ? [150, 106, 68] : PAL.d1;
        if (v > -1.3) {
          // the road is worn into the ground: a soft shadow under the grass lip on the upper side,
          // and a gentle dithered blend into the grass on the lower side
          c = upper[i] ? (b < 0.7 ? [122, 88, 58] : blend(cur, [122, 88, 58], 0.6)) : b < 0.5 ? blend(cur, PAL.d1, 0.7) : null;
        }
        else if (upper[i] && v > -2.3 && b < 0.5) c = [150, 108, 70];               // shade just inside the upper edge
        else if (Math.abs(d - half * 0.48) < 0.75 && h < 0.8) c = [150, 108, 70];  // wheel ruts
        else if (kind === 1 && d < half * 0.22) c = b < 0.65 ? [112, 140, 78] : [96, 124, 70]; // grass between the ruts
        else if (v < -2.0 && nz.noise(gx * 0.085 + 31, gy * 0.11 - 7) > 0.5) {
          // muddy hollows that hold rain: dark wet mud with a puddle in the middle
          const pn = nz.noise(gx * 0.085 + 31, gy * 0.11 - 7);
          c = pn > 0.66 ? ((gx + gy * 2) % 7 === 0 ? [168, 186, 200] : pn > 0.72 && (gx * 3 + gy) % 11 === 0 ? [130, 150, 170] : [84, 98, 108]) : pn > 0.6 ? [92, 66, 46] : [112, 80, 54];
        }
        else if (h > 0.97 && kind !== 2) c = [100, 72, 48];                       // hoof prints and cart dents
        else if (h < 0.035) c = [196, 190, 176];                                 // pebbles
        else if (h < 0.05) c = [124, 118, 110];
        else if (h < 0.075) c = PAL.d2;
        if (v > -1.9 && v <= -1.3 && h > 0.88) c = PAL.g1;                       // grass creeping in
      }
      if (c) p.set(x, y, c);
    }
}

function drawPaving(p: Pix, w: World, cx: number, cy: number, wetAt: (x: number, y: number) => boolean): void {
  const seed = w.seed;
  const tx0 = cx * CHUNK, ty0 = cy * CHUNK;
  const nz = texNoise(seed);
  const connects = (tx: number, ty: number) => {
    const v = pavingAt(w, tx, ty);
    return v === Paving.Road || v === Paving.Plaza || v === Paving.Bridge || v === Paving.Dock || v === Paving.Path;
  };
  const isPlaza = (tx: number, ty: number) => pavingAt(w, tx, ty) === Paving.Plaza;

  drawRoads(p, w, cx, cy, wetAt);

  // trodden yards: a soft blob of bare earth that spills over tile edges into the grass
  const isYard = (x: number, y: number) => { const v = pavingAt(w, x, y); return v === Paving.Yard || v === Paving.Path; };
  const yardOnly = (x: number, y: number) => pavingAt(w, x, y) === Paving.Yard;
  for (let ty = ty0; ty < ty0 + CHUNK; ty++)
    for (let tx = tx0; tx < tx0 + CHUNK; tx++) {
      const own = pavingAt(w, tx, ty);
      if (own !== Paving.None && own !== Paving.Yard) continue;
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (yardOnly(tx + dx, ty + dy)) { near = true; break; }
      if (!near) continue;
      const X = (tx - tx0) * TILE, Y = (ty - ty0) * TILE;
      for (let yy = 0; yy < 16; yy++)
        for (let xx = 0; xx < 16; xx++) {
          const gx = tx * TILE + xx, gy = ty * TILE + yy;
          if (wetAt(X + xx, Y + yy)) continue;
          const fx = gx / TILE - 0.5, fy = gy / TILE - 0.5;
          const x0 = Math.floor(fx), y0 = Math.floor(fy);
          let u = fx - x0, v = fy - y0;
          u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
          const val = (isYard(x0, y0) ? (1 - u) * (1 - v) : 0) + (isYard(x0 + 1, y0) ? u * (1 - v) : 0) + (isYard(x0, y0 + 1) ? (1 - u) * v : 0) + (isYard(x0 + 1, y0 + 1) ? u * v : 0);
          const t = val + nz.noise(gx * 0.12, gy * 0.12) * 0.32 + nz.noise(gx * 0.45, gy * 0.45) * 0.1;
          if (t < 0.4) continue;
          const j = ((Y + yy) * CHUNK_PX + X + xx) * 4;
          const cur: RGB = [p.data[j], p.data[j + 1], p.data[j + 2]];
          const h = hash2(gx, gy, seed, 630);
          let c: RGB;
          if (t < 0.52) c = bayer(gx, gy) < (t - 0.4) * 8 ? [150, 128, 84] : cur; // worn grass at the rim
          else c = t > 0.7 && nz.noise(gx * 0.3 + 40, gy * 0.3) > 0.3 ? [180, 136, 88] : [164, 120, 76];
          if (t >= 0.52) {
            if (h < 0.035) c = [140, 136, 140];
            else if (h < 0.05) c = [190, 184, 180];
            else if (h > 0.988 && t < 0.8) c = [96, 132, 70];
          }
          p.set(X + xx, Y + yy, c);
        }
    }

  const fieldCache = new Map<number, Field>();
  /** The field rectangle a tile belongs to (fields are laid out as separate rectangles). */
  const fieldAt = (tx: number, ty: number, pv: number): Field => {
    const same = (x: number, y: number) => pavingAt(w, x, y) === pv;
    let x0 = tx, y0 = ty;
    while (x0 > tx - 40 && same(x0 - 1, ty)) x0--;
    while (y0 > ty - 40 && same(x0, y0 - 1)) y0--;
    const key = y0 * w.size + x0;
    let f = fieldCache.get(key);
    if (!f) {
      let x1 = x0, y1 = y0;
      while (x1 < x0 + 40 && same(x1 + 1, y0)) x1++;
      while (y1 < y0 + 40 && same(x0, y1 + 1)) y1++;
      f = fieldLook(x0, y0, x1, y1, pv === Paving.Garden, seed);
      fieldCache.set(key, f);
    }
    return f;
  };
  for (let ty = ty0; ty < ty0 + CHUNK; ty++)
    for (let tx = tx0; tx < tx0 + CHUNK; tx++) {
      const pv = pavingAt(w, tx, ty);
      if (!pv || pv === Paving.Yard) continue;
      const X = (tx - tx0) * TILE, Y = (ty - ty0) * TILE;

      if (pv === Paving.Field || pv === Paving.Garden) {
        // every field is a rectangle: one crop, one stage, one direction of rows across all its tiles
        const f = fieldAt(tx, ty, pv);
        for (let yy = 0; yy < 16; yy++)
          for (let xx = 0; xx < 16; xx++) {
            const c = fieldPixel(f, tx * TILE + xx, ty * TILE + yy, seed);
            if (c) p.set(X + xx, Y + yy, c);
          }
        continue;
      }

      if (pv === Paving.Plaza) {
        // organic square: blend the four nearest tile centres, wobble the outline with noise
        const inside = (xx: number, yy: number) => {
          const gx = tx * TILE + xx, gy = ty * TILE + yy;
          const fx = gx / TILE - 0.5, fy = gy / TILE - 0.5;
          const x0 = Math.floor(fx), y0 = Math.floor(fy);
          let u = fx - x0, v = fy - y0;
          u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
          const val = (isPlaza(x0, y0) ? (1 - u) * (1 - v) : 0) + (isPlaza(x0 + 1, y0) ? u * (1 - v) : 0) + (isPlaza(x0, y0 + 1) ? (1 - u) * v : 0) + (isPlaza(x0 + 1, y0 + 1) ? u * v : 0);
          return val + nz.noise(gx * 0.13, gy * 0.13) * 0.24 > 0.52;
        };
        for (let yy = 0; yy < 16; yy++)
          for (let xx = 0; xx < 16; xx++) {
            if (!inside(xx, yy)) continue;
            const gx = tx * TILE + xx, gy = ty * TILE + yy;
            // small rounded cobbles of slightly different stone, each lit on its top-left
            const row = Math.floor(gy / 3), off = (row % 2) * 2 + (row % 3);
            const cw = 4 + Math.floor(hash2(Math.floor((gx + off) / 5), row, seed, 602) * 2);
            const u = (gx + off) % cw, v = gy % 3;
            const col = Math.floor((gx + off) / cw);
            let c = COBBLE[Math.floor(hash2(col, row, seed, 601) * COBBLE.length)];
            if (v === 2 || u === cw - 1) c = hash2(gx, gy, seed, 603) < 0.06 ? (hash2(gx, gy, seed, 604) < 0.5 ? [86, 128, 60] : [110, 150, 70]) : MORTAR; // weeds in the joints
            else if (v === 0 && u === 0) c = [214, 208, 196];
            else if (v === 1 && u === cw - 2) c = [c[0] * 0.86, c[1] * 0.86, c[2] * 0.88];
            // here and there a cobble is missing: earth and a tuft in the hole; dirt trodden in elsewhere
            if (hash2(col, row, seed, 605) < 0.035 && v < 2 && u < cw - 1) c = hash2(gx, gy, seed, 606) < 0.3 ? [96, 136, 64] : [120, 92, 66];
            else if (nz.noise(gx * 0.07 + 11, gy * 0.07) > 0.45 && hash2(gx, gy, seed, 607) < 0.5) c = [c[0] * 0.82 + 20, c[1] * 0.8 + 12, c[2] * 0.76 + 4];
            // kerb stones along the outline
            const edgeNear = (dx: number, dy: number) => {
              const nx = xx + dx, ny = yy + dy;
              if (nx >= 0 && ny >= 0 && nx < 16 && ny < 16) return !inside(nx, ny);
              return !isPlaza(tx + Math.floor(nx / 16), ty + Math.floor(ny / 16)) && !inside(((nx % 16) + 16) % 16, ((ny % 16) + 16) % 16);
            };
            if (edgeNear(1, 0) || edgeNear(-1, 0) || edgeNear(0, 1) || edgeNear(0, -1)) c = [124, 116, 108];
            p.set(X + xx, Y + yy, c);
          }
        continue;
      }

      if (pv === Paving.Pasture) {
        // grazed grass with trampled patches
        for (let yy = 0; yy < 16; yy++)
          for (let xx = 0; xx < 16; xx++) {
            const gx = tx * TILE + xx, gy = ty * TILE + yy;
            const n = nz.noise(gx * 0.2, gy * 0.2);
            if (n > 0.35) p.set(X + xx, Y + yy, bayer(gx, gy) < (n - 0.35) * 3 ? PAL.d1 : [120, 144, 84]);
            else if (n > 0.2 && bayer(gx, gy) < 0.3) p.set(X + xx, Y + yy, [109, 143, 82]);
            else if (hash2(gx, gy, seed, 620) < 0.02) p.set(X + xx, Y + yy, [83, 114, 65]);
          }
        continue;
      }

      if (pv === Paving.Rail) {
        const rail = (dx: number, dy: number) => { const v = pavingAt(w, tx + dx, ty + dy); return v === Paving.Rail; };
        const horiz = rail(1, 0) || rail(-1, 0);
        const vert = rail(0, 1) || rail(0, -1) || !horiz;
        for (let a = 0; a < 16; a++) {
          if (a % 4 === 1) for (let b = 3; b <= 12; b++) { // wooden sleepers
            if (horiz) { p.set(X + a, Y + b, [110, 76, 50]); p.set(X + a + 1, Y + b, [90, 60, 40]); }
            if (vert) { p.set(X + b, Y + a, [110, 76, 50]); p.set(X + b, Y + a + 1, [90, 60, 40]); }
          }
        }
        for (let a = 0; a < 16; a++) for (const b of [5, 10]) {
          if (horiz) { p.set(X + a, Y + b, [170, 170, 180]); p.set(X + a, Y + b + 1, [90, 90, 100]); }
          if (vert) { p.set(X + b, Y + a, [170, 170, 180]); p.set(X + b + 1, Y + a, [90, 90, 100]); }
        }
        continue;
      }

      if (pv === Paving.Bridge || pv === Paving.Dock) {
        const R = connects(tx + 1, ty), L = connects(tx - 1, ty), D = connects(tx, ty + 1), U = connects(tx, ty - 1);
        const horiz = (L || R) && !(U || D) ? true : (U || D) && !(L || R) ? false : !wetAt(X - 1, Y + 8) || !wetAt(X + 16, Y + 8);
        for (let a = 0; a < 16; a++)
          for (let b = 2; b <= 13; b++) {
            // a runs along the bridge, b across it
            const x = horiz ? X + a : X + b, y = horiz ? Y + b : Y + a;
            const g = horiz ? tx * TILE + a : ty * TILE + a;
            let c: RGB = PLANK;
            if (b === 2 || b === 13) c = OUTLINE;
            else if (b === 3 || b === 12) c = pv === Paving.Bridge ? PLANK_L : PLANK;
            else if (g % 4 === 0) c = PLANK_D;
            p.set(x, y, c);
          }
        if (pv === Paving.Bridge)
          for (let a = 1; a < 16; a += 7)
            for (const b of [1, 2, 13, 14]) {
              const x = horiz ? X + a : X + b, y = horiz ? Y + b : Y + a;
              p.set(x, y, POST);
            }
        continue;
      }

    }
}

/**
 * Where the sun stands: which way and how far shadows fall (pixels per pixel of height), and how dark.
 * Phases: 0 dawn, 1 morning, 2 noon, 3 afternoon, 4 evening, 5 night.
 */
export interface Sun { kx: number; ky: number; soft: boolean }
export const SUN_PHASES: Sun[] = [
  { kx: -0.95, ky: 0.22, soft: true },
  { kx: -0.45, ky: 0.27, soft: false },
  { kx: 0.1, ky: 0.2, soft: false },
  { kx: 0.5, ky: 0.28, soft: false },
  { kx: 1.0, ky: 0.24, soft: true },
  { kx: 0.18, ky: 0.12, soft: true },
];
export function sunPhase(hour: number): number {
  if (hour < 5 || hour >= 20.5) return 5;
  if (hour < 8) return 0;
  if (hour < 11) return 1;
  if (hour < 14) return 2;
  if (hour < 17) return 3;
  return 4;
}

/** Lit windows, chimney tops and lamp glows of the structures anchored in a chunk (world pixels). */
export interface ChunkLights {
  windows: [number, number, number, number][];
  chimneys: [number, number][];
  glows: [number, number, number, number?][]; // x, y, radius, 1 = a live flame (flickers, glows a little even by day)
}

export function chunkLights(w: World, buildings: BuildingSprites, cx: number, cy: number): ChunkLights {
  const out: ChunkLights = { windows: [], chimneys: [], glows: [] };
  const x0 = cx * CHUNK, y0 = cy * CHUNK;
  for (const st of structuresNear(w, cx, cy)) {
    if (st.x < x0 || st.x >= x0 + CHUNK || st.y < y0 || st.y >= y0 + CHUNK) continue; // each structure once
    const m = buildings.meta(st);
    const dy = st.kind === 'fence' ? -3 : st.kind === 'boat' ? -1 : st.kind === 'cave' ? 2 : 0;
    const left = Math.round((st.x + st.w / 2) * TILE - m.w / 2) + (st.off?.[0] ?? 0), top = (st.y + st.h) * TILE + dy - m.h + (st.off?.[1] ?? 0);
    if (!st.ruined) { // nobody lives in a ruin: no light, no smoke
      for (const [x, y, ww, hh] of m.windows) out.windows.push([left + x, top + y, ww, hh]);
      for (const [x, y] of m.chimneys) out.chimneys.push([left + x, top + y]);
    }
    if (st.kind === 'lamp') out.glows.push([left + Math.round(m.w / 2), top + 3, 18]);
    if (st.kind === 'campfire') out.glows.push([left + Math.round(m.w / 2) - 1, top + 4, 28, 1]);
    if (st.kind === 'smithy' && !st.model) out.glows.push([left + m.w - 18, top + m.h - 8, 16, 1]);
    if (st.kind === 'lighthouse') out.glows.push([left + Math.round(m.w / 2), top + 10, 40]);
    if (st.kind === 'mine') out.glows.push([left + 32, top + 13, 12]);
    if (st.kind === 'shrine') out.glows.push([left + 11, top + 13, 10]);
    if (st.kind === 'torch') out.glows.push([left + 3, top + 2, 20, 1]);
    if (st.kind === 'bonfire') out.glows.push([left + 16, top + 12, 40, 1]);
    if (st.kind === 'tent' && st.theme === 'bandit') out.glows.push([left + Math.round(m.w / 2), top + m.h - 4, 12]);
    if (st.kind === 'commandtent') out.glows.push([left + 26, top + 30, 16]);
  }
  return out;
}

export interface ChunkImages {
  ground: HTMLCanvasElement;
  over: HTMLCanvasElement;
}

/** Render one chunk into a ground layer (below actors) and an overlay layer (tree tops etc., above actors). */
export function renderChunk(w: World, sprites: NatureSprites, buildings: BuildingSprites, cx: number, cy: number, sunIdx = 3): ChunkImages {
  const sun = SUN_PHASES[sunIdx] ?? SUN_PHASES[3];
  const seed = w.seed;
  const ox = cx * CHUNK_PX, oy = cy * CHUNK_PX;
  const p = new Pix(CHUNK_PX, CHUNK_PX);
  const tx0 = cx * CHUNK, ty0 = cy * CHUNK;

  // ---- smooth biome field (with a margin so shorelines can look across chunk edges)
  const M = 28; // margin: tall mountain walls and their shadows look this far across chunk edges
  const SW = CHUNK_PX + M * 2;
  const field = smoothField(w, (x, y) => biomeAt(w, x, y), ox - M, oy - M, SW);
  const lfield = smoothField(w, (x, y) => levelAt(w, x, y), ox - M, oy - M, SW);
  const lv = (x: number, y: number) => lfield[(y + M) * SW + x + M];
  const fb = (x: number, y: number) => field[(y + M) * SW + x + M];
  const wetAt = (x: number, y: number) => isWet(fb(x, y));
  /** set a pixel only where the smoothed ground is land (details never spill into water) */
  const setL = (x: number, y: number, c: RGB) => { if (!wetAt(x, y)) p.set(x, y, c); };

  for (let y = 0; y < CHUNK_PX; y++) {
    const gy = oy + y;
    for (let x = 0; x < CHUNK_PX; x++) {
      const gx = ox + x;
      const b = fb(x, y);
      const i = (y * CHUNK_PX + x) * 4, d = p.data;
      if (isWet(b)) {
        const c = waterColor(b, gx, gy, seed);
        d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
      } else {
        // soft, dithered blend into a neighbouring biome a few pixels away
        let bb = b;
        for (let k = 1; k <= 4 && bb === b; k++) {
          const o = fb(x + k, y), o2 = fb(x - k, y), o3 = fb(x, y + k), o4 = fb(x, y - k);
          const other = o !== b && !isWet(o) ? o : o2 !== b && !isWet(o2) ? o2 : o3 !== b && !isWet(o3) ? o3 : o4 !== b && !isWet(o4) ? o4 : b;
          if (other !== b && bayer(gx, gy) < (5 - k) / 11) bb = other;
          if (other !== b) break;
        }
        // higher steps are a touch lighter, so height reads even away from the cliffs
        const L0 = lv(x, y);
        const c = bb === Biome.Mountain ? mountainGround(gx, gy, L0, seed) : landColor(bb, gx, gy, seed), f = 0.93 + Math.min(3, L0) * 0.035;
        const tint = bb === Biome.Grass || bb === Biome.Forest || bb === Biome.Hills || bb === Biome.Swamp ? regionTint(w, gx, gy) : null;
        if (tint) { d[i] = (c[0] + tint[0]) * f; d[i + 1] = (c[1] + tint[1]) * f; d[i + 2] = (c[2] + tint[2]) * f; }
        else { d[i] = c[0] * f; d[i + 1] = c[1] * f; d[i + 2] = c[2] * f; }
      }
      d[i + 3] = 255;
    }
  }

  // ---- shorelines, pixel by pixel along the smoothed coast
  for (let y = 0; y < CHUNK_PX; y++)
    for (let x = 0; x < CHUNK_PX; x++) {
      if (!wetAt(x, y)) continue;
      let up = 0;
      for (let k = 1; k <= 6; k++) if (!wetAt(x, y - k)) { up = k; break; }
      if (up) {
        if (up === 1) p.set(x, y, OUTLINE);
        else if (up <= 4) p.set(x, y, up === 2 && fb(x, y - 1) !== Biome.Mountain && bankColor(fb(x, y - 1)) === PAL.d0 ? PAL.d1 : bankColor(fb(x, y - 1)));
        else if (up === 5) { if ((ox + x) % 2 === 0) p.set(x, y, PAL.w3); }
        else if ((ox + x + 1) % 3 === 0) p.set(x, y, PAL.w2);
        continue;
      }
      const side1 = !wetAt(x - 1, y) || !wetAt(x + 1, y);
      const below1 = !wetAt(x, y + 1);
      if (side1) { p.set(x, y, OUTLINE); continue; }
      if (below1) { p.set(x, y, (ox + x) % 3 ? PAL.w3 : PAL.w2); continue; }
      const near2 = !wetAt(x - 2, y) || !wetAt(x + 2, y) || !wetAt(x, y + 2) || !wetAt(x - 1, y + 1) || !wetAt(x + 1, y + 1);
      if (near2) { p.set(x, y, (oy + y) % 3 ? PAL.w3 : PAL.w2); continue; }
      const near3 = !wetAt(x - 3, y) || !wetAt(x + 3, y) || !wetAt(x, y + 3);
      if (near3 && (ox + x + oy + y) % 2) p.set(x, y, PAL.w2);
    }

  drawPaving(p, w, cx, cy, wetAt);

  // ---- per-tile details
  for (let ty = ty0; ty < ty0 + CHUNK; ty++) {
    for (let tx = tx0; tx < tx0 + CHUNK; tx++) {
      const b = biomeAt(w, tx, ty);
      const X = (tx - tx0) * TILE, Y = (ty - ty0) * TILE;
      const H = (s: number) => hash2(tx, ty, seed, s);
      const setW = (x: number, y: number, c: RGB) => { if (wetAt(x, y) && wetAt(x, y - 4) && wetAt(x - 2, y) && wetAt(x + 2, y)) p.set(x, y, c); };

      if (isWet(b)) {
        if (b !== Biome.Ford) {
          for (let k = 0; k < 2; k++) {
            const a = Math.floor(H(20 + k) * 10) + 2, c = Math.floor(H(30 + k) * 11) + 3;
            for (let i = 0; i < 4; i++) setW(X + a + i, Y + c, PAL.w2);
            setW(X + a + 1, Y + c - 1, PAL.w2);
          }
          if (H(40) < 0.3) setW(X + 2 + Math.floor(H(41) * 12), Y + 2 + Math.floor(H(42) * 12), PAL.w3);
          // water lilies in quiet water near the bank
          let bank = false;
          for (let dy = -2; dy <= 2 && !bank; dy++) for (let dx = -2; dx <= 2; dx++) if (!isWet(biomeAt(w, tx + dx, ty + dy))) { bank = true; break; }
          if (bank && b !== Biome.Deep && H(43) < 0.35) {
            const n = 1 + Math.floor(H(44) * 3);
            for (let k = 0; k < n; k++) {
              const cx = X + 3 + Math.floor(H(45 + k) * 10), cy = Y + 3 + Math.floor(H(48 + k) * 10);
              for (let yy = -2; yy <= 2; yy++) for (let xx = -3; xx <= 3; xx++) {
                if ((xx / 3.4) ** 2 + (yy / 2.2) ** 2 > 1) continue;
                if (xx > 0 && yy === 0) continue; // the notch
                setW(cx + xx, cy + yy, yy === 2 || xx === 3 ? [46, 96, 58] : yy < 0 && xx < 0 ? [126, 176, 84] : [88, 142, 66]);
              }
              if (H(52 + k) < 0.35) { setW(cx - 1, cy - 1, [250, 190, 214]); setW(cx, cy - 1, [236, 150, 186]); setW(cx - 1, cy - 2, [255, 240, 246]); }
            }
          }
        } else {
          for (let k = 0; k < 3; k++) {
            const sx = X + 1 + k * 5 + Math.floor(H(50 + k) * 2), sy = Y + 3 + Math.floor(H(60 + k) * 8);
            for (let yy = 0; yy < 4; yy++)
              for (let xx = 0; xx < 5; xx++) {
                if ((xx === 0 || xx === 4) && (yy === 0 || yy === 3)) continue;
                p.set(sx + xx, sy + yy, yy === 3 ? OUTLINE : yy === 0 ? PAL.r3 : PAL.r2);
              }
            for (let xx = 0; xx < 5; xx++) p.set(sx + xx, sy + 4, PAL.w3);
          }
        }
        continue;
      }

      // (mountain cliffs come later with the terrain-height work; peaks are sprites)
      if (b === Biome.Mountain || pavingAt(w, tx, ty)) continue;

      // grass tufts, clover, pebbles, leaf litter, flower patches
      if (b === Biome.Grass || b === Biome.Forest || b === Biome.Hills || b === Biome.Swamp) {
        const nz = texNoise(seed);
        const lush = nz.noise(tx * 0.21 + 7, ty * 0.21) + 0.6;
        const dark: RGB = b === Biome.Hills ? [110, 120, 70] : PAL.g0;
        const lite: RGB = b === Biome.Hills ? [190, 190, 120] : PAL.g3;
        const n = Math.round(1 + lush * 2.5);
        for (let k = 0; k < n; k++) {
          const a = Math.floor(H(80 + k) * 13) + 1, c = Math.floor(H(90 + k) * 12) + 3;
          const kind = H(70 + k);
          if (kind < 0.4) { // small v tuft
            setL(X + a, Y + c, dark); setL(X + a + 2, Y + c, dark); setL(X + a + 1, Y + c + 1, dark);
            setL(X + a, Y + c - 1, lite); setL(X + a + 2, Y + c - 1, lite);
          } else if (kind < 0.7) { // taller three-blade tuft
            for (let yy = 0; yy < 4; yy++) { setL(X + a, Y + c - yy, yy > 2 ? lite : dark); if (yy < 3) setL(X + a + 2, Y + c - yy, yy > 1 ? lite : dark); }
            setL(X + a + 1, Y + c - 1, dark); setL(X + a + 1, Y + c - 2, lite);
          } else if (kind < 0.82 && b !== Biome.Hills) { // clover
            setL(X + a, Y + c, [115, 174, 100]); setL(X + a + 1, Y + c, [99, 156, 88]); setL(X + a, Y + c + 1, [99, 156, 88]);
          } else if (kind < 0.88) { // little stone: lit top, dark foot
            setL(X + a, Y + c, [170, 166, 160]); setL(X + a + 1, Y + c, [140, 136, 132]);
            setL(X + a - 1, Y + c + 1, [120, 116, 112]); setL(X + a, Y + c + 1, [120, 116, 112]); setL(X + a + 1, Y + c + 1, [96, 92, 92]);
            setL(X + a, Y + c + 2, [60, 82, 52]); setL(X + a + 1, Y + c + 2, [60, 82, 52]);
          } else if (b === Biome.Forest) { // fallen leaves and twigs
            setL(X + a, Y + c, [120, 92, 50]); setL(X + a + 1, Y + c + 1, [150, 110, 60]);
          }
        }
        // signs of use and of the weather: trodden bald spots, sun-dried patches, twigs, straw, dead leaves
        if (b === Biome.Grass || b === Biome.Forest) {
          const worn = nz.noise(tx * 0.23 + 70, ty * 0.23 - 30);
          if (worn > 0.55 && H(160) < 0.7) {
            const a = 2 + Math.floor(H(161) * 8), c0 = 3 + Math.floor(H(162) * 8), rr = 2 + Math.floor(H(163) * 3);
            for (let yy = -rr; yy <= rr; yy++) for (let xx = -rr - 1; xx <= rr + 1; xx++) {
              const d = (xx / (rr + 1)) ** 2 + (yy / rr) ** 2 + (hash2(tx * 16 + a + xx, ty * 16 + c0 + yy, seed, 164) - 0.5) * 0.6;
              if (d < 0.6) setL(X + a + xx, Y + c0 + yy, d < 0.3 ? [146, 112, 74] : [128, 122, 72]);
            }
          }
          const dry = nz.noise(tx * 0.13 - 90, ty * 0.13 + 50);
          if (dry > 0.48 && b === Biome.Grass) for (let k = 0; k < 6; k++) {
            const a = Math.floor(H(170 + k) * 15), c0 = Math.floor(H(185 + k) * 15);
            setL(X + a, Y + c0, k % 3 ? [170, 160, 86] : [146, 132, 72]);
            if (k % 2) setL(X + a, Y + c0 - 1, [190, 178, 100]);
          }
          const litter = H(200);
          if (litter < 0.07) { // a twig
            const a = 2 + Math.floor(H(201) * 10), c0 = 3 + Math.floor(H(202) * 10), dir = H(203) < 0.5 ? 1 : -1;
            for (let k = 0; k < 4; k++) setL(X + a + k, Y + c0 + (k > 1 ? dir : 0), k === 3 ? [90, 64, 44] : [120, 86, 56]);
            setL(X + a + 2, Y + c0 - 1, [120, 86, 56]);
          } else if (litter < 0.26 && b === Biome.Forest) { // dead leaves
            for (let k = 0; k < 5; k++) setL(X + 2 + Math.floor(H(204 + k) * 12), Y + 2 + Math.floor(H(210 + k) * 12), k % 2 ? [176, 120, 58] : [140, 92, 50]);
          }
        }
        // flower meadows: dense patches of one or two colours
        const fl = nz.noise(tx * 0.11 + 500, ty * 0.11 - 40);
        if (b === Biome.Grass && decoAt(w, tx, ty) === Deco.None && fl > 0.15) {
          const cols: RGB[] = [[250, 220, 90], [240, 110, 140], [250, 250, 250], [150, 140, 240], [250, 150, 60]];
          const base = Math.floor(hash2(tx >> 3, ty >> 3, seed, 104) * cols.length);
          const count = Math.round((fl - 0.15) * 14);
          for (let k = 0; k < count; k++) {
            const a = Math.floor(H(110 + k) * 13) + 1, c = Math.floor(H(130 + k) * 13) + 2;
            const fc = cols[(base + (H(150 + k) < 0.25 ? 1 : 0)) % cols.length];
            setL(X + a, Y + c + 1, [73, 122, 68]);
            setL(X + a, Y + c, fc);
            if (H(170 + k) < 0.4) { setL(X + a - 1, Y + c, fc); setL(X + a + 1, Y + c, fc); setL(X + a, Y + c - 1, fc); }
          }
        } else if ((b === Biome.Grass && H(100) < 0.2) || (b === Biome.Forest && H(100) < 0.08) || (b === Biome.Hills && H(100) < 0.07)) {
          // a little clump of wild flowers: leaves, stems, and a few heads with a lit side and a centre
          const FL: [RGB, RGB, RGB][] = [
            [[250, 250, 246], [214, 210, 220], [250, 200, 60]],  // daisy
            [[236, 72, 64], [180, 44, 50], [60, 30, 30]],        // poppy
            [[250, 214, 80], [214, 170, 50], [200, 120, 40]],    // buttercup
            [[140, 140, 244], [100, 100, 200], [250, 240, 200]], // cornflower
            [[244, 140, 190], [200, 96, 150], [250, 230, 120]],  // pink
          ];
          const [l, d, ctr] = FL[Math.floor(H(103) * FL.length)];
          const a = Math.floor(H(101) * 9) + 3, c = Math.floor(H(102) * 9) + 4;
          const heads = 2 + Math.floor(H(104) * 4);
          for (let k = 0; k < heads; k++) {
            const u = a + Math.floor(H(105 + k) * 6) - 3, v = c + Math.floor(H(115 + k) * 4) - 2;
            setL(X + u, Y + v + 1, [62, 104, 58]); setL(X + u, Y + v + 2, [62, 104, 58]);
            if (H(125 + k) < 0.5) setL(X + u + 1, Y + v + 2, [92, 142, 76]);
            setL(X + u, Y + v, ctr); setL(X + u - 1, Y + v, l); setL(X + u + 1, Y + v, d); setL(X + u, Y + v - 1, l);
            if (k % 2) setL(X + u, Y + v + 1, d);
          }
        }
      }
      if (decoAt(w, tx, ty) === Deco.Reeds)
        for (let k = 0; k < 4; k++) {
          const a = X + 2 + Math.floor(H(110 + k) * 12), c = Y + 6 + Math.floor(H(120 + k) * 8);
          for (let yy = 0; yy < 5; yy++) setL(a, c - yy, yy === 4 ? [150, 110, 60] : [70, 95, 56]);
          setL(a + 1, c, [50, 67, 42]);
        }
    }
  }

  drawCliffs(p, w, ox, oy, fb, lv);

  // ---- objects (including ones anchored just outside the chunk that reach into it)
  type Shadow = 'tree' | 'small' | 'building' | 'none';
  type Obj = { img: HTMLCanvasElement; x: number; y: number; top: number; shadow: Shadow; foot?: number; st?: Structure };
  const objs: Obj[] = [];
  const SMALL = new Set<number>([Deco.Rock, Deco.Bush, Deco.Stump, Deco.Log, Deco.Boulder, Deco.Cactus, Deco.Mushrooms, Deco.SmallRock]);
  for (let ty = ty0 - 1; ty < ty0 + CHUNK + 4; ty++)
    for (let tx = tx0 - 3; tx < tx0 + CHUNK + 3; tx++) {
      const d = decoAt(w, tx, ty);
      if (d === Deco.None || d === Deco.Reeds) continue;
      const bio = biomeAt(w, tx, ty);
      const pk = sprites.pick(d, bio, w.elevation[ty * w.size + tx] ?? 0, tx, ty, seed);
      if (!pk) continue;
      const img = pk.img;
      const jx = Math.floor(hash2(tx, ty, seed, 201) * 7) - 3;
      const jy = d === Deco.Peak ? 0 : pk.tall ? Math.floor(hash2(tx, ty, seed, 202) * 4) - 2 : Math.floor(hash2(tx, ty, seed, 202) * 3) - 1;
      const bottom = ty * TILE + TILE + pk.dy;
      const shadow: Shadow = d === Deco.Peak || d === Deco.TallGrass || d === Deco.Fern || d === Deco.Heather ? 'none' : SMALL.has(d) ? 'small' : 'tree';
      objs.push({ img, x: tx * TILE + 8 - (img.width >> 1) + jx - ox, y: bottom + jy - img.height - oy, top: ty * TILE - oy, shadow });
      // dense woods: a second, smaller tree peeks out behind many forest trees
      if (bio === Biome.Forest && shadow === 'tree' && hash2(tx, ty, seed, 205) < 0.55) {
        const pk2 = sprites.pick(d, bio, 0, tx + 991, ty + 377, seed);
        if (pk2) {
          const side = hash2(tx, ty, seed, 206) < 0.5 ? -1 : 1;
          const img2 = pk2.img;
          const b2 = bottom - 5 - Math.floor(hash2(tx, ty, seed, 207) * 4);
          objs.push({ img: img2, x: tx * TILE + 8 + side * 6 - (img2.width >> 1) - ox, y: b2 - img2.height - oy, top: ty * TILE - oy, shadow: 'none' });
        }
      }
    }
  const BUILDING = new Set(['house', 'inn', 'smithy', 'shop', 'chapel', 'barn', 'castle', 'tower', 'darktower', 'windmill', 'lighthouse', 'ruins', 'well', 'statue', 'stall', 'tent', 'stable', 'sawmill', 'mine', 'fishrack', 'nets', 'logpile', 'scarecrow',
    'wall', 'wallv', 'watchtower', 'guardhouse', 'wagon', 'banner', 'menhir', 'shrine', 'obelisk', 'totem', 'oldoak', 'cairn', 'target', 'weaponrack',
    'shed', 'laundry', 'coop', 'beehive', 'pillar', 'palisade', 'palisadev', 'altar', 'tombstone',
    'gatearch', 'lookout', 'bonfire', 'hiderack', 'table', 'board', 'commandtent', 'leanto', 'cage', 'meatrack', 'workbench']);
  for (const st of structuresNear(w, cx, cy)) {
    const img = buildings.get(st);
    const dy = st.model ? 0 : st.kind === 'fence' ? -3 : st.kind === 'boat' ? -1 : st.kind === 'cave' ? 2 : 0;
    const shadow: Shadow = BUILDING.has(st.kind) ? 'building' : st.kind === 'fence' || st.kind === 'boat' || st.kind === 'cave' ? 'none' : 'small';
    const [offX, offY] = st.off ?? [0, 0];
    objs.push({
      img,
      x: Math.round((st.x + st.w / 2) * TILE - img.width / 2) - ox + offX,
      y: (st.y + st.h) * TILE + dy - img.height - oy + offY,
      top: st.y * TILE - oy + offY,
      shadow,
      foot: st.h * TILE,
      st: st.model ? st : undefined,
    });
  }

  // curved palisades and walls: every post is its own object, so they sort and overlap correctly
  for (const k of stakesNear(w, cx, cy)) {
    const [sx, sy, kind, v, flags] = w.stakes[k];
    const img = buildings.stake(kind, v, flags);
    const fx = Math.round(sx * TILE), fy = Math.round(sy * TILE);
    const fallen = (flags & 1) !== 0;
    objs.push({ img, x: fx - (img.width >> 1) - ox, y: fy + 1 - img.height - oy, top: (fallen ? fy : Math.floor(sy) * TILE) - oy, shadow: fallen ? 'none' : 'tree' });
  }

  // ---- shadows (light comes from the upper left, so shadows fall right and down)
  const shade = new Uint8Array(CHUNK_PX * CHUNK_PX);
  const mark = (x: number, y: number, v: number) => {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= CHUNK_PX || y >= CHUNK_PX) return;
    const i = y * CHUNK_PX + x;
    if (shade[i] < v) shade[i] = v;
  };
  for (const ob of objs) {
    const W = ob.img.width, bottom = ob.y + ob.img.height;
    if (ob.st?.model) {
      // a building's shade comes from its 3D shape: cast shadow, contact edge, occlusion
      const sh = groundShadowCached(ob.st.model, sun.kx, sun.ky, sun.soft);
      const bx = ob.st.x * TILE - ox + sh.x0 + (ob.st.off?.[0] ?? 0), by = ob.st.y * TILE - oy + sh.y0 + (ob.st.off?.[1] ?? 0);
      for (let y = 0; y < sh.h; y++) for (let x = 0; x < sh.w; x++) { const v = sh.data[y * sh.w + x]; if (v) mark(bx + x, by + y, v); }
      continue;
    }
    if (ob.shadow === 'small') {
      const rx = Math.max(3, W * 0.5), ry = 2.5;
      const ex = ob.x + W / 2 + 1, ey = bottom - 1;
      for (let y = Math.floor(ey - ry); y <= ey + ry; y++)
        for (let x = Math.floor(ex - rx); x <= ex + rx; x++) {
          const d = ((x - ex) / rx) ** 2 + ((y - ey) / ry) ** 2;
          if (d <= 0.55) mark(x, y, 3); else if (d <= 1 && bayer(x + ox, y + oy) < 0.5) mark(x, y, 2);
        }
    } else if (ob.shadow === 'tree' || ob.shadow === 'building') {
      // project the object's own silhouette onto the ground, away from the light (up-left)
      const a = alphaOf(ob.img);
      const k1 = sun.kx * (ob.shadow === 'building' ? 1 : 1.1), k2 = sun.ky * (ob.shadow === 'building' ? 1 : 1.07);
      const lvl = sun.soft ? 2 : 3;
      const H = ob.img.height;
      for (let sy = 0; sy < H; sy += 1)
        for (let sx = 0; sx < W; sx++) {
          if (!a[sy * W + sx]) continue;
          const up = H - 1 - sy; // height above the ground line
          const x = ob.x + sx + up * k1, y = bottom - 1 + up * k2 - (ob.shadow === 'building' ? 0 : 2);
          mark(x, y, lvl); mark(x + 1, y, lvl); mark(x, y + 1, lvl);
        }
    }
  }
  // ambient occlusion: a soft, dithered darkening of the ground all round the foot of things
  for (const ob of objs) {
    if (ob.st?.model || ob.img.height < 8 || (ob.shadow === 'none' && ob.foot === undefined)) continue;
    const W = ob.img.width, bottom = ob.y + ob.img.height;
    const big = ob.shadow === 'building' || ob.shadow === 'tree';
    const rx = W * 0.5 + (big ? 5 : 2), ry = big ? 5 : 3;
    const ex = ob.x + W / 2, ey = bottom - 1;
    for (let y = Math.floor(ey - ry); y <= ey + ry; y++)
      for (let x = Math.floor(ex - rx); x <= ex + rx; x++) {
        const d = ((x - ex) / rx) ** 2 + ((y - ey) / ry) ** 2;
        if (d > 1) continue;
        if (d < 0.45 || bayer(x + ox, y + oy) < (1 - d) * 1.4) mark(x, y, 1);
      }
  }
  // contact shadows: a dark seam right where things touch the ground, so nothing looks pasted on
  for (const ob of objs) {
    if (ob.st?.model || ob.img.height < 6 || (ob.shadow === 'none' && ob.foot === undefined)) continue;
    const a = alphaOf(ob.img), W = ob.img.width, H = ob.img.height;
    const bottom = ob.y + H;
    let minX = W, maxX = -1;
    for (let sx = 0; sx < W; sx++) {
      // lowest opaque pixel in this column, if it is near the base
      let low = -1;
      for (let sy = H - 1; sy >= H - 4; sy--) if (a[sy * W + sx]) { low = sy; break; }
      if (low < 0) continue;
      minX = Math.min(minX, sx); maxX = Math.max(maxX, sx);
      const gy = ob.y + low + 1;
      mark(ob.x + sx, gy, 4);
      if (bayer(ob.x + sx + ox, gy + 1 + oy) < 0.5) mark(ob.x + sx, gy + 1, 3);
    }
    if (maxX >= 0) { mark(ob.x + minX - 1, bottom - 1, 3); mark(ob.x + maxX + 1, bottom - 1, 3); mark(ob.x + maxX + 2, bottom - 1, 2); }
  }
  for (let i = 0; i < shade.length; i++) {
    if (!shade[i]) continue;
    const f = shade[i] === 4 ? 0.52 : shade[i] === 3 ? 0.66 : shade[i] === 2 ? 0.82 : 0.91, j = i * 4;
    p.data[j] *= f * 0.97; p.data[j + 1] *= f; p.data[j + 2] *= Math.min(1, f * 1.12);
  }

  const ground = p.toCanvas();
  const over = makeCanvas(CHUNK_PX, CHUNK_PX);
  const g = ground.getContext('2d')!, o = over.getContext('2d')!;
  g.imageSmoothingEnabled = false; o.imageSmoothingEnabled = false;

  objs.sort((a, b) => a.y + a.img.height - (b.y + b.img.height) || a.x - b.x);
  for (const ob of objs) {
    if (ob.st?.model) {
      // split along the back edge of the footprint, column by column
      const m = ob.st.model, W = ob.img.width;
      const boxX = ob.st.x * TILE - ox + (ob.st.off?.[0] ?? 0), boxY = ob.st.y * TILE - oy + (ob.st.off?.[1] ?? 0);
      const edge = backEdge(m, ob.x - boxX, ob.x - boxX + W);
      const path = (ctx: CanvasRenderingContext2D, below: boolean) => {
        ctx.beginPath();
        ctx.moveTo(ob.x, below ? CHUNK_PX + 64 : -64);
        for (let k = 0; k < W; k++) { const y = boxY + edge[k]; ctx.lineTo(ob.x + k, y); ctx.lineTo(ob.x + k + 1, y); }
        ctx.lineTo(ob.x + W, below ? CHUNK_PX + 64 : -64);
        ctx.closePath();
      };
      g.save(); path(g, true); g.clip(); g.drawImage(ob.img, ob.x, ob.y); g.restore();
      o.save(); path(o, false); o.clip(); o.drawImage(ob.img, ob.x, ob.y); o.restore();
      continue;
    }
    const top = Math.max(0, Math.min(CHUNK_PX, ob.top));
    if (top < CHUNK_PX) {
      g.save(); g.beginPath(); g.rect(0, top, CHUNK_PX, CHUNK_PX - top); g.clip();
      g.drawImage(ob.img, ob.x, ob.y); g.restore();
    }
    if (top > 0) {
      o.save(); o.beginPath(); o.rect(0, 0, CHUNK_PX, top); o.clip();
      o.drawImage(ob.img, ob.x, ob.y); o.restore();
    }
  }
  return { ground, over };
}


/** Small overview image of the whole world (1 px per tile) for the minimap. */
// ------------------------------------------------------------------ fields and kitchen gardens
export type Crop = 'wheat' | 'carrot' | 'cabbage' | 'potato' | 'pumpkin';
/** ploughed, sown, growing, ripe, harvested */
export type Stage = 0 | 1 | 2 | 3 | 4;
interface Field { x0: number; y0: number; w: number; h: number; crop: Crop; stage: Stage; rows: 'h' | 'v'; garden: boolean }

const CROPS: Crop[] = ['wheat', 'wheat', 'carrot', 'cabbage', 'potato', 'pumpkin', 'wheat'];
const GARDEN_ROWS: Crop[] = ['carrot', 'cabbage', 'potato', 'carrot', 'pumpkin', 'cabbage'];

/** What grows on a field and how far it is: fixed by the field's corner, so the same everywhere on it. */
export function fieldLook(x0: number, y0: number, x1: number, y1: number, garden: boolean, seed: number): Field {
  const w = (x1 - x0 + 1) * TILE, h = (y1 - y0 + 1) * TILE;
  const r = hash2(x0, y0, seed, 610), s2 = hash2(x0, y0, seed, 611);
  const crop = CROPS[Math.floor(r * CROPS.length)];
  // wheat stands ripe or as stubble more often; ploughed and sown ground less
  const stage = (garden ? (s2 < 0.75 ? 3 : 2) : s2 < 0.12 ? 0 : s2 < 0.24 ? 1 : s2 < 0.5 ? 2 : s2 < 0.84 ? 3 : 4) as Stage;
  const rows = garden ? 'h' : w >= h ? (hash2(x0, y0, seed, 612) < 0.85 ? 'h' : 'v') : hash2(x0, y0, seed, 612) < 0.85 ? 'v' : 'h';
  return { x0: x0 * TILE, y0: y0 * TILE, w, h, crop, stage, rows, garden };
}

const SOIL: RGB = [126, 88, 56], SOIL_L: RGB = [146, 104, 66], FURROW: RGB = [92, 62, 42], HEAD: RGB = [150, 116, 76];

/** One pixel of a field (null: grass shows through at the very rim). */
export function fieldPixel(f: Field, gx: number, gy: number, seed: number): RGB | null {
  const lx = gx - f.x0, ly = gy - f.y0;
  const edge = Math.min(lx, ly, f.w - 1 - lx, f.h - 1 - ly);
  const hs = hash2(gx, gy, seed, 613);
  // the rim: grass leans over the outermost pixel, then a trodden headland where the plough turned
  if (edge === 0) return hs < 0.7 ? null : hs < 0.85 ? HEAD : [104, 140, 72];
  if (f.garden) {
    // kitchen garden: a plank edging, then beds of different vegetables, row by row
    if (edge === 1) return hs < 0.5 ? [150, 104, 64] : [126, 86, 54];
    if (edge === 2) return [104, 70, 46];
    const row = Math.floor((ly - 3) / 5), crop = GARDEN_ROWS[(row + Math.floor(hash2(f.x0, f.y0, seed, 614) * 6)) % GARDEN_ROWS.length];
    return plant(crop, f.stage, lx - 3, (ly - 3) % 5, 5, gx, gy, seed, row);
  }
  if (edge <= 2) return hs < 0.22 ? [112, 148, 76] : hs < 0.4 ? [134, 118, 74] : HEAD;
  const along = f.rows === 'h' ? lx : ly, across = (f.rows === 'h' ? ly : lx) - 3;
  const P = f.crop === 'cabbage' ? 5 : f.crop === 'pumpkin' ? 6 : 4;
  const row = Math.floor(across / P);
  return plant(f.crop, f.stage, along, ((across % P) + P) % P, P, gx, gy, seed, row);
}

/** A crop in its row: `a` runs along the row, `r` across it (0 = the furrow), `P` the row pitch. */
function plant(crop: Crop, stage: Stage, a: number, r: number, P: number, gx: number, gy: number, seed: number, row: number): RGB {
  const hs = hash2(gx, gy, seed, 615);
  const soil: RGB = r === 0 ? FURROW : r === 1 ? SOIL_L : SOIL;
  if (stage === 0) return hs < 0.06 ? SOIL_L : hs > 0.97 ? FURROW : soil; // fresh furrows with clods
  if (stage === 1) return r === Math.floor(P / 2) && hs < 0.14 ? [120, 166, 84] : soil; // first green
  if (crop === 'wheat') {
    if (stage === 4) return r === 0 ? [168, 140, 84] : hs < 0.25 ? [214, 190, 120] : hs < 0.33 ? [150, 120, 70] : [196, 170, 104]; // stubble
    // standing grain in rows: shade between the rows, stalks, then a band of ears lit from the upper left
    const green = stage === 2;
    const ear = ((a + row * 2) % 3 + 3) % 3; // ears sit in little clusters along the row
    if (r === 0) return green ? [78, 116, 58] : hs < 0.5 ? [150, 112, 52] : [162, 124, 58];
    if (r === 1) return green ? [108, 150, 72] : ear === 0 ? [248, 226, 146] : ear === 1 ? [232, 198, 106] : [214, 176, 86];
    if (r === 2) return green ? (ear === 0 ? [138, 182, 92] : [122, 166, 82]) : ear === 2 ? [196, 156, 70] : hs < 0.2 ? [238, 208, 120] : [222, 186, 96];
    return green ? [98, 140, 68] : hs < 0.5 ? [186, 146, 66] : [198, 158, 74];
  }
  if (stage === 4) {
    // lifted: bare rows, a few leaves and leftovers
    if (r === 0) return FURROW;
    return hs < 0.04 ? (crop === 'pumpkin' ? [224, 124, 40] : [96, 136, 70]) : soil;
  }
  const small = stage === 2;
  const mid = Math.floor(P / 2);
  switch (crop) {
    case 'carrot': {
      // feathery tops every 3 pixels, the orange shoulders peeping out below
      const k = ((a % 3) + 3) % 3;
      if (small) return r === mid && k === 1 ? [108, 160, 85] : soil;
      if (r === mid) return k === 1 ? [126, 178, 96] : [86, 132, 71];
      if (r === mid - 1 && k === 1) return [108, 160, 85];
      if (r === mid + 1 && k === 1) return [236, 130, 50];
      return soil;
    }
    case 'cabbage': {
      // round heads every 5 pixels, lit on the upper left
      const k = ((a + (row % 2) * 2) % 5 + 5) % 5;
      const dx = k - 2, dy = r - mid;
      if (small) return Math.abs(dx) + Math.abs(dy) <= 1 ? [110, 156, 92] : soil;
      if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) return dx < 0 && dy < 0 ? [176, 210, 146] : dx > 0 && dy > 0 ? [96, 138, 86] : [140, 186, 120];
      if (Math.abs(dx) + Math.abs(dy) === 2 && r !== 0) return [82, 122, 74];
      return soil;
    }
    case 'potato': {
      // a continuous bushy ridge with small pale flowers
      if (r === 0) return FURROW;
      if (small) return r === mid && (a % 2 === 0) ? [100, 142, 72] : soil;
      if (hs < 0.04 && r === mid) return hs < 0.02 ? [236, 232, 214] : [196, 170, 214];
      return r === 1 ? [112, 152, 80] : hs < 0.3 ? [76, 112, 60] : [92, 130, 66];
    }
    case 'pumpkin': {
      // vines along the row, broad leaves, a pumpkin every so often
      const cell = Math.floor(a / 9), k = a - cell * 9;
      const has = hash2(cell, row, seed, 616) < 0.6;
      if (!small && has && k >= 3 && k <= 6 && r >= mid - 1 && r <= mid) return k === 3 && r === mid - 1 ? [250, 178, 80] : r === mid ? [196, 98, 34] : [228, 128, 44];
      if (!small && has && k === 5 && r === mid - 2) return [96, 120, 50];
      if (r === mid) return small ? (a % 4 === 0 ? [104, 146, 72] : soil) : [92, 134, 64];
      if (!small && (r === mid - 1 || r === mid + 1) && (a % 5 < 2)) return [110, 156, 76];
      return soil;
    }
  }
  return soil;
}

export function renderOverview(w: World): HTMLCanvasElement {
  return overviewPix(w).toCanvas();
}

/** The world map picture: one pixel per tile (also baked into the saved map as overview.png). */
export function overviewPix(w: World): Pix {
  const p = new Pix(w.size, w.size);
  const C: Record<number, RGB> = {
    [Biome.Deep]: [30, 54, 116], [Biome.Water]: [44, 90, 172], [Biome.River]: [74, 136, 214], [Biome.Ford]: [74, 136, 214],
    [Biome.Sand]: [226, 200, 136], [Biome.Grass]: [118, 164, 72], [Biome.Forest]: [66, 112, 56], [Biome.Swamp]: [86, 97, 70],
    [Biome.Desert]: [228, 196, 126], [Biome.Hills]: [150, 146, 100], [Biome.Snow]: [236, 242, 250], [Biome.Mountain]: [104, 94, 106],
  };
  for (let y = 0; y < w.size; y++)
    for (let x = 0; x < w.size; x++) {
      const i = y * w.size + x;
      let c = C[w.biome[i]];
      const b0 = w.biome[i];
      if ((b0 === Biome.Grass || b0 === Biome.Forest || b0 === Biome.Hills) && w.region && w.region[i] !== 255) {
        const t = REGION_TINT[w.regions[w.region[i]].kind];
        if (t) c = [c[0] + t[0] * 1.3, c[1] + t[1] * 1.3, c[2] + t[2] * 1.3];
      }
      if (w.deco[i] === Deco.Peak) c = [80, 72, 86];
      const f = 0.86 + w.level[i] * 0.07;
      // cliff edges show as a darker line
      const cliff = y > 0 && w.level[i - w.size] > w.level[i] && !w.ramp[i];
      const pv = w.paving[i];
      if (w.solid[i]) c = [92, 64, 52];
      else if (pv === Paving.Road || pv === Paving.Bridge || pv === Paving.Dock) c = [176, 120, 64];
      else if (pv === Paving.Plaza) c = [190, 182, 168];
      else if (pv === Paving.Field) c = [214, 180, 90];
      else if (pv === Paving.Path) c = [200, 160, 110];
      else if (pv === Paving.Garden) c = [136, 146, 85];
      else if (pv === Paving.Pasture) c = [130, 154, 94];
      else if (pv === Paving.Yard) c = [176, 140, 96];
      else if (pv === Paving.Rail) c = [110, 100, 100];
      p.set(x, y, cliff && !pv ? [c[0] * 0.55, c[1] * 0.55, c[2] * 0.6] : pv || w.solid[i] ? c : [c[0] * f, c[1] * f, c[2] * f]);
    }
  return p;
}
