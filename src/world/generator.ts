import { Noise2D } from './noise';
import { hash2, mulberry32 } from './rng';
import { Biome, Deco, World, isWalkable, isWaterBiome } from './types';

export const DEFAULT_WORLD_SIZE = 512;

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

  const shape = new Noise2D(seed);
  const warp = new Noise2D(seed + 1);
  const ridge = new Noise2D(seed + 2);
  const range = new Noise2D(seed + 3);
  const temp = new Noise2D(seed + 4);
  const wet = new Noise2D(seed + 5);

  // ---- elevation, temperature, moisture
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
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
      // always keep open sea along the map border
      e *= smoothstep(0, 14, Math.min(x, y, size - 1 - x, size - 1 - y));
      const i = y * size + x;
      elevation[i] = e;

      // north is cold, south is hot; high ground is colder
      temperature[i] = (y / size) * 0.95 + 0.03 + temp.fbm(nx * 2, ny * 2, 3) * 0.22 - Math.max(0, e - 0.5) * 0.7;
      moisture[i] = 0.5 + wet.fbm(nx * 2.6 + 40, ny * 2.6, 4) * 0.8;
    }
  }

  // ---- biomes
  for (let i = 0; i < n; i++) {
    const e = elevation[i], t = temperature[i], m = moisture[i];
    let b: Biome;
    if (e < DEEP) b = Biome.Deep;
    else if (e < SEA) b = Biome.Water;
    else if (e < BEACH) b = t < 0.2 ? Biome.Snow : Biome.Sand;
    else if (e > MOUNTAIN) b = Biome.Mountain;
    else if (e > HILLS) b = t < 0.3 ? Biome.Snow : Biome.Hills;
    else if (t < 0.2) b = Biome.Snow;
    else if (t > 0.74 && m < 0.45) b = Biome.Desert;
    else if (m > 0.72 && e < 0.5) b = Biome.Swamp;
    else if (m > 0.52) b = Biome.Forest;
    else b = Biome.Grass;
    biome[i] = b;
  }

  // ---- rivers: from highlands, follow steepest descent to the sea
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const riverCount = Math.round(size / 14);
  let made = 0;
  for (let attempt = 0; attempt < riverCount * 40 && made < riverCount; attempt++) {
    let x = Math.floor(rnd() * size), y = Math.floor(rnd() * size);
    const e0 = elevation[y * size + x];
    if (e0 < 0.55 || e0 > MOUNTAIN + 0.1) continue;
    const path: number[] = [];
    const seen = new Set<number>();
    let ok = false;
    for (let step = 0; step < size * 3; step++) {
      const i = y * size + x;
      if (isWaterBiome(biome[i]) && step > 0) { ok = true; break; }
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
      if (best < 0) break;
      if (bestE > elevation[i] + 0.002) {
        // local pit: carve through gently (rivers can push over tiny bumps)
        elevation[best] = elevation[i] - 0.0005;
      }
      x = best % size; y = Math.floor(best / size);
    }
    if (!ok || path.length < 25) continue;
    made++;
    path.forEach((i, k) => {
      const px = i % size, py = Math.floor(i / size);
      biome[i] = Biome.River;
      // rivers get wider downstream
      if (k > path.length * 0.55 && px + 1 < size && !isWaterBiome(biome[i + 1])) biome[i + 1] = Biome.River;
      // stepping-stone fords so rivers never fully cut the world apart
      if (k % 14 === 7) {
        biome[i] = Biome.Ford;
        if (biome[i + 1] === Biome.River) biome[i + 1] = Biome.Ford;
        void py;
      }
    });
  }

  // ---- decorations
  const species = new Noise2D(seed + 6);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const r = hash2(x, y, seed, 1);
      const r2 = hash2(x, y, seed, 2);
      const t = temperature[i];
      // low-frequency "species zones": birch groves, autumn woods, oak stands...
      const zone = species.noise(x * 0.03, y * 0.03);
      const broadleaf = (): Deco => {
        if (zone < -0.35) return r2 < 0.65 ? Deco.Birch : Deco.Tree;
        if (zone > 0.38) return r2 < 0.55 ? Deco.AutumnTree : Deco.Tree;
        if (r2 < 0.07) return Deco.BigOak;
        if (r2 < 0.16) return Deco.Birch;
        return Deco.Tree;
      };
      const coastal = elevation[i] < SEA + 0.04;
      let dc: Deco = Deco.None;
      switch (biome[i]) {
        case Biome.Forest: {
          // clumpy forest with clearings
          const dense = wet.noise(x * 0.09, y * 0.09) > -0.25;
          if (r < (dense ? 0.6 : 0.18)) dc = t < 0.42 ? (r2 < 0.15 ? Deco.Birch : Deco.Pine) : broadleaf();
          else if (r < 0.66) dc = Deco.Bush;
          else if (r < 0.7) dc = Deco.Fern;
          else if (r < 0.72) dc = Deco.Mushrooms;
          else if (r < 0.73) dc = Deco.Stump;
          else if (r < 0.738) dc = Deco.Log;
          else if (r < 0.75) dc = Deco.Rock;
          else if (r < 0.77) dc = Deco.SmallRock;
          break;
        }
        case Biome.Grass:
          if (r < 0.03) dc = broadleaf();
          else if (r < 0.034) dc = Deco.BigOak;
          else if (r < 0.055) dc = Deco.Bush;
          else if (r < 0.068) dc = Deco.SmallRock;
          else if (r < 0.074) dc = Deco.Rock;
          else if (r < 0.076) dc = Deco.Boulder;
          else if (r < 0.1) dc = Deco.TallGrass;
          else if (r < 0.103) dc = Deco.Stump;
          break;
        case Biome.Snow:
          if (r < 0.12) dc = Deco.SnowPine;
          else if (r < 0.14) dc = Deco.Rock;
          else if (r < 0.147) dc = Deco.Boulder;
          else if (r < 0.18) dc = Deco.SmallRock;
          break;
        case Biome.Desert:
          if (coastal && r < 0.05) dc = Deco.Palm;
          else if (r < 0.022) dc = Deco.Cactus;
          else if (r < 0.032) dc = Deco.Rock;
          else if (r < 0.036) dc = Deco.Boulder;
          else if (r < 0.042) dc = Deco.Bones;
          else if (r < 0.07) dc = Deco.SmallRock;
          else if (r < 0.085) dc = Deco.TallGrass;
          break;
        case Biome.Swamp:
          if (r < 0.04) dc = Deco.DeadTree;
          else if (r < 0.08) dc = Deco.Willow;
          else if (r < 0.28) dc = Deco.Reeds;
          else if (r < 0.31) dc = Deco.Mushrooms;
          else if (r < 0.315) dc = Deco.Log;
          break;
        case Biome.Hills:
          if (r < 0.04) dc = Deco.Rock;
          else if (r < 0.055) dc = Deco.Boulder;
          else if (r < 0.12) dc = Deco.SmallRock;
          else if (r < 0.2) dc = Deco.TallGrass;
          else if (r < 0.23) dc = Deco.Bush;
          else if (r < 0.26) dc = t < 0.45 ? Deco.Pine : broadleaf();
          break;
        case Biome.Mountain:
          if (r < 0.3) dc = Deco.Peak;
          else if (r < 0.46) dc = Deco.Boulder;
          else if (r < 0.56) dc = Deco.SmallRock;
          break;
        case Biome.Sand:
          if (t > 0.5 && r < 0.035) dc = Deco.Palm;
          else if (r < 0.05) dc = Deco.SmallRock;
          else if (r < 0.056) dc = Deco.Rock;
          break;
      }
      deco[i] = dc;
    }
  }

  const world: World = { seed, size, biome, deco, elevation, start: { x: size >> 1, y: size >> 1 } };
  world.start = findStart(world);
  return world;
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
      if (reachable(w, x, y, 3000) >= 3000) return { x, y };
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
export function reachable(w: World, x: number, y: number, limit: number): number {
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
      if (!isWalkable(w, xx, yy)) continue;
      const j = yy * w.size + xx;
      if (seen[j]) continue;
      seen[j] = 1;
      q.push(j);
    }
  }
  return count;
}
