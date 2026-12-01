/**
 * Generators as editor tools. Each one has its own parameters, works on a chosen area or on chosen
 * objects, never touches anything locked (objects or locked areas), and writes into a Draft, so the
 * editor can show the result as a preview, roll another variant, and only then confirm it.
 *
 * Pure code (no Phaser, no DOM). More generators (settlements, castles, camps, rivers, mountain
 * ranges...) follow the same interface as they are lifted out of the world generator.
 */
import { Noise2D } from '../noise';
import { hash2, mulberry32 } from '../rng';
import { Biome, Deco, Paving, Structure, World, isWaterBiome } from '../types';
import { Draft } from './changes';
import { objectProblems } from './checks';
import { LockTest, replaceObjects } from './ops';
import { BASES, BUILDING_KINDS, BuildingRecipe, REGIONS, ROOFS, rebuilt, recipeOf } from './recipes';
import { UidMaker, capture } from './capture';
import { SiteKind, buildRoad, buildSite } from '../poi';
import { addRamp, biomeFor, computeLevels, decoPicker, fieldSampler, paintRiver, regionKindSampler, traceRiver } from '../generator';
import type { VillageTrait } from '../types';

export interface ParamDef {
  id: string;
  type: 'range' | 'select' | 'bool';
  /** For ranges. */
  min?: number; max?: number; step?: number;
  /** For selects: values (labels come from the editor's texts by `${generator}.${param}.${value}`). */
  options?: string[];
  default: number | string | boolean;
}
export type ParamValues = Record<string, number | string | boolean>;

export interface Area { x0: number; y0: number; x1: number; y1: number }

export interface GenContext {
  w: World;
  locked: LockTest;
  /** Chosen tile rectangle (inclusive), if any. */
  area: Area | null;
  /** Chosen objects, if any. */
  selection: Structure[];
  /** The variant: same seed + same parameters = same result. */
  seed: number;
  /** New stable ids for what a generator adds. */
  uid: UidMaker;
}

export interface GenResult { changed: number; skipped: number; locked: number }

export interface Generator {
  id: string;
  /** What it needs: an area, chosen objects, or either. */
  target: 'area' | 'objects' | 'either';
  params: ParamDef[];
  run(d: Draft, ctx: GenContext, p: ParamValues): GenResult;
}

// ------------------------------------------------------------------ buildings
const inArea = (st: Structure, a: Area) => st.x + st.w > a.x0 && st.x <= a.x1 && st.y + st.h > a.y0 && st.y <= a.y1;

/** Builds the chosen buildings anew in a new variant, keeping place, turn, kind and id. */
const rebuild: Generator = {
  id: 'rebuild',
  target: 'either',
  params: [
    { id: 'region', type: 'select', options: ['keep', ...REGIONS.filter(Boolean)], default: 'keep' },
    { id: 'base', type: 'select', options: ['keep', ...BASES], default: 'keep' },
    { id: 'size', type: 'select', options: ['keep', '0', '1', '2'], default: 'keep' },
    { id: 'floors', type: 'select', options: ['auto', '1', '2'], default: 'auto' },
    { id: 'roof', type: 'select', options: ['auto', ...ROOFS], default: 'auto' },
  ],
  run(d, ctx, p) {
    const res: GenResult = { changed: 0, skipped: 0, locked: 0 };
    const targets = ctx.selection.length ? ctx.selection : ctx.area ? d.w.structures.filter((s) => inArea(s, ctx.area!)) : [];
    const rnd = mulberry32(ctx.seed);
    for (const st0 of targets) {
      if (!st0.model || !(BUILDING_KINDS as string[]).includes(st0.kind) || st0.kind === 'castle') continue;
      if (st0.locked || ctx.locked(st0.x, st0.y)) { res.locked++; continue; }
      const base = recipeOf(st0, 0) as BuildingRecipe;
      let done = false;
      for (let attempt = 0; attempt < 8 && !done; attempt++) {
        const rc: BuildingRecipe = {
          ...base,
          seed: Math.floor(rnd() * 2 ** 31),
          region: p.region === 'keep' ? base.region : String(p.region),
          base: p.base === 'keep' ? base.base : String(p.base),
          size: p.size === 'keep' ? base.size : Number(p.size),
          floors: p.floors === 'auto' ? undefined : (Number(p.floors) as 1 | 2),
          roof: p.roof === 'auto' ? undefined : (p.roof as BuildingRecipe['roof']),
        };
        const cur = d.w.structures.find((s) => s.uid === st0.uid)!;
        const next = rebuilt(cur, rc, cur.model!.angle);
        if (!next) break;
        const hadProblems = objectProblems(d.w, cur).length > 0;
        if (replaceObjects(d, [[cur, next]], ctx.locked).length) continue;
        // the new door must lead somewhere; if not, put the old one back and try another variant
        if (objectProblems(d.w, next).length && !hadProblems) {
          replaceObjects(d, [[next, cur]], ctx.locked, true);
          continue;
        }
        done = true;
      }
      if (done) res.changed++; else res.skipped++;
    }
    return res;
  },
};

