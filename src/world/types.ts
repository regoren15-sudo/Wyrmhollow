export const enum Biome {
  Deep = 0,
  Water = 1,
  River = 2,
  Ford = 3,
  Sand = 4,
  Grass = 5,
  Forest = 6,
  Swamp = 7,
  Desert = 8,
  Hills = 9,
  Snow = 10,
  Mountain = 11,
}

export const enum Deco {
  None = 0,
  Tree = 1, // broadleaf
  Pine = 2,
  SnowPine = 3,
  Rock = 4,
  Bush = 5,
  Cactus = 6,
  DeadTree = 7,
  Reeds = 8,
  Peak = 9,
  Birch = 10,
  AutumnTree = 11,
  BigOak = 12,
  Willow = 13,
  Palm = 14,
  Boulder = 15,
  SmallRock = 16,
  Mushrooms = 17,
  Stump = 18,
  Log = 19,
  Fern = 20,
  TallGrass = 21,
  Bones = 22,
  Crag = 23,
  /** Low purple heather, typical for heaths. */
  Heather = 24,
  /** Tall purple flower spikes in meadows. */
  Lupin = 25,
  /** A low shrub covered in blossom. */
  FlowerBush = 26,
  /** A fruit tree (apple, pear, plum) as planted in orchards. */
  FruitTree = 27,
}

export const BIOME_COUNT = 12;

export function isWaterBiome(b: number): boolean {
  return b === Biome.Deep || b === Biome.Water || b === Biome.River;
}

const BLOCKING_DECO = new Set<number>([
  Deco.Tree, Deco.Pine, Deco.SnowPine, Deco.Rock, Deco.Cactus, Deco.DeadTree, Deco.Peak,
  Deco.Birch, Deco.AutumnTree, Deco.BigOak, Deco.Willow, Deco.Palm, Deco.Boulder, Deco.Log, Deco.Crag, Deco.FruitTree,
]);

export function isBlockingDeco(d: number): boolean {
  return BLOCKING_DECO.has(d);
}

export interface World {
  seed: number;
  size: number;
  biome: Uint8Array;
  deco: Uint8Array;
  /** 0..1 terrain height, kept for later systems (difficulty, rivers, dungeons). */
  elevation: Float32Array;
  /** Height step 0..3. Neighbouring tiles on different steps are separated by a cliff. */
  level: Uint8Array;
  /** 1 = stairs: lets you climb one step between this tile and a neighbour. */
  ramp: Uint8Array;
  /** Man-made ground: roads, bridges, fields, plazas, docks (see Paving). */
  paving: Uint8Array;
  /** 1 = blocked by a building footprint. */
  solid: Uint8Array;
  pois: Poi[];
  structures: Structure[];
  /** Road and footpath centre lines (tile coordinates), used to draw them as smooth curves. */
  roads: RoadLine[];
  /**
   * Single posts of curved fortifications (palisade stakes, stone wall blocks), placed along real
   * curves rather than tile edges. Each is drawn as its own sprite; the tile under its foot is solid.
   */
  stakes: Stake[];
  /** Region index per tile (255 = open sea). Each region has its own trees, houses and landmarks. */
  region: Uint8Array;
  regions: Region[];
  start: { x: number; y: number };
  /**
   * Set when the world streams in from saved map data (world/store): which data chunks are in memory.
   * Absent for a world generated whole in memory, where everything counts as loaded.
   */
  loaded?: { chunk: number; cols: number; flags: Uint8Array };
}

/** Is every tile of the rectangle (inclusive, tile units) already in memory? */
export function areaLoaded(w: World, x0: number, y0: number, x1: number, y1: number): boolean {
  const L = w.loaded;
  if (!L) return true;
  const c = L.chunk, max = L.cols - 1;
  const cx0 = Math.max(0, Math.floor(x0 / c)), cx1 = Math.min(max, Math.floor(x1 / c));
  const cy0 = Math.max(0, Math.floor(y0 / c)), cy1 = Math.min(max, Math.floor(y1 / c));
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) if (!L.flags[cy * L.cols + cx]) return false;
  return true;
}

export const enum Paving {
  None = 0,
  Road = 1,
  Bridge = 2,
  Field = 3,
  Plaza = 4,
  Dock = 5,
  /** Narrow footpath, e.g. from a door to the village square. */
  Path = 6,
  /** Small fenced vegetable garden. */
  Garden = 7,
  /** Fenced pasture where animals graze. */
  Pasture = 8,
  /** Mine-cart rails. */
  Rail = 9,
  /** Trodden yard in front of a house: bare earth, gravel and tufts. */
  Yard = 10,
}

