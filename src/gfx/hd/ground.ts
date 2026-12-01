/**
 * Ground for the 32 px art. Written as a painter would: large calm areas of a few grass tones with
 * organic borders (the lower patch pushes its blades up into the one above), detail only where it
 * means something and always in clusters (tufts in some places, clover in others, flowers in little
 * colonies, pebbles where feet and wheels wear the soil), worn ways with a dark lip under the grass
 * edge, cobbles, water with a shaded bank.
 *
 * Every pixel is a step on one of the palette ramps (palette.ts). Shade is applied as steps down the
 * same ramp (`groundPix` with a mask), so shadows stay in the palette and keep the ground's texture.
 */
import { Noise2D } from '../../world/noise';
import { hash2 } from '../../world/rng';
import { Biome, Paving, World } from '../../world/types';
import { Pix, RGB } from '../pixel';
import { R } from './palette';

/** Ramps the ground uses, by id. */
const RAMPS: RGB[][] = [R.grass, R.dry, R.dirt, R.stone, R.water, R.wood, R.oak, R.autumn, R.flower, R.thatch];
const enum G { Grass = 0, Dry = 1, Dirt = 2, Stone = 3, Water = 4, Wood = 5, Leaf = 6, Autumn = 7, Flower = 8, Straw = 9 }
const enum K { Grass = 0, Way = 1, Cobble = 2, Water = 3, Bank = 4, Bridge = 5 }

export interface GroundLayers { W: number; H: number; ramp: Uint8Array; step: Int8Array; kind: Uint8Array }

/** Places that shape the ground around them (tiles): weeds at the foot of walls and fences, leaves under trees, mud. */
export interface GroundHint { x: number; y: number; r: number; kind: 'weeds' | 'leaves' | 'mud' | 'straw' }

const smoothstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Paint tiles x0..x1, y0..y1 at art scale A (pixels per logical unit). */
export function paintGround(w: World, x0: number, y0: number, x1: number, y1: number, A: number, hints: GroundHint[] = []): GroundLayers {
  const T = 16 * A, W = (x1 - x0 + 1) * T, H = (y1 - y0 + 1) * T, N = W * H;
  const ramp = new Uint8Array(N), step = new Int8Array(N), kind = new Uint8Array(N), band = new Int8Array(N);
  const s = w.seed;
  const nw = new Noise2D(s + 40), nl = new Noise2D(s + 41), nd = new Noise2D(s + 42), ne = new Noise2D(s + 43), np = new Noise2D(s + 44), nc = new Noise2D(s + 45), nf = new Noise2D(s + 46);
  const tileIs = (f: (pv: number, b: number) => boolean) => (tx: number, ty: number) => {
    if (tx < 0 || ty < 0 || tx >= w.size || ty >= w.size) return 0;
    const i = ty * w.size + tx;
    return f(w.paving[i], w.biome[i]) ? 1 : 0;
  };
  const water = (b: number) => b === Biome.Water || b === Biome.River || b === Biome.Deep;
  const wayAt = tileIs((pv, b) => !water(b) && (pv === Paving.Road || pv === Paving.Path || pv === Paving.Yard || pv === Paving.Plaza));
  const roadAt = tileIs((pv) => pv === Paving.Road);
  const plazaAt = tileIs((pv) => pv === Paving.Plaza);
  const waterAt = tileIs((_pv, b) => water(b));
  const bridgeAt = tileIs((pv) => pv === Paving.Bridge);
  const gardenAt = tileIs((pv) => pv === Paving.Garden);
  const smooth = (f: (x: number, y: number) => number, gx: number, gy: number) => {
    const fx = gx - 0.5, fy = gy - 0.5, xa = Math.floor(fx), ya = Math.floor(fy);
    let u = fx - xa, v = fy - ya; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    return f(xa, ya) * (1 - u) * (1 - v) + f(xa + 1, ya) * u * (1 - v) + f(xa, ya + 1) * (1 - u) * v + f(xa + 1, ya + 1) * u * v;
  };
  const gxOf = (x: number) => x0 * T + x, gyOf = (y: number) => y0 * T + y;

  // ---- pass 1: what lies where, and the broad tone of every area
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x, lx = gxOf(x) / A, ly = gyOf(y) / A, tx = lx / 16, ty = ly / 16;
      // warped low-frequency fields: patches of lusher, plainer and drier grass, several tiles across
      const wx = lx + nw.noise(lx * 0.018, ly * 0.018) * 22, wy = ly + nw.noise(lx * 0.018 + 31, ly * 0.018) * 22;
      const lush = nl.fbm(wx * 0.011, wy * 0.011, 3) + nl.noise(lx * 0.22, ly * 0.22) * 0.035;
      const dry = nd.fbm(wx * 0.007 + 50, wy * 0.007, 2);
      let b = lush > 0.16 ? 3 : lush > -0.3 ? 4 : 5; // two main greens, sunlit patches here and there
      let r: number = G.Grass;
      if (dry > 0.3) { r = G.Dry; b = dry > 0.38 ? 2 : 1; }
      band[i] = r === G.Dry ? 10 + b : b;
      ramp[i] = r; step[i] = b; kind[i] = K.Grass;
      // water and its bank
      const edge = ne.noise(lx * 0.035, ly * 0.035) * 0.3 + ne.noise(lx * 0.11, ly * 0.11) * 0.08;
      const wt = smooth(waterAt, tx, ty) + edge;
      if (wt > 0.5) {
        if (bridgeAt(Math.floor(tx), Math.floor(ty))) { kind[i] = K.Bridge; continue; }
        kind[i] = K.Water; ramp[i] = G.Water; step[i] = wt > 0.86 ? 1 : wt > 0.66 ? 2 : 3;
        continue;
      }
      if (wt > 0.36) { kind[i] = K.Bank; ramp[i] = G.Dirt; step[i] = wt > 0.44 ? 1 : 2; continue; }
      // a dug garden: soil in furrows, lit ridges
      if (gardenAt(Math.floor(tx), Math.floor(ty)) && smooth(gardenAt, tx, ty) > 0.55) {
        const row = (gyOf(y) + 2) % (6 * A);
        kind[i] = K.Way; ramp[i] = G.Dirt; step[i] = row < A ? 1 : row < 2 * A ? 4 : row < 4 * A ? 3 : 2;
        continue;
      }
      // worn ways: smooth between tile centres, ragged only at a medium scale (no grain)
      const t = smooth(wayAt, tx, ty) + ne.noise(lx * 0.055, ly * 0.055) * 0.2 + ne.noise(lx * 0.16, ly * 0.16) * 0.05;
      if (t > 0.5) {
        const plaza = smooth(plazaAt, tx, ty) > 0.5, road = smooth(roadAt, tx, ty) > 0.45;
        kind[i] = plaza && t > 0.62 ? K.Cobble : K.Way;
        ramp[i] = G.Dirt;
        // broad patches, and on roads long darker streaks where the wheels run
        const pt = np.fbm(lx * 0.03, ly * 0.03, 2) + np.noise(lx * 0.25, ly * 0.25) * 0.09;
        let st = 3;
        if (pt > 0.3) st += 1; else if (pt < -0.34) st -= 1;
        if (road && np.noise(lx * 0.01 + 70, ly * 0.12) > 0.46) st -= 1;
        step[i] = st;
      }
    }

  // cobbles: irregular stones (jittered cells), each lit on its top-left
  const cell = 4 * A;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (kind[i] !== K.Cobble) continue;
      const gx = gxOf(x), gy = gyOf(y), cx = Math.floor(gx / cell), cy = Math.floor(gy / cell);
      let d1 = Infinity, d2 = Infinity, bx = 0, by = 0, bk = 0;
      for (let j = -1; j <= 1; j++)
        for (let k = -1; k <= 1; k++) {
          const sx = (cx + k + 0.2 + hash2(cx + k, cy + j, s, 801) * 0.6) * cell, sy = (cy + j + 0.2 + hash2(cx + k, cy + j, s, 802) * 0.6) * cell;
          const d = Math.hypot((gx + 0.5 - sx) * 0.9, gy + 0.5 - sy);
          if (d < d1) { d2 = d1; d1 = d; bx = sx; by = sy; bk = hash2(cx + k, cy + j, s, 803); } else if (d < d2) d2 = d;
        }
      if (d2 - d1 < 1.3) { ramp[i] = G.Dirt; step[i] = 1; continue; } // joint
      if (bk < 0.14) continue; // a stone missing: bare earth
      const lit = (gx + 0.5 - bx) + (gy + 0.5 - by);
      ramp[i] = G.Stone; step[i] = (bk < 0.5 ? 3 : bk < 0.9 ? 4 : 5) + (lit < -cell * 0.4 ? 1 : lit > cell * 0.25 ? -1 : 0);
    }

  // ---- pass 2: borders as blades. The patch below pushes blades up into the one above; grass edges
  // overhang ways (a dark lip on the earth under them); water darkens under the north bank.
  const blade = (gx: number, gy: number) => [0, 1, 2, 1, 3, 0, 2, 4, 1, 2, 0, 3, 5, 1][Math.floor(hash2(gx, Math.floor(gy / 7), s, 810) * 14)] * (A > 1 ? 1 : 0.5) | 0;
  const ramp2 = ramp.slice(), step2 = step.slice(), kind2 = kind.slice();
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x, L = blade(gxOf(x), gyOf(y));
      for (let k = 1; k <= L && y + k < H; k++) {
        const j = i + k * W;
        if (kind[j] !== K.Grass) break;
        if (kind[i] === K.Grass && band[j] === band[i]) continue;
        if (kind[i] === K.Water || kind[i] === K.Bridge || kind[i] === K.Cobble) break;
        // this pixel shows a blade of the patch below; its tip catches the light
        ramp2[i] = ramp[j]; step2[i] = step[j] + (k === L ? 1 : 0); kind2[i] = K.Grass;
        break;
      }
      if ((kind[i] === K.Way || kind[i] === K.Bank) && y > 0 && kind[i - W] === K.Grass) step2[i] = Math.max(0, step[i] - (L % 2 ? 2 : 1));
      else if ((kind[i] === K.Way || kind[i] === K.Bank) && y > 1 && kind[i - 2 * W] === K.Grass) step2[i] = Math.max(0, step[i] - 1);
      if (kind[i] === K.Water && y > 0 && kind[i - W] !== K.Water) step2[i] = 0;
      if (kind[i] === K.Water && y + 1 < H && kind[i + W] !== K.Water && kind[i + W] !== K.Bridge) step2[i] = 4;
    }
  ramp.set(ramp2); step.set(step2); kind.set(kind2);

  const put = (x: number, y: number, r: number, st: number, onlyOn = K.Grass) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = y * W + x;
    if (kind[i] !== onlyOn) return;
    ramp[i] = r; step[i] = st;
  };
  const localGrass = (x: number, y: number) => { const i = Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x)); return { r: ramp[i], st: step[i] }; };
  /** A tuft: a few blades fanning out, lit tips, a dark root. */
  const tuft = (x: number, y: number, h: number, tall: number) => {
    const { r, st } = localGrass(x, y);
    if (kind[Math.max(0, Math.min(N - 1, y * W + x))] !== K.Grass) return;
    const n = 2 + Math.floor(h * 3), hgt = tall + Math.floor(h * 2);
    for (let b = 0; b < n; b++) {
      const off = b * 2 - (n - 1), top = hgt - (Math.abs(off) > 1 ? 1 : 0);
      for (let k = 0; k < top; k++) put(x + Math.round(off * (k / top) * 0.7), y - k, r, st + (k === top - 1 ? 2 : 1));
    }
    put(x - 1, y + 1, r, st - 1); put(x, y + 1, r, st - 1); put(x + 1, y + 1, r, st - 1);
  };

  // ---- pass 3: detail in clusters
  // the grass's own texture: short strokes, one step lighter or darker, thick in some places and absent in others
  const sc = 3;
  for (let cy = 0; cy < H; cy += sc)
    for (let cx = 0; cx < W; cx += sc) {
      const gx = gxOf(cx), gy = gyOf(cy), lx = gx / A, ly = gy / A;
      const dens = smoothstep(-0.25, 0.4, nc.noise(lx * 0.03 + 17, ly * 0.03)) * 0.42;
      const hv = hash2(gx, gy, s, 815);
      if (hv > dens) continue;
      const x = cx + Math.floor(hash2(gx, gy, s, 816) * sc), y = cy + Math.floor(hash2(gx, gy, s, 817) * sc);
      if (x >= W || y + 1 >= H || kind[y * W + x] !== K.Grass) continue;
      const { r, st } = localGrass(x, y);
      if (hv < dens * 0.6) { put(x, y, r, st + 1); if (A > 1) put(x, y - 1, r, st + 1); put(x, y + 1, r, st - 1); }
      else { put(x, y, r, st - 1); put(x + 1, y, r, st - 1); }
    }
  // tufts where a medium-scale field says "rough grass", none elsewhere
  const tc = 7 * A / 2 | 0;
  for (let cy = 0; cy < H; cy += tc)
    for (let cx = 0; cx < W; cx += tc) {
      const gx = gxOf(cx), gy = gyOf(cy), lx = gx / A, ly = gy / A;
      const dens = smoothstep(0.05, 0.42, nc.noise(lx * 0.04, ly * 0.04));
      if (hash2(gx, gy, s, 820) > dens * 0.6) continue;
      tuft(cx + Math.floor(hash2(gx, gy, s, 821) * tc), cy + Math.floor(hash2(gx, gy, s, 822) * tc), hash2(gx, gy, s, 823), 2 + (A > 1 ? 1 : 0));
    }
  // clover and low leaves: small dark clusters with one lit leaf, in their own patches
  const lc = 5 * A / 2 | 0;
  for (let cy = 0; cy < H; cy += lc)
    for (let cx = 0; cx < W; cx += lc) {
      const gx = gxOf(cx), gy = gyOf(cy), lx = gx / A, ly = gy / A;
      if (nc.noise(lx * 0.05 + 90, ly * 0.05) < 0.22 || hash2(gx, gy, s, 830) > 0.55) continue;
      const x = cx + Math.floor(hash2(gx, gy, s, 831) * lc), y = cy + Math.floor(hash2(gx, gy, s, 832) * lc);
      const { r, st } = localGrass(x, y);
      put(x, y, r, st - 1); put(x + 1, y, r, st - 1); put(x, y + 1, r, st - 2); put(x + 1, y + 1, r, st - 1); put(x - 1, y + 1, r, st - 1); put(x, y - 1, r, st + 1);
    }
  // flowers in little colonies of one kind
  const fc = 22 * A;
  for (let cy = 0; cy < H; cy += fc)
    for (let cx = 0; cx < W; cx += fc) {
      const gx = gxOf(cx), gy = gyOf(cy), lx = gx / A, ly = gy / A;
      if (nf.noise(lx * 0.02, ly * 0.02) < 0.05 || hash2(gx, gy, s, 840) > 0.6) continue;
      const ox = cx + Math.floor(hash2(gx, gy, s, 841) * fc), oy = cy + Math.floor(hash2(gx, gy, s, 842) * fc);
      const col = Math.floor(hash2(gx, gy, s, 843) * 5), n = 3 + Math.floor(hash2(gx, gy, s, 844) * 7);
      for (let k = 0; k < n; k++) {
        const a = hash2(gx, gy + k, s, 845) * Math.PI * 2, d = Math.sqrt(hash2(gx, gy + k, s, 846)) * 6 * A;
        const x = Math.round(ox + Math.cos(a) * d), y = Math.round(oy + Math.sin(a) * d * 0.7);
        const i = y * W + x;
        if (x < 1 || y < 1 || x >= W - 1 || y >= H - 2 || kind[i] !== K.Grass) continue;
        const g = localGrass(x, y);
        put(x, y + 1, g.r, g.st - 1); put(x, y + 2, g.r, g.st - 1); // stem
        put(x, y, G.Flower, col);
        if (A > 1 && k % 2) { put(x + 1, y, G.Flower, col); put(x, y - 1, G.Flower, col === 0 ? 0 : col); }
      }
    }
  // grit: two- and three-pixel clumps on the earth, a lit grain over a dark one, gathered by a field
  for (let cy = 0; cy < H; cy += 3)
    for (let cx = 0; cx < W; cx += 3) {
      const gx = gxOf(cx), gy = gyOf(cy), lx = gx / A, ly = gy / A;
      const dens = smoothstep(0, 0.45, nc.noise(lx * 0.05 + 40, ly * 0.05)) * 0.35;
      if (hash2(gx, gy, s, 890) > dens) continue;
      const x = cx + Math.floor(hash2(gx, gy, s, 891) * 3), y = cy + Math.floor(hash2(gx, gy, s, 892) * 3);
      if (x + 1 >= W || y + 1 >= H || kind[y * W + x] !== K.Way || ramp[y * W + x] !== G.Dirt) continue;
      const st = step[y * W + x];
      put(x, y, G.Dirt, st + 1, K.Way); put(x, y + 1, G.Dirt, st - 1, K.Way); if (hash2(gx, gy, s, 893) < 0.5) put(x + 1, y + 1, G.Dirt, st - 1, K.Way);
    }
  // pebbles where the way wears thin, in twos and threes
  const pc = 6 * A;
  for (let cy = 0; cy < H; cy += pc)
    for (let cx = 0; cx < W; cx += pc) {
      const gx = gxOf(cx), gy = gyOf(cy);
      const x = cx + Math.floor(hash2(gx, gy, s, 851) * pc), y = cy + Math.floor(hash2(gx, gy, s, 852) * pc);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x, near = kind[i] === K.Way ? 0.07 : kind[i] === K.Grass && y + 3 * A < H && kind[i + 3 * A * W] === K.Way ? 0.08 : 0;
      if (hash2(gx, gy, s, 850) > near) continue;
      const n = 1 + Math.floor(hash2(gx, gy, s, 853) * 3);
      for (let k = 0; k < n; k++) {
        const px = x + k * 3 - 2 + Math.floor(hash2(gx + k, gy, s, 854) * 3), py = y + Math.floor(hash2(gx + k, gy, s, 855) * 3) - 1, big = hash2(gx + k, gy, s, 856) < 0.4;
        const on = kind[Math.max(0, Math.min(N - 1, py * W + px))];
        if (on !== K.Way && on !== K.Grass) continue;
        const pp = (xx: number, yy: number, st: number) => { if (xx >= 0 && yy >= 0 && xx < W && yy < H) { const j = yy * W + xx; ramp[j] = G.Stone; step[j] = st; } };
        pp(px, py, 5); pp(px + 1, py, 4); pp(px, py + 1, 3); pp(px + 1, py + 1, 2);
        if (big) { pp(px + 2, py, 4); pp(px + 2, py + 1, 2); pp(px + 1, py - 1, 5); }
        const sh = py + 2;
        if (sh < H) for (let k2 = 0; k2 < (big ? 3 : 2); k2++) { const j = sh * W + px + k2 + 1; if (px + k2 + 1 < W) step[j] = Math.max(0, step[j] - 1); }
      }
    }
  // water: a few light ripples, away from the banks
  const wc = 6 * A;
  for (let cy = 0; cy < H; cy += wc)
    for (let cx = 0; cx < W; cx += wc) {
      const gx = gxOf(cx), gy = gyOf(cy);
      const x = cx + Math.floor(hash2(gx, gy, s, 861) * wc), y = cy + Math.floor(hash2(gx, gy, s, 862) * wc);
      if (hash2(gx, gy, s, 860) > 0.4 || x >= W || y >= H || kind[y * W + x] !== K.Water) continue;
      const len = 2 + Math.floor(hash2(gx, gy, s, 863) * 3) * A;
      for (let k = 0; k < len; k++) if (x + k < W && kind[y * W + x + k] === K.Water && step[y * W + x + k] > 0) step[y * W + x + k] = k === 0 ? 5 : 4;
    }
  // bridge deck: boards across the way, lit edge on the far side, the deck's thickness and its shade on the water
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (kind[i] !== K.Bridge) continue;
      const gx = gxOf(x), gy = gyOf(y), ty = Math.floor(gy / T);
      const tx = Math.floor(gxOf(x) / T), ly = gy - ty * T;
      const deckTop = bridgeAt(tx, ty - 1) ? -1 : 3 * A, deckBot = bridgeAt(tx, ty + 1) ? T + 1 : T - 4 * A;
      if (ly < deckTop) { ramp[i] = G.Water; step[i] = 0; kind[i] = K.Water; continue; }
      if (ly >= deckBot) { ramp[i] = ly < deckBot + 2 * A ? G.Wood : G.Water; step[i] = ly < deckBot + 2 * A ? 1 : 0; continue; }
      const board = Math.floor(gx / (3 * A)), bx = gx - board * 3 * A;
      ramp[i] = G.Wood;
      step[i] = bx === 3 * A - 1 ? 1 : (hash2(board, ty, s, 870) < 0.35 ? 3 : 4) + (ly === deckTop ? 2 : 0) - (ly >= deckBot - A ? 1 : 0);
    }

  // ---- hints from the scene: weeds at the foot of walls and fences, leaves under trees, straw, mud
  for (const h of hints) {
    const hx = (h.x - x0) * T, hy = (h.y - y0) * T, r = h.r * T;
    const n = Math.round((h.kind === 'leaves' ? 0.05 : h.kind === 'weeds' ? 0.05 : 0.02) * r * r);
    for (let k = 0; k < n; k++) {
      const a = hash2(Math.round(hx), Math.round(hy) + k, s, 880) * Math.PI * 2, d = Math.sqrt(hash2(Math.round(hx) + k, Math.round(hy), s, 881)) * r;
      const x = Math.round(hx + Math.cos(a) * d), y = Math.round(hy + Math.sin(a) * d * 0.6);
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) continue;
      const i = y * W + x;
      if (h.kind === 'weeds') { if (kind[i] === K.Grass) tuft(x, y, hash2(x, y, s, 882), 3 + A); }
      else if (h.kind === 'leaves') {
        if (kind[i] !== K.Grass && kind[i] !== K.Way) continue;
        const au = hash2(x, y, s, 883) < 0.45, st = 1 + Math.floor(hash2(x, y, s, 884) * 4);
        ramp[i] = au ? G.Autumn : G.Leaf; step[i] = st;
        if (hash2(x, y, s, 885) < 0.5) { ramp[i + 1] = ramp[i]; step[i + 1] = st - 1; }
      } else if (h.kind === 'straw') {
        if (kind[i] !== K.Grass && kind[i] !== K.Way) continue;
        const st = 2 + Math.floor(hash2(x, y, s, 886) * 4);
        for (let q = 0; q < 2 + A; q++) if (x + q < W) { ramp[i + q] = G.Straw; step[i + q] = st - (q === 0 ? 0 : 1); }
      } else if (kind[i] === K.Grass || kind[i] === K.Way) { ramp[i] = G.Dirt; step[i] = 1 + Math.floor(hash2(x, y, s, 887) * 2); }
    }
  }
  return { W, H, ramp, step, kind };
}

/**
 * The finished ground. `shade` (optional, one byte per pixel) steps pixels down their ramp: 1 = a
 * soft occlusion (one step), 2 = shadow (two steps), 3 = deep contact shade (three).
 */
export function groundPix(g: GroundLayers, shade?: Uint8Array): Pix {
  const p = new Pix(g.W, g.H);
  for (let i = 0; i < g.W * g.H; i++) {
    const r = RAMPS[g.ramp[i]];
    let st = g.step[i];
    if (shade && shade[i]) {
      st -= shade[i];
      if (g.ramp[i] === G.Dry && st < 0) { p.data.set([...R.grass[Math.max(0, st + 2)], 255], i * 4); continue; }
      if (g.ramp[i] === G.Flower) { const c = R.grass[Math.max(0, 3 - shade[i])]; p.data.set([...c, 255], i * 4); continue; }
    }
    const c = r[Math.max(0, Math.min(r.length - 1, st))];
    const k = i * 4;
    p.data[k] = c[0]; p.data[k + 1] = c[1]; p.data[k + 2] = c[2]; p.data[k + 3] = 255;
  }
  return p;
}
