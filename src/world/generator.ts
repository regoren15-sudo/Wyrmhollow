import { Noise2D } from './noise';
import { hash2, mulberry32 } from './rng';
import { buildFeatures } from './poi';
import { makeRegions } from './regions';
import { Biome, Deco, RegionKind, World, canStep, isWalkable, isWaterBiome } from './types';

export const DEFAULT_WORLD_SIZE = 1024;

// Elevation thresholds (0..1)
const DEEP = 0.2;
const SEA = 0.3;
const BEACH = 0.325;
const HILLS = 0.64;
const MOUNTAIN = 0.73;

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Generate a whole continent from a seed. Pure function: no Phaser, no DOM,
 * so it can also run on a server later (co-op) and in tests.
 */
export function generateWorld(seed: number, size = DEFAULT_WORLD_SIZE): World {
  const n = size * size;
  const biome = new Uint8Array(n);
  const deco = new Uint8Array(n);
  const elevation = new Float32Array(n);
  const temperature = new Float32Array(n);
  const moisture = new Float32Array(n);
  const rockyAt = new Float32Array(n);

  const sample = fieldSampler(seed, size);
  // ---- elevation, temperature, moisture
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x, f = sample(x, y);
      elevation[i] = f.e; temperature[i] = f.t; moisture[i] = f.m; rockyAt[i] = f.rocky;
    }
  }

  // ---- biomes
  for (let i = 0; i < n; i++) biome[i] = biomeFor(elevation[i], temperature[i], moisture[i], rockyAt[i]);

  // ---- rivers: from highlands, follow steepest descent to the sea
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const riverCount = Math.round(size / 14);
  let made = 0;
  for (let attempt = 0; attempt < riverCount * 40 && made < riverCount; attempt++) {
    let x = Math.floor(rnd() * size), y = Math.floor(rnd() * size);
    const e0 = elevation[y * size + x];
    if (e0 < 0.55 || e0 > MOUNTAIN + 0.1) continue;
    const path = traceRiver(biome, elevation, size, x, y, seed);
    if (!path) continue;
    if (path.length < 25) continue;
    made++;
    paintRiver(biome, path, size);
  }

  // ---- height steps (plateaus separated by cliffs)
  const level = computeLevels(biome, elevation, size);

  // ---- regions: each part of the continent gets its own character
  const { region, regions } = makeRegions(seed, size, biome);
  const kindAt = regionKindSampler(seed, size, region, regions.map((r) => r.kind));

  // ---- decorations: placed in natural clumps (groves, rock fields, grass patches), not evenly
  const pickDeco = decoPicker(seed, kindAt);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) { const i = y * size + x; deco[i] = pickDeco(x, y, biome[i], elevation[i], temperature[i]); }

  const ramp = new Uint8Array(n);
  const world: World = {
    seed, size, biome, deco, elevation, level, ramp,
    paving: new Uint8Array(n), solid: new Uint8Array(n), pois: [], structures: [], roads: [], stakes: [], region, regions,
    start: { x: size >> 1, y: size >> 1 },
  };
  // villages, castles, ruins... and the roads between them (also sets the start)
  buildFeatures(world, (a, b) => addRamp(world, a, b));
  // a sprinkling of stairs on south-facing cliffs, then make sure everything is reachable
  for (let y = 1; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (level[i - size] === level[i] + 1 && hash2(x, y, seed, 77) < 0.06 && isWalkable(world, x, y) && isWalkable(world, x, y - 1)) addRamp(world, i, i - size);
    }
  if (!world.pois.length) world.start = findStart(world);
  connectByStairs(world);
  return world;
}

