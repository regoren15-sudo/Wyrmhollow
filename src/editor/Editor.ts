/**
 * The world editor's state: the working map in memory, selection, undo history, the generator
 * preview, locks, saving and publishing. The view (EditorScene) and the panels (ui.ts) listen to it.
 */
import { ed } from '../i18n';
import { overviewPix } from '../gfx/terrain';
import { ChangeSet, Draft, History, applyChange, changedArea, getObject } from '../world/edit/changes';
import { Area, GENERATORS, GenResult, Generator, ParamValues, runGenerator } from '../world/edit/generators';
import { Conflict, moved, replaceObjects } from '../world/edit/ops';
import { Recipe, rebuilt, recipeOf, turned } from '../world/edit/recipes';
import { Problem, areaProblems, objectProblems } from '../world/edit/checks';
import { bakeWorld } from '../world/store/bake';
import { AreaLock, MapManifest, makeUid } from '../world/store/format';
import type { Structure, World } from '../world/types';

export type Tool = 'select' | 'pan' | 'area';
/** What clicking on the map puts down, when a library item is chosen. */
export type Placing = { type: 'object'; kind: Structure['kind']; recipe: Recipe | null } | { type: 'deco'; deco: number } | null;

interface Preview { gen: Generator; draft: Draft; params: ParamValues; seed: number; result: GenResult }

type Listener = () => void;

export class Editor {
  readonly history: History;
  selection = new Set<string>();
  area: Area | null = null;
  tool: Tool = 'select';
  placing: Placing = null;
  snap = true;
  hour = 12;
  preview: Preview | null = null;
  problems: Problem[] = [];
  private ids: MapManifest['ids'];
  locks: AreaLock[];
  private savedLocks: string;
  private ls = { change: [] as Listener[], select: [] as Listener[], repaint: [] as ((a: Area) => void)[], status: [] as ((msg: string, bad?: boolean) => void)[] };

  constructor(readonly world: World, public manifest: MapManifest, readonly api: string) {
    this.history = new History(world);
    this.ids = { ...manifest.ids };
    this.locks = structuredClone(manifest.locks);
    this.savedLocks = JSON.stringify(this.locks);
  }

  // ---------------------------------------------------------------- events
  on(ev: 'change' | 'select', f: Listener): void { this.ls[ev].push(f); }
  onRepaint(f: (a: Area) => void): void { this.ls.repaint.push(f); }
  onStatus(f: (msg: string, bad?: boolean) => void): void { this.ls.status.push(f); }
  status(msg: string, bad = false): void { for (const f of this.ls.status) f(msg, bad); }
  private changed(c: ChangeSet | null): void {
    if (c) { const a = changedArea(c, this.world.size); if (a) for (const f of this.ls.repaint) f(a); }
    // forget selected objects that no longer exist
    for (const u of [...this.selection]) if (!getObject(this.world, u)) this.selection.delete(u);
    this.recheck();
    for (const f of this.ls.change) f();
  }
  select(uids: Iterable<string>, add = false): void {
    if (!add) this.selection.clear();
    for (const u of uids) {
      if (add && this.selection.has(u)) this.selection.delete(u); else this.selection.add(u);
    }
    this.recheck();
    for (const f of this.ls.select) f();
  }
  get selected(): Structure[] {
    return [...this.selection].map((u) => getObject(this.world, u)).filter((s): s is Structure => !!s);
  }
  get dirty(): boolean { return this.history.dirty || JSON.stringify(this.locks) !== this.savedLocks; }

  // ---------------------------------------------------------------- locks
  isLockedTile = (x: number, y: number): boolean => this.locks.some((l) => x >= l.x && y >= l.y && x < l.x + l.w && y < l.y + l.h);
  lockArea(a: Area): void {
    this.locks.push({ uid: makeUid('lock', this.ids.lock++), x: a.x0, y: a.y0, w: a.x1 - a.x0 + 1, h: a.y1 - a.y0 + 1 });
    this.changed(null);
  }
  unlockArea(a: Area): void {
    this.locks = this.locks.filter((l) => l.x > a.x1 || l.y > a.y1 || l.x + l.w <= a.x0 || l.y + l.h <= a.y0);
    this.changed(null);
  }

  // ---------------------------------------------------------------- edits
  /** Keep an edit (or report why it could not be made). */
  private commit(d: Draft, conflicts: Conflict[] = []): boolean {
    if (conflicts.length) {
      d.discard();
      this.status(ed().conflict[conflicts[0].why] ?? conflicts[0].why, true);
      return false;
    }
    if (d.empty) return false;
    this.history.push(d.c);
    this.changed(d.c);
    return true;
  }
  private get busy(): boolean {
    if (this.preview) { this.status(ed().previewOn, true); return true; }
    return false;
  }
  private editable(list: Structure[]): Structure[] {
    const ok = list.filter((s) => !s.locked);
    if (ok.length < list.length) this.status(ed().locked, true);
    return ok;
  }

