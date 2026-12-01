/**
 * Recipes: the parameters an object is generated from. Editing a building means editing its recipe
 * and letting the generator build it again, so every change stays in the game's own style
 * (proportions, materials, details), and the object keeps its stable id.
 *
 * Pure code (no Phaser, no DOM).
 */
import { Kind as ArchKind, Model, RGB3, RoofMat, ROOF_TINT, WallMat, WALL_TINT, design, place, propModel, TRADE_LOOK } from '../arch';
import { mulberry32 } from '../rng';
import type { Structure, StructureKind, Trade } from '../types';

export interface BuildingRecipe {
  type: 'building';
  kind: ArchKind;
  /** Variant: the same recipe with the same seed always gives the same building. */
  seed: number;
  /** Settlement style (meadow, forest, snow, desert, coast, town, mining, farm). */
  base: string;
  /** Region look (oakvale, birchwood, ...), '' = the base style only. */
  region: string;
  /** Size class 0..2. */
  size: number;
  floors?: 1 | 2;
  plan?: 'rect' | 'L' | 'T' | 'U';
  wall?: WallMat;
  roof?: RoofMat;
  roofTint?: RGB3;
  wallTint?: RGB3;
  trade?: Trade;
  simple?: boolean;
}

export interface PropRecipe {
  type: 'prop';
  kind: StructureKind;
  /** Footprint in tiles (fences, stalls and tents come in lengths). */
  w: number;
  h: number;
  variant: number;
  theme?: string;
}

export type Recipe = BuildingRecipe | PropRecipe;

export const BUILDING_KINDS: ArchKind[] = ['house', 'inn', 'shop', 'smithy', 'barn', 'stable', 'chapel', 'guardhouse', 'sawmill', 'castle'];
export const PROP_KINDS: StructureKind[] = ['gate', 'well', 'windmill', 'lighthouse', 'tower', 'darktower', 'barrel', 'crate', 'stall', 'tent', 'shed', 'leanto', 'fence', 'fencev', 'watchtower'];
export const BASES = ['meadow', 'forest', 'snow', 'desert', 'coast', 'town', 'mining', 'farm'];
export const REGIONS = ['', 'oakvale', 'birchwood', 'goldwood', 'pinewood', 'heath', 'fen', 'dunes', 'frost', 'highland'];
export const WALLS: WallMat[] = ['timber', 'plank', 'painted', 'log', 'stone', 'brick', 'adobe'];
export const ROOFS: RoofMat[] = ['tile', 'shingle', 'thatch', 'slate', 'moss', 'flat'];
export { ROOF_TINT, WALL_TINT };

/** Footprint limits of props that come in lengths. */
export const PROP_SIZE: Partial<Record<StructureKind, { w: [number, number]; h: [number, number] }>> = {
  fence: { w: [1, 8], h: [1, 1] }, fencev: { w: [1, 1], h: [1, 8] }, stall: { w: [1, 3], h: [1, 2] }, tent: { w: [1, 3], h: [1, 2] },
  shed: { w: [1, 3], h: [1, 2] }, leanto: { w: [1, 3], h: [1, 2] }, windmill: { w: [2, 2], h: [2, 2] },
};

/** Build the model a recipe describes, turned to `angle` (radians). */
export function buildModel(rc: Recipe, angle: number): Model | null {
  if (rc.type === 'prop') return propModel(rc.kind, rc.w, rc.h, rc.variant, rc.theme, angle);
  const look = rc.trade ? TRADE_LOOK[rc.trade] : undefined;
  const m = design(mulberry32(rc.seed), rc.kind, { base: rc.base, region: rc.region, snow: rc.base === 'snow' }, {
    size: rc.size, simple: rc.simple, floors: rc.floors, plan: rc.plan, roof: rc.roof, roofTint: rc.roofTint, wallTint: rc.wallTint,
    goods: look?.goods, awning: look ? look.awning : rc.kind === 'shop' ? [204, 56, 52] : null, sign: look?.sign, wall: rc.wall ?? look?.wall,
  });
  return place(m, angle);
}

/**
 * The recipe of an existing object: its own if it has been edited before, otherwise one that fits it
 * (same kind, style and size). A fresh recipe makes a new design on the first change, because the
 * generator's original random state is not stored with the map.
 */
export function recipeOf(st: Structure, seed: number): Recipe | null {
  if (st.gen) return st.gen;
  const [base = 'meadow', region = ''] = (st.theme ?? 'meadow').split('|');
  if ((BUILDING_KINDS as string[]).includes(st.kind) && st.model) {
    const size = st.w * st.h <= 6 ? 0 : st.w * st.h <= 12 ? 1 : 2;
    return { type: 'building', kind: st.kind as ArchKind, seed, base: BASES.includes(base) ? base : 'meadow', region, size, trade: st.trade };
  }
  if (PROP_KINDS.includes(st.kind)) return { type: 'prop', kind: st.kind, w: st.w, h: st.h, variant: st.variant % 6, theme: st.theme?.includes('|') ? undefined : st.theme };
  return null;
}

/** The object rebuilt from a recipe at its place: new model, footprint and door; same id. */
export function rebuilt(st: Structure, rc: Recipe, angle: number): Structure | null {
  const m = buildModel(rc, angle);
  if (!m) return null;
  // keep the footprint centred where it was
  const x = Math.round(st.x + st.w / 2 - m.tw / 2), y = st.y + st.h - m.th;
  return { ...st, x, y, w: m.tw, h: m.th, model: m, door: { x: x + m.door[0], y: y + m.door[1] }, gen: rc, variant: rc.type === 'prop' ? rc.variant : st.variant };
}

/** Is this object generated from a 3D model, so it can really turn? */
export const canTurn = (st: Structure) => !!st.model;

/** The same object turned to a new angle (its design stays; only the turn changes). */
export function turned(st: Structure, angle: number): Structure | null {
  if (!st.model) return null;
  const prop = PROP_KINDS.includes(st.kind) && !(BUILDING_KINDS as string[]).includes(st.kind);
  const m = place(structuredClone(st.model), angle, prop ? [st.w, st.h] : undefined);
  const x = Math.round(st.x + st.w / 2 - m.tw / 2), y = st.y + st.h - m.th;
  return { ...st, x, y, w: m.tw, h: m.th, model: m, door: { x: x + m.door[0], y: y + m.door[1] } };
}