// ------------------------------------------------------------------ vegetation
type Palette = [Deco, number][];
const FOREST: Record<string, Palette> = {
  broadleaf: [[Deco.Tree, 6], [Deco.BigOak, 1], [Deco.AutumnTree, 1], [Deco.Bush, 3], [Deco.Fern, 2], [Deco.Stump, 0.4], [Deco.Mushrooms, 0.4]],
  conifer: [[Deco.Pine, 8], [Deco.Fern, 2], [Deco.Bush, 1], [Deco.Stump, 0.6], [Deco.Log, 0.3], [Deco.SmallRock, 0.5]],
  mixed: [[Deco.Tree, 4], [Deco.Pine, 4], [Deco.Birch, 2], [Deco.Bush, 3], [Deco.Fern, 2], [Deco.Stump, 0.4], [Deco.Log, 0.2]],
  birch: [[Deco.Birch, 7], [Deco.Tree, 1], [Deco.TallGrass, 3], [Deco.FlowerBush, 1], [Deco.Fern, 1]],
  meadow: [[Deco.TallGrass, 5], [Deco.Lupin, 2], [Deco.FlowerBush, 2], [Deco.Bush, 1], [Deco.Tree, 0.4], [Deco.SmallRock, 0.5]],
  shrubs: [[Deco.Bush, 5], [Deco.FlowerBush, 2], [Deco.Heather, 3], [Deco.TallGrass, 2], [Deco.Boulder, 0.3]],
};
/** Vegetation that suits a biome better than the chosen kind (snow gets snowy pines, and so on). */
function biomeSwap(b: number, d: Deco): Deco {
  const tree = d === Deco.Tree || d === Deco.BigOak || d === Deco.AutumnTree || d === Deco.Birch || d === Deco.Pine;
  if (b === Biome.Snow) return tree ? Deco.SnowPine : d === Deco.Fern || d === Deco.Lupin || d === Deco.FlowerBush ? Deco.SmallRock : d;
  if (b === Biome.Desert) return tree ? Deco.DeadTree : d === Deco.Bush || d === Deco.FlowerBush ? Deco.Cactus : d === Deco.Fern || d === Deco.Lupin || d === Deco.TallGrass ? Deco.None : d;
  if (b === Biome.Swamp) return tree ? Deco.Willow : d === Deco.TallGrass ? Deco.Reeds : d;
  if (b === Biome.Sand) return tree ? Deco.Palm : d === Deco.Fern || d === Deco.Lupin ? Deco.None : d;
  return d;
}
const VEGETATION = new Set<number>([
  Deco.Tree, Deco.Pine, Deco.SnowPine, Deco.Bush, Deco.Cactus, Deco.DeadTree, Deco.Reeds, Deco.Birch, Deco.AutumnTree, Deco.BigOak, Deco.Willow,
  Deco.Palm, Deco.Mushrooms, Deco.Stump, Deco.Log, Deco.Fern, Deco.TallGrass, Deco.Heather, Deco.Lupin, Deco.FlowerBush,
]);