  /** Move the selection by a distance in pixels (snapped to tiles, or freely with a pixel offset). */
  moveSelection(dxPx: number, dyPx: number): boolean {
    if (this.busy) return false;
    const sel = this.editable(this.selected);
    if (!sel.length) return false;
    const pairs: [Structure, Structure][] = sel.map((st) => {
      if (this.snap) return [st, moved(st, Math.round(dxPx / 16), Math.round(dyPx / 16), st.off)];
      const tx = (st.off?.[0] ?? 0) + dxPx, ty = (st.off?.[1] ?? 0) + dyPx;
      const mx = Math.round(tx / 16), my = Math.round(ty / 16);
      return [st, moved(st, mx, my, [Math.max(-8, Math.min(8, tx - mx * 16)), Math.max(-8, Math.min(8, ty - my * 16))])];
    });
    const d = new Draft(this.world, 'move');
    return this.commit(d, replaceObjects(d, pairs, this.isLockedTile));
  }

  /** Conflicts a move would cause, without making it (for the drag preview). */
  tryMove(dxPx: number, dyPx: number): Conflict[] {
    const sel = this.selected.filter((s) => !s.locked);
    const d = new Draft(this.world, 'try');
    const c = replaceObjects(d, sel.map((st) => [st, moved(st, Math.round(dxPx / 16), Math.round(dyPx / 16), st.off)]), this.isLockedTile);
    d.discard();
    return c;
  }

  turnSelection(delta: number): void {
    if (this.busy) return;
    const sel = this.editable(this.selected).filter((s) => s.model);
    const d = new Draft(this.world, 'turn');
    const pairs = sel.map((st) => [st, turned(st, Math.round((st.model!.angle + delta) / (Math.PI / 12)) * (Math.PI / 12))] as [Structure, Structure | null]).filter((p) => p[1]) as [Structure, Structure][];
    this.commit(d, replaceObjects(d, pairs, this.isLockedTile));
  }

  setAngle(uid: string, angle: number): void {
    const st = getObject(this.world, uid);
    if (!st?.model || this.busy || !this.editable([st]).length) return;
    const t = turned(st, angle);
    if (!t) return;
    const d = new Draft(this.world, 'turn');
    this.commit(d, replaceObjects(d, [[st, t]], this.isLockedTile));
  }

  /** Change an object's recipe: it is generated again with the new parameters (same id). */
  setRecipe(uid: string, rc: Recipe): void {
    const st = getObject(this.world, uid);
    if (!st || this.busy || !this.editable([st]).length) return;
    const next = rebuilt(st, rc, st.model?.angle ?? 0);
    if (!next) return;
    const d = new Draft(this.world, 'params');
    this.commit(d, replaceObjects(d, [[st, next]], this.isLockedTile));
  }
  recipeFor(st: Structure): Recipe | null {
    return recipeOf(st, (Math.random() * 2 ** 31) | 0);
  }

  setLocked(lock: boolean): void {
    if (this.busy) return;
    const d = new Draft(this.world, lock ? 'lock' : 'unlock');
    for (const st of this.selected) d.put({ ...st, locked: lock || undefined });
    this.commit(d);
  }

  removeSelection(): void {
    if (this.busy) return;
    const sel = this.editable(this.selected);
    const d = new Draft(this.world, 'delete');
    this.commit(d, replaceObjects(d, sel.map((st) => [st, null]), this.isLockedTile));
  }

  newUid(): string { return makeUid('structure', this.ids.structure++); }

  duplicateSelection(): void {
    if (this.busy) return;
    const sel = this.selected;
    if (!sel.length) return;
    // the first free spot to the right or below
    for (const [dx, dy] of [[2, 0], [0, 2], [3, 0], [0, 3], [4, 0], [-2, 0], [0, -2], [5, 0], [0, 5], [6, 0], [8, 0]]) {
      const width = Math.max(...sel.map((s) => s.x + s.w)) - Math.min(...sel.map((s) => s.x));
      const ox = dx ? Math.sign(dx) * (width + Math.abs(dx) - 1) : 0;
      const copies = sel.map((st) => ({ ...moved(st, ox, dy, st.off), uid: this.newUid(), locked: undefined }));
      const d = new Draft(this.world, 'duplicate');
      if (!replaceObjects(d, copies.map((c) => [null, c]), this.isLockedTile).length) {
        if (this.commit(d)) this.select(copies.map((c) => c.uid));
        return;
      }
      d.discard();
    }
    this.status(ed().conflict.occupied, true);
  }

  /** Put a new object from the library at a tile. */
  placeObject(st: Structure): boolean {
    if (this.busy) return false;
    const d = new Draft(this.world, 'add');
    if (this.commit(d, replaceObjects(d, [[null, st]], this.isLockedTile))) { this.select([st.uid!]); return true; }
    return false;
  }