/** The raw terrain fields at a tile: height, temperature, moisture, rockiness (same for any area). */
export function fieldSampler(seed: number, size: number): (x: number, y: number) => { e: number; t: number; m: number; rocky: number } {
  const shape = new Noise2D(seed);
  const warp = new Noise2D(seed + 1);
  const ridge = new Noise2D(seed + 2);
  const range = new Noise2D(seed + 3);
  const temp = new Noise2D(seed + 4);
  const wet = new Noise2D(seed + 5);
  return (x, y) => {
    const nx = (x / size) * 2 - 1;
    const ny = (y / size) * 2 - 1;
    const wx = nx + 0.28 * warp.fbm(nx * 1.6 + 3.1, ny * 1.6 - 1.7, 3);
    const wy = ny + 0.28 * warp.fbm(nx * 1.6 - 7.3, ny * 1.6 + 2.9, 3);
    const round = Math.sqrt(wx * wx + wy * wy);
    const square = Math.pow(wx ** 4 + wy ** 4, 0.25);
    const d = round * 0.55 + square * 0.45;

    let e = 0.56 + shape.fbm(nx * 2.4, ny * 2.4, 6) * 0.5 - d * d * 0.5;
    // mountain ranges: ridged noise gated by a low-frequency mask
    const mask = smoothstep(-0.12, 0.22, range.fbm(nx * 1.3 + 10, ny * 1.3 - 4, 3));
    if (e > SEA) e += mask * Math.pow(ridge.ridged(nx * 3 + 20, ny * 3 + 20, 4), 2.2) * 0.7 * smoothstep(SEA, 0.45, e);
    // valleys and passes: narrow winding cuts that only bite into high ground
    const vx = nx * 2.1 + 0.35 * warp.fbm(nx * 3 + 40, ny * 3, 2), vy = ny * 2.1 + 0.35 * warp.fbm(nx * 3, ny * 3 - 40, 2);
    const valley = Math.pow(1 - Math.min(1, Math.abs(range.fbm(vx + 50, vy - 30, 3)) * 5), 3);
    e -= valley * 0.2 * smoothstep(0.58, 0.8, e);
    // always keep open sea along the map border
    e *= smoothstep(0, 14, Math.min(x, y, size - 1 - x, size - 1 - y));

    // climate: a gentle north-south trend, big irregular warm and cold patches, and much colder heights
    const tx = nx + 0.3 * warp.fbm(nx * 2 + 9, ny * 2 + 9, 2), ty = ny + 0.3 * warp.fbm(nx * 2 - 9, ny * 2 + 4, 2);
    const t = 0.3 + (y / size) * 0.38 + temp.fbm(tx * 2.2, ty * 2.2, 4) * 0.5 - Math.max(0, e - 0.52) * 1.5;
    const m = 0.5 + wet.fbm(nx * 2.6 + 40, ny * 2.6, 4) * 0.8;
    const rocky = ridge.fbm(nx * 4 - 13, ny * 4 + 7, 3) * 1.6;
    return { e, t, m, rocky };
  };
}

/** Which biome a tile gets from its fields. */
export function biomeFor(e: number, temperature: number, m: number, rocky: number): Biome {
  // below the mountains, climate comes from the big warm/cold patches, not from height
  // (otherwise every range gets a ring of snow and a ring of highland around it)
  const t = temperature + Math.max(0, Math.min(e, MOUNTAIN) - 0.52) * 1.35;
  if (e < DEEP) return Biome.Deep;
  if (e < SEA) return Biome.Water;
  if (e < BEACH) return t < 0.2 ? Biome.Snow : Biome.Sand;
  if (e > MOUNTAIN) return Biome.Mountain;
  // highland only where the ground is rocky: patches instead of a ring around the mountains
  if (e > HILLS + rocky * 0.07 && rocky > -0.25) return t < 0.27 ? Biome.Snow : Biome.Hills;
  if (t < 0.25) return Biome.Snow;
  if (t > 0.66 && m < 0.48) return Biome.Desert;
  if (m > 0.72 && e < 0.5) return Biome.Swamp;
  if (m > 0.52) return Biome.Forest;
  return Biome.Grass;
}

/**
 * Follow the steepest descent from (x, y) to standing water (pits are carved through gently).
 * Returns the tiles of the river, or null if it never reaches water. `blocked` tiles stop it.
 */
export function traceRiver(biome: Uint8Array, elevation: Float32Array, size: number, x: number, y: number, seed: number, blocked?: (i: number) => boolean): number[] | null {
  const path: number[] = [];
  const seen = new Set<number>();
  for (let step = 0; step < size * 3; step++) {
    const i = y * size + x;
    if (isWaterBiome(biome[i]) && step > 0) return path;
    if (blocked?.(i)) return null;
    path.push(i);
    seen.add(i);
    let best = -1, bestE = Infinity;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
      const j = yy * size + xx;
      if (seen.has(j)) continue;
      const ej = elevation[j] + hash2(xx, yy, seed, 11) * 0.004;
      if (ej < bestE) { bestE = ej; best = j; }
    }
    if (best < 0) return null;
    if (bestE > elevation[i] + 0.002) {
      // local pit: carve through gently (rivers can push over tiny bumps)
      elevation[best] = elevation[i] - 0.0005;
    }
    x = best % size; y = Math.floor(best / size);
  }
  return null;
}

