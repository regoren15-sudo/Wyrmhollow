import Phaser from 'phaser';
import { BuildingSprites } from '../gfx/buildings';
import { NatureSprites } from '../gfx/nature';
import { CHUNK, CHUNK_PX, TILE, invalidateWorldIndexes, overviewPix, renderChunk, sunPhase } from '../gfx/terrain';
import { GradeFX, gradeAt } from '../game/GradeFX';
import { getObject } from '../world/edit/changes';
import { Area } from '../world/edit/generators';
import { buildModel } from '../world/edit/recipes';
import { Structure, isWalkable } from '../world/types';
import type { FromWorker, ToWorker } from '../workers/world.worker';
import type { Editor } from './Editor';

interface Shown { g: Phaser.GameObjects.Image; o: Phaser.GameObjects.Image; keys: string[]; sun: number; stale: boolean }

const DETAIL_ZOOMS = [1, 2, 3, 4];

/** Where an object's sprite lands (pixels), exactly as the chunk renderer puts it. */
export function spriteBox(st: Structure, img: { width: number; height: number }): { x: number; y: number } {
  const dy = st.model ? 0 : st.kind === 'fence' ? -3 : st.kind === 'boat' ? -1 : st.kind === 'cave' ? 2 : 0;
  return { x: Math.round((st.x + st.w / 2) * TILE - img.width / 2) + (st.off?.[0] ?? 0), y: (st.y + st.h) * TILE + dy - img.height + (st.off?.[1] ?? 0) };
}

export class EditorScene extends Phaser.Scene {
  ed!: Editor;
  private painter: Worker | null = null;
  readonly sprites = new BuildingSprites();
  readonly nature = new NatureSprites();
  private shown = new Map<string, Shown>();
  private pending = new Set<string>();
  private texN = 0;
  private overlay!: Phaser.GameObjects.Graphics;
  private ghosts: Phaser.GameObjects.Image[] = [];
  private overviewImg: Phaser.GameObjects.Image | null = null;
  private overviewDirty = true;
  mode: 'detail' | 'overview' = 'detail';
  private detailZoom = 2;
  private grade: GradeFX | null = null;
  private staleAreas: Area[] = [];
  private adoptTimer = 0;
  /** Cursor in tiles (for the status bar). */
  hover = { x: 0, y: 0 };
  private hoverUid: string | null = null;
  private drag: { kind: 'move' | 'box' | 'area' | 'pan' | 'paint'; sx: number; sy: number; wx: number; wy: number; moved: boolean; scrollX: number; scrollY: number } | null = null;
  private space = false;
  private tryKey = '';
  private tryBad = false;
  onHover: (x: number, y: number) => void = () => {};
  onView: () => void = () => {};

  constructor() { super('editor'); }

  init(data: { editor: Editor; painter: Worker | null; start: { x: number; y: number } }): void {
    this.ed = data.editor;
    this.painter = data.painter;
    this.painter?.addEventListener('message', (e: MessageEvent<FromWorker>) => {
      if (e.data.type === 'chunk') this.arrived(e.data.cx, e.data.cy, e.data.sun, e.data.ground, e.data.over);
      if (e.data.type === 'chunkfail') this.pending.delete(`${e.data.cx},${e.data.cy}`);
    });
    this.ed.onRepaint((a) => { this.staleAreas.push(a); this.overviewDirty = true; this.adoptTimer = 120; });
    this.ed.on('change', () => { this.overviewDirty = true; });
    this.cameras.main.centerOn(data.start.x * TILE, data.start.y * TILE);
  }

