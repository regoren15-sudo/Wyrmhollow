/**
 * Ground for the 32 px art, painted the way a pixel artist would build it:
 *  - grass: two calm tones in large areas, borders made of blades; on top of that kinds of sward
 *    in their own patches (meadow strokes, tall tussocks, short trodden grass with clover, herbs:
 *    plantain, dandelion, yarrow, thistle, flower colonies), never an even sprinkle;
 *  - earth ways: packed soil in one tone, wheel ruts running along the road with a grassy middle
 *    strip, gravel beds, grit and small stones, a worn rim where grass and soil fight;
 *  - paving: setts laid in courses with staggered joints, whole stones dropped at the ragged edge,
 *    moss in the joints where nobody walks;
 *  - water: depth from the bank (shallows showing stones on the bed, then deeper), a muddy bank with
 *    pebbles, the north bank's earth face visible above the water, a light edge on the south shore;
 *  - forest floor under trees: darker, with moss and leaf litter.
 *
 * Every pixel is a step on one palette ramp (palette.ts). Shade is applied as steps down the same
 * ramp (`groundPix` with a mask), so shadows stay in the palette and keep the ground's texture.
 */
import { Noise2D } from '../../world/noise';
import { hash2 } from '../../world/rng';
import { Biome, Paving, World } from '../../world/types';
import { Pix, RGB } from '../pixel';
import { R } from './palette';

const RAMPS: RGB[][] = [R.grass, R.dry, R.dirt, R.stone, R.water, R.wood, R.oak, R.autumn, R.flower, R.thatch, R.trodden];
const enum G { Grass = 0, Dry = 1, Dirt = 2, Stone = 3, Water = 4, Wood = 5, Leaf = 6, Autumn = 7, Flower = 8, Straw = 9, Trodden = 10 }
const enum K { Grass = 0, Way = 1, Paved = 2, Water = 3, Bank = 4 }

/** A way drawn along a line (tiles): a road (gets ruts) or a footpath; narrows towards a free end. */
export interface Way { pts: [number, number][]; w: number; kind: 'road' | 'path' }
export interface GroundOpts {
  /** Roads and paths as lines: smooth curves, junctions that flare into each other, tapering ends. */
  ways?: Way[];
  /** Water as a field over tiles (> 0.5 open water, 0.37..0.5 the muddy bank), instead of the tile grid. */
  water?: (tx: number, ty: number) => number;
  /** Seamless external textures (see `groundTexture`), laid over green grass, earth ways (paths, yards) and roads. */
  grassTexture?: RampTexture;
  dirtTexture?: RampTexture;
  roadTexture?: RampTexture;
  /**
   * Yards wear the grass round them (tiles): deeper, trampled, muddy sward with bare patches, thinning out
   * over this many tiles, so bare earth never meets fresh light green in a line. 0 / unset: off.
   */
  mudRim?: number;
}

/** A texture held as ramp + step per pixel (so shade can still step it down its ramp). */
export interface RampTexture { w: number; h: number; ramp: Uint8Array; step: Int8Array }

const RAMP_OF = { grass: G.Grass, dirt: G.Dirt, stone: G.Stone } as const;
/**
 * Turn a picture drawn in the colours of a few palette ramps (an imported ground texture) into ramp + step
 * per pixel; a colour off those ramps takes the nearest step of the nearest one.
 */
export function groundTexture(p: Pix, ramps: (keyof typeof RAMP_OF)[]): RampTexture {
  const ramp = new Uint8Array(p.w * p.h), step = new Int8Array(p.w * p.h);
  for (let i = 0; i < p.w * p.h; i++) {
    const r = p.data[i * 4], g = p.data[i * 4 + 1], b = p.data[i * 4 + 2];
    let bd = Infinity;
    for (const name of ramps)
      RAMPS[RAMP_OF[name]].forEach((c, k) => {
        const d = (r - c[0]) ** 2 * 2 + (g - c[1]) ** 2 * 4 + (b - c[2]) ** 2 * 3;
        if (d < bd) { bd = d; ramp[i] = RAMP_OF[name]; step[i] = k; }
      });
  }
  return { w: p.w, h: p.h, ramp, step };
}

export interface GroundLayers { W: number; H: number; ramp: Uint8Array; step: Int8Array; kind: Uint8Array }

/** Places that shape the ground around them (tiles): weeds at walls and fences, leaves and forest floor under trees, mud, straw. */
export interface GroundHint { x: number; y: number; r: number; kind: 'weeds' | 'leaves' | 'mud' | 'straw' | 'forest' }

const smoothstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Little plants as stamps. Letters: d/m/l/h = local grass two steps darker, one darker, one lighter,
 * two lighter; y/w/p/r/b/k = yellow, white, purple, red, blue, pink flower.
 */
const STAMPS: Record<string, string[]> = {
  plantain: ['.m...m.', '..mlm..', 'mllhllm', '..mlm..', '.m.d.m.'],
  dandelion: ['..y..', '.yyy.', '..m..', 'mlmlm', '.mdm.'],
  yarrow: ['.w.w.', 'wwwww', '.m.m.', '..m..', '.lml.'],
  thistle: ['..p..', '.ppp.', '..h..', 'lmlml', '.mdm.'],
  clover: ['.l.l..', 'lhlml.', '.mlm.l', '..m.lh', '...m..'],
  cloverFlower: ['..k...', '.kkk.l', '.lkml.', 'lhml..', '.m....'],
  bluebell: ['.b..', 'bb.b', '.mbb', '.m..', 'lml.'],
  sorrel: ['.r.', 'rr.', '.mr', '.m.', 'lml'],
};
const FLOWER: Record<string, number> = { y: 1, w: 0, p: 2, r: 3, b: 4, k: 5 };