/** [x, y] foot of the post in tile units (fractional), kind, variant, flags. */
export type Stake = [number, number, StakeKind, number, number];
export const enum StakeKind { Wood = 0, Stone = 1 }
/** Stake flags. */
export const STAKE_FALLEN = 1, STAKE_LEAN = 2, STAKE_TALL = 4;

export interface RoadLine {
  /** Stable id in the saved map. */
  uid?: string;
  kind: 'road' | 'track' | 'path';
  pts: [number, number][];
}

/** The character of a region: decides its dominant trees, ground colour, architecture and landmarks. */
export type RegionKind = 'oakvale' | 'birchwood' | 'goldwood' | 'pinewood' | 'heath' | 'fen' | 'dunes' | 'frost' | 'highland';

export interface Region {
  id: number;
  /** Stable id in the saved map. */
  uid?: string;
  kind: RegionKind;
  /** Proper name, e.g. "Lipovsko". */
  name: string;
  /** Where its name goes on the world map. */
  x: number;
  y: number;
  /** Land tiles. */
  area: number;
}

export function regionAt(w: World, x: number, y: number): Region | null {
  if (!inBounds(w, x, y)) return null;
  const r = w.region[y * w.size + x];
  return r === 255 ? null : w.regions[r] ?? null;
}

export type VillageTrait = 'fishing' | 'mining' | 'farming' | 'lumber' | 'market';

export type PoiKind = 'capital' | 'village' | 'port' | 'castle' | 'tower' | 'darktower' | 'ruins' | 'cave' | 'camp' | 'lighthouse'
  | 'oldoak' | 'stones' | 'shrine' | 'totems' | 'obelisk' | 'cairn' | 'mine' | 'temple';

export interface Poi {
  id: number;
  /** Stable id in the saved map (ids never change or get reused, unlike `id`). */
  uid?: string;
  /** Hand-edited: world tools must not regenerate it. */
  locked?: boolean;
  kind: PoiKind;
  /** Proper name (same in every language). */
  name: string;
  /** Layout style the generator chose (e.g. a bandit camp's shape); informational. */
  style?: string;
  x: number;
  y: number;
  /** Tiles from the centre that still count as "being there". */
  radius: number;
  /** What the village lives from (shapes its look, layout and people). */
  trait?: VillageTrait;
}

export type StructureKind =
  | 'house' | 'inn' | 'castle' | 'tower' | 'darktower' | 'ruins' | 'cave' | 'well' | 'windmill'
  | 'lighthouse' | 'tent' | 'campfire' | 'stall' | 'sign' | 'fence' | 'boat'
  | 'smithy' | 'shop' | 'chapel' | 'barn' | 'statue'
  | 'barrel' | 'crate' | 'hay' | 'woodpile' | 'bench' | 'lamp' | 'cart' | 'flowers'
  | 'fishrack' | 'nets' | 'mine' | 'minecart' | 'ore' | 'stable' | 'sawmill' | 'logpile' | 'scarecrow' | 'fencev'
  // castle garrison
  | 'wall' | 'wallv' | 'watchtower' | 'guardhouse' | 'wagon' | 'weaponrack' | 'target' | 'banner'
  // regional landmarks
  | 'menhir' | 'shrine' | 'cairn' | 'obelisk' | 'totem' | 'oldoak'
  // homesteads
  | 'shed' | 'laundry' | 'chopblock' | 'wheelbarrow' | 'beehive' | 'coop' | 'tools'
  // places to explore
  | 'pillar' | 'chest' | 'palisade' | 'palisadev' | 'altar' | 'tombstone' | 'board'
  // bandit camps
  | 'gatearch' | 'torch' | 'lookout' | 'bonfire' | 'logseat' | 'table' | 'hiderack'
  | 'brokencart' | 'debris' | 'fountain'
  | 'commandtent' | 'sacks' | 'workbench' | 'cage' | 'leanto' | 'meatrack'
  // farms
  | 'gate';