  create(): void {
    const cam = this.cameras.main;
    cam.setZoom(this.detailZoom);
    cam.setBackgroundColor('#1c1826');
    if (this.renderer.type === Phaser.WEBGL && !location.search.includes('nograde')) {
      try {
        (this.renderer as Phaser.Renderer.WebGL.WebGLRenderer).pipelines.addPostPipeline('WyrmGrade', GradeFX);
        cam.setPostPipeline('WyrmGrade');
        this.grade = cam.getPostPipeline('WyrmGrade') as GradeFX;
      } catch { this.grade = null; }
    }
    this.overlay = this.add.graphics().setDepth(10);
    this.input.mouse?.disableContextMenu();
    this.input.on('wheel', (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => this.zoomAt(dy > 0 ? -1 : 1, p));
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.down(p));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.move(p));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.up(p));
    const kb = this.input.keyboard!;
    kb.on('keydown-SPACE', () => { this.space = true; });
    kb.on('keyup-SPACE', () => { this.space = false; });
    if (this.painter) this.painter.postMessage({ type: 'adopt', world: this.ed.world } satisfies ToWorker);
  }

  // ---------------------------------------------------------------- view
  toggleMode(): void {
    if (this.mode === 'detail') {
      this.mode = 'overview';
      const s = this.ed.world.size * TILE, cam = this.cameras.main;
      cam.setZoom(Math.min(cam.width, cam.height) / s * 0.95);
    } else {
      this.mode = 'detail';
      this.cameras.main.setZoom(this.detailZoom);
    }
    this.onView();
  }

  /** Jump to a tile in detail view. */
  focus(x: number, y: number): void {
    if (this.mode === 'overview') this.toggleMode();
    this.cameras.main.centerOn(x * TILE + 8, y * TILE + 8);
  }

  private zoomAt(dir: number, p: Phaser.Input.Pointer): void {
    const cam = this.cameras.main;
    const before = cam.getWorldPoint(p.x, p.y);
    if (this.mode === 'overview') {
      if (dir > 0 && cam.zoom * 1.5 >= 1) { this.mode = 'detail'; this.detailZoom = 1; cam.setZoom(1); }
      else cam.setZoom(Math.max(0.02, cam.zoom * (dir > 0 ? 1.5 : 1 / 1.5)));
    } else {
      const k = DETAIL_ZOOMS.indexOf(this.detailZoom) + dir;
      if (k < 0) { this.mode = 'overview'; cam.setZoom(0.5); }
      else { this.detailZoom = DETAIL_ZOOMS[Math.min(DETAIL_ZOOMS.length - 1, k)]; cam.setZoom(this.detailZoom); }
    }
    const after = cam.getWorldPoint(p.x, p.y);
    cam.scrollX += before.x - after.x;
    cam.scrollY += before.y - after.y;
    this.onView();
  }
  get zoom(): number { return this.cameras.main.zoom; }

  // ---------------------------------------------------------------- chunks
  private texKey(): string { return `ed${this.texN++}`; }

  private request(cx: number, cy: number, sun: number): void {
    const k = `${cx},${cy}`;
    if (this.painter) {
      this.pending.add(k);
      this.painter.postMessage({ type: 'chunk', cx, cy, sun } satisfies ToWorker);
      return;
    }
    // no painting thread: paint here
    invalidateWorldIndexes(this.ed.world);
    const imgs = renderChunk(this.ed.world, this.nature, this.sprites, cx, cy, sun);
    this.show(cx, cy, sun, imgs.ground, imgs.over);
  }

  private arrived(cx: number, cy: number, sun: number, ground: ImageBitmap, over: ImageBitmap): void {
    this.pending.delete(`${cx},${cy}`);
    const toCanvas = (b: ImageBitmap) => {
      const c = document.createElement('canvas');
      c.width = b.width; c.height = b.height;
      c.getContext('2d')!.drawImage(b, 0, 0);
      b.close();
      return c;
    };
    this.show(cx, cy, sun, toCanvas(ground), toCanvas(over));
  }

  private show(cx: number, cy: number, sun: number, ground: HTMLCanvasElement, over: HTMLCanvasElement): void {
    const k = `${cx},${cy}`;
    const old = this.shown.get(k);
    const gk = this.texKey(), ok = this.texKey();
    this.textures.addCanvas(gk, ground);
    this.textures.addCanvas(ok, over);
    const g = this.add.image(cx * CHUNK_PX, cy * CHUNK_PX, gk).setOrigin(0).setDepth(0);
    const o = this.add.image(cx * CHUNK_PX, cy * CHUNK_PX, ok).setOrigin(0).setDepth(1);
    if (old) this.drop(old);
    this.shown.set(k, { g, o, keys: [gk, ok], sun, stale: false });
  }

  private drop(s: Shown): void {
    s.g.destroy(); s.o.destroy();
    for (const key of s.keys) if (this.textures.exists(key)) this.textures.remove(key);
  }

  private updateChunks(): void {
    const detail = this.mode === 'detail';
    for (const s of this.shown.values()) { s.g.setVisible(detail); s.o.setVisible(detail); }
    this.overviewImg?.setVisible(!detail);
    if (!detail) {
      if (this.overviewDirty || !this.overviewImg) {
        this.overviewDirty = false;
        const c = overviewPix(this.ed.world).toCanvas();
        if (this.overviewImg) { const key = this.overviewImg.texture.key; this.overviewImg.destroy(); this.textures.remove(key); }
        const key = this.texKey();
        this.textures.addCanvas(key, c);
        this.overviewImg = this.add.image(0, 0, key).setOrigin(0).setScale(TILE).setDepth(2);
      }
      return;
    }
    const v = this.cameras.main.worldView, sun = sunPhase(this.ed.hour);
    const max = this.ed.world.size / CHUNK - 1;
    const cx0 = Math.max(0, Math.floor((v.x - CHUNK_PX) / CHUNK_PX)), cx1 = Math.min(max, Math.floor((v.right + CHUNK_PX) / CHUNK_PX));
    const cy0 = Math.max(0, Math.floor((v.y - CHUNK_PX) / CHUNK_PX)), cy1 = Math.min(max, Math.floor((v.bottom + CHUNK_PX) / CHUNK_PX));
    const want: [number, number, number][] = [];
    const ccx = (v.centerX) / CHUNK_PX, ccy = v.centerY / CHUNK_PX;
    for (let cy = cy0; cy <= cy1; cy++)
      for (let cx = cx0; cx <= cx1; cx++) {
        const k = `${cx},${cy}`, s = this.shown.get(k);
        if (this.pending.has(k)) continue;
        if (!s || s.stale || s.sun !== sun) want.push([cx, cy, (cx + 0.5 - ccx) ** 2 + (cy + 0.5 - ccy) ** 2 + (s ? 500 : 0)]);
      }
    want.sort((a, b) => a[2] - b[2]);
    const room = this.painter ? Math.max(0, 8 - this.pending.size) : 1;
    for (const [cx, cy] of want.slice(0, room)) {
      const s = this.shown.get(`${cx},${cy}`);
      if (s) s.stale = false;
      this.request(cx, cy, sun);
    }
    // forget chunks far outside the view
    for (const [k, s] of this.shown) {
      const [cx, cy] = k.split(',').map(Number);
      if (cx < cx0 - 3 || cx > cx1 + 3 || cy < cy0 - 3 || cy > cy1 + 3) { this.drop(s); this.shown.delete(k); }
    }
  }

  /** After an edit: hand the painter the changed world, then repaint the touched chunks. */
  private flushStale(delta: number): void {
    if (!this.staleAreas.length) return;
    this.adoptTimer -= delta;
    if (this.adoptTimer > 0 && !this.drag) return;
    if (this.drag?.kind === 'paint' && this.adoptTimer > -400) return; // during a stroke, refresh now and then
    const areas = this.staleAreas;
    this.staleAreas = [];
    if (this.painter) this.painter.postMessage({ type: 'adopt', world: this.ed.world } satisfies ToWorker);
    else invalidateWorldIndexes(this.ed.world);
    for (const a of areas)
      for (let cy = Math.floor(a.y0 / CHUNK); cy <= Math.floor(a.y1 / CHUNK); cy++)
        for (let cx = Math.floor(a.x0 / CHUNK); cx <= Math.floor(a.x1 / CHUNK); cx++) {
          const s = this.shown.get(`${cx},${cy}`);
          if (s) s.stale = true;
          this.pending.delete(`${cx},${cy}`);
        }
  }

  // ---------------------------------------------------------------- picking
  private alpha = new WeakMap<HTMLCanvasElement, Uint8Array>();
  private opaque(img: HTMLCanvasElement, x: number, y: number): boolean {
    let a = this.alpha.get(img);
    if (!a) {
      const d = img.getContext('2d')!.getImageData(0, 0, img.width, img.height).data;
      a = new Uint8Array(img.width * img.height);
      for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
      this.alpha.set(img, a);
    }
    return x >= 0 && y >= 0 && x < img.width && y < img.height && a[y * img.width + x] > 40;
  }

  /** The object drawn at a world pixel (the front-most one). */
  pick(px: number, py: number): Structure | null {
    const tx = px / TILE, ty = py / TILE;
    let best: Structure | null = null, bestKey = -Infinity;
    for (const st of this.ed.world.structures) {
      if (st.x > tx + 6 || st.x + st.w < tx - 6 || st.y > ty + 12 || st.y + st.h < ty - 2) continue;
      const img = this.sprites.get(st), b = spriteBox(st, img);
      if (!this.opaque(img, Math.floor(px - b.x), Math.floor(py - b.y))) continue;
      const key = b.y + img.height; // drawn later = in front
      if (key > bestKey) { bestKey = key; best = st; }
    }
    return best;
  }

  // ---------------------------------------------------------------- input
  private world(p: Phaser.Input.Pointer): { x: number; y: number } {
    const w = this.cameras.main.getWorldPoint(p.x, p.y);
    return { x: w.x, y: w.y };
  }

  private down(p: Phaser.Input.Pointer): void {
    const w = this.world(p), cam = this.cameras.main;
    const base = { sx: p.x, sy: p.y, wx: w.x, wy: w.y, moved: false, scrollX: cam.scrollX, scrollY: cam.scrollY };
    if (p.rightButtonDown() || p.middleButtonDown() || this.space || this.ed.tool === 'pan') { this.drag = { kind: 'pan', ...base }; return; }
    if (this.mode === 'overview') { this.focus(Math.floor(w.x / TILE), Math.floor(w.y / TILE)); return; }
    const tx = Math.floor(w.x / TILE), ty = Math.floor(w.y / TILE);
    const pl = this.ed.placing;
    if (pl?.type === 'deco') { this.drag = { kind: 'paint', ...base }; this.ed.paintDeco(tx, ty, pl.deco); return; }
    if (pl?.type === 'object') { const st = this.newObject(tx, ty); if (st) this.ed.placeObject(st); return; }
    if (this.ed.tool === 'area') { this.drag = { kind: 'area', ...base }; return; }
    const hit = this.pick(w.x, w.y);
    const shift = p.event.shiftKey;
    this.tryKey = '';
    if (hit) {
      if (shift) this.ed.select([hit.uid!], true);
      else if (!this.ed.selection.has(hit.uid!)) this.ed.select([hit.uid!]);
      this.drag = { kind: 'move', ...base };
    } else {
      if (!shift) this.ed.select([]);
      this.drag = { kind: 'box', ...base };
    }
  }

  private move(p: Phaser.Input.Pointer): void {
    const w = this.world(p);
    const tx = Math.floor(w.x / TILE), ty = Math.floor(w.y / TILE);
    if (tx !== this.hover.x || ty !== this.hover.y) { this.hover = { x: tx, y: ty }; this.onHover(tx, ty); }
    const d = this.drag;
    if (!d) { this.hoverUid = this.mode === 'detail' && !this.ed.placing ? this.pick(w.x, w.y)?.uid ?? null : null; return; }
    if (Math.abs(p.x - d.sx) + Math.abs(p.y - d.sy) > 3) d.moved = true;
    if (d.kind === 'pan') {
      const cam = this.cameras.main;
      cam.scrollX = d.scrollX - (p.x - d.sx) / cam.zoom;
      cam.scrollY = d.scrollY - (p.y - d.sy) / cam.zoom;
    }
    if (d.kind === 'paint' && this.ed.placing?.type === 'deco') this.ed.paintDeco(tx, ty, this.ed.placing.deco);
  }

  private up(p: Phaser.Input.Pointer): void {
    const d = this.drag;
    this.drag = null;
    this.clearGhosts();
    if (!d) return;
    const w = this.world(p);
    if (d.kind === 'paint') this.ed.endStroke();
    if (d.kind === 'move' && d.moved) this.ed.moveSelection(w.x - d.wx, w.y - d.wy);
    if ((d.kind === 'box' && d.moved) || d.kind === 'area') {
      const a = this.rect(d.wx, d.wy, w.x, w.y);
      if (d.kind === 'area') { this.ed.area = a.x1 > a.x0 || a.y1 > a.y0 ? a : null; this.ed.select([...this.ed.selection], false); }
      else this.ed.select(this.ed.world.structures.filter((s) => s.x <= a.x1 && s.y <= a.y1 && s.x + s.w > a.x0 && s.y + s.h > a.y0).map((s) => s.uid!), p.event.shiftKey);
    }
  }

  private rect(ax: number, ay: number, bx: number, by: number): Area {
    return { x0: Math.floor(Math.min(ax, bx) / TILE), y0: Math.floor(Math.min(ay, by) / TILE), x1: Math.floor(Math.max(ax, bx) / TILE), y1: Math.floor(Math.max(ay, by) / TILE) };
  }

  /** The object the library would put at a tile (also used for the hover preview). */
  newObject(tx: number, ty: number, uid?: string): Structure | null {
    const pl = this.ed.placing;
    if (pl?.type !== 'object') return null;
    const theme = this.themeAt(tx, ty);
    if (pl.recipe) {
      const m = buildModel(pl.recipe, 0);
      if (!m) return null;
      const x = tx - Math.floor(m.tw / 2), y = ty - m.th + 1;
      return { uid: uid ?? this.ed.newUid(), kind: pl.kind, x, y, w: m.tw, h: m.th, variant: pl.recipe.type === 'prop' ? pl.recipe.variant : 0, theme, model: m, door: { x: x + m.door[0], y: y + m.door[1] }, gen: pl.recipe };
    }
    const [w, h] = this.usualSize(pl.kind);
    return { uid: uid ?? this.ed.newUid(), kind: pl.kind, x: tx - Math.floor(w / 2), y: ty - h + 1, w, h, variant: (tx * 7 + ty * 13) % 8, theme };
  }
  private sizes = new Map<string, [number, number]>();
  /** The most common footprint of a kind on the map (for 2D sprites). */
  usualSize(kind: string): [number, number] {
    let s = this.sizes.get(kind);
    if (!s) {
      const n = new Map<string, number>();
      for (const st of this.ed.world.structures) if (st.kind === kind) n.set(`${st.w},${st.h}`, (n.get(`${st.w},${st.h}`) ?? 0) + 1);
      const best = [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '1,1';
      s = best.split(',').map(Number) as [number, number];
      this.sizes.set(kind, s);
    }
    return s;
  }
  private themeAt(tx: number, ty: number): string {
    let best: Structure | null = null, bd = 30;
    for (const st of this.ed.world.structures) { const d = Math.abs(st.x - tx) + Math.abs(st.y - ty); if (d < bd && st.theme) { bd = d; best = st; } }
    return best?.theme ?? 'meadow';
  }

  // ---------------------------------------------------------------- drawing
  private clearGhosts(): void {
    for (const g of this.ghosts) g.destroy();
    this.ghosts = [];
  }
  private texFor = new WeakMap<HTMLCanvasElement, string>();
  private ghost(st: Structure, alpha: number, tint?: number): void {
    const img = this.sprites.get(st);
    let key = this.texFor.get(img);
    if (!key) { key = this.texKey(); this.textures.addCanvas(key, img); this.texFor.set(img, key); }
    const b = spriteBox(st, img);
    const g = this.add.image(b.x, b.y, key).setOrigin(0).setDepth(9).setAlpha(alpha);
    if (tint !== undefined) g.setTint(tint);
    this.ghosts.push(g);
  }

  private footprint(st: Structure, color: number, alpha: number): void {
    const g = this.overlay;
    g.fillStyle(color, alpha);
    if (st.model && st.door) st.model.mask.forEach((row, ty) => [...row].forEach((c, tx) => { if (c === '#') g.fillRect((st.x + tx) * TILE, (st.y + ty) * TILE, TILE, TILE); }));
    else g.fillRect(st.x * TILE, st.y * TILE, st.w * TILE, st.h * TILE);
    g.lineStyle(1 / this.zoom, color, 0.9);
    g.strokeRect(st.x * TILE, st.y * TILE, st.w * TILE, st.h * TILE);
    if (st.door) { g.lineStyle(2 / this.zoom, 0xfad25a, 1); g.strokeRect(st.door.x * TILE + 3, st.door.y * TILE + 3, 10, 10); }
  }

  update(_t: number, delta: number): void {
    this.flushStale(delta);
    this.updateChunks();
    if (this.grade) this.grade.grade = gradeAt(this.ed.hour);
    const g = this.overlay, z = this.zoom;
    g.clear();
    this.clearGhosts();
    if (this.mode === 'overview') {
      g.lineStyle(2 / z, 0xffffff, 0.8);
      const v = this.cameras.main.worldView;
      g.strokeRect(v.x, v.y, v.width, v.height);
      for (const l of this.ed.locks) { g.fillStyle(0x9a6cff, 0.35); g.fillRect(l.x * TILE, l.y * TILE, l.w * TILE, l.h * TILE); }
      return;
    }
    // locked areas
    for (const l of this.ed.locks) {
      g.fillStyle(0x9a6cff, 0.12); g.fillRect(l.x * TILE, l.y * TILE, l.w * TILE, l.h * TILE);
      g.lineStyle(2 / z, 0x9a6cff, 0.9); g.strokeRect(l.x * TILE, l.y * TILE, l.w * TILE, l.h * TILE);
    }
    // the generator's area
    const a = this.drag?.kind === 'area' ? this.rect(this.drag.wx, this.drag.wy, this.input.activePointer.worldX, this.input.activePointer.worldY) : this.ed.area;
    if (a) {
      g.fillStyle(0xff9a3c, 0.08); g.fillRect(a.x0 * TILE, a.y0 * TILE, (a.x1 - a.x0 + 1) * TILE, (a.y1 - a.y0 + 1) * TILE);
      g.lineStyle(2 / z, 0xff9a3c, 1); g.strokeRect(a.x0 * TILE, a.y0 * TILE, (a.x1 - a.x0 + 1) * TILE, (a.y1 - a.y0 + 1) * TILE);
    }
    if (this.drag?.kind === 'box' && this.drag.moved) {
      const p = this.input.activePointer;
      g.lineStyle(1 / z, 0xffffff, 0.9);
      g.strokeRect(Math.min(this.drag.wx, p.worldX), Math.min(this.drag.wy, p.worldY), Math.abs(p.worldX - this.drag.wx), Math.abs(p.worldY - this.drag.wy));
    }
    // hover
    if (this.hoverUid && !this.ed.selection.has(this.hoverUid)) {
      const st = getObject(this.ed.world, this.hoverUid);
      if (st) { g.lineStyle(1 / z, 0xffffff, 0.7); g.strokeRect(st.x * TILE, st.y * TILE, st.w * TILE, st.h * TILE); }
    }
    // selection, with the drag preview
    const sel = this.ed.selected;
    const dragging = this.drag?.kind === 'move' && this.drag.moved;
    let dx = 0, dy = 0, bad = false;
    if (dragging) {
      const p = this.input.activePointer;
      dx = p.worldX - this.drag!.wx; dy = p.worldY - this.drag!.wy;
      const key = `${Math.round(dx / TILE)},${Math.round(dy / TILE)}`;
      if (key !== this.tryKey) { this.tryKey = key; this.tryBad = this.ed.tryMove(dx, dy).length > 0; }
      bad = this.tryBad;
    }
    for (const st of sel) {
      if (dragging && !st.locked) {
        const sx = this.ed.snap ? Math.round(dx / TILE) * TILE : Math.round(dx), sy = this.ed.snap ? Math.round(dy / TILE) * TILE : Math.round(dy);
        const tdx = Math.round(sx / TILE), tdy = Math.round(sy / TILE);
        const ghost: Structure = { ...st, x: st.x + tdx, y: st.y + tdy, door: st.door && { x: st.door.x + tdx, y: st.door.y + tdy }, off: this.ed.snap ? st.off : [(st.off?.[0] ?? 0) + sx - tdx * TILE, (st.off?.[1] ?? 0) + sy - tdy * TILE] };
        this.footprint(ghost, bad ? 0xe04848 : 0x48c8e0, 0.25);
        this.ghost(ghost, 0.8, bad ? 0xff8080 : undefined);
      } else this.footprint(st, st.locked ? 0x9a6cff : 0x48c8e0, 0.18);
      if (st.locked) this.padlock(st.x * TILE + st.w * TILE - 9, st.y * TILE + 1);
    }
    // problems of the selection
    for (const pr of this.ed.problems) { g.lineStyle(2 / z, 0xe04848, 1); g.strokeCircle(pr.x * TILE + 8, pr.y * TILE + 8, 9); }
    // the library item under the cursor
    const pl = this.ed.placing;
    if (pl?.type === 'object') {
      const st = this.newObject(this.hover.x, this.hover.y, 'preview');
      if (st) { this.footprint(st, 0x48e078, 0.2); this.ghost(st, 0.75); }
    } else if (pl?.type === 'deco') {
      g.lineStyle(1 / z, 0x48e078, 1); g.strokeRect(this.hover.x * TILE, this.hover.y * TILE, TILE, TILE);
    }
  }

  private padlock(x: number, y: number): void {
    const g = this.overlay;
    g.fillStyle(0x14101c, 1); g.fillRect(x - 1, y + 2, 10, 8);
    g.fillStyle(0xd8c8ff, 1); g.fillRect(x, y + 3, 8, 6);
    g.lineStyle(1.5, 0xd8c8ff, 1); g.strokeRect(x + 2, y, 4, 4);
  }

  /** A tile near (x, y) where the hero can stand (for play mode). */
  walkableNear(x: number, y: number): { x: number; y: number } | null {
    for (let r = 0; r < 30; r++)
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (isWalkable(this.ed.world, x + dx, y + dy)) return { x: x + dx, y: y + dy };
      }
    return null;
  }
}