/** Turn a traced path into river tiles: wider downstream, with stepping-stone fords. */
export function paintRiver(biome: Uint8Array, path: number[], size: number, set: (i: number, b: Biome) => void = (i, b) => { biome[i] = b; }): void {
  path.forEach((i, k) => {
    const px = i % size, py = Math.floor(i / size);
    set(i, Biome.River);
    // rivers get wider downstream
    if (k > path.length * 0.55 && px + 1 < size && !isWaterBiome(biome[i + 1])) set(i + 1, Biome.River);
    // stepping-stone fords so rivers never fully cut the world apart
    if (k % 14 === 7) {
      set(i, Biome.Ford);
      if (biome[i + 1] === Biome.River) set(i + 1, Biome.Ford);
      void py;
    }
  });
}


/** The decoration (tree, bush, rock...) a tile gets, from the same clumping noise everywhere. */
export function decoPicker(seed: number, kindAt: (x: number, y: number) => RegionKind | null): (x: number, y: number, b: number, e: number, t: number) => Deco {
  const species = new Noise2D(seed + 6);
  const clump = new Noise2D(seed + 7);
  const wet = new Noise2D(seed + 5);
  return (x, y, b, e, t) => {
      const r = hash2(x, y, seed, 1);
      const r2 = hash2(x, y, seed, 2);
      // low-frequency "species zones": birch groves, autumn woods, oak stands...
      const zone = species.noise(x * 0.03, y * 0.03);
      const grove = clump.noise(x * 0.07, y * 0.07) + clump.noise(x * 0.19 + 9, y * 0.19) * 0.3;
      const grassy = clump.noise(x * 0.09 + 40, y * 0.09 - 17);
      const rocky = clump.noise(x * 0.05 - 31, y * 0.05 + 77) + Math.max(0, e - 0.5) * 2;
      const rk = kindAt(x, y);
      // the region decides which trees dominate; a few others stay mixed in
      const broadleaf = (): Deco => {
        switch (rk) {
          case 'oakvale': return r2 < 0.3 ? Deco.BigOak : r2 < 0.36 ? Deco.Birch : Deco.Tree;
          case 'birchwood': return r2 < 0.74 ? Deco.Birch : r2 < 0.8 ? Deco.AutumnTree : Deco.Tree;
          case 'goldwood': return r2 < 0.72 ? Deco.AutumnTree : r2 < 0.82 ? Deco.Birch : Deco.Tree;
          case 'pinewood': case 'frost': return r2 < 0.72 ? Deco.Pine : r2 < 0.82 ? Deco.Birch : Deco.Tree;
          case 'highland': return r2 < 0.55 ? Deco.Pine : Deco.Tree;
          case 'heath': return r2 < 0.45 ? Deco.Birch : r2 < 0.55 ? Deco.DeadTree : Deco.Tree;
          case 'fen': return r2 < 0.45 ? Deco.Willow : r2 < 0.6 ? Deco.DeadTree : Deco.Tree;
          case 'dunes': return r2 < 0.5 ? Deco.Palm : Deco.Tree;
        }
        if (zone < -0.35) return r2 < 0.65 ? Deco.Birch : Deco.Tree;
        if (zone > 0.38) return r2 < 0.55 ? Deco.AutumnTree : Deco.Tree;
        if (r2 < 0.08) return Deco.BigOak;
        if (r2 < 0.16) return Deco.Birch;
        return Deco.Tree;
      };
      // big patches of thick growth next to nearly empty ground
      const wild = clump.noise(x * 0.017 + 400, y * 0.017 - 90) + clump.noise(x * 0.05, y * 0.05 + 300) * 0.35;
      const dens = (wild > 0.3 ? 1.9 : wild > 0.05 ? 1.1 : wild < -0.3 ? 0.12 : 0.55)
        * (rk === 'heath' ? 0.35 : rk === 'pinewood' ? 1.3 : rk === 'oakvale' ? 0.8 : 1);
      // rocks gather in rock fields with outcrops of every size; elsewhere they are rare
      const rocks = (k: number): Deco => {
        const f = rocky > 0.55 ? 1.4 : rocky > 0.35 ? 0.45 : 0.03;
        if (rocky > 0.62 && r < 0.035 * k) return Deco.Crag;
        if (r < 0.03 * f * k) return Deco.Boulder;
        if (r < 0.09 * f * k) return Deco.Rock;
        if (r < 0.22 * f * k) return Deco.SmallRock;
        return Deco.None;
      };
      const coastal = e < SEA + 0.04;
      // patches of meadow in bloom: lupins and flowering shrubs gather here
      const bloom = clump.noise(x * 0.055 + 200, y * 0.055 - 60) + clump.noise(x * 0.17, y * 0.17 + 90) * 0.25;
      let dc: Deco = Deco.None;
      const u = hash2(x, y, seed, 3); // second roll for undergrowth
      switch (b) {
        case Biome.Forest: {
          const dense = wet.noise(x * 0.09, y * 0.09) > -0.3 && wild > -0.35;
          if (r < Math.min(0.85, ((dense ? 0.7 : 0.16) + grove * 0.08) * (wild > 0.3 ? 1.15 : 1))) dc = t < 0.42 ? (r2 < 0.15 ? Deco.Birch : Deco.Pine) : broadleaf();
          else if (u < (rk === 'pinewood' ? 0.06 : 0.22) * dens) dc = r2 < 0.08 ? Deco.FlowerBush : Deco.Bush;
          else if (u < (rk === 'pinewood' ? 0.4 : 0.36) * dens) dc = Deco.Fern;
          else if (rk === 'heath' && u < 0.5) dc = Deco.Heather;
          else if (u < 0.44 && grassy > 0) dc = Deco.TallGrass;
          else if (u < 0.48 && r2 < 0.3) dc = Deco.Mushrooms;
          else if (u < 0.5) dc = Deco.Stump;
          else if (u < 0.515) dc = Deco.Log;
          else dc = rocks(0.5);
          break;
        }
        case Biome.Grass:
          if (rk === 'heath' && u < (grassy > -0.1 ? 0.24 : 0.05)) dc = r < 0.03 ? Deco.Boulder : r < 0.08 ? Deco.Rock : Deco.Heather;
          else if (rk === 'fen' && r < 0.05 && grove > 0) dc = Deco.Willow;
          else if (r < (grove > 0.35 ? 0.34 : grove > 0.15 ? 0.07 : 0.006) * dens) dc = r2 < 0.06 ? Deco.BigOak : broadleaf();
          else if (bloom > 0.22 && u < 0.07 + (bloom - 0.22) * 0.5) dc = r2 < 0.6 ? Deco.Lupin : Deco.FlowerBush;
          else if (u < (grove > 0.05 ? 0.09 : 0.006) * dens) dc = r2 < 0.18 ? Deco.FlowerBush : Deco.Bush;
          else if (u < (grassy > 0.25 ? 0.5 : 0.03) * Math.min(1.3, dens)) dc = Deco.TallGrass;
          else if (u > 0.997) dc = Deco.Stump;
          else dc = rocks(1);
          break;
        case Biome.Snow:
          if (r < (grove > 0.2 ? 0.38 : 0.02) * dens) dc = Deco.SnowPine;
          else dc = rocks(1.2);
          break;
        case Biome.Desert:
          if (coastal && grove > 0 && r < 0.12) dc = Deco.Palm;
          else if (r < (grove > 0.3 ? 0.07 : 0.01)) dc = Deco.Cactus;
          else if (u < 0.01) dc = Deco.Bones;
          else if (u < (grassy > 0.35 ? 0.25 : 0.02)) dc = Deco.TallGrass;
          else dc = rocks(1);
          break;
        case Biome.Swamp:
          if (r < (grove > 0.2 ? 0.12 : 0.02)) dc = r2 < 0.45 ? Deco.DeadTree : Deco.Willow;
          else if (u < (grassy > -0.1 ? 0.55 : 0.1)) dc = Deco.Reeds;
          else if (u < 0.6) dc = Deco.Mushrooms;
          else if (u < 0.605) dc = Deco.Log;
          break;
        case Biome.Hills:
          if (rk === 'heath' && u < 0.25) dc = Deco.Heather;
          else if (bloom > 0.3 && u < 0.06) dc = Deco.Lupin;
          else if (r < (grove > 0.3 ? 0.22 : 0.008) * dens) dc = t < 0.45 ? Deco.Pine : broadleaf();
          else if (u < (grassy > 0.15 ? 0.42 : 0.02) * Math.min(1.3, dens)) dc = Deco.TallGrass;
          else if (u > 1 - (grove > 0.1 ? 0.12 : 0.008) * dens) dc = Deco.Bush;
          else dc = rocks(1.6);
          break;
        case Biome.Mountain:
          // rugged high ground: crags in clusters, boulders and scree
          // crags stand in groups with open snow or scree between them
          if (r < (rocky > 0.45 ? 0.08 : rocky > 0.25 ? 0.03 : 0.004)) dc = Deco.Crag;
          else if (u < (rocky > 0.3 ? 0.1 : 0.008)) dc = Deco.Boulder;
          else if (u > 1 - (rocky > 0.1 ? 0.2 : 0.03)) dc = Deco.SmallRock;
          break;
        case Biome.Sand:
          if (t > 0.5 && grove > 0.15 && r < 0.1) dc = Deco.Palm;
          else dc = rocks(0.5);
          break;
      }
      return dc;
  };
}