/** Paint tiles x0..x1, y0..y1 at art scale A (pixels per logical unit). */
export function paintGround(w: World, x0: number, y0: number, x1: number, y1: number, A: number, hints: GroundHint[] = [], opts: GroundOpts = {}): GroundLayers {
  const T = 16 * A, W = (x1 - x0 + 1) * T, H = (y1 - y0 + 1) * T, N = W * H;
  const ramp = new Uint8Array(N), step = new Int8Array(N), kind = new Uint8Array(N), band = new Int8Array(N), wayT = new Float32Array(N), forest = new Uint8Array(N), hump = new Uint8Array(N);
  /** Earth surface for external textures: 1 = a way (path, yard), 2 = a road; gardens, banks and paving stay 0. */
  const surf = new Uint8Array(N);
  /** Damp grass along a bank (a band just outside the mud), a step deeper under a texture. */
  const wet = new Uint8Array(N);
  /** Dug garden soil (its edge gets overgrown below). */
  const garden = new Uint8Array(N);
  const s = w.seed;
  const nw = new Noise2D(s + 40), nl = new Noise2D(s + 41), nd = new Noise2D(s + 42), ne = new Noise2D(s + 43), np = new Noise2D(s + 44), nc = new Noise2D(s + 45), nf = new Noise2D(s + 46), nz = new Noise2D(s + 47);
  const tileIs = (f: (pv: number, b: number) => boolean) => (tx: number, ty: number) => {
    if (tx < 0 || ty < 0 || tx >= w.size || ty >= w.size) return 0;
    const i = ty * w.size + tx;
    return f(w.paving[i], w.biome[i]) ? 1 : 0;
  };
  const water = (b: number) => b === Biome.Water || b === Biome.River || b === Biome.Deep;
  const vec = !!opts.ways;
  const wayAt = tileIs((pv, b) => !water(b) && (((pv === Paving.Road || pv === Paving.Path) && !vec) || pv === Paving.Yard || pv === Paving.Plaza));
  const roadAt = tileIs((pv, b) => pv === Paving.Road || (pv === Paving.Bridge && water(b)));
  const plazaAt = tileIs((pv) => pv === Paving.Plaza);
  // with opts.mudRim yards are drawn apart from the other ways: an organic outline and their own dark,
  // dirty earth (a yard is worked and wet, a path is only walked)
  const organic = !!opts.mudRim;
  const yardAt = tileIs((pv, b) => !water(b) && pv === Paving.Yard);
  const wayNoYardAt = tileIs((pv, b) => !water(b) && (((pv === Paving.Road || pv === Paving.Path) && !vec) || pv === Paving.Plaza));
  // the yard field blurred over a few tiles: it falls off slowly, so the noise can bite whole bays and push
  // tongues out instead of only fraying the tile rectangle; still ~0.5 on the tiles' own edge
  const blurred = (f: (tx: number, ty: number) => number, R: number, spread: number, gain: number) => {
    const cache = new Map<number, number>();
    return (tx: number, ty: number) => {
      const key = (ty + 16) * (w.size + 32) + tx + 16, hit = cache.get(key);
      if (hit !== undefined) return hit;
      let sum = 0, wsum = 0;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const k = Math.exp(-(dx * dx + dy * dy) / spread);
        sum += f(tx + dx, ty + dy) * k; wsum += k;
      }
      const v = Math.min(1, (sum / wsum) * gain);
      cache.set(key, v);
      return v;
    };
  };
  const yardBlur = blurred(yardAt, 2, 2.2, 1.5);
  // a wider reach: a path coming to a yard opens into it like a funnel and its earth darkens on the way
  const yardWide = blurred(yardAt, 4, 7, 2.2);
  /** Pixels of yard earth (organic yards only). */
  const yardPx = new Uint8Array(N);
  const waterAt = tileIs((_pv, b) => water(b));
  const gardenAt = tileIs((pv) => pv === Paving.Garden);
  const smooth = (f: (x: number, y: number) => number, gx: number, gy: number) => {
    const fx = gx - 0.5, fy = gy - 0.5, xa = Math.floor(fx), ya = Math.floor(fy);
    let u = fx - xa, v = fy - ya; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    return f(xa, ya) * (1 - u) * (1 - v) + f(xa + 1, ya) * u * (1 - v) + f(xa, ya + 1) * (1 - u) * v + f(xa + 1, ya + 1) * u * v;
  };
  const gxOf = (x: number) => x0 * T + x, gyOf = (y: number) => y0 * T + y;

  // ---- road frame: where the middle of the road runs, so ruts follow it
  const spanCache = new Map<number, number>();
  /** Centre (tiles, across the road) of the road span through tile (tx, ty), along rows if `h`. */
  const centre = (tx: number, ty: number, h: boolean): number => {
    const key = (tx * 4096 + ty) * 2 + (h ? 1 : 0);
    const hit = spanCache.get(key);
    if (hit !== undefined) return hit;
    let c = NaN;
    for (const dy of [0, -1, 1, -2, 2]) {
      const ax = h ? tx : tx + dy, ay = h ? ty + dy : ty;
      if (!roadAt(ax, ay)) continue;
      let a = h ? ay : ax, b = a;
      while (h ? roadAt(ax, a - 1) : roadAt(a - 1, ay)) a--;
      while (h ? roadAt(ax, b + 1) : roadAt(b + 1, ay)) b++;
      c = (a + b + 1) / 2;
      break;
    }
    spanCache.set(key, c);
    return c;
  };

  // ---- ways along lines: distance to their union (smoothly blended, so junctions flare), and for roads
  // the position across and along the road, so ruts follow it
  const wayD = new Float32Array(N).fill(1e9), roadLat = new Float32Array(N).fill(NaN), roadAlong = new Float32Array(N);
  // the same for footpaths (footprints follow them) and which path it is (so each has its own walkers)
  const pathLat = new Float32Array(N).fill(NaN), pathAlong = new Float32Array(N), pathId = new Uint8Array(N);
  let wayNo = 0;
  const smin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
  for (const way of opts.ways ?? []) {
    const P = way.pts, segL: number[] = [];
    let total = 0;
    for (let k = 0; k + 1 < P.length; k++) { const l = Math.hypot(P[k + 1][0] - P[k][0], P[k + 1][1] - P[k][1]); segL.push(l); total += l; }
    const hw = way.w / 2;
    const bx0 = Math.min(...P.map((p) => p[0])) - hw - 1.5, bx1 = Math.max(...P.map((p) => p[0])) + hw + 1.5;
    const by0 = Math.min(...P.map((p) => p[1])) - hw - 1.5, by1 = Math.max(...P.map((p) => p[1])) + hw + 1.5;
    const px0 = Math.max(0, Math.floor((bx0 - x0) * T)), px1 = Math.min(W - 1, Math.ceil((bx1 - x0) * T));
    const py0 = Math.max(0, Math.floor((by0 - y0) * T)), py1 = Math.min(H - 1, Math.ceil((by1 - y0) * T));
    for (let y = py0; y <= py1; y++)
      for (let x = px0; x <= px1; x++) {
        const tx = (gxOf(x) + 0.5) / T, ty = (gyOf(y) + 0.5) / T;
        let best = Infinity, along = 0, lat = 0, acc = 0;
        for (let k = 0; k + 1 < P.length; k++) {
          const [ax, ay] = P[k], [bx, by] = P[k + 1], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-6;
          const t = Math.max(0, Math.min(1, ((tx - ax) * dx + (ty - ay) * dy) / l2));
          const d = Math.hypot(tx - ax - dx * t, ty - ay - dy * t);
          if (d < best) { best = d; along = acc + t * segL[k]; lat = ((tx - ax) * dy - (ty - ay) * dx) / Math.sqrt(l2); }
          acc += segL[k];
        }
        // a footpath narrows where it ends; a road keeps its width
        const taper = way.kind === 'path' ? Math.max(0.45, Math.min(1, along / 0.9, (total - along) / 0.9)) : 1;
        const sd = best - hw * taper, i = y * W + x;
        wayD[i] = smin(wayD[i], sd, 0.5);
        if (way.kind === 'road' && best < hw + 0.6 && (Number.isNaN(roadLat[i]) || best < Math.abs(roadLat[i]))) { roadLat[i] = lat; roadAlong[i] = along; }
        if (way.kind === 'path' && best < hw + 0.3 && (Number.isNaN(pathLat[i]) || best < Math.abs(pathLat[i]))) { pathLat[i] = lat; pathAlong[i] = along; pathId[i] = wayNo; }
      }
    wayNo++;
  }

  // ---- pass 1: what lies where, and the broad tone of every area
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x, lx = gxOf(x) / A, ly = gyOf(y) / A, tx = lx / 16, ty = ly / 16;
      const TX = Math.floor(tx), TY = Math.floor(ty);
      // warped low-frequency fields: patches of deeper and plainer green, a few drier places
      const wx = lx + nw.noise(lx * 0.018, ly * 0.018) * 22, wy = ly + nw.noise(lx * 0.018 + 31, ly * 0.018) * 22;
      const lush = nl.fbm(wx * 0.011, wy * 0.011, 3) + nl.noise(lx * 0.22, ly * 0.22) * 0.05 + nl.noise(lx * 0.05 + 9, ly * 0.05) * 0.05;
      const dry = nd.fbm(wx * 0.007 + 50, wy * 0.007, 2) + nd.noise(lx * 0.2, ly * 0.2) * 0.03;
      let b = lush > 0.16 ? 3 : lush > -0.32 ? 4 : 5;
      let r: number = G.Grass;
      if (dry > 0.3) { r = G.Dry; b = dry > 0.38 ? 2 : 1; } else if (dry > 0.23) b = 5; // a yellow-green ring eases into the dry patch
      band[i] = r === G.Dry ? 10 + b : b;
      ramp[i] = r; step[i] = b; kind[i] = K.Grass;
      // water: deeper away from the bank, the bank ragged at a medium scale
      const edge = opts.water ? ne.noise(lx * 0.05, ly * 0.05) * 0.12 + ne.noise(lx * 0.14, ly * 0.14) * 0.05 : ne.noise(lx * 0.035, ly * 0.035) * 0.26 + ne.noise(lx * 0.12, ly * 0.12) * 0.07;
      const wt = (opts.water ? opts.water(tx, ty) : smooth(waterAt, tx, ty)) + edge;
      if (wt > 0.24 && wt <= 0.37) wet[i] = 1;
      if (wt > 0.5) {
        const depth = wt + nz.noise(lx * 0.08, ly * 0.05) * 0.06;
        kind[i] = K.Water; ramp[i] = G.Water; step[i] = depth > 0.84 ? 1 : depth > 0.7 ? 2 : depth > 0.58 ? 3 : 4;
        continue;
      }
      if (wt > 0.37) { kind[i] = K.Bank; ramp[i] = G.Dirt; step[i] = wt > 0.45 ? 1 : 2; continue; }
      // a dug garden: soil in furrows, lit ridges
      if (gardenAt(TX, TY) && smooth(gardenAt, tx, ty) > 0.55) {
        const row = (gyOf(y) + 2) % (6 * A);
        kind[i] = K.Way; ramp[i] = G.Dirt; step[i] = row < A ? 1 : row < 2 * A ? 4 : row < 4 * A ? 3 : 2;
        garden[i] = 1;
        continue;
      }
      // earth ways
      const wn = ne.noise(lx * 0.055, ly * 0.055) * 0.18 + ne.noise(lx * 0.16, ly * 0.16) * 0.08 + ne.noise(lx * 0.4, ly * 0.4) * 0.03;
      let t = Math.max(smooth(organic ? wayNoYardAt : wayAt, tx, ty) + wn, 0.5 - wayD[i] * 1.6 + wn * 0.8);
      if (organic) {
        // a yard's edge follows no tile: broad tongues and bays (large warped noise), smaller bites on them
        const yw = smooth(yardWide, tx, ty);
        // the path widens as it nears the yard (up to ~1.6 tiles on each side), so it opens into it gradually
        if (yw > 0.01 && wayD[i] < 1e8) t = Math.max(t, 0.5 - (wayD[i] - yw * 1.6) * 1.6 + wn * 0.8);
        const yf = smooth(yardBlur, tx, ty);
        if (yf > 0.01) {
          const big = nd.noise(lx * 0.021 + 70, ly * 0.021 - 30) * 0.5 + nd.noise(lx * 0.06 - 11, ly * 0.06 + 70) * 0.2 + nd.noise(lx * 0.14 + 5, ly * 0.14 - 9) * 0.1;
          const ty2 = yf + wn + big;
          t = Math.max(t, ty2);
          if (ty2 > 0.5) yardPx[i] = 1; // a path crossing the yard is its earth too, only walked more
        }
      }
      wayT[i] = t;
      if (t <= 0.5) continue;
      kind[i] = smooth(plazaAt, tx, ty) > 0.35 ? K.Paved : K.Way;
      ramp[i] = G.Dirt; step[i] = 3;
      if (kind[i] === K.Way) surf[i] = 1;
      // wheel ruts along the road: a groove with its north wall in shade and its south wall lit
      if (vec && !Number.isNaN(roadLat[i])) {
        if (surf[i]) surf[i] = 2;
        const d = roadLat[i] * T, along = roadAlong[i], gauge = 0.37 * T, wob = np.noise(along * 1.1, 3) * 3 * A / 2;
        for (const side of [-1, 1]) {
          const depth = np.noise(along * 0.9 + side * 13, 7);
          if (depth < -0.15) continue;
          const q = d - (side * gauge + wob + np.noise(along * 3 + side * 5, 2) * A);
          // the groove: two steps down where deep, one where shallow; its south wall catches light
          if (q >= -0.5 * A && q < 0.5 * A) step[i] = depth > 0.25 && hash2(gxOf(x) >> 1, side, s, 701) < 0.85 ? 1 : 2;
          else if (q >= 0.5 * A && q < A && depth > 0.1 && hash2(gxOf(x) >> 2, side, s, 702) < 0.6) step[i] = 4;
        }
        if (Math.abs(d - wob) < gauge - 3 * A && nc.noise(along * 2, 1) > 0.05) hump[i] = 1;
      } else if (!vec && (roadAt(TX, TY) || roadAt(TX, Math.round(ty - 0.5)) || roadAt(Math.round(tx - 0.5), TY))) {
        const h = roadAt(TX - 1, TY) + roadAt(TX + 1, TY) >= roadAt(TX, TY - 1) + roadAt(TX, TY + 1);
        const along = h ? tx : ty, across = h ? ty : tx;
        const f = along - Math.floor(along), nb = f < 0.5 ? -1 : 1;
        const c0 = centre(h ? TX : TX, h ? TY : TY, h), c1 = centre(h ? TX + nb : TX, h ? TY : TY + nb, h);
        let c = c0;
        if (!Number.isNaN(c0) && !Number.isNaN(c1)) { const k = smoothstep(0, 1, Math.abs(f - 0.5)); c = c0 + (c1 - c0) * k * 0.5; }
        if (!Number.isNaN(c)) {
          if (surf[i]) surf[i] = 2;
          const d = (across - c) * T, wob = np.noise(along * 1.1, 3) * 3 * A / 2, gauge = 0.37 * T;
          for (const side of [-1, 1]) {
            // each rut comes and goes: deep in places, shallow in others, gone where the ground is hard
            const depth = np.noise(along * 0.9 + side * 13, 7);
            if (depth < -0.15) continue;
            const q = d - (side * gauge + wob + np.noise(along * 3 + side * 5, 2) * A);
            // a shallow groove one step darker, its far side catching a little light; no hard line
            if (q >= -0.5 * A && q < 0.5 * A) step[i] = depth > 0.25 && hash2(gxOf(x) >> 1, side, s, 701) < 0.85 ? 2 : 3;
            else if (q >= 0.5 * A && q < A && depth > 0.1 && hash2(gxOf(x) >> 2, side, s, 702) < 0.5) step[i] = 4;
          }
          // the hump between the ruts keeps a little grass
          if (Math.abs(d - wob) < gauge - 3 * A && nc.noise(along * 2, 1) > 0.05) hump[i] = 1;
        }
      }
    }

  // ---- paving: setts in courses, joints staggered, whole stones dropped at the edge
  // courses of different heights (stones of one course match), stones of different widths, staggered
  const courseH = [4, 4, 5, 4, 5, 4].map((v) => Math.round((v * A) / 2)), cycle = courseH.reduce((a, b) => a + b, 0);
  const courseOf = (gy: number): [number, number, number] => {
    const c = Math.floor(gy / cycle), r = gy - c * cycle;
    let k = 0, acc = 0;
    while (r >= acc + courseH[k]) acc += courseH[k++];
    return [c * courseH.length + k, r - acc, courseH[k]];
  };
  const sw0 = Math.round(3 * A);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (kind[i] !== K.Paved) continue;
      const gx = gxOf(x), gy = gyOf(y);
      const [k, yy, ch] = courseOf(gy + Math.round(np.noise(gx * 0.03, 5) * 1.2));
      const off = Math.floor(hash2(k, 0, s, 900) * sw0);
      const bnd = (j: number) => j * sw0 + off + Math.round((hash2(j, k, s, 901) - 0.5) * sw0 * 0.8);
      let j = Math.floor((gx - off) / sw0);
      if (gx < bnd(j)) j--; else if (gx >= bnd(j + 1)) j++;
      const sx0 = bnd(j), sx1 = bnd(j + 1), xx = gx - sx0, wS = sx1 - sx0;
      // does this stone exist? decided at its centre, so the edge is made of whole stones
      const cx = (sx0 + wS / 2) / A / 16, cy = (gy - yy + ch / 2) / A / 16;
      const inn = smooth(plazaAt, cx, cy) + ne.noise(cx * 3.1, cy * 3.1) * 0.25;
      if (inn < 0.48) { kind[i] = K.Way; continue; }
      // joints, and corners cut so every sett is a rounded block
      const r2 = 1;
      const corner = (xx < r2 || xx >= wS - 1 - r2) && (yy < r2 || yy >= ch - 1 - r2) && (Math.min(xx, wS - 2 - xx) + Math.min(yy, ch - 2 - yy) < r2);
      if (xx === wS - 1 || yy === ch - 1 || corner) {
        // grass in the joints: in mossy patches, and much more at the edge where few feet go
        const mossy = (nc.noise(gx * 0.02, gy * 0.02) > 0.15 && hash2(gx, gy, s, 902) < 0.45) || (inn < 0.62 && hash2(gx, gy, s, 905) < 0.65);
        ramp[i] = mossy ? G.Grass : G.Dirt; step[i] = mossy ? 2 : 1;
        continue;
      }
      const tone = hash2(j, k, s, 903);
      let st = tone < 0.3 ? 3 : tone < 0.9 ? 4 : 5;
      if (yy === 0 || xx === 0) st += 1; else if (yy === ch - 2 || xx === wS - 2) st -= 1;
      if (inn < 0.62 && hash2(j, k, s, 904) < 0.35) st -= 1; // sunk, dirty stones at the edge
      ramp[i] = tone > 0.96 ? G.Dirt : G.Stone; step[i] = tone > 0.96 ? st + 1 : st; // now and then a brownish stone
    }

  // ---- pass 2: borders. Blades push up into the patch above; grass overhangs ways and banks (a dark
  // lip on the earth under it); the north bank shows its earth face above the water; light on the south shore.
  const blade = (gx: number, gy: number) => [0, 1, 2, 1, 3, 0, 2, 4, 1, 2, 0, 3, 5, 1][Math.floor(hash2(gx, Math.floor(gy / 7), s, 810) * 14)] * (A > 1 ? 1 : 0.5) | 0;
  const ramp2 = ramp.slice(), step2 = step.slice(), kind2 = kind.slice(), band2 = band.slice();
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x, L = blade(gxOf(x), gyOf(y));
      for (let k = 1; k <= L && y + k < H; k++) {
        const j = i + k * W;
        if (kind[j] !== K.Grass) break;
        if (kind[i] === K.Grass && band[j] === band[i]) continue;
        if (kind[i] === K.Water || kind[i] === K.Paved) break;
        // the blade's tip a step lighter: on a textured sward these tips line up into a bright contour along
        // every edge, so there the blade keeps its own tone
        // (the blade also carries its patch's band, so a texture laid later keeps it instead of smoothing it away)
        ramp2[i] = ramp[j]; step2[i] = step[j] + (k === L && !opts.grassTexture ? 1 : 0); kind2[i] = K.Grass; band2[i] = band[j];
        break;
      }
      if (kind[i] === K.Bank && y > 0 && kind[i - W] === K.Grass) step2[i] = Math.max(0, step[i] - 1);
      else if (kind[i] === K.Way && y > 0 && kind[i - W] === K.Grass && L % 2) step2[i] = Math.max(0, step[i] - 1);
      if (kind[i] !== K.Water) {
        // the bank's face: earth just above water further down
        for (let k = 1; k <= 3 * A && y + k < H; k++) if (kind[i + k * W] === K.Water) { ramp2[i] = G.Dirt; step2[i] = k === 1 ? 0 : k <= A ? 1 : 2; kind2[i] = K.Bank; break; }
      } else {
        if (y > 0 && kind[i - W] !== K.Water) step2[i] = 0; // shade right under the north bank
        else if (y > A && kind[i - A * W] !== K.Water) step2[i] = 1;
        if (y + 1 < H && kind[i + W] !== K.Water) step2[i] = 5; // a light edge on the south shore
      }
    }
  ramp.set(ramp2); step.set(step2); kind.set(kind2); band.set(band2);
  // sideways too: where two patches of sward meet along a line running up and down, the edge would stay a
  // straight pixel staircase. Short clusters (1-3 px, two rows tall) of each side reach into the other.
  {
    const r3 = ramp.slice(), s3 = step.slice(), b3 = band.slice();
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (kind[i] !== K.Grass) continue;
        for (const dir of [-1, 1]) {
          const L = [0, 1, 0, 2, 1, 0, 3, 1, 0, 2][Math.floor(hash2(gxOf(x) * 2 + (dir > 0 ? 1 : 0), Math.floor(gyOf(y) / 2), s, 811) * 10)] * (A > 1 ? 1 : 0.5) | 0;
          for (let k = 1; k <= L; k++) {
            const xx = x + dir * k;
            if (xx < 0 || xx >= W) break;
            const j = y * W + xx;
            if (kind[j] !== K.Grass) break;
            if (band[j] === band[i]) continue;
            r3[j] = ramp[i]; s3[j] = step[i]; b3[j] = band[i];
          }
        }
      }
    ramp.set(r3); step.set(s3); band.set(b3);
  }

  const put = (x: number, y: number, r: number, st: number, onlyOn = K.Grass) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = y * W + x;
    if (kind[i] !== onlyOn) return;
    ramp[i] = r; step[i] = st;
  };
  const at = (x: number, y: number) => Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x));
  const localGrass = (x: number, y: number) => { const i = at(x, y); return { r: ramp[i], st: step[i] }; };
  const tuft = (x: number, y: number, h: number, tall: number) => {
    const { r, st } = localGrass(x, y);
    if (kind[at(x, y)] !== K.Grass) return;
    const n = 2 + Math.floor(h * 3), hgt = tall + Math.floor(h * 2);
    for (let b = 0; b < n; b++) {
      const off = b * 2 - (n - 1), top = hgt - (Math.abs(off) > 1 ? 1 : 0);
      for (let k = 0; k < top; k++) put(x + Math.round(off * (k / top) * 0.7), y - k, r, st + (k === top - 1 ? 2 : 1));
    }
    put(x - 1, y + 1, r, st - 1); put(x, y + 1, r, st - 1); put(x + 1, y + 1, r, st - 1);
  };
  const stamp = (name: string, x: number, y: number) => {
    const rows = STAMPS[name], g = localGrass(x, y);
    if (g.r !== G.Grass && g.r !== G.Dry) return;
    rows.forEach((row, j) => {
      for (let k = 0; k < row.length; k++) {
        const ch2 = row[k];
        if (ch2 === '.') continue;
        const px = x + k - (row.length >> 1), py = y + j - rows.length + 1;
        if (ch2 in FLOWER) put(px, py, G.Flower, FLOWER[ch2]);
        else put(px, py, g.r, g.st + ({ d: -2, m: -1, l: 1, h: 2 } as Record<string, number>)[ch2]);
      }
    });
  };
  /** Scatter over a jittered grid: `p(lx, ly)` the chance per cell, `f` draws at a pixel. */
  const scatter = (cell: number, salt: number, p: (lx: number, ly: number, x: number, y: number) => number, f: (x: number, y: number, h: number) => void) => {
    for (let cy = 0; cy < H; cy += cell)
      for (let cx = 0; cx < W; cx += cell) {
        const gx = gxOf(cx), gy = gyOf(cy);
        const x = cx + Math.floor(hash2(gx, gy, s, salt + 1) * cell), y = cy + Math.floor(hash2(gx, gy, s, salt + 2) * cell);
        if (x >= W || y >= H) continue;
        if (hash2(gx, gy, s, salt) < p(gxOf(x) / A, gyOf(y) / A, x, y)) f(x, y, hash2(gx, gy, s, salt + 3));
      }
  };
  const isGrass = (x: number, y: number) => kind[at(x, y)] === K.Grass;
  const isWay = (x: number, y: number) => kind[at(x, y)] === K.Way && ramp[at(x, y)] === G.Dirt;

  // ---- forest floor: darker ground with moss and litter under the trees, ragged at its edge
  for (const h of hints) {
    if (h.kind !== 'forest') continue;
    const hx = (h.x - x0) * T, hy = (h.y - y0) * T, r = h.r * T;
    for (let y = Math.max(0, Math.floor(hy - r)); y < Math.min(H, hy + r); y++)
      for (let x = Math.max(0, Math.floor(hx - r)); x < Math.min(W, hx + r); x++) {
        const d = Math.hypot((x - hx) / r, (y - hy) / (r * 0.8));
        if (d > 0.8 + nc.noise(gxOf(x) * 0.08, gyOf(y) * 0.08) * 0.3) continue;
        forest[y * W + x] = 1;
      }
  }
  for (let i = 0; i < N; i++) if (forest[i] && kind[i] === K.Grass) { ramp[i] = G.Grass; step[i] = Math.max(1, Math.min(step[i], 3) - 1); }

  const zone = (lx: number, ly: number) => nf.noise(lx * 0.016 + 11, ly * 0.016); // < -0.2 short, > 0.25 tall, else meadow

  // ---- external textures (opts.*Texture) take the place of the drawn base: steps go onto every green grass
  // and earth-way pixel, in world coordinates so neighbouring areas join. The sward pass below then still
  // draws its tall tussocks, clover, herbs and flowers on top, so the meadow keeps its kinds of grass.
  const texAt = (tex: RampTexture, x: number, y: number) => {
    const gx = gxOf(x), gy = gyOf(y);
    return (((gy % tex.h) + tex.h) % tex.h) * tex.w + (((gx % tex.w) + tex.w) % tex.w);
  };
  const clampStep = (r: number, st: number) => Math.max(0, Math.min(RAMPS[r].length - 1, st));
  const { grassTexture, dirtTexture, roadTexture } = opts;
  if (grassTexture || dirtTexture || roadTexture)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (grassTexture && kind[i] === K.Grass && ramp[i] === G.Grass) {
          const j = texAt(grassTexture, x, y);
          // the broad patches of deeper and plainer green (pass 1, band 3..5) and the kinds of sward (tall
          // grass grows thick and dark, short grazed grass is lighter) move the texture a step down or up,
          // so a meadow is not one carpet; very large soft patches of deeper green come and go over it
          const broad = band[i] < 10 ? band[i] - 4 : 0;
          // the edges of these patches are ragged, not smooth contour lines: small clusters (medium noise) and
          // single pixels (a hash on 2 x 2 cells) shift every threshold a little
          const lx = gxOf(x) / A, ly = gyOf(y) / A;
          const rag = nz.noise(lx * 0.35 + 7, ly * 0.35) * 0.05 + (hash2(gxOf(x) >> 1, gyOf(y) >> 1, s, 1601) - 0.5) * 0.06;
          const z = zone(lx, ly) + rag, sward = z > 0.2 ? -1 : z < -0.25 ? 1 : 0;
          const deep = nz.fbm(lx * 0.006 + 90, ly * 0.006, 2) + nz.noise(lx * 0.05, ly * 0.05) * 0.06 + rag > 0.12 ? -1 : 0;
          // the whole sward a step deeper than the texture: the trees' shade is deep and cool, a light dusty
          // meadow makes them look set on another ground
          ramp[i] = grassTexture.ramp[j];
          step[i] = clampStep(ramp[i], grassTexture.step[j] - 1 + Math.max(-2, Math.min(1, broad + sward + deep)) - (forest[i] ? 1 : 0) - (wet[i] ? 1 : 0));
        } else if (grassTexture && kind[i] === K.Grass && ramp[i] === G.Dry) {
          // dry patches a step deeper too, or they glare like dust beside the deeper sward
          step[i] = clampStep(G.Dry, step[i] - 1);
        } else if (kind[i] === K.Way && ramp[i] === G.Dirt && surf[i]) {
          const tex = surf[i] === 2 ? roadTexture ?? dirtTexture : dirtTexture;
          if (!tex) continue;
          const j = texAt(tex, x, y);
          // the drawn ruts and dips (steps away from the plain 3) stay as a shift of the texture's soil;
          // its stones stay as they are
          ramp[i] = tex.ramp[j];
          step[i] = tex.ramp[j] === G.Dirt ? clampStep(G.Dirt, tex.step[j] + step[i] - 3) : tex.step[j];
        }
      }

  // ---- pass 3: the sward, in kinds that keep to their own patches
  const herbs = (lx: number, ly: number) => nf.noise(lx * 0.03, ly * 0.03 + 50);
  // meadow strokes: short blades one step lighter, a dark one under (a texture brings its own)
  if (!grassTexture) scatter(3, 815, (lx, ly, x, y) => (isGrass(x, y) ? smoothstep(-0.3, 0.3, nc.noise(lx * 0.03 + 17, ly * 0.03)) * (zone(lx, ly) < -0.2 ? 0.12 : 0.4) : 0), (x, y, h) => {
    const { r, st } = localGrass(x, y);
    if (h < 0.6) { put(x, y, r, st + 1); if (A > 1) put(x, y - 1, r, st + 1); put(x, y + 1, r, st - 1); }
    else { put(x, y, r, st - 1); put(x + 1, y, r, st - 1); }
  });
  // tall tussocks: big tufts close together where the zone says so, and along the forest's edge
  scatter(Math.round(3.5 * A), 820, (lx, ly, x, y) => (isGrass(x, y) ? Math.max(smoothstep(0.1, 0.4, zone(lx, ly)) * 0.75, forest[at(x, y)] ? 0.1 : 0.06) : 0), (x, y, h) => tuft(x, y, h, 3 + 2 * A));
  // under a texture the light specks (clover, herbs, flowers) come a third less often: on the deeper sward
  // they would sprinkle the meadow with dust
  const specks = grassTexture ? 0.66 : 1;
  // short trodden grass: clover patches
  scatter(Math.round(4 * A), 830, (lx, ly, x, y) => (isGrass(x, y) && !forest[at(x, y)] && zone(lx, ly) < -0.15 ? 0.5 * specks : 0), (x, y, h) => stamp(h < 0.8 ? 'clover' : 'cloverFlower', x, y));
  // herbs: plantain and dandelion near ways, yarrow and thistle in rough grass, sorrel and bluebells here and there
  scatter(Math.round(9 * A), 840, (lx, ly, x, y) => (isGrass(x, y) && !forest[at(x, y)] && herbs(lx, ly) > 0.22 ? 0.45 * specks : 0), (x, y, h) => {
    const near = wayT[at(x, y)] > 0.3, rough = zone(gxOf(x) / A, gyOf(y) / A) > 0.1;
    stamp(near ? (h < 0.6 ? 'plantain' : 'dandelion') : rough ? (h < 0.3 ? 'yarrow' : h < 0.65 ? 'thistle' : 'sorrel') : h < 0.45 ? 'dandelion' : h < 0.6 ? 'yarrow' : h < 0.8 ? 'plantain' : 'bluebell', x, y);
    // herbs come in small groups
    for (let k = 1; k < 3; k++) if (hash2(x, y + k, s, 845) < 0.35) stamp(near ? 'plantain' : h < 0.3 ? 'yarrow' : h < 0.6 ? 'dandelion' : 'plantain', x + Math.round((hash2(x + k, y, s, 846) - 0.5) * 10 * A), y + Math.round((hash2(x, y - k, s, 847) - 0.5) * 6 * A));
  });
  // flower colonies of one kind
  const fc = 22 * A;
  scatter(fc, 850, (lx, ly, x, y) => (isGrass(x, y) && !forest[at(x, y)] && nf.noise(lx * 0.02, ly * 0.02) > 0.12 && wayT[at(x, y)] < 0.3 ? 0.45 * specks : 0), (ox, oy, h) => {
    const col = Math.floor(h * 5), n = 4 + Math.floor(hash2(ox, oy, s, 851) * 8);
    for (let k = 0; k < n; k++) {
      const a = hash2(ox, oy + k, s, 852) * Math.PI * 2, d = Math.sqrt(hash2(ox, oy + k, s, 853)) * 7 * A;
      const x = Math.round(ox + Math.cos(a) * d), y = Math.round(oy + Math.sin(a) * d * 0.7);
      if (!isGrass(x, y)) continue;
      const g = localGrass(x, y);
      put(x, y + 1, g.r, g.st - 1); put(x, y + 2, g.r, g.st - 1);
      put(x, y, G.Flower, col);
      if (A > 1 && k % 2) { put(x + 1, y, G.Flower, col); put(x, y - 1, G.Flower, col); }
    }
  });

  // ---- a road is driven over, not swept: carts leave it smeared and churned.
  //  - streaks run along it (many wheels, a little off each other): bands slow along the road, quick across;
  //  - besides the deep ruts, fainter tracks of narrower carts wander a little inside them;
  //  - smeared mud lies in patches, darker where it is wet, worst where the wheels go;
  //  - the middle, between the ruts, is churned by hooves: small dark dints in pairs.
  // Footpaths only get the mud. Everything is a step up or down the soil's ramp.
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (kind[i] !== K.Way || ramp[i] !== G.Dirt || !surf[i]) continue;
      const gx = gxOf(x), gy = gyOf(y);
      const onRoad = surf[i] === 2 && !Number.isNaN(roadLat[i]);
      // on a road the mud is dragged out along it by the wheels: sampled slow along, quick across
      const mud = onRoad
        ? nz.fbm(roadAlong[i] * 0.45 + 40, roadLat[i] * 2.2, 3) + nz.noise(gx * 0.1 / A, gy * 0.1 / A) * 0.12
        : nz.fbm(gx * 0.012 / A + 40, gy * 0.012 / A, 3) + nz.noise(gx * 0.08 / A, gy * 0.08 / A) * 0.12;
      let d = mud > 0.42 ? -2 : mud > 0.24 ? -1 : 0;
      if (onRoad) {
        const lat = roadLat[i] * T, along = roadAlong[i];
        const streak = nc.noise(along * 0.7 + 30, lat * 0.9 / A);
        if (streak > 0.38) d -= 1; else if (streak < -0.5) d += 1;
        // narrower carts: a fainter pair of tracks inside the main ruts
        for (const side of [-1, 1]) {
          const q = lat - (side * 0.24 * T + np.noise(along * 1.6, side * 9) * 2 * A);
          if (Math.abs(q) < 0.5 * A && np.noise(along * 1.2 + side * 4, 11) > -0.05) d -= 1;
        }
        // hooves in the middle
        if (Math.abs(lat) < 0.16 * T && hash2(gx >> 1, gy >> 1, s, 1401) < 0.05) { d -= 1; if (x + 1 < W && kind[i + 1] === K.Way && ramp[i + 1] === G.Dirt) step[i + 1] = clampStep(G.Dirt, step[i + 1] - 1); }
        // the ruts hold the mud: wetter where both meet
        if (mud > 0.24 && step[i] <= 2) d -= 1;
      } else if (surf[i] === 1 && !Number.isNaN(pathLat[i])) {
        // a footpath is trodden by boots: prints left, right, left along it. Three walkers per path, each with
        // its own stride, gait width and drift, and every single step jittered (length, sideways, a print
        // now and then too faint to see), so the zigzag never repeats.
        const lat = pathLat[i], along = pathAlong[i], pid = pathId[i];
        for (let walker = 0; walker < 3 && !(d < -1); walker++) {
          const stride = 0.26 + hash2(pid, walker, s, 1501) * 0.08; // tiles per step
          const phase = hash2(pid, walker, s, 1502) * stride, drift = (hash2(pid, walker, s, 1503) - 0.5) * 0.16;
          const k = Math.floor((along + phase) / stride);
          for (const kk of [k - 1, k, k + 1]) {
            if (hash2(kk, pid * 7 + walker, s, 1504) < 0.22) continue; // a faint step, no print
            const ca = kk * stride - phase + stride / 2 + (hash2(kk, walker, s, 1505) - 0.5) * stride * 0.35;
            const side = (kk & 1) ? 1 : -1, gait = 0.055 + hash2(kk, walker, s, 1506) * 0.03;
            const cl = drift + side * gait + (hash2(kk, walker, s, 1507) - 0.5) * 0.04 + np.noise(along * 0.8, pid + walker * 3) * 0.06;
            const da = (along - ca) * T, dl = (lat - cl) * T;
            const r = (da / (1.6 * A)) ** 2 + (dl / (0.9 * A)) ** 2; // a print: longer along the path than across
            if (r < 1) { d -= r < 0.35 && walker === 0 ? 2 : 1; break; }
          }
        }
        // the middle, where most feet go, packed a touch darker
        if (Math.abs(lat) < 0.12 && nc.noise(along * 2.3, pid * 5) > 0.1) d -= 1;
      }
      if (d) step[i] = clampStep(G.Dirt, step[i] + Math.max(-2, Math.min(1, d)));
    }

  // ---- trodden ways: a way is worn down into the ground, not painted on it.
  //  - under the north edge the grass lip throws a band of shade onto the earth (2 steps, then 1);
  //  - the south edge, where the ground climbs back to the grass, catches a little light;
  //  - the sides, where nobody walks, are a step darker in a narrow ragged band;
  //  - the grass along the way grows thicker and darker (it is not walked on), with taller tufts.
  {
    const wayDirt = (j: number) => kind[j] === K.Way && surf[j] > 0;
    const lipStep = new Int8Array(N);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!wayDirt(i)) continue;
        // how far up to the grass lip, and how far down to the grass on the far side
        let up = 0, down = 0;
        for (let k = 1; k <= 3 * A && y - k >= 0; k++) if (kind[i - k * W] === K.Grass) { up = k; break; } else if (kind[i - k * W] !== K.Way) break;
        for (let k = 1; k <= A && y + k < H; k++) if (kind[i + k * W] === K.Grass) { down = k; break; }
        const wob = hash2(gxOf(x) >> 1, gyOf(y) >> 2, s, 1201) < 0.3 ? 1 : 0; // the shade's edge is ragged
        let d = 0;
        if (up && up <= A + wob) d -= 2;
        else if (up && up <= 2 * A + wob) d -= 1;
        else if (down) d += 1;
        // the untrodden sides: a narrow ragged band a step darker (the middle keeps the plain tone, so the
        // contrast stays one step and never turns into blotches)
        else if (wayT[i] - 0.5 < 0.05 + hash2(gxOf(x) >> 1, gyOf(y) >> 1, s, 1202) * 0.05) d -= 1;
        lipStep[i] = d;
      }
    for (let i = 0; i < N; i++) if (lipStep[i] && (ramp[i] === G.Dirt || ramp[i] === G.Stone)) step[i] = clampStep(ramp[i], step[i] + lipStep[i]);
    // grass along the way: thicker, a step deeper, with taller tufts
    for (let i = 0; i < N; i++) if (kind[i] === K.Grass && ramp[i] === G.Grass && wayT[i] > 0.42 && wayT[i] <= 0.5) step[i] = clampStep(G.Grass, step[i] - 1);
    scatter(Math.round(2 * A), 1210, (_lx, _ly, x, y) => { const t = wayT[at(x, y)]; return t > 0.3 && t <= 0.5 && isGrass(x, y) ? 0.45 : 0; }, (x, y, h) => tuft(x, y, h, 3 + A));
  }

  // ---- the ways: worn rim, grit, gravel beds, small stones
  // the rim: bare earth breaking into the grass, and tufts holding out on the earth
  // The edge is torn, not a line: worn bites of earth reach into the grass (two or three rows, ragged),
  // and grass holds out on the earth in islands of a few pixels with a tuft, a dark rim of soil under them.
  scatter(Math.round(2 * A), 860, (_lx, _ly, x, y) => { const t = wayT[at(x, y)]; return t > 0.36 && t < 0.5 && isGrass(x, y) ? 0.5 : t >= 0.5 && t < 0.66 && isWay(x, y) ? 0.35 : 0; }, (x, y, h) => {
    if (isGrass(x, y)) {
      const n = 3 + Math.floor(h * 5), rows = 1 + Math.floor(hash2(x, y, s, 861) * 3);
      for (let r = 0; r < rows; r++)
        for (let k = r; k < n - r; k++) {
          const xx = x + k - (n >> 1), yy = y + r + (k % 2);
          if (!isGrass(xx, yy)) continue;
          const j = at(xx, yy);
          ramp[j] = G.Dirt; step[j] = k === r ? 2 : 3; kind[j] = K.Way; surf[j] = surf[j] || 1;
        }
    } else {
      const n = 2 + Math.floor(h * 4), rows = 1 + Math.floor(hash2(x, y, s, 862) * 2);
      for (let r = 0; r < rows; r++)
        for (let k = r; k < n - r; k++) {
          const j = at(x + k - (n >> 1), y - r);
          if (kind[j] !== K.Way || !surf[j]) continue;
          kind[j] = K.Grass; ramp[j] = G.Grass; step[j] = 3 - (r === 0 && k % 3 === 0 ? 1 : 0);
        }
      tuft(x, y - rows + 1, h, 2 + A / 2);
      for (let k = 0; k < n; k++) { const j = at(x + k - (n >> 1), y + 1); if (kind[j] === K.Way) { ramp[j] = G.Dirt; step[j] = 2; } }
    }
  });

  // ---- edges between grass and earth, setts and soil: a fringe, never a line
  {
    const isEarth = (x: number, y: number) => { if (x < 0 || y < 0 || x >= W || y >= H) return false; const j = y * W + x; return kind[j] === K.Way && (ramp[j] === G.Dirt || ramp[j] === G.Stone); };
    const blade = (x: number, y: number, dx: number, dy: number, len: number, r: number, st: number) => {
      // a blade from the grass edge out over the earth, leaning a little, its tip a step lighter
      const lean = hash2(x, y, s, 1302) < 0.5 ? -1 : 1;
      for (let k = 1; k <= len; k++) {
        const bx = x + dx * k + (dy && k > len / 2 ? lean : 0), by = y + dy * k + (dx && k > len / 2 ? lean : 0);
        if (!isEarth(bx, by)) break;
        const j = by * W + bx;
        kind[j] = K.Grass; ramp[j] = r; step[j] = st + (k === len ? 1 : k === 1 ? -1 : 0);
      }
    };
    // 1. blades over the edge: from every edge pixel of grass now and then, into the earth beside it
    //    (down from the north lip, up from the south side, sideways along the flanks)
    const edge: [number, number, number, number][] = [];
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (kind[i] !== K.Grass || (ramp[i] !== G.Grass && ramp[i] !== G.Dry)) continue;
        for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) if (isEarth(x + dx, y + dy)) { edge.push([x, y, dx, dy]); break; }
      }
    for (const [x, y, dx, dy] of edge) {
      const h = hash2(gxOf(x), gyOf(y), s, 1301);
      if (h > (dy ? 0.62 : 0.45)) continue;
      const { r, st } = localGrass(x, y);
      blade(x, y, dx, dy, 3 + Math.floor(hash2(gxOf(x), gyOf(y), s, 1303) * (2 + 2 * A)), r, st);
    }
    // 2. the worn band on the earth side: single blades thinning out away from the grass
    scatter(Math.round(1.5 * A), 1310, (_lx, _ly, x, y) => { const t = wayT[at(x, y)]; return isEarth(x, y) && surf[at(x, y)] && t >= 0.5 && t < 0.66 ? 0.55 * (1 - (t - 0.5) / 0.16) : 0; }, (x, y, h) => {
      const n = 2 + Math.floor(h * 2);
      for (let k = 0; k < n; k++) { const j = at(x, y - k); if (kind[j] === K.Way) { kind[j] = K.Grass; ramp[j] = G.Grass; step[j] = k === n - 1 ? 4 : 2; } }
    });
    // 3. the grass side of the edge is worn too: bare specks of soil and grit
    scatter(Math.round(2 * A), 1320, (_lx, _ly, x, y) => { const t = wayT[at(x, y)]; return isGrass(x, y) && t > 0.4 && t <= 0.5 ? 0.35 : 0; }, (x, y, h) => {
      put(x, y, G.Dirt, 2 + Math.floor(h * 2)); if (h < 0.5) put(x + 1, y, G.Dirt, 2); if (h > 0.7) put(x, y + 1, G.Stone, 3);
    });
    // 4. setts work loose at the edge of a paved place: single stones out in the grass and soil around it
    scatter(Math.round(3 * A), 1330, (lx, ly, x, y) => { const pz = smooth(plazaAt, lx / 16, ly / 16); return kind[at(x, y)] !== K.Paved && kind[at(x, y)] !== K.Water && pz > 0.18 && pz < 0.5 ? 0.5 : 0; }, (x, y, h) => {
      const w2 = 2 + A + Math.floor(h * 2), h2 = 1 + A, tone = 3 + Math.floor(h * 2);
      for (let yy = 0; yy < h2; yy++) for (let xx = 0; xx < w2; xx++) {
        if ((xx === 0 || xx === w2 - 1) && (yy === 0 || yy === h2 - 1)) continue; // rounded corners
        const j = at(x + xx, y + yy);
        if (kind[j] === K.Water || kind[j] === K.Paved) continue;
        ramp[j] = G.Stone; step[j] = yy === 0 ? tone + 1 : yy === h2 - 1 ? tone - 2 : tone;
      }
      for (let xx = 1; xx < w2; xx++) { const j = at(x + xx, y + h2); if (kind[j] === K.Grass || kind[j] === K.Way) step[j] = Math.max(0, step[j] - 1); } // its contact shade
    });
    // 5. a garden bed's edge is overgrown: tufts lean in over the soil, soil spills out into the grass
    const near = new Uint8Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (garden[y * W + x])
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && !garden[yy * W + xx]) near[yy * W + xx] = 1; }
    scatter(Math.round(2.5 * A), 1340, (_lx, _ly, x, y) => (near[at(x, y)] && isGrass(x, y) ? 0.6 : 0), (x, y, h) => {
      if (h < 0.55) tuft(x, y, h, 2 + A);
      else { put(x, y, G.Dirt, 2); put(x + 1, y, G.Dirt, 3); if (h > 0.8) put(x, y + 1, G.Dirt, 2); }
    });
  }
  // the hump between the ruts keeps a little grass
  scatter(Math.round(3 * A), 865, (_lx, _ly, x, y) => (hump[at(x, y)] && isWay(x, y) ? 0.4 : 0), (x, y, h) => {
    kind[at(x, y)] = K.Grass; ramp[at(x, y)] = G.Grass; step[at(x, y)] = 3;
    tuft(x, y, h, 2 + A / 2);
  });
  // grit: a lit grain over a dark one, gathered in places
  scatter(3, 870, (lx, ly, x, y) => (isWay(x, y) ? smoothstep(-0.1, 0.4, nc.noise(lx * 0.05 + 40, ly * 0.05)) * 0.4 : 0), (x, y, h) => {
    const st = step[at(x, y)];
    put(x, y, G.Dirt, st + 1, K.Way); put(x, y + 1, G.Dirt, st - 1, K.Way); if (h < 0.5) put(x + 1, y + 1, G.Dirt, st - 1, K.Way);
  });
  // gravel beds: many tiny light stones close together
  scatter(2 * A, 880, (lx, ly, x, y) => (isWay(x, y) && np.noise(lx * 0.035 + 20, ly * 0.035) > 0.38 ? 0.4 : 0), (x, y, h) => {
    const pp = (xx: number, yy: number, st: number) => { const j = at(xx, yy); if (kind[j] === K.Way) { ramp[j] = G.Stone; step[j] = st; } };
    pp(x, y, h < 0.5 ? 4 : 3); pp(x + 1, y, 3); pp(x, y + 1, 1); pp(x + 1, y + 1, 1);
  });
  // small stones: in twos and threes, each with its shadow
  scatter(6 * A, 890, (_lx, _ly, x, y) => (isWay(x, y) ? 0.1 : isGrass(x, y) && wayT[at(x, y)] > 0.35 ? 0.08 : 0), (x, y, h) => {
    const n = 1 + Math.floor(h * 3);
    for (let k = 0; k < n; k++) {
      const px = x + k * 3 - 2 + Math.floor(hash2(x + k, y, s, 891) * 3), py = y + Math.floor(hash2(x + k, y, s, 892) * 3) - 1, big = hash2(x + k, y, s, 893) < 0.4;
      const on = kind[at(px, py)];
      if (on !== K.Way && on !== K.Grass) continue;
      const pp = (xx: number, yy: number, st: number) => { if (xx >= 0 && yy >= 0 && xx < W && yy < H) { const j = yy * W + xx; ramp[j] = G.Stone; step[j] = st; } };
      pp(px, py, 5); pp(px + 1, py, 4); pp(px, py + 1, 3); pp(px + 1, py + 1, 2);
      if (big) { pp(px + 2, py, 4); pp(px + 2, py + 1, 2); pp(px + 1, py - 1, 5); }
      const shY = py + 2;
      if (shY < H) for (let k2 = 0; k2 < (big ? 3 : 2); k2++) { const j = at(px + k2 + 1, shY); step[j] = Math.max(0, step[j] - 1); }
    }
  });

  // ---- water and banks: pebbles on the mud, stones on the bed in the shallows, a few ripples
  scatter(Math.round(3 * A), 900, (_lx, _ly, x, y) => (kind[at(x, y)] === K.Bank && ramp[at(x, y)] === G.Dirt && step[at(x, y)] >= 1 ? 0.3 : 0), (x, y, h) => {
    const pp = (xx: number, yy: number, st: number) => { const j = at(xx, yy); if (kind[j] === K.Bank) { ramp[j] = G.Stone; step[j] = st; } };
    pp(x, y, h < 0.5 ? 5 : 4); pp(x + 1, y, 3); pp(x, y + 1, 2); pp(x + 1, y + 1, 1);
  });
  scatter(Math.round(3 * A), 910, (_lx, _ly, x, y) => (kind[at(x, y)] === K.Water && step[at(x, y)] >= 3 ? 0.35 : 0), (x, y, h) => {
    const pp = (xx: number, yy: number, st: number) => { const j = at(xx, yy); if (kind[j] === K.Water && step[j] >= 3) step[j] = st; };
    // a stone seen through shallow water: a lit top, its dark lower side
    pp(x, y, 5); pp(x + 1, y, h < 0.5 ? 5 : 4); pp(x, y + 1, 2); pp(x + 1, y + 1, 2);
  });
  scatter(Math.round(6 * A), 920, (_lx, _ly, x, y) => (kind[at(x, y)] === K.Water && step[at(x, y)] <= 2 ? 0.3 : 0), (x, y, h) => {
    const len = 1 + Math.floor(h * 3);
    for (let k = 0; k < len * A; k++) { const j = at(x, y + k); if (kind[j] === K.Water && step[j] <= 2) step[j] = k === 0 ? 4 : 3; }
  });

  // ---- the earth of ways is trodden: worn grey with dust and lighter than the grass around it (its own
  // ramp, a step up); gardens and banks keep the brown soil, mud from the hints below stays brown too
  for (let i = 0; i < N; i++) {
    if (kind[i] !== K.Way || !surf[i] || ramp[i] !== G.Dirt) continue;
    const x = i % W, y = Math.floor(i / W), lx = gxOf(x) / A, ly = gyOf(y) / A;
    // how much feet go here: the line of a path, carried on into the yard to where it leads (organic only)
    const walk = organic && wayD[i] < 1e8 ? Math.max(0, Math.min(1, (0.1 - wayD[i]) / 0.5)) : 0;
    // clustered dither (2 px specks plus small clumps), so two earths mix instead of meeting at a line
    const dith = (hash2(gxOf(x) >> 1, gyOf(y) >> 1, s, 1802) - 0.5) * 0.55 + nz.noise(lx * 0.35 + 40, ly * 0.35 - 40) * 0.3;
    if (yardPx[i]) {
      // a yard is worked and wet: the brown soil a step darker, with darker muddy patches trodden in
      const mud = nz.noise(lx * 0.05 + 500, ly * 0.05) + nz.noise(lx * 0.16, ly * 0.16 + 500) * 0.35 + (hash2(gxOf(x) >> 1, gyOf(y) >> 1, s, 1801) - 0.5) * 0.12;
      step[i] = clampStep(G.Dirt, step[i] - 1 - (mud > 0.18 ? 1 : 0) - (mud > 0.42 ? 1 : 0));
      if (organic) {
        // where the feet go it is churned near black, densest on the line, thinning out to its sides
        const wv = walk * 0.65 + dith * 1.3 + nz.noise(lx * 0.12 - 70, ly * 0.12 + 70) * 0.35;
        if (wv > 0.5) step[i] = wv > 0.75 ? 0 : Math.min(step[i], 1);
        // near the path's mouth specks of its lighter earth are carried in
        const pv = smooth(wayNoYardAt, lx / 16, ly / 16) + (1 - smooth(yardWide, lx / 16, ly / 16)) * 0.9;
        if (pv + dith > 0.95 && walk < 0.4) { ramp[i] = G.Trodden; step[i] = clampStep(G.Trodden, 3); }
      }
      continue;
    }
    if (organic) {
      // a path near a yard: its light trodden earth and the yard's dark mud mixed in specks and clumps,
      // the share of mud growing toward the yard; on the walked line the mud is densest and blackest
      const q = smooth(yardWide, lx / 16, ly / 16) * 1.5 + nz.noise(lx * 0.07 + 900, ly * 0.07) * 0.2 + walk * 0.25 * smooth(yardWide, lx / 16, ly / 16) * 2;
      const v = q + dith;
      if (q > 0.12 && v > 0.62) { step[i] = clampStep(G.Dirt, (walk > 0.5 && v > 1.0 ? 0 : v > 0.9 ? 1 : 2)); continue; }
      if (q > 0.12 && v > 0.42) continue; // the plain brown soil between
    }
    ramp[i] = G.Trodden; step[i] = clampStep(G.Trodden, step[i] + 1);
  }

  // ---- round yards the sward is trodden into mud: the nearer the yard, the deeper and browner the grass,
  // bare wet patches in ragged clusters, no flowers or clover; it thins out into the meadow (opts.mudRim)
  if (opts.mudRim) {
    const reach = opts.mudRim, R2 = Math.ceil(reach) + 1;
    // per tile: how near a yard (1 on its edge, 0 at `reach` tiles)
    const near = new Map<number, number>();
    const nearAt = (tx: number, ty: number) => {
      if (tx < 0 || ty < 0 || tx >= w.size || ty >= w.size) return 0;
      const key = ty * w.size + tx, hit = near.get(key);
      if (hit !== undefined) return hit;
      let d = Infinity;
      for (let dy = -R2; dy <= R2; dy++) for (let dx = -R2; dx <= R2; dx++) {
        const X = tx + dx, Y = ty + dy;
        if (X < 0 || Y < 0 || X >= w.size || Y >= w.size || w.paving[Y * w.size + X] !== Paving.Yard) continue;
        d = Math.min(d, Math.hypot(dx, dy));
      }
      const v = w.paving[key] === Paving.Yard ? 1 : Math.max(0, 1 - (d - 0.5) / reach);
      near.set(key, v);
      return v;
    };
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (kind[i] !== K.Grass) continue;
        const lx = gxOf(x) / A, ly = gyOf(y) / A;
        // the wide faint wear from the yard tiles; the strong wear follows the earth's own ragged edge
        const far = smooth(nearAt, lx / 16, ly / 16), edgeNear = Math.max(0, Math.min(1, (wayT[i] + 0.05) / 0.45));
        const base = Math.max(edgeNear, far * 0.55);
        if (base <= 0.02) continue;
        // ragged: clusters at two scales and single specks, so the wear comes in tongues and patches
        const m = base + nz.noise(lx * 0.09 + 300, ly * 0.09) * 0.28 + nz.noise(lx * 0.3, ly * 0.3 + 300) * 0.12 + (hash2(gxOf(x) >> 1, gyOf(y) >> 1, s, 1701) - 0.5) * 0.14;
        // next to the earth: trodden and muddy, the yard's own soil a step darker, wet
        if (m > 0.86) { ramp[i] = G.Dirt; step[i] = m > 1.0 ? 1 : 2; continue; }
        // earth showing through in clusters, mud specks
        if (m > 0.62 && hash2(gxOf(x) >> 1, gyOf(y) >> 1, s, 1702) < (m - 0.55) * 1.1) { ramp[i] = G.Dirt; step[i] = 1 + (hash2(gxOf(x), gyOf(y), s, 1704) < 0.5 ? 1 : 0); continue; }
        if (m <= 0.2) continue;
        // trampled sward: no flowers or clover left, flattened and dark with the wet
        if (ramp[i] !== G.Grass) { ramp[i] = G.Grass; step[i] = 3; }
        step[i] = clampStep(G.Grass, Math.min(step[i], 4) - (m > 0.6 ? 2 : 1));
      }
  }

  // ---- hints from the scene: weeds at walls and fences, litter under trees, straw, mud
  for (const h of hints) {
    if (h.kind === 'forest') continue;
    const hx = (h.x - x0) * T, hy = (h.y - y0) * T, r = h.r * T;
    const n = Math.round((h.kind === 'leaves' ? 0.05 : h.kind === 'weeds' ? 0.05 : 0.02) * r * r);
    for (let k = 0; k < n; k++) {
      const a = hash2(Math.round(hx), Math.round(hy) + k, s, 980) * Math.PI * 2, d = Math.sqrt(hash2(Math.round(hx) + k, Math.round(hy), s, 981)) * r;
      const x = Math.round(hx + Math.cos(a) * d), y = Math.round(hy + Math.sin(a) * d * 0.6);
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) continue;
      const i = y * W + x;
      if (h.kind === 'weeds') { if (kind[i] === K.Grass) tuft(x, y, hash2(x, y, s, 982), 3 + A); }
      else if (h.kind === 'leaves') {
        if (kind[i] !== K.Grass && kind[i] !== K.Way) continue;
        const au = hash2(x, y, s, 983) < 0.4, st = 1 + Math.floor(hash2(x, y, s, 984) * 4);
        ramp[i] = au ? G.Autumn : G.Leaf; step[i] = st;
        if (hash2(x, y, s, 985) < 0.5) { ramp[i + 1] = ramp[i]; step[i + 1] = st - 1; }
      } else if (h.kind === 'straw') {
        if (kind[i] !== K.Grass && kind[i] !== K.Way) continue;
        const st = 2 + Math.floor(hash2(x, y, s, 986) * 4);
        for (let q = 0; q < 2 + A; q++) if (x + q < W) { ramp[i + q] = G.Straw; step[i + q] = st - (q === 0 ? 0 : 1); }
      } else if (kind[i] === K.Grass || kind[i] === K.Way) { ramp[i] = G.Dirt; step[i] = 1 + Math.floor(hash2(x, y, s, 987) * 2); }
    }
  }
  // moss and litter on the forest floor: small clusters
  scatter(Math.round(2.5 * A), 990, (_lx, _ly, x, y) => (forest[at(x, y)] && kind[at(x, y)] === K.Grass ? 0.45 : 0), (x, y, h) => {
    if (h < 0.45) { const st = 2 + Math.floor(h * 6); put(x, y, G.Leaf, st); put(x + 1, y, G.Leaf, st - 1); put(x, y + 1, G.Leaf, st - 1); }
    else if (h < 0.75) { const au = h > 0.62; put(x, y, au ? G.Autumn : G.Leaf, au ? 2 : 1); put(x + 1, y, au ? G.Autumn : G.Leaf, au ? 3 : 2); }
    else { const { r, st } = localGrass(x, y); put(x, y, r, st - 1); put(x, y + 1, r, st - 1); put(x + 1, y + 1, r, st - 1); }
  });
  return { W, H, ramp, step, kind };
}

