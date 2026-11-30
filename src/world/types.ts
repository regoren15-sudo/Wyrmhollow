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
}

export const BIOME_COUNT = 12;

export function isWaterBiome(b: number): boolean {
  return b === Biome.Deep || b === Biome.Water || b === Biome.River;
}

const BLOCKING_DECO = new Set<number>([
  Deco.Tree, Deco.Pine, Deco.SnowPine, Deco.Rock, Deco.Cactus, Deco.DeadTree, Deco.Peak,
  Deco.Birch, Deco.AutumnTree, Deco.BigOak, Deco.Willow, Deco.Palm, Deco.Boulder, Deco.Log,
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
  start: { x: number; y: number };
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

export function isWalkable(w: World, x: number, y: number): boolean {
  if (!inBounds(w, x, y)) return false;
  const i = y * w.size + x;
  const b = w.biome[i];
  if (isWaterBiome(b) || b === Biome.Mountain) return false;
  return !isBlockingDeco(w.deco[i]);
}