  /** Paint vegetation or rocks on tiles (one undo step per stroke). */
  private stroke: Draft | null = null;
  paintDeco(x: number, y: number, deco: number): void {
    if (this.busy) return;
    const w = this.world, i = y * w.size + x;
    if (x < 1 || y < 1 || x >= w.size - 1 || y >= w.size - 1 || this.isLockedTile(x, y) || w.solid[i] || w.paving[i]) return;
    this.stroke ??= new Draft(w, 'paint');
    this.stroke.tile('deco', i, deco);
    for (const f of this.ls.repaint) f({ x0: x - 2, y0: y - 3, x1: x + 2, y1: y + 2 });
  }
  endStroke(): void {
    const d = this.stroke;
    this.stroke = null;
    if (d && !d.empty) { this.history.push(d.c); this.changed(null); }
  }

  undo(): void { if (this.busy) return; this.changed(this.history.undo()); }
  redo(): void { if (this.busy) return; this.changed(this.history.redo()); }

  // ---------------------------------------------------------------- generators
  generators = GENERATORS;
  runPreview(gen: Generator, params: ParamValues, seed: number): void {
    if (this.preview) this.cancelPreview();
    if ((gen.target === 'area' && !this.area) || (gen.target !== 'area' && !this.area && !this.selection.size)) {
      this.status(gen.target === 'area' ? ed().needArea : ed().needObjects, true);
      return;
    }
    const { draft, result } = runGenerator(gen, { w: this.world, locked: this.isLockedTile, area: this.area, selection: gen.target === 'area' ? [] : this.selected, seed, uid: (k) => makeUid(k, this.ids[k]++) }, params);
    this.preview = { gen, draft, params, seed, result };
    this.changed(draft.c);
    this.status(result.changed ? ed().result(result.changed, result.skipped, result.locked) : result.locked ? ed().locked : ed().noSpot, !result.changed);
  }
  rerollPreview(): void {
    const p = this.preview;
    if (!p) return;
    this.cancelPreview();
    this.runPreview(p.gen, p.params, (p.seed + 0x9e3779b1) >>> 0);
  }
  confirmPreview(): void {
    const p = this.preview;
    if (!p) return;
    this.preview = null;
    if (!p.draft.empty) this.history.push(p.draft.c);
    this.changed(null);
  }
  cancelPreview(): void {
    const p = this.preview;
    if (!p) return;
    this.preview = null;
    applyChange(this.world, p.draft.c, false);
    this.changed(p.draft.c);
  }

  // ---------------------------------------------------------------- checks
  recheck(): void {
    this.problems = this.selected.flatMap((s) => objectProblems(this.world, s));
  }
  checkArea(a: Area): Problem[] {
    return areaProblems(this.world, a.x0, a.y0, a.x1, a.y1);
  }

  // ---------------------------------------------------------------- saving
  async save(): Promise<void> {
    if (this.preview) { this.status(ed().previewOn, true); return; }
    if (!this.dirty) { this.status(ed().nothingToSave); return; }
    const prev = { ...this.manifest, ids: { ...this.ids } };
    const baked = bakeWorld(this.world, { id: this.manifest.id, name: this.manifest.name, seed: this.manifest.origin.seed }, prev, this.locks);
    const files: Record<string, string> = { 'manifest.json': baked.files.get('manifest.json')! };
    if (baked.manifest.places.hash !== this.manifest.places.hash) files['places.json'] = baked.files.get('places.json')!;
    for (const [k, e] of Object.entries(baked.manifest.chunks)) {
      if (this.manifest.chunks[k]?.hash === e.hash) continue;
      const [cx, cy] = k.split(',');
      files[`chunks/${cx}_${cy}.json`] = baked.files.get(`chunks/${cx}_${cy}.json`)!;
    }
    const r = await fetch(`${this.api}/save`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ baseRevision: this.manifest.revision, files, overview: await overviewPng(this.world) }) });
    const out = await r.json();
    if (!r.ok) { this.status(`${ed().saveFailed}: ${out.error}`, true); return; }
    this.manifest = baked.manifest;
    for (const k of Object.keys(this.ids) as (keyof MapManifest['ids'])[]) this.ids[k] = Math.max(this.ids[k], baked.manifest.ids[k]);
    this.history.markSaved();
    this.savedLocks = JSON.stringify(this.locks);
    this.status(ed().savedOk(out.revision, Object.keys(files).length));
    for (const f of this.ls.change) f();
  }

  async publish(): Promise<void> {
    if (this.dirty) await this.save();
    if (this.dirty) return;
    const r = await fetch(`${this.api}/publish`, { method: 'POST' });
    const out = await r.json();
    if (!r.ok) { this.status(`${ed().saveFailed}: ${out.error}`, true); return; }
    this.status(ed().publishedOk(out.revision));
    for (const f of this.ls.change) f();
  }
}

async function overviewPng(w: World): Promise<string> {
  const c = overviewPix(w).toCanvas();
  const blob: Blob = await new Promise((res) => c.toBlob((b) => res(b!), 'image/png'));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