/** Grows a forest, a grove or a flowering meadow in an area, in natural clumps and clearings. */
const vegetation: Generator = {
  id: 'vegetation',
  target: 'area',
  params: [
    { id: 'kind', type: 'select', options: Object.keys(FOREST), default: 'mixed' },
    { id: 'density', type: 'range', min: 0.05, max: 0.9, step: 0.05, default: 0.45 },
    { id: 'clumps', type: 'range', min: 0, max: 1, step: 0.05, default: 0.6 },
    { id: 'variety', type: 'range', min: 0, max: 1, step: 0.05, default: 0.6 },
    { id: 'replace', type: 'bool', default: true },
    { id: 'edge', type: 'range', min: 0, max: 8, step: 1, default: 3 },
  ],
  run(d, ctx, p) {
    const res: GenResult = { changed: 0, skipped: 0, locked: 0 };
    const a = ctx.area;
    if (!a) return res;
    const w = d.w, noise = new Noise2D(ctx.seed);
    const pal = FOREST[String(p.kind)] ?? FOREST.mixed;
    const density = Number(p.density), clumps = Number(p.clumps), variety = Number(p.variety), edge = Number(p.edge);
    // fewer kinds when variety is low: the main one dominates
    const weights = pal.map(([dc, wt], k) => [dc, k === 0 ? wt : wt * variety] as [Deco, number]);
    const total = weights.reduce((s, [, wt]) => s + wt, 0);
    // tiles next to a door or on a way stay free, so nothing grows into doorways
    const keepFree = new Set<number>();
    for (const st of w.structures) if (st.door && st.door.x >= a.x0 - 2 && st.door.x <= a.x1 + 2 && st.door.y >= a.y0 - 2 && st.door.y <= a.y1 + 2)
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) keepFree.add((st.door.y + dy) * w.size + st.door.x + dx);
    for (let y = Math.max(1, a.y0); y <= Math.min(w.size - 2, a.y1); y++)
      for (let x = Math.max(1, a.x0); x <= Math.min(w.size - 2, a.x1); x++) {
        const i = y * w.size + x, b = w.biome[i], cur = w.deco[i];
        if (ctx.locked(x, y)) { res.locked++; continue; }
        if (isWaterBiome(b) || b === Biome.Mountain || b === Biome.Ford || w.paving[i] !== Paving.None || w.solid[i] || w.ramp[i] || keepFree.has(i)) continue;
        if (cur !== Deco.None && !VEGETATION.has(cur)) continue; // rocks, peaks and bones stay
        if (cur !== Deco.None && !p.replace) continue;
        // soft border: density fades out towards the edge of the area
        const de = Math.min(x - a.x0, a.x1 - x, y - a.y0, a.y1 - y);
        const fade = edge > 0 ? Math.min(1, (de + 1) / (edge + 1)) : 1;
        const cl = (noise.fbm(x / 9, y / 9, 3) + 1) / 2; // 0..1 clumps and clearings
        const chance = density * fade * (1 - clumps + clumps * Math.min(1, Math.max(0, cl * 1.8 - 0.4)));
        let next: Deco = Deco.None;
        if (hash2(x, y, ctx.seed, 11) < chance) {
          let r = hash2(x, y, ctx.seed, 12) * total;
          for (const [dc, wt] of weights) { r -= wt; if (r <= 0) { next = dc; break; } }
          next = biomeSwap(b, next);
        }
        if (next !== cur) { d.tile('deco', i, next); res.changed++; }
      }
    return res;
  },
};


// ------------------------------------------------------------------ the world generator's own builders
const ramp = (w: World) => (a: number, b: number) => addRamp(w, a, b);
const middle = (a: Area) => ({ x: (a.x0 + a.x1) >> 1, y: (a.y0 + a.y1) >> 1 });

