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

const RAMPS: RGB[][] = [R.grass, R.dry, R.dirt, R.stone, R.water, R.wood, R.oak, R.autumn, R.flower, R.thatch];
const enum G { Grass = 0, Dry = 1, Dirt = 2, Stone = 3, Water = 4, Wood = 5, Leaf = 6, Autumn = 7, Flower = 8, Straw = 9 }
const enum K { Grass = 0, Way = 1, Paved = 2, Water = 3, Bank = 4 }

/** A way drawn along a line (tiles): a road (gets ruts) or a footpath; narrows towards a free end. */
export interface Way { pts: [number, number][]; w: number; kind: 'road' | 'path' }
export interface GroundOpts {
  /** Roads and paths as lines: smooth curves, junctions that flare into each other, tapering ends. */
  ways?: Way[];
  /** Water as a field over tiles (> 0.5 open water, 0.37..0.5 the muddy bank), instead of the tile grid. */
  water?: (tx: number, ty: number) => number;
}

export interface GroundLayers { W: number; H: number; ramp: Uint8Array; step: Int8Array; kind: Uint8Array }

/** Places that shape the ground around them (tiles): weeds at walls and fences, leaves and forest floor under trees, mud, straw. */
export interface GroundHint { x: number; y: number; r: number; kind: 'weeds' | 'leaves' | 'mud' | 'straw' | 'forest' | 'puddle' }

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
      }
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
        continue;
      }
      // earth ways
      const wn = ne.noise(lx * 0.055, ly * 0.055) * 0.18 + ne.noise(lx * 0.16, ly * 0.16) * 0.08 + ne.noise(lx * 0.4, ly * 0.4) * 0.03;
      const t = Math.max(smooth(wayAt, tx, ty) + wn, 0.5 - wayD[i] * 1.6 + wn * 0.8);
      wayT[i] = t;
      if (t <= 0.5) continue;
      kind[i] = smooth(plazaAt, tx, ty) > 0.35 ? K.Paved : K.Way;
      ramp[i] = G.Dirt; step[i] = 3;
      // wheel ruts along the road: a groove with its north wall in shade and its south wall lit
      if (vec && !Number.isNaN(roadLat[i])) {
        const d = roadLat[i] * T, along = roadAlong[i], gauge = 0.37 * T, wob = np.noise(along * 1.1, 3) * 3 * A / 2;
        for (const side of [-1, 1]) {
          const depth = np.noise(along * 0.9 + side * 13, 7);
          if (depth < -0.15) continue;
          const q = d - (side * gauge + wob + np.noise(along * 3 + side * 5, 2) * A);
          if (q >= -0.5 * A && q < 0.5 * A) step[i] = depth > 0.25 && hash2(gxOf(x) >> 1, side, s, 701) < 0.85 ? 2 : 3;
          else if (q >= 0.5 * A && q < A && depth > 0.1 && hash2(gxOf(x) >> 2, side, s, 702) < 0.5) step[i] = 4;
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
        const mossy = nc.noise(gx * 0.02, gy * 0.02) > 0.15 && hash2(gx, gy, s, 902) < 0.45;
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
  const ramp2 = ramp.slice(), step2 = step.slice(), kind2 = kind.slice();
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x, L = blade(gxOf(x), gyOf(y));
      for (let k = 1; k <= L && y + k < H; k++) {
        const j = i + k * W;
        if (kind[j] !== K.Grass) break;
        if (kind[i] === K.Grass && band[j] === band[i]) continue;
        if (kind[i] === K.Water || kind[i] === K.Paved) break;
        ramp2[i] = ramp[j]; step2[i] = step[j] + (k === L ? 1 : 0); kind2[i] = K.Grass;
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
  ramp.set(ramp2); step.set(step2); kind.set(kind2);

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

  // ---- pass 3: the sward, in kinds that keep to their own patches
  const zone = (lx: number, ly: number) => nf.noise(lx * 0.016 + 11, ly * 0.016); // < -0.2 short, > 0.25 tall, else meadow
  const herbs = (lx: number, ly: number) => nf.noise(lx * 0.03, ly * 0.03 + 50);
  // meadow strokes: short blades one step lighter, a dark one under
  scatter(3, 815, (lx, ly, x, y) => (isGrass(x, y) ? smoothstep(-0.3, 0.3, nc.noise(lx * 0.03 + 17, ly * 0.03)) * (zone(lx, ly) < -0.2 ? 0.12 : 0.4) : 0), (x, y, h) => {
    const { r, st } = localGrass(x, y);
    if (h < 0.6) { put(x, y, r, st + 1); if (A > 1) put(x, y - 1, r, st + 1); put(x, y + 1, r, st - 1); }
    else { put(x, y, r, st - 1); put(x + 1, y, r, st - 1); }
  });
  // tall tussocks: big tufts close together where the zone says so, and along the forest's edge
  scatter(Math.round(3.5 * A), 820, (lx, ly, x, y) => (isGrass(x, y) ? Math.max(smoothstep(0.1, 0.4, zone(lx, ly)) * 0.75, forest[at(x, y)] ? 0.1 : 0.06) : 0), (x, y, h) => tuft(x, y, h, 3 + 2 * A));
  // short trodden grass: clover patches
  scatter(Math.round(4 * A), 830, (lx, ly, x, y) => (isGrass(x, y) && !forest[at(x, y)] && zone(lx, ly) < -0.15 ? 0.5 : 0), (x, y, h) => stamp(h < 0.8 ? 'clover' : 'cloverFlower', x, y));
  // herbs: plantain and dandelion near ways, yarrow and thistle in rough grass, sorrel and bluebells here and there
  scatter(Math.round(9 * A), 840, (lx, ly, x, y) => (isGrass(x, y) && !forest[at(x, y)] && herbs(lx, ly) > 0.22 ? 0.45 : 0), (x, y, h) => {
    const near = wayT[at(x, y)] > 0.3, rough = zone(gxOf(x) / A, gyOf(y) / A) > 0.1;
    stamp(near ? (h < 0.6 ? 'plantain' : 'dandelion') : rough ? (h < 0.3 ? 'yarrow' : h < 0.65 ? 'thistle' : 'sorrel') : h < 0.45 ? 'dandelion' : h < 0.6 ? 'yarrow' : h < 0.8 ? 'plantain' : 'bluebell', x, y);
    // herbs come in small groups
    for (let k = 1; k < 3; k++) if (hash2(x, y + k, s, 845) < 0.35) stamp(near ? 'plantain' : h < 0.3 ? 'yarrow' : h < 0.6 ? 'dandelion' : 'plantain', x + Math.round((hash2(x + k, y, s, 846) - 0.5) * 10 * A), y + Math.round((hash2(x, y - k, s, 847) - 0.5) * 6 * A));
  });
  // flower colonies of one kind
  const fc = 22 * A;
  scatter(fc, 850, (lx, ly, x, y) => (isGrass(x, y) && !forest[at(x, y)] && nf.noise(lx * 0.02, ly * 0.02) > 0.12 && wayT[at(x, y)] < 0.3 ? 0.45 : 0), (ox, oy, h) => {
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

  // ---- the ways: worn rim, grit, gravel beds, small stones
  // the rim: bare earth breaking into the grass, and tufts holding out on the earth
  scatter(Math.round(2.5 * A), 860, (_lx, _ly, x, y) => { const t = wayT[at(x, y)]; return t > 0.38 && t < 0.5 && isGrass(x, y) ? 0.35 : t >= 0.5 && t < 0.6 && isWay(x, y) ? 0.25 : 0; }, (x, y, h) => {
    if (isGrass(x, y)) {
      const n = 2 + Math.floor(h * 3);
      for (let k = 0; k < n; k++) { const xx = x + k - 1, yy = y + (k % 2); if (isGrass(xx, yy)) { ramp[at(xx, yy)] = G.Dirt; step[at(xx, yy)] = k === 0 ? 2 : 3; kind[at(xx, yy)] = K.Way; } }
    } else {
      kind[at(x, y)] = K.Grass;
      ramp[at(x, y)] = G.Grass; step[at(x, y)] = 3;
      tuft(x, y, h, 2 + A / 2);
      ramp[at(x, y + 1)] = G.Dirt; step[at(x, y + 1)] = 2;
    }
  });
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

  // ---- hints from the scene: weeds at walls and fences, litter under trees, straw, mud
  for (const h of hints) {
    if (h.kind === 'forest') continue;
    const hx = (h.x - x0) * T, hy = (h.y - y0) * T, r = h.r * T;
    if (h.kind === 'puddle') {
      // a puddle: dark wet rim at the far edge, dull water, the sky's light along the near edge
      const rx = r * (0.8 + hash2(Math.round(hx), Math.round(hy), s, 990) * 0.5), ry = rx * 0.5;
      for (let y = Math.floor(hy - ry - 2); y <= hy + ry + 1; y++)
        for (let x = Math.floor(hx - rx - 2); x <= hx + rx + 2; x++) {
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const i = y * W + x, k = kind[i];
          if (k !== K.Way && k !== K.Grass) continue;
          const e = ((x - hx) / rx) ** 2 + ((y - hy) / ry) ** 2 + ne.noise(x * 0.3, y * 0.3) * 0.25;
          if (e > 1.35) continue;
          if (e > 1) { ramp[i] = G.Dirt; step[i] = 1; continue; }
          ramp[i] = G.Water; step[i] = y > hy + ry * 0.5 ? 4 : e > 0.6 ? 3 : 2;
        }
      continue;
    }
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
