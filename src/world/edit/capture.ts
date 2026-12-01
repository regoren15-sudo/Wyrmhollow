/**
 * Running the world generator's own code inside the editor. The generator writes straight into the
 * world, as it always has; capture() takes note of everything it changed, puts the world back and
 * replays the changes into a Draft, so they become an ordinary undoable change (and a preview).
 * Changes that would touch anything locked are refused as a whole.
 *
 * Pure code (no Phaser, no DOM).
 */
import type { Poi, RoadLine, Structure } from '../types';
import type { UidKind } from '../store/format';
import { Draft, TILE_LAYERS } from './changes';
import type { LockTest } from './ops';

export type UidMaker = (k: UidKind) => string;

export function capture(d: Draft, locked: LockTest, uid: UidMaker, fn: () => void): boolean {
  const w = d.w;
  const layers = TILE_LAYERS.map((k) => [k, (w[k] as Uint8Array).slice()] as const);
  const elev = w.elevation.slice();
  const structs = w.structures.slice(), stakes = w.stakes.slice(), pois = w.pois.slice(), roads = w.roads.slice();
  try { fn(); } catch (e) { restore(); throw e; }
  const after = { structs: w.structures, stakes: w.stakes, pois: w.pois, roads: w.roads };
  const changedTiles: [typeof TILE_LAYERS[number] | 'elevation', number, number][] = [];
  for (const [k, old] of layers) { const now = w[k] as Uint8Array; for (let i = 0; i < now.length; i++) if (now[i] !== old[i]) changedTiles.push([k, i, now[i]]); }
  for (let i = 0; i < elev.length; i++) if (w.elevation[i] !== elev[i]) changedTiles.push(['elevation', i, w.elevation[i]]);
  const before = new Set(structs);
  const added = after.structs.filter((s) => !before.has(s));
  const kept = new Set(after.structs);
  const removed = structs.filter((s) => !kept.has(s));
  restore();

  // nothing locked may change
  const hits = (x: number, y: number) => locked(x, y);
  if (changedTiles.some(([, i]) => hits(i % w.size, Math.floor(i / w.size)))) return false;
  if (removed.some((s) => s.locked || hits(s.x, s.y))) return false;
  if (added.some((s) => { for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) if (hits(x, y)) return true; return false; })) return false;

  for (const s of removed) d.remove(s.uid!);
  for (const s of added) d.put({ ...s, uid: uid('structure') } as Structure);
  for (const [k, i, v] of changedTiles) d.tile(k, i, v);
  if (after.stakes.length !== stakes.length || after.stakes.some((s, k) => s !== stakes[k])) d.list('stakes', after.stakes);
  if (after.pois.length !== pois.length) d.list('pois', after.pois.map((p) => (p.uid ? p : ({ ...p, uid: uid('place') } as Poi))));
  if (after.roads.length !== roads.length) d.list('roads', after.roads.map((r) => (r.uid ? r : ({ ...r, uid: uid('road') } as RoadLine))));
  return true;

  function restore(): void {
    for (const [k, old] of layers) (w[k] as Uint8Array).set(old);
    w.elevation.set(elev);
    w.structures = structs; w.stakes = stakes; w.pois = pois; w.roads = roads;
  }
}
