import { NameGen } from './names';
import { Noise2D } from './noise';
import { hash2, mulberry32 } from './rng';
import { Biome, Region, RegionKind } from './types';

/**
 * Splits the continent into regions (warped Voronoi cells). Each region gets a character
 * from its landscape: a dry region becomes dunes, a cold one frost lands, and ordinary
 * lowlands get one of several kinds (oak vales, birch woods, golden woods, pine woods, heaths)
 * so neighbouring parts of the map look clearly different.
 */

const LOWLAND: RegionKind[] = ['oakvale', 'birchwood', 'goldwood', 'pinewood', 'heath'];

export function makeRegions(seed: number, size: number, biome: Uint8Array): { region: Uint8Array; regions: Region[] } {
  const n = size * size;
  const region = new Uint8Array(n).fill(255);
  const sea = (b: number) => b === Biome.Deep || b === Biome.Water;
  // centres on a jittered grid, roughly 150 tiles apart
  const step = Math.max(64, Math.round(size / 5.2));
  const centres: { x: number; y: number }[] = [];
  for (let gy = 0; gy * step < size; gy++)
    for (let gx = 0; gx * step < size; gx++) {
      const x = Math.floor((gx + 0.15 + hash2(gx, gy, seed, 901) * 0.7) * step);
      const y = Math.floor((gy + 0.15 + hash2(gx, gy, seed, 902) * 0.7) * step);
      if (x < size && y < size) centres.push({ x, y });
    }
  const warp = new Noise2D(seed + 40);
  const counts = centres.map(() => new Uint32Array(12));
  const sumX = new Float64Array(centres.length), sumY = new Float64Array(centres.length), area = new Uint32Array(centres.length);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (sea(biome[i])) continue;
      // warped distance gives ragged, natural borders
      const wx = x + warp.fbm(x * 0.012, y * 0.012, 3) * 46 + warp.noise(x * 0.06 + 70, y * 0.06) * 6;
      const wy = y + warp.fbm(x * 0.012 + 33, y * 0.012 - 21, 3) * 46 + warp.noise(x * 0.06, y * 0.06 - 70) * 6;
      let best = 0, bd = Infinity;
      for (let k = 0; k < centres.length; k++) {
        const d = (centres[k].x - wx) ** 2 + (centres[k].y - wy) ** 2;
        if (d < bd) { bd = d; best = k; }
      }
      region[i] = best;
      counts[best][biome[i]]++;
      sumX[best] += x; sumY[best] += y; area[best]++;
    }

  // drop empty cells and renumber
  const remap = new Int32Array(centres.length).fill(-1);
  const regions: Region[] = [];
  const rnd = mulberry32(seed ^ 0x51ed27);
  const names = new NameGen(rnd);
  const lowland = [...LOWLAND];
  for (let i = lowland.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [lowland[i], lowland[j]] = [lowland[j], lowland[i]]; }
  let li = 0;
  for (let k = 0; k < centres.length; k++) {
    if (!area[k]) continue;
    const c = counts[k], a = area[k];
    const frac = (...bs: Biome[]) => bs.reduce((s, b) => s + c[b], 0) / a;
    let kind: RegionKind;
    if (frac(Biome.Desert) > 0.28) kind = 'dunes';
    else if (frac(Biome.Snow) > 0.3) kind = 'frost';
    else if (frac(Biome.Mountain, Biome.Hills) > 0.32) kind = 'highland';
    else if (frac(Biome.Swamp) > 0.16) kind = 'fen';
    else kind = lowland[li++ % lowland.length];
    remap[k] = regions.length;
    regions.push({ id: regions.length, kind, name: names.region(), x: Math.round(sumX[k] / a), y: Math.round(sumY[k] / a), area: a });
  }
  for (let i = 0; i < n; i++) if (region[i] !== 255) region[i] = remap[region[i]];
  // the label goes on the region's own land nearest to its centre of mass
  for (const r of regions) {
    let bx = r.x, by = r.y, bd = Infinity;
    for (let y = Math.max(0, r.y - 60); y < Math.min(size, r.y + 60); y += 2)
      for (let x = Math.max(0, r.x - 60); x < Math.min(size, r.x + 60); x += 2) {
        if (region[y * size + x] !== r.id) continue;
        const d = (x - r.x) ** 2 + (y - r.y) ** 2;
        if (d < bd) { bd = d; bx = x; by = y; }
      }
    r.x = bx; r.y = by;
  }
  return { region, regions };
}
