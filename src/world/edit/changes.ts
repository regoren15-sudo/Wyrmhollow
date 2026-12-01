/**
 * Every edit of the map is a ChangeSet: the objects and tiles it changed, before and after. Applying
 * one forwards or backwards is all Undo and Redo need, and a generator's preview is just a change
 * set that has not been confirmed yet.
 *
 * Objects are treated as immutable values: an edit replaces an object with a changed copy (same uid),
 * never alters it in place, so the "before" side stays valid.
 *
 * Pure code (no Phaser, no DOM).
 */
import { uidNumber } from '../store/format';
import type { Structure, World } from '../types';

export const TILE_LAYERS = ['biome', 'deco', 'level', 'ramp', 'paving', 'solid', 'region'] as const;
export type TileLayer = (typeof TILE_LAYERS)[number] | 'elevation';
/** Whole-map lists a change can replace (fortification posts, places, road lines). */
export type ListKey = 'stakes' | 'pois' | 'roads';
type Cells = { [i: number]: number };

export interface ChangeSet {
  label: string;
  /** uid → object before and after (null = did not exist). */
  objects: Map<string, { before: Structure | null; after: Structure | null }>;
  /** `${layer}:${index}` → tile value before and after. */
  tiles: Map<string, { layer: TileLayer; i: number; before: number; after: number }>;
  lists?: Map<ListKey, { before: unknown[]; after: unknown[] }>;
}

/** Position of an object in the world's list (kept sorted by uid = creation and drawing order). */
export function indexOf(w: World, uid: string): number {
  const n = uidNumber(uid), a = w.structures;
  let lo = 0, hi = a.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, m = uidNumber(a[mid].uid!);
    if (m === n) return a[mid].uid === uid ? mid : a.findIndex((s) => s.uid === uid);
    if (m < n) lo = mid + 1; else hi = mid - 1;
  }
  return -1;
}

export function getObject(w: World, uid: string): Structure | undefined {
  const k = indexOf(w, uid);
  return k >= 0 ? w.structures[k] : undefined;
}

function setObject(w: World, uid: string, st: Structure | null): void {
  const k = indexOf(w, uid);
  if (k >= 0) {
    if (st) w.structures[k] = st; else w.structures.splice(k, 1);
    return;
  }
  if (!st) return;
  const n = uidNumber(uid), a = w.structures;
  let lo = 0, hi = a.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (uidNumber(a[mid].uid!) < n) lo = mid + 1; else hi = mid; }
  a.splice(lo, 0, st);
}

/** Apply a change set forwards (redo) or backwards (undo). */
export function applyChange(w: World, c: ChangeSet, forward: boolean): void {
  for (const [uid, o] of c.objects) setObject(w, uid, forward ? o.after : o.before);
  for (const t of c.tiles.values()) (w[t.layer] as unknown as Cells)[t.i] = forward ? t.after : t.before;
  if (c.lists) for (const [k, l] of c.lists) (w as unknown as Record<ListKey, unknown[]>)[k] = forward ? l.after : l.before;
}

/** Tile rectangle touched by a change (objects with their sprite margin), for repainting. */
export function changedArea(c: ChangeSet, size: number): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const o of c.objects.values()) for (const s of [o.before, o.after]) if (s) { add(s.x - 3, s.y - 6); add(s.x + s.w + 3, s.y + s.h + 2); }
  for (const t of c.tiles.values()) { add((t.i % size) - 2, Math.floor(t.i / size) - 2); add((t.i % size) + 2, Math.floor(t.i / size) + 2); }
  const st = c.lists?.get('stakes');
  if (st) {
    const was = new Set(st.before), now = new Set(st.after);
    for (const p of [...st.after.filter((q) => !was.has(q)), ...st.before.filter((q) => !now.has(q))] as [number, number][]) { add(p[0] - 2, p[1] - 4); add(p[0] + 2, p[1] + 2); }
  }
  return x0 === Infinity ? null : { x0, y0, x1, y1 };
}

/**
 * Builds a change set while editing: every call changes the world at once (so later steps see the
 * result) and remembers the first "before" of everything it touches.
 */
export class Draft {
  readonly c: ChangeSet;
  constructor(readonly w: World, label: string) {
    this.c = { label, objects: new Map(), tiles: new Map() };
  }

  /** Add an object or replace the one with the same uid. */
  put(st: Structure): void {
    const uid = st.uid!;
    const prev = this.c.objects.get(uid);
    const before = prev ? prev.before : getObject(this.w, uid) ?? null;
    this.c.objects.set(uid, { before, after: st });
    setObject(this.w, uid, st);
  }

  remove(uid: string): void {
    const prev = this.c.objects.get(uid);
    const before = prev ? prev.before : getObject(this.w, uid) ?? null;
    if (!before && !prev) return;
    this.c.objects.set(uid, { before, after: null });
    setObject(this.w, uid, null);
  }

  /** Replace a whole-map list (keeps the first "before"). */
  list(key: ListKey, after: unknown[]): void {
    this.c.lists ??= new Map();
    const w = this.w as unknown as Record<ListKey, unknown[]>;
    const prev = this.c.lists.get(key);
    this.c.lists.set(key, { before: prev ? prev.before : w[key], after });
    w[key] = after;
  }

  tile(layer: TileLayer, i: number, v: number): void {
    const arr = this.w[layer] as unknown as Cells;
    if (arr[i] === v && !this.c.tiles.has(`${layer}:${i}`)) return;
    const k = `${layer}:${i}`;
    const prev = this.c.tiles.get(k);
    this.c.tiles.set(k, { layer, i, before: prev ? prev.before : arr[i], after: v });
    arr[i] = v;
  }

  /** Nothing changed after all? */
  get empty(): boolean {
    for (const o of this.c.objects.values()) if (o.before !== o.after) return false;
    for (const t of this.c.tiles.values()) if (t.before !== t.after) return false;
    if (this.c.lists) for (const l of this.c.lists.values()) if (l.before !== l.after) return false;
    return true;
  }

  /** Undo everything this draft did (a cancelled preview). */
  discard(): void {
    applyChange(this.w, this.c, false);
  }
}

/** Undo and redo over change sets. */
export class History {
  private done: ChangeSet[] = [];
  private undone: ChangeSet[] = [];
  /** Changes since the last save (negative: the saved state is in the redo stack). */
  private sinceSave = 0;
  constructor(private w: World, private limit = 300) {}

  push(c: ChangeSet): void {
    this.done.push(c);
    if (this.done.length > this.limit) this.done.shift();
    if (this.sinceSave < 0) this.sinceSave = Infinity; // the saved state can no longer be reached
    this.undone = [];
    this.sinceSave++;
  }
  undo(): ChangeSet | null {
    const c = this.done.pop();
    if (!c) return null;
    applyChange(this.w, c, false);
    this.undone.push(c);
    this.sinceSave--;
    return c;
  }
  redo(): ChangeSet | null {
    const c = this.undone.pop();
    if (!c) return null;
    applyChange(this.w, c, true);
    this.done.push(c);
    this.sinceSave++;
    return c;
  }
  markSaved(): void { this.sinceSave = 0; }
  get dirty(): boolean { return this.sinceSave !== 0; }
  get canUndo(): boolean { return this.done.length > 0; }
  get canRedo(): boolean { return this.undone.length > 0; }
  get undoLabel(): string | undefined { return this.done.at(-1)?.label; }
  get redoLabel(): string | undefined { return this.undone.at(-1)?.label; }
}
