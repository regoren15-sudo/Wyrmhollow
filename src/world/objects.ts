/**
 * Things in the world that can be used (docs/interaktivni-objekty.md §5–6): a catalog of kinds, each with its
 * verbs, reach and use point, and the instances placed in the world. No Phaser, no DOM: the same rules serve
 * the player now and NPCs (and a server) later. Texts live in src/i18n.ts (objText), keyed by kind and verb.
 */

export type Verb =
  | 'sharpen' | 'repair' | 'wash' | 'sit' | 'search' | 'read' | 'chop' | 'take' | 'draw' | 'look' | 'pray' | 'warm';

export interface ObjectDef {
  verbs: Verb[];
  /** How far from the thing (tiles, from its foot) the player can use it. */
  reach: number;
  /** Where a user stands, from the thing's foot (tiles), and which way it looks. */
  use: [number, number];
  facing: 'n' | 's' | 'e' | 'w';
  /** What the user must carry for a verb (a worn item's name, as in the layered figure). */
  requires?: Partial<Record<Verb, string>>;
  /** Light it gives (a forge hearth): colour, radius in tiles, flicker 0..1. */
  light?: { color: [number, number, number]; radius: number; flicker: number };
}

const at = (verbs: Verb[], more: Partial<ObjectDef> = {}): ObjectDef => ({ verbs, reach: 1.3, use: [0, 0.75], facing: 'n', ...more });

export const OBJECTS: Record<string, ObjectDef> = {
  // a smith works from behind the anvil, facing out; one treads a grindstone from its side: the thing stays in view
  anvil: at(['repair', 'look'], { requires: { repair: 'sword' }, use: [0, -0.6], facing: 's' }),
  grindstone: at(['sharpen', 'look'], { requires: { sharpen: 'sword' }, use: [0.7, 0.05], facing: 'w' }),
  forge: at(['warm', 'look'], { reach: 1.8, light: { color: [255, 140, 60], radius: 3.2, flicker: 0.35 } }),
  quench: at(['wash', 'look']),
  coal: at(['look']),
  bench: at(['sit']),
  barrel: at(['search']),
  sacks: at(['search']),
  flour: at(['search']),
  crates: at(['search']),
  firewood: at(['take']),
  chopping: at(['chop']),
  trough: at(['wash']),
  hay: at(['look']),
  cart: at(['look']),
  millstone: at(['look']),
  grave: at(['read', 'pray'], { reach: 1.1 }),
  well: at(['draw'], { reach: 1.6 }),
};

/** A usable thing placed in the world: its foot in tiles. */
export interface WorldObject { uid: string; kind: string; x: number; y: number }

export interface Usable { obj: WorldObject; def: ObjectDef; dist: number }

/** The usable thing nearest to (x, y) within its reach, or null. Ties go to the one in front (larger y). */
export function nearestUsable(objs: readonly WorldObject[], x: number, y: number): Usable | null {
  let best: Usable | null = null;
  for (const obj of objs) {
    const def = OBJECTS[obj.kind];
    if (!def) continue;
    const dist = Math.hypot(obj.x - x, obj.y - y);
    if (dist > def.reach) continue;
    if (!best || dist < best.dist - 1e-6 || (Math.abs(dist - best.dist) < 1e-6 && obj.y > best.obj.y)) best = { obj, def, dist };
  }
  return best;
}

/** The first of a thing's verbs the user can do now, given what they carry; null if none. */
export function usableVerb(def: ObjectDef, carries: readonly string[]): Verb | null {
  for (const v of def.verbs) {
    const need = def.requires?.[v];
    if (!need || carries.includes(need)) return v;
  }
  return null;
}

/** A deterministic pick for flavour texts (which epitaph a grave shows): stable per uid. */
export function pickFor(uid: string, n: number): number {
  let h = 2166136261;
  for (let i = 0; i < uid.length; i++) { h ^= uid.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % Math.max(1, n);
}