/**
 * The finished ground. `shade` (optional, one byte per pixel) steps pixels down their ramp: 1 = a
 * soft occlusion (one step), 2 = shadow (two steps), 3 = deep contact shade (three).
 */
export function groundPix(g: GroundLayers, shade?: Uint8Array): Pix {
  const p = new Pix(g.W, g.H);
  for (let i = 0; i < g.W * g.H; i++) {
    let r = RAMPS[g.ramp[i]];
    let st = g.step[i];
    if (shade && shade[i]) {
      st -= shade[i];
      if (g.ramp[i] === G.Dry && st < 0) { r = R.grass; st += 2; }
      if (g.ramp[i] === G.Flower) { r = R.grass; st = 3 - shade[i]; }
    }
    const c = r[Math.max(0, Math.min(r.length - 1, st))];
    const k = i * 4;
    p.data[k] = c[0]; p.data[k + 1] = c[1]; p.data[k + 2] = c[2]; p.data[k + 3] = 255;
  }
  return p;
}

/** Pixels of open water in a ground layer (for animating the current over them). */
export function waterPixels(g: GroundLayers): number[] {
  const out: number[] = [];
  for (let i = 0; i < g.W * g.H; i++) if (g.kind[i] === K.Water && g.step[i] <= 3) out.push(i);
  return out;
}