export interface Structure {
  /** Stable id in the saved map; never changes or gets reused. */
  uid?: string;
  /** Hand-edited: world tools must not regenerate or move it. */
  locked?: boolean;
  kind: StructureKind;
  /** Top-left tile of the footprint. */
  x: number;
  y: number;
  w: number;
  h: number;
  variant: number;
  /** Building style of the settlement (meadow, forest, snow, desert, coast, town). */
  theme?: string;
  /**
   * House layout: undefined = long side to the viewer; 'end' = gable end to the viewer
   * ('endL'/'endR' with the entrance on the west/east side); 'L'/'R' = L-shaped with a wing
   * coming forward on the left/right and the door in the inner corner.
   */
  form?: 'end' | 'endL' | 'endR' | 'L' | 'R';
  /** An abandoned, falling-apart building. */
  ruined?: boolean;
  /** What is sold or offered inside (shops, guild, bank...): for later use by the game. */
  trade?: Trade;
  /** Parametric 3D model the sprite is rendered from (houses, shops, castles...). */
  model?: import('./arch').Model;
  /** Tile in front of the entrance, when the building says so. */
  door?: { x: number; y: number };
  /** Fine placement off the tile grid: sprite offset in pixels (each -8..8). Collision stays on tiles. */
  off?: [number, number];
  /** How to make this object again with the generator (set once it has been edited in the editor). */
  gen?: import('./edit/recipes').Recipe;
}

export type Trade =
  | 'general' | 'armorer' | 'weapons' | 'alchemist' | 'bakery' | 'butcher' | 'tailor' | 'jeweler'
  | 'books' | 'herbalist' | 'fletcher' | 'bank' | 'guild' | 'tavern' | 'smith' | 'temple' | 'stable';

/** The tile in front of a building's entrance. */
export function doorOf(st: Structure): { x: number; y: number } {
  if (st.door) return st.door;
  const by = st.y + st.h;
  switch (st.form) {
    case 'endL': return { x: st.x - 1, y: by - 1 };
    case 'endR': return { x: st.x + st.w, y: by - 1 };
    case 'L': return { x: st.x + 2 + Math.floor((st.w - 2) / 2), y: by - 1 };
    case 'R': return { x: st.x + Math.floor((st.w - 2) / 2), y: by - 1 };
  }
  return { x: st.x + Math.floor(st.w / 2), y: by };
}

export function idx(w: World, x: number, y: number): number {
  return y * w.size + x;
}

export function inBounds(w: World, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < w.size && y < w.size;
}

export function biomeAt(w: World, x: number, y: number): number {
  return inBounds(w, x, y) ? w.biome[y * w.size + x] : Biome.Deep;
}

export function decoAt(w: World, x: number, y: number): number {
  return inBounds(w, x, y) ? w.deco[y * w.size + x] : Deco.None;
}

export function pavingAt(w: World, x: number, y: number): number {
  return inBounds(w, x, y) ? w.paving[y * w.size + x] : Paving.None;
}

export function isWalkable(w: World, x: number, y: number): boolean {
  if (!inBounds(w, x, y)) return false;
  const i = y * w.size + x;
  if (w.solid[i]) return false;
  const b = w.biome[i];
  if (isWaterBiome(b)) return w.paving[i] === Paving.Bridge || w.paving[i] === Paving.Dock;
  if (b === Biome.Mountain) return false;
  return !isBlockingDeco(w.deco[i]);
}

export function levelAt(w: World, x: number, y: number): number {
  return inBounds(w, x, y) ? w.level[y * w.size + x] : 0;
}

export function rampAt(w: World, x: number, y: number): boolean {
  return inBounds(w, x, y) && w.ramp[y * w.size + x] === 1;
}

/** Can you walk from (x, y) to the neighbouring tile (nx, ny)? Cliffs block unless there are stairs. */
export function canStep(w: World, x: number, y: number, nx: number, ny: number): boolean {
  if (!isWalkable(w, nx, ny)) return false;
  const a = levelAt(w, x, y), b = levelAt(w, nx, ny);
  if (a === b) return true;
  if (Math.abs(a - b) > 1) return false;
  return rampAt(w, x, y) || rampAt(w, nx, ny);
}

/**
 * Can you step from (x, y) to a neighbour in any of the 8 directions? A diagonal step needs both
 * tiles it squeezes past to be open too, so nobody cuts corners through trees, walls or cliffs.
 */
export function canStep8(w: World, x: number, y: number, nx: number, ny: number): boolean {
  if (nx === x || ny === y) return canStep(w, x, y, nx, ny);
  return canStep(w, x, y, nx, ny) && canStep(w, x, y, nx, y) && canStep(w, x, y, x, ny)
    && canStep(w, nx, y, nx, ny) && canStep(w, x, ny, nx, ny);
}
