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

export const GENERATORS: Generator[] = [rebuild, vegetation];

/** Run a generator into a fresh draft (the preview). */
export function runGenerator(g: Generator, ctx: GenContext, p: ParamValues): { draft: Draft; result: GenResult } {
  const draft = new Draft(ctx.w, g.id);
  const result = g.run(draft, ctx, p);
  return { draft, result };
}