/** Region kind with a ragged, mixed border (sampled a few tiles off). */
export function regionKindSampler(seed: number, size: number, region: Uint8Array, kinds: RegionKind[]): (x: number, y: number) => RegionKind | null {
  return (x, y) => {
    const jx = Math.min(size - 1, Math.max(0, x + Math.floor(hash2(x, y, seed, 31) * 9) - 4));
    const jy = Math.min(size - 1, Math.max(0, y + Math.floor(hash2(x, y, seed, 32) * 9) - 4));
    const r = region[jy * size + jx];
    return r === 255 ? null : kinds[r];
  };
}

// lowland, upland, highland, then three more steps inside mountain ranges
const LEVEL_STEPS = [0.42, 0.53, 0.64, 0.78, 0.82, 0.86, 0.9, 0.94];

export function computeLevels(biome: Uint8Array, elevation: Float32Array, size: number): Uint8Array {
  const n = size * size;
  const isSea = (b: number) => b === Biome.Deep || b === Biome.Water;
  let lv = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (isSea(biome[i])) continue;
    const e = elevation[i];
    let l = 0;
    for (const st of LEVEL_STEPS) if (e >= st) l++;
    // only real mountains climb above step 3
    lv[i] = biome[i] === Biome.Mountain ? l : Math.min(3, l);
  }
  // majority filter: smooth out ragged contour lines
  for (let pass = 0; pass < 2; pass++) {
    const next = lv.slice();
    const cnt = new Array(LEVEL_STEPS.length + 1).fill(0);
    for (let y = 1; y < size - 1; y++)
      for (let x = 1; x < size - 1; x++) {
        const i = y * size + x;
        if (isSea(biome[i])) continue;
        cnt.fill(0);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cnt[lv[i + dy * size + dx]]++;
        let best = lv[i];
        for (let k = 0; k < cnt.length; k++) if (cnt[k] > cnt[best]) best = k;
        if (cnt[best] >= 5) next[i] = best;
      }
    lv = next;
  }
  // tiny plateaus or pits become part of their surroundings
  const comp = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  for (let s0 = 0; s0 < n; s0++) {
    if (comp[s0] >= 0 || isSea(biome[s0])) continue;
    const members: number[] = [];
    const around = new Array(LEVEL_STEPS.length + 1).fill(0);
    comp[s0] = s0; stack.push(s0);
    while (stack.length) {
      const i = stack.pop()!;
      members.push(i);
      const x = i % size, y = (i / size) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
        const j = yy * size + xx;
        if (isSea(biome[j])) continue;
        if (lv[j] !== lv[s0]) { around[lv[j]]++; continue; }
        if (comp[j] < 0) { comp[j] = s0; stack.push(j); }
      }
    }
    if (members.length < 40) {
      let best = -1;
      for (let k = 0; k < around.length; k++) if (around[k] > 0 && (best < 0 || around[k] > around[best])) best = k;
      if (best >= 0) for (const i of members) lv[i] = best;
    }
  }
  return lv;
}