/** A village, port, capital, castle or bandit camp in the area, built by the world generator. */
const site: Generator = {
  id: 'site',
  target: 'area',
  params: [
    { id: 'site', type: 'select', options: ['village', 'port', 'capital', 'castle', 'camp'], default: 'village' },
    { id: 'trait', type: 'select', options: ['auto', 'farming', 'fishing', 'mining', 'lumber', 'market'], default: 'auto' },
    { id: 'connect', type: 'bool', default: true },
  ],
  run(d, ctx, p) {
    const res: GenResult = { changed: 0, skipped: 0, locked: 0 };
    if (!ctx.area) return res;
    for (let k = 0; k < 4 && !res.changed; k++) {
      let made = false;
      const ok = capture(d, ctx.locked, ctx.uid, () => {
        made = !!buildSite(d.w, p.site as SiteKind, ctx.area!, { seed: ctx.seed + k * 7919, trait: p.trait === 'auto' ? undefined : (p.trait as VillageTrait), connect: !!p.connect, blocked: ctx.locked }, ramp(d.w));
      });
      if (!ok) res.locked++;
      else if (made) res.changed = 1;
    }
    if (!res.changed) res.skipped = 1;
    return res;
  },
};

/** A road from the chosen building's door (or the middle of the area) to the nearest road. */
const road: Generator = {
  id: 'road',
  target: 'either',
  params: [{ id: 'reach', type: 'range', min: 30, max: 300, step: 10, default: 160 }],
  run(d, ctx, p) {
    const res: GenResult = { changed: 0, skipped: 0, locked: 0 };
    const st = ctx.selection.find((s) => s.door);
    const from = st?.door ?? (ctx.area ? middle(ctx.area) : null);
    if (!from) return res;
    // with an area and no building: from one corner of the area to the opposite one
    const to = !st && ctx.area ? { x: ctx.area.x1, y: ctx.area.y1 } : undefined;
    const start = !st && ctx.area ? { x: ctx.area.x0, y: ctx.area.y0 } : from;
    let made = false;
    const ok = capture(d, ctx.locked, ctx.uid, () => { made = buildRoad(d.w, start, Number(p.reach), ctx.seed, ramp(d.w), to); });
    if (!ok) res.locked = 1; else if (made) res.changed = 1; else res.skipped = 1;
    return res;
  },
};

/** A river from the high ground of the area down to the sea or a lake, as the generator makes them. */
const river: Generator = {
  id: 'river',
  target: 'area',
  params: [],
  run(d, ctx) {
    const res: GenResult = { changed: 0, skipped: 0, locked: 0 };
    const a = ctx.area, w = d.w;
    if (!a) return res;
    // sources: the highest open land in the area, shuffled a little by the seed
    const cand: number[] = [];
    for (let y = a.y0; y <= a.y1; y++) for (let x = a.x0; x <= a.x1; x++) {
      const i = y * w.size + x;
      if (!isWaterBiome(w.biome[i]) && w.biome[i] !== Biome.Mountain && !w.solid[i] && !w.paving[i]) cand.push(i);
    }
    cand.sort((i, j) => w.elevation[j] * (0.9 + 0.2 * hash2(j, 0, ctx.seed, 3)) - w.elevation[i] * (0.9 + 0.2 * hash2(i, 0, ctx.seed, 3)));
    const blocked = (i: number) => w.solid[i] === 1 || ctx.locked(i % w.size, Math.floor(i / w.size));
    for (const i0 of cand.slice(0, 25)) {
      let made = false;
      const ok = capture(d, ctx.locked, ctx.uid, () => {
        const path = traceRiver(w.biome, w.elevation, w.size, i0 % w.size, Math.floor(i0 / w.size), ctx.seed, blocked);
        if (!path || path.length < 12) return;
        paintRiver(w.biome, path, w.size, (i, b) => {
          if (w.solid[i]) return;
          w.biome[i] = b;
          if (w.deco[i] !== Deco.Peak) w.deco[i] = Deco.None;
          if (w.paving[i] === Paving.Road || w.paving[i] === Paving.Path) w.paving[i] = Paving.Bridge; // roads cross on bridges
          else if (w.paving[i] !== Paving.Bridge) w.paving[i] = Paving.None;
        });
        made = true;
      });
      if (!ok) { res.locked++; continue; }
      if (made) { res.changed = 1; break; }
    }
    if (!res.changed) res.skipped = 1;
    return res;
  },
};

