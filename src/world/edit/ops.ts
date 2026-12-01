/**
 * Editing operations on map objects: move, turn, rebuild from a recipe, add, duplicate, delete,
 * lock. Each one works through a Draft, so it can be undone, and keeps the collision layer (solid)
 * in step with the objects: an object's own blocked tiles go with it, tiles also blocked by a
 * neighbour or a fortification post stay blocked.
 *
 * Pure code (no Phaser, no DOM).
 */
import { BUILDING_KINDS } from './recipes';
import { Draft } from './changes';
import { Biome, Deco, Structure, World, isWaterBiome } from '../types';

export interface Conflict { x: number; y: number; why: 'occupied' | 'water' | 'edge' | 'locked' }

/** Objects that block nothing (you walk under or through them). */
const OPEN_KINDS = new Set(['gatearch', 'flowers', 'gate']);
const isBuilding = (st: Structure) => !!st.model && (BUILDING_KINDS as string[]).includes(st.kind);

/** Tiles this object blocks, judged from how the generator places it. */
export function blockedTiles(w: World, st: Structure): number[] {
  const out: number[] = [];
  if (OPEN_KINDS.has(st.kind)) return out;
  if (isBuilding(st)) {
    st.model!.mask.forEach((row, ty) => {
      for (let tx = 0; tx < row.length; tx++) {
        const x = st.x + tx, y = st.y + ty;
        if (row[tx] === '#' && !(st.door && st.door.x === x && st.door.y === y) && x >= 0 && y >= 0 && x < w.size && y < w.size) out.push(y * w.size + x);
      }
    });
    return out;
  }
  for (let y = st.y; y < st.y + st.h; y++) for (let x = st.x; x < st.x + st.w; x++) if (x >= 0 && y >= 0 && x < w.size && y < w.size) out.push(y * w.size + x);
  return out;
}

/** Tiles blocked by anything other than the given objects (neighbours and fortification posts). */
function claimedByOthers(w: World, skip: Set<string>, x0: number, y0: number, x1: number, y1: number): Set<number> {
  const out = new Set<number>();
  for (const st of w.structures) {
    if (skip.has(st.uid!) || st.x > x1 || st.y > y1 || st.x + st.w < x0 || st.y + st.h < y0) continue;
    for (const i of blockedTiles(w, st)) if (isBuilding(st) || w.solid[i]) out.add(i);
  }
  for (const s of w.stakes) {
    if (s[4] & 1) continue; // fallen posts block nothing
    const x = Math.floor(s[0]), y = Math.floor(s[1]);
    if (x >= x0 && x <= x1 && y >= y0 && y <= y1) out.add(y * w.size + x);
  }
  return out;
}

/** Is a tile protected by a locked area? */
export type LockTest = (x: number, y: number) => boolean;

/**
 * Replace objects with new versions (moved, turned, rebuilt), remove some (null), or add new ones
 * (pairs with no old object). Checks first; with conflicts nothing changes unless `force`.
 */
export function replaceObjects(d: Draft, pairs: [Structure | null, Structure | null][], locked: LockTest, force = false): Conflict[] {
  const w = d.w, skip = new Set<string>();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [a, b] of pairs) for (const s of [a, b]) if (s) { skip.add(s.uid!); x0 = Math.min(x0, s.x - 2); y0 = Math.min(y0, s.y - 2); x1 = Math.max(x1, s.x + s.w + 2); y1 = Math.max(y1, s.y + s.h + 2); }
  const claimed = claimedByOthers(w, skip, x0, y0, x1, y1);
  // the tiles each new version will block: buildings from their walls, others keep their pattern
  const plans = pairs.map(([a, b]) => {
    if (!b) return { old: a ? blockedTiles(w, a).filter((i) => isBuilding(a) || w.solid[i]) : [], add: [] as number[] };
    const old = a ? blockedTiles(w, a).filter((i) => isBuilding(a) || w.solid[i]) : [];
    let add: number[];
    if (isBuilding(b) || !a) add = blockedTiles(w, b);
    else {
      const dx = b.x - a.x, dy = b.y - a.y, same = b.w === a.w && b.h === a.h;
      add = same ? old.map((i) => i + dy * w.size + dx) : blockedTiles(w, b);
      if (same && !OPEN_KINDS.has(b.kind) && !old.length) add = []; // it blocked nothing before: still nothing
    }
    return { old, add };
  });
  const conflicts: Conflict[] = [];
  pairs.forEach(([a, b], k) => {
    if (a?.locked) conflicts.push({ x: a.x, y: a.y, why: 'locked' });
    if (!b) return;
    if (b.x < 1 || b.y < 1 || b.x + b.w >= w.size - 1 || b.y + b.h >= w.size - 1) { conflicts.push({ x: b.x, y: b.y, why: 'edge' }); return; }
    for (const i of plans[k].add) {
      const x = i % w.size, y = Math.floor(i / w.size);
      if (claimed.has(i)) conflicts.push({ x, y, why: 'occupied' });
      else if (isWaterBiome(w.biome[i]) || w.biome[i] === Biome.Mountain) conflicts.push({ x, y, why: 'water' });
      else if (locked(x, y) && !(a && plans[k].old.includes(i))) conflicts.push({ x, y, why: 'locked' });
    }
  });
  if (conflicts.length && !force) return conflicts;
  for (const p of plans) for (const i of p.old) if (!claimed.has(i)) d.tile('solid', i, 0);
  pairs.forEach(([a, b], k) => {
    if (a && !b) d.remove(a.uid!);
    if (!b) return;
    d.put(b);
    for (const i of plans[k].add) d.tile('solid', i, 1);
    // nothing grows inside a new footprint (the generator clears it the same way)
    if (!a || a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h)
      for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) { const i = y * w.size + x; if (w.deco[i] !== Deco.Peak && w.deco[i] !== Deco.None) d.tile('deco', i, Deco.None); }
    if (b.door && b.door.x >= b.x && b.door.x < b.x + b.w && b.door.y >= b.y && b.door.y < b.y + b.h && !claimed.has(b.door.y * w.size + b.door.x)) d.tile('solid', b.door.y * w.size + b.door.x, 0);
  });
  return conflicts;
}

/** A copy of an object moved by whole tiles, with a pixel offset for placement off the grid. */
export function moved(st: Structure, dx: number, dy: number, off?: [number, number]): Structure {
  const o = off && (off[0] || off[1]) ? off : undefined;
  return { ...st, x: st.x + dx, y: st.y + dy, door: st.door ? { x: st.door.x + dx, y: st.door.y + dy } : undefined, off: o };
}