export function addRamp(w: World, a: number, b: number): void {
  const lower = w.level[a] < w.level[b] ? a : b;
  w.ramp[lower] = 1;
  for (const i of [a, b]) if (w.deco[i] !== Deco.Peak) w.deco[i] = Deco.None;
}

/**
 * Flood-fill from the start; whenever a cliff (one step high) blocks the way into an unexplored area,
 * build stairs there. Candidates are taken in pseudo-random order so stairs spread naturally.
 */
function connectByStairs(w: World): void {
  const size = w.size;
  const reach = new Uint8Array(size * size);
  const heap: [number, number, number][] = [];
  const push = (k: number, a: number, b: number) => {
    heap.push([k, a, b]);
    let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
      }
    }
    return top;
  };
  const flood = (from: number) => {
    const stack = [from];
    reach[from] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % size, y = (i / size) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (!isWalkable(w, xx, yy)) continue;
        const j = yy * size + xx;
        if (reach[j]) continue;
        if (canStep(w, x, y, xx, yy)) { reach[j] = 1; stack.push(j); }
        else if (Math.abs(w.level[i] - w.level[j]) === 1) {
          // prefer stairs on north/south edges, where they read best
          push(hash2(xx, yy, w.seed, 78) + (dy === 0 ? 0.5 : 0), i, j);
        }
      }
    }
  };
  flood(w.start.y * size + w.start.x);
  while (heap.length) {
    const [, a, b] = pop();
    if (reach[b]) continue;
    addRamp(w, a, b);
    reach[b] = 1;
    flood(b);
  }
}