/** Tiles terrain tools leave alone: buildings, ways and their surroundings. */
function settled(w: World): Uint8Array {
  const out = new Uint8Array(w.size * w.size);
  for (let i = 0; i < out.length; i++) if (w.paving[i] || w.solid[i]) out[i] = 1;
  for (const st of w.structures) for (let y = st.y - 2; y < st.y + st.h + 2; y++) for (let x = st.x - 2; x < st.x + st.w + 2; x++) if (x >= 0 && y >= 0 && x < w.size && y < w.size) out[y * w.size + x] = 1;
  return out;
}

/** How much of an edit a tile in the area gets: full inside, fading towards a ragged edge. */
function weight(a: Area, x: number, y: number, edge: number, noise: Noise2D): number {
  const cx = (a.x0 + a.x1) / 2, cy = (a.y0 + a.y1) / 2, rx = (a.x1 - a.x0) / 2 + 0.5, ry = (a.y1 - a.y0) / 2 + 0.5;
  const dist = Math.hypot((x - cx) / rx, (y - cy) / ry) + noise.fbm(x / 12, y / 12, 3) * 0.18; // 0 middle, 1 edge
  const soft = Math.max(0.05, Math.min(0.9, edge));
  return Math.max(0, Math.min(1, (1 - dist) / soft));
}

/** Biomes, levels and growth of the changed tiles, worked out with the world generator's rules. */
function refresh(w: World, a: Area, changed: (i: number) => boolean, keep: Uint8Array, biomeOf?: (i: number, x: number, y: number) => number | null): void {
  const sample = fieldSampler(w.seed, w.size);
  const kindAt = regionKindSampler(w.seed, w.size, w.region, w.regions.map((r) => r.kind));
  const pick = decoPicker(w.seed, kindAt);
  const M = 3, x0 = Math.max(0, a.x0 - M), y0 = Math.max(0, a.y0 - M), x1 = Math.min(w.size - 1, a.x1 + M), y1 = Math.min(w.size - 1, a.y1 + M);
  const sw = x1 - x0 + 1, sh = y1 - y0 + 1, S = Math.max(sw, sh);
  // height steps over the area (on a square copy), as computeLevels does for the whole world
  const sb = new Uint8Array(S * S).fill(Biome.Deep), se = new Float32Array(S * S);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const i = (y + y0) * w.size + x + x0, f = sample(x + x0, y + y0);
    if (changed(i)) {
      const old = w.biome[i];
      const b = biomeOf?.(i, x + x0, y + y0) ?? (old === Biome.River || old === Biome.Ford ? (w.elevation[i] < 0.3 ? Biome.Water : old) : biomeFor(w.elevation[i], f.t, f.m, f.rocky));
      w.biome[i] = b;
    }
    sb[y * S + x] = w.biome[i]; se[y * S + x] = w.elevation[i];
  }
  const lv = computeLevels(sb, se, S);
  for (let y = M; y < sh - M; y++) for (let x = M; x < sw - M; x++) {
    const i = (y + y0) * w.size + x + x0;
    if (!changed(i)) continue;
    if (!keep[i]) w.level[i] = lv[y * S + x];
    w.ramp[i] = keep[i] ? w.ramp[i] : 0;
    const f = sample(x + x0, y + y0);
    w.deco[i] = keep[i] ? w.deco[i] : pick(x + x0, y + y0, w.biome[i], w.elevation[i], f.t);
  }
}