/** Spiral out from the centre to a grassy spot with plenty of reachable land. */
function findStart(w: World): { x: number; y: number } {
  const c = w.size >> 1;
  for (let r = 0; r < w.size / 2; r += 2) {
    for (let a = 0; a < 32; a++) {
      const x = Math.round(c + Math.cos((a / 32) * Math.PI * 2) * r);
      const y = Math.round(c + Math.sin((a / 32) * Math.PI * 2) * r);
      if (!clearing(w, x, y)) continue;
      // clear a little meadow around the start
      for (let dy = -3; dy <= 3; dy++)
        for (let dx = -3; dx <= 3; dx++) {
          const i = (y + dy) * w.size + (x + dx);
          if (w.deco[i] !== Deco.Peak) w.deco[i] = Deco.None;
        }
      // stairs get added afterwards, so here any one-step climb counts as passable
      if (reachable(w, x, y, 3000, true) >= 3000) return { x, y };
    }
  }
  return { x: c, y: c };
}

function clearing(w: World, x: number, y: number): boolean {
  for (let dy = -3; dy <= 3; dy++)
    for (let dx = -3; dx <= 3; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w.size || yy >= w.size) return false;
      const b = w.biome[yy * w.size + xx];
      if (b !== Biome.Grass && b !== Biome.Forest) return false;
    }
  return w.biome[y * w.size + x] === Biome.Grass;
}

/** Count walkable tiles reachable from (x, y), stopping at `limit`. */
export function reachable(w: World, x: number, y: number, limit: number, climbAnywhere = false): number {
  const seen = new Uint8Array(w.size * w.size);
  const q = [y * w.size + x];
  seen[q[0]] = 1;
  let count = 0;
  while (q.length && count < limit) {
    const i = q.pop()!;
    count++;
    const cx = i % w.size, cy = (i / w.size) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = cx + dx, yy = cy + dy;
      const ok = climbAnywhere
        ? isWalkable(w, xx, yy) && Math.abs(w.level[cy * w.size + cx] - w.level[yy * w.size + xx]) <= 1
        : canStep(w, cx, cy, xx, yy);
      if (!ok) continue;
      const j = yy * w.size + xx;
      if (seen[j]) continue;
      seen[j] = 1;
      q.push(j);
    }
  }
  return count;
}