/** Reshape the ground: hills, a mountain range, a lowland, a plateau or a lake, blended into the land around. */
const terrain: Generator = {
  id: 'terrain',
  target: 'area',
  params: [
    { id: 'relief', type: 'select', options: ['hills', 'mountains', 'lowland', 'plateau', 'lake'], default: 'hills' },
    { id: 'strength', type: 'range', min: 0.1, max: 1, step: 0.05, default: 0.6 },
    { id: 'edge', type: 'range', min: 0.1, max: 0.9, step: 0.05, default: 0.4 },
  ],
  run(d, ctx, p) {
    const res: GenResult = { changed: 0, skipped: 0, locked: 0 };
    const a = ctx.area, w = d.w;
    if (!a) return res;
    const noise = new Noise2D(ctx.seed), keep = settled(w), k = Number(p.strength), relief = String(p.relief);
    const touched = new Uint8Array(w.size * w.size);
    const ok = capture(d, ctx.locked, ctx.uid, () => {
      for (let y = Math.max(1, a.y0); y <= Math.min(w.size - 2, a.y1); y++) for (let x = Math.max(1, a.x0); x <= Math.min(w.size - 2, a.x1); x++) {
        const i = y * w.size + x;
        if (keep[i] || ctx.locked(x, y)) continue;
        const f = weight(a, x, y, Number(p.edge), noise);
        if (f <= 0) continue;
        const e = w.elevation[i];
        if (e < 0.3 && relief !== 'lake') continue; // the sea stays
        let t = e;
        if (relief === 'hills') t = e + 0.06 + (0.5 + 0.5 * noise.fbm(x / 9, y / 9, 4)) * 0.16;
        else if (relief === 'mountains') t = 0.64 + Math.pow(noise.ridged(x / 14 + 7, y / 14, 4), 1.5) * 0.36;
        else if (relief === 'lowland') t = 0.4 + noise.fbm(x / 20, y / 20, 3) * 0.02;
        else if (relief === 'plateau') t = 0.6 + noise.fbm(x / 20, y / 20, 3) * 0.02;
        else t = Math.min(e, 0.27 - f * 0.05);
        const ne = Math.round(Math.min(1, Math.max(0, e + (t - e) * f * (relief === 'lake' ? 1 : k))) * 65535) / 65535;
        if (Math.abs(ne - e) < 1e-5) continue;
        w.elevation[i] = ne; touched[i] = 1; res.changed++;
      }
      refresh(w, a, (i) => touched[i] === 1, keep);
    });
    if (!ok) res.locked = 1;
    return res;
  },
};

/** Paint a biome over the area with a natural border; growth follows the generator's rules for it. */
const biome: Generator = {
  id: 'biome',
  target: 'area',
  params: [
    { id: 'biome', type: 'select', options: ['auto', 'grass', 'forest', 'swamp', 'desert', 'snow', 'hills'], default: 'forest' },
    { id: 'edge', type: 'range', min: 0.1, max: 0.9, step: 0.05, default: 0.35 },
  ],
  run(d, ctx, p) {
    const res: GenResult = { changed: 0, skipped: 0, locked: 0 };
    const a = ctx.area, w = d.w;
    if (!a) return res;
    const B: Record<string, number> = { grass: Biome.Grass, forest: Biome.Forest, swamp: Biome.Swamp, desert: Biome.Desert, snow: Biome.Snow, hills: Biome.Hills };
    const target = B[String(p.biome)] ?? null;
    const noise = new Noise2D(ctx.seed), keep = settled(w);
    const touched = new Uint8Array(w.size * w.size);
    const LAND = new Set<number>([Biome.Grass, Biome.Forest, Biome.Swamp, Biome.Desert, Biome.Snow, Biome.Hills]);
    const ok = capture(d, ctx.locked, ctx.uid, () => {
      for (let y = a.y0; y <= a.y1; y++) for (let x = a.x0; x <= a.x1; x++) {
        const i = y * w.size + x;
        if (!LAND.has(w.biome[i]) || ctx.locked(x, y)) continue;
        if (weight(a, x, y, Number(p.edge), noise) < 0.5 + (hash2(x, y, ctx.seed, 9) - 0.5) * 0.6) continue;
        touched[i] = 1; res.changed++;
      }
      refresh(w, a, (i) => touched[i] === 1, keep, target === null ? undefined : () => target);
    });
    if (!ok) res.locked = 1;
    return res;
  },
};

export const GENERATORS: Generator[] = [site, road, river, terrain, biome, vegetation, rebuild];

/** Run a generator into a fresh draft (the preview). */
export function runGenerator(g: Generator, ctx: GenContext, p: ParamValues): { draft: Draft; result: GenResult } {
  const draft = new Draft(ctx.w, g.id);
  const result = g.run(draft, ctx, p);
  return { draft, result };
}
