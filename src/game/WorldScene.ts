import Phaser from 'phaser';
import { ART, fromPx, tilePx, toPx } from '../gfx/scale';
import { buildHeroSheet } from '../gfx/hero';
import { NatureSprites } from '../gfx/nature';
import { BuildingSprites } from '../gfx/buildings';
import { GradeFX, gradeAt } from './GradeFX';
import type { WorldStream } from '../world/store/stream';
import { CHUNK, CHUNK_PX, ChunkLights, chunkLights, renderChunk, sunPhase } from '../gfx/terrain';
import { findPath, Pt } from '../world/pathfind';
import { canStep8 } from '../world/types';
import { Biome, Deco, World, biomeAt, canStep, decoAt } from '../world/types';
import { input, Dir } from './input';
import { Ambient } from './Ambient';
import { DayNight } from './DayNight';
import { Villagers } from './Villagers';
import type { FromWorker, ToWorker } from '../workers/world.worker';

export interface HeroState { x: number; y: number; biome: number }

interface LoadedChunk { ground: Phaser.GameObjects.Image; over: Phaser.GameObjects.Image; keys: string[]; sun: number }

const DIRS: Record<Dir, Pt> = { down: { x: 0, y: 1 }, up: { x: 0, y: -1 }, right: { x: 1, y: 0 }, left: { x: -1, y: 0 } };
const DIR_ROW: Record<Dir, number> = { down: 0, up: 1, right: 2, left: 3 };
const STEP_MS = 175;
const RUN_MS = 100;
/** How many tiles should fit across the shorter side of the screen. */
const TILES_ACROSS = 17;

export class WorldScene extends Phaser.Scene {
  private world!: World;
  private sprites!: NatureSprites;
  private buildings = new BuildingSprites();
  private chunks = new Map<string, LoadedChunk>();
  private hero!: Phaser.GameObjects.Sprite;
  private tile: Pt = { x: 0, y: 0 };
  private facing: Dir = 'down';
  private moving = false;
  private path: Pt[] = [];
  private grade: GradeFX | null = null;
  private gradeProbe: number[] = [];
  private marker!: Phaser.GameObjects.Graphics;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private onMove: (s: HeroState) => void = () => {};
  private ambient!: Ambient;
  /** Background thread that paints chunks (null: paint here). */
  private painter: Worker | null = null;
  /** The saved map streaming in around the hero (null: a generated world, all in memory). */
  private stream: WorldStream | null = null;
  private streamTimer = 0;
  private lastTile = { x: 0, y: 0 };
  /** Set when the game runs inside the world editor: Esc goes back to editing. */
  private onExit: ((tile: Pt) => void) | null = null;
  private pending = new Set<string>();
  private onReady: () => void = () => {};
  private ready = false;
  dayNight!: DayNight;
  private villagers!: Villagers;
  private heroShadow!: Phaser.GameObjects.Image;
  /** Tree tops and roofs (drawn above characters); a see-through hole opens around a hidden hero. */
  private overLayer!: Phaser.GameObjects.Container;
  private peek!: Phaser.GameObjects.Image;
  private peekOpen = 0;
  private onClock: (c: ReturnType<DayNight['clock']>) => void = () => {};
  private clockTimer = 0;

  constructor() { super('world'); }

  init(data: { world: World; painter: Worker | null; stream?: WorldStream | null; onExit?: (tile: Pt) => void; onMove: (s: HeroState) => void; onReady?: () => void; onClock?: (c: ReturnType<DayNight['clock']>) => void }): void {
    this.onClock = data.onClock ?? (() => {});
    this.world = data.world;
    this.onMove = data.onMove;
    this.painter = data.painter;
    this.stream = data.stream ?? null;
    this.onExit = data.onExit ?? null;
    this.onReady = data.onReady ?? (() => {});
    this.painter?.addEventListener('message', (e: MessageEvent<FromWorker>) => {
      if (e.data.type === 'chunk') this.chunkArrived(e.data.cx, e.data.cy, e.data.sun, e.data.ground, e.data.over, e.data.lights);
      if (e.data.type === 'chunkfail') this.pending.delete(`${e.data.cx},${e.data.cy}`); // asked again next frame
    });
    this.tile = { ...data.world.start };
  }

  create(): void {
    if (!this.painter) this.sprites = new NatureSprites();
    const tex = this.textures.addCanvas('hero', buildHeroSheet())!;
    for (let i = 0; i < 12; i++) tex.add(i, 0, i * 16, 0, 16, 16);
    for (const d of Object.keys(DIR_ROW) as Dir[]) {
      const r = DIR_ROW[d] * 3;
      this.anims.create({ key: `walk-${d}`, frames: [r + 1, r, r + 2, r].map((f) => ({ key: 'hero', frame: f })), frameRate: 10, repeat: -1 });
    }

    // a small ground shadow under every character
    if (!this.textures.exists('footshadow')) {
      const c = document.createElement('canvas');
      c.width = 12; c.height = 4;
      const g = c.getContext('2d')!;
      g.fillStyle = 'rgba(16, 20, 12, 0.32)';
      for (const [x, y, w] of [[3, 0, 6], [1, 1, 10], [1, 2, 10], [3, 3, 6]]) g.fillRect(x, y, w, 1);
      this.textures.addCanvas('footshadow', c);
    }
    this.heroShadow = this.add.image(0, 0, 'footshadow').setDepth(5);
    this.overLayer = this.add.container(0, 0).setDepth(20);
    if (!this.textures.exists('peek')) {
      // dithered disc: solid in the middle, checkered rim, so the hole keeps a pixel-art edge
      const R = 30, c = document.createElement('canvas');
      c.width = c.height = R * 2;
      const g = c.getContext('2d')!;
      const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
      g.fillStyle = '#fff';
      for (let y = 0; y < R * 2; y++)
        for (let x = 0; x < R * 2; x++) {
          const d = Math.hypot(x + 0.5 - R, y + 0.5 - R) / R;
          if (d < 0.62 || (d < 1 && (1 - d) / 0.38 > (bayer[(y & 3) * 4 + (x & 3)] + 0.5) / 16)) g.fillRect(x, y, 1, 1);
        }
      this.textures.addCanvas('peek', c);
    }
    this.peek = this.make.image({ key: 'peek', add: false });
    this.peek.setScale(0);
    const mask = this.peek.createBitmapMask();
    mask.invertAlpha = true;
    this.overLayer.setMask(mask);
    this.hero = this.add.sprite(toPx(this.tile.x + 0.5), toPx(this.tile.y + 0.5), 'hero', 0).setDepth(10);
    this.marker = this.add.graphics().setDepth(9);

    const size = toPx(this.world.size);
    const cam = this.cameras.main;
    cam.setBounds(0, 0, size, size);
    // Pixel-perfect camera: the zoom is a whole number of screen pixels per art pixel, the view
    // scrolls in steps of one screen pixel (not one art pixel, which made everything shake while
    // walking), and every sprite is snapped to the screen-pixel grid when drawn.
    cam.setRoundPixels(false); // Phaser's own rounding snaps the scroll to whole art pixels
    Object.defineProperty(cam, 'renderRoundPixels', { get: () => Number.isInteger(cam.zoom), set: () => {} });
    this.events.on(Phaser.Scenes.Events.PRE_RENDER, () => this.snapCamera());
    // colour grading shader (WebGL only; the Canvas fallback just draws without it)
    if (this.renderer.type === Phaser.WEBGL && !new URLSearchParams(location.search).has('nograde')) {
      try {
        (this.renderer as Phaser.Renderer.WebGL.WebGLRenderer).pipelines.addPostPipeline('WyrmGrade', GradeFX);
        cam.setPostPipeline('WyrmGrade');
        this.grade = cam.getPostPipeline('WyrmGrade') as GradeFX;
      } catch (e) { console.warn('grading unavailable', e); this.grade = null; }
    }
    this.applyZoom();
    this.scale.on('resize', () => this.applyZoom());

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('UP,DOWN,LEFT,RIGHT,W,A,S,D,SHIFT') as Record<string, Phaser.Input.Keyboard.Key>;
    if (this.onExit) kb.on('keydown-ESC', () => this.onExit?.({ ...this.tile }));

    // tap / click to walk there
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (p.getDistance() > 12) return; // was a drag
      const tx = Math.floor(fromPx(p.worldX)), ty = Math.floor(fromPx(p.worldY));
      const route = findPath(this.world, this.moving ? this.nextTile() : this.tile, { x: tx, y: ty }, 12000, true);
      if (!route) { this.flashMarker(tx, ty, 0xe04848); return; }
      this.path = route;
      this.flashMarker(tx, ty, 0xfad25a);
    });

    const hourParam = Number(new URLSearchParams(location.search).get('time'));
    this.dayNight = new DayNight(this, Number.isFinite(hourParam) && hourParam > 0 ? hourParam : 8);
    if (location.search.includes('debug')) {
      // test hook: jump anywhere (used by automated soak tests)
      (window as unknown as { __wyrm: unknown }).__wyrm = {
        teleport: (x: number, y: number) => { this.path = []; this.tile = { x, y }; this.hero.setPosition(toPx(x + 0.5), toPx(y + 0.5)); this.emitMove(); },
        pois: () => this.world.pois.map((p) => [p.x, p.y + 2]),
        poiInfo: () => this.world.pois.map((p) => ({ kind: p.kind, x: p.x, y: p.y, name: p.name, trait: p.trait })),
        tile: () => [this.tile.x, this.tile.y],
        find: (kind: string) => this.world.structures.filter((s) => s.kind === kind).map((s) => [s.x, s.y, s.w, s.h]),
        // where the hero lands on screen (device pixels from the centre): for jitter measurements
        heroOnScreen: () => {
          const c = this.cameras.main;
          return [(this.hero.x - c.scrollX - c.width / 2) * c.zoom, (this.hero.y - c.scrollY - c.height / 2) * c.zoom, c.zoom];
        },
        walk: (dx: number, dy: number, n: number) => { this.path = Array.from({ length: n }, (_, k) => ({ x: this.tile.x + dx * (k + 1), y: this.tile.y + dy * (k + 1) })); },
      };
    }
    this.updateChunks(true);
    this.ambient = new Ambient(this, this.world, () => ({ x: this.hero.x, y: this.hero.y }));
    this.ambient.dayNight = this.dayNight;
    this.villagers = new Villagers(this, this.world, () => ({ x: this.hero.x, y: this.hero.y }));
    this.villagers.dayNight = this.dayNight;
    this.emitMove();
  }

  /** Centre the view on the hero, on the screen-pixel grid. */
  private snapCamera(): void {
    const cam = this.cameras.main, z = cam.zoom;
    const snap = (v: number) => Math.round(v * z) / z;
    cam.setScroll(snap(this.hero.x) - cam.width / 2, snap(this.hero.y) - cam.height / 2);
  }

  private applyZoom(): void {
    // the canvas is in device pixels: pick a whole-number zoom so every art pixel is the same size
    const { width, height } = this.scale.gameSize;
    const zoom = Math.max(Math.max(1, Math.round(2 / ART)), Math.round(Math.min(width, height) / (tilePx() * TILES_ACROSS)));
    this.cameras.main.setZoom(zoom);
  }

  private nextTile(): Pt {
    return { x: Math.floor(fromPx(this.hero.x)), y: Math.floor(fromPx(this.hero.y)) };
  }

  private flashMarker(tx: number, ty: number, color: number): void {
    const g = this.marker;
    g.clear();
    g.lineStyle(1, color, 1);
    const x = toPx(tx), y = toPx(ty);
    for (const [ax, ay, sx, sy] of [[0, 0, 1, 1], [15, 0, -1, 1], [0, 15, 1, -1], [15, 15, -1, -1]]) {
      g.fillStyle(color, 1);
      g.fillRect(x + ax + (sx < 0 ? -3 : 0), y + ay, 4, 1);
      g.fillRect(x + ax, y + ay + (sy < 0 ? -3 : 0), 1, 4);
    }
    g.setAlpha(1);
    this.tweens.killTweensOf(g);
    this.tweens.add({ targets: g, alpha: 0, delay: 500, duration: 400 });
  }

  /** Keyboard (and d-pad) direction as a step, diagonals included when two keys are held. */
  private heldStep(): Pt | null {
    const k = this.keys;
    let x = 0, y = 0;
    if (k.UP.isDown || k.W.isDown) y -= 1;
    if (k.DOWN.isDown || k.S.isDown) y += 1;
    if (k.LEFT.isDown || k.A.isDown) x -= 1;
    if (k.RIGHT.isDown || k.D.isDown) x += 1;
    if (!x && !y && input.held) return DIRS[input.held];
    return x || y ? { x, y } : null;
  }

  update(time: number, delta: number): void {
    // keep the saved map loaded well beyond the view: villages wake up within 42 tiles
    this.streamTimer -= delta;
    if (this.stream && this.streamTimer <= 0) {
      this.streamTimer = 200;
      const hx = Math.floor(fromPx(this.hero.x)), hy = Math.floor(fromPx(this.hero.y));
      // look ahead where the hero is going, so ground there is loaded and painted before it shows
      const vx = hx - this.lastTile.x, vy = hy - this.lastTile.y;
      this.lastTile = { x: hx, y: hy };
      const ax = hx + Math.sign(vx) * 64, ay = hy + Math.sign(vy) * 64;
      this.stream.want(hx, hy, 96);
      if (vx || vy) this.stream.want(ax, ay, 64);
      this.painter?.postMessage({ type: 'near', x: vx || vy ? ax : hx, y: vx || vy ? ay : hy, r: 80 } satisfies ToWorker);
    }
    if (!this.moving) this.tryStep();
    this.updateChunks(false);
    // cosmetic systems must never be able to stop the game
    try {
      this.ambient.update(time, delta);
      this.dayNight.update(delta);
      if (this.grade) {
        this.grade.grade = gradeAt(this.dayNight.minutes / 60);
        // safety net for weak devices: if the game runs slowly with grading on, switch it off
        if (this.ready && this.gradeProbe.length < 180 && !new URLSearchParams(location.search).has("grade")) {
          this.gradeProbe.push(delta);
          if (this.gradeProbe.length === 180) {
            const med = [...this.gradeProbe].sort((a, b) => a - b)[90];
            if (med > 29) { this.cameras.main.removePostPipeline('WyrmGrade'); this.grade = null; console.info('colour grading off: device too slow', med); }
          }
        }
      }
      this.villagers.update(delta);
    } catch (e) {
      console.warn('ambient update failed', e);
    }
    this.hero.setDepth(10 + (this.hero.y + this.hero.displayHeight * (1 - this.hero.originY)) / 100000); // by the feet, like everyone
    this.heroShadow.setPosition(this.hero.x + 1, this.hero.y + 7);
    // open the see-through hole only while something tall stands in front of the hero
    const target = this.heroHidden() ? 1 : 0;
    this.peekOpen += (target - this.peekOpen) * Math.min(1, delta / 120);
    this.peek.setPosition(this.hero.x, this.hero.y - 4).setScale(this.peekOpen < 0.02 ? 0 : this.peekOpen);
    this.clockTimer -= delta;
    if (this.clockTimer <= 0) { this.clockTimer = 1000; this.onClock(this.dayNight.clock()); }
  }

  private tryStep(): void {
    let step = this.heldStep();
    const fromKeys = !!step;
    if (step) this.path = [];
    else if (this.path.length) {
      const n = this.path[0];
      step = { x: Math.sign(n.x - this.tile.x), y: Math.sign(n.y - this.tile.y) };
    }
    if (!step) {
      this.hero.anims.stop();
      this.hero.setFrame(DIR_ROW[this.facing] * 3);
      return;
    }
    // facing: sideways when moving diagonally, it reads best with four-way sprites
    const dir: Dir = step.x > 0 ? 'right' : step.x < 0 ? 'left' : step.y > 0 ? 'down' : 'up';
    this.facing = dir;
    let nx = this.tile.x + step.x, ny = this.tile.y + step.y;
    if (!canStep8(this.world, this.tile.x, this.tile.y, nx, ny)) {
      // holding a diagonal against an obstacle: slide along it
      const slide = fromKeys && step.x && step.y
        ? [{ x: step.x, y: 0 }, { x: 0, y: step.y }].find((s) => canStep(this.world, this.tile.x, this.tile.y, this.tile.x + s.x, this.tile.y + s.y))
        : undefined;
      if (!slide) {
        this.path = [];
        this.hero.anims.stop();
        this.hero.setFrame(DIR_ROW[dir] * 3);
        return;
      }
      step = slide; nx = this.tile.x + step.x; ny = this.tile.y + step.y;
    }
    if (this.path.length) this.path.shift();
    this.moving = true;
    this.hero.anims.play(`walk-${dir}`, true);
    const b = biomeAt(this.world, nx, ny);
    const slow = b === Biome.Swamp || b === Biome.Snow || b === Biome.Desert || b === Biome.Ford;
    const diag = step.x !== 0 && step.y !== 0;
    this.ambient.footstep(this.hero.x, this.hero.y);
    this.tweens.add({
      targets: this.hero,
      x: toPx(nx + 0.5),
      y: toPx(ny + 0.5),
      duration: (this.keys.SHIFT.isDown || input.run ? RUN_MS : STEP_MS) * (slow ? 1.5 : 1) * (diag ? Math.SQRT2 : 1),
      onComplete: () => {
        this.tile = { x: nx, y: ny };
        this.moving = false;
        this.emitMove();
        this.tryStep(); // chain steps without a one-frame pause
      },
    });
  }

  private emitMove(): void {
    this.onMove({ x: this.tile.x, y: this.tile.y, biome: biomeAt(this.world, this.tile.x, this.tile.y) });
  }

  /** Is the hero standing behind a tree, rock spire or building (something drawn over them)? */
  private heroHidden(): boolean {
    const tx = Math.floor(fromPx(this.hero.x)), ty = Math.floor(fromPx(this.hero.y));
    const w = this.world;
    const TALL = new Set<number>([Deco.Tree, Deco.Pine, Deco.SnowPine, Deco.Birch, Deco.AutumnTree, Deco.BigOak, Deco.Willow, Deco.Palm, Deco.DeadTree, Deco.Crag, Deco.Boulder]);
    for (let dy = 1; dy <= 2; dy++)
      for (let dx = -1; dx <= 1; dx++)
        if (TALL.has(decoAt(w, tx + dx, ty + dy))) return true;
    const tallBuildings = new Set(['house', 'inn', 'smithy', 'shop', 'chapel', 'barn', 'stable', 'castle', 'tower', 'darktower', 'windmill', 'lighthouse', 'sawmill', 'ruins', 'wall', 'wallv', 'watchtower', 'guardhouse', 'oldoak', 'obelisk', 'lookout', 'gatearch', 'palisade']);
    for (const st of w.structures) {
      if (!tallBuildings.has(st.kind)) continue;
      if (st.model && st.door) {
        // a turned building hides you when one of its walls stands just south of you
        if (st.y > ty + 4 || st.y + st.h <= ty || tx < st.x - 1 || tx > st.x + st.w) continue;
        const m = st.model;
        for (let r = 0; r < m.th; r++) {
          const wy = st.y + r;
          if (wy <= ty || wy > ty + 4) continue;
          for (let c = Math.max(0, tx - st.x - 1); c <= Math.min(m.tw - 1, tx - st.x + 1); c++) if (m.mask[r][c] === '#') return true;
        }
        continue;
      }
      if (st.y < ty + 1 || st.y > ty + 4) continue;
      if (tx >= st.x - 1 && tx <= st.x + st.w) return true;
    }
    return false;
  }

  /** Keep chunks around the camera rendered; build at most a few per frame. */
  private updateChunks(all: boolean): void {
    const v = this.cameras.main.worldView;
    // paint a full chunk ahead of the view so new ground is ready before you see it
    const m = this.painter ? CHUNK_PX * 2 : CHUNK_PX / 2;
    const cx0 = Math.floor((v.x - m) / CHUNK_PX), cx1 = Math.floor((v.right + m) / CHUNK_PX);
    const cy0 = Math.floor((v.y - m) / CHUNK_PX), cy1 = Math.floor((v.bottom + m) / CHUNK_PX);
    const max = this.world.size / CHUNK - 1;
    const want: [number, number, number][] = [];
    const sun = sunPhase(this.dayNight.minutes / 60);
    const hx = this.hero.x / CHUNK_PX, hy = this.hero.y / CHUNK_PX;
    for (let cy = Math.max(0, cy0); cy <= Math.min(max, cy1); cy++)
      for (let cx = Math.max(0, cx0); cx <= Math.min(max, cx1); cx++) {
        const k = `${cx},${cy}`;
        const ch = this.chunks.get(k);
        // missing chunks first; chunks painted under an earlier sun get repainted after them
        if (!this.pending.has(k) && (!ch || ch.sun !== sun)) want.push([cx, cy, (cx + 0.5 - hx) ** 2 + (cy + 0.5 - hy) ** 2 + (ch ? 1000 : 0)]);
      }
    want.sort((a, b) => a[2] - b[2]);
    if (this.painter) {
      for (const [cx, cy] of want.slice(0, Math.max(0, 6 - this.pending.size))) {
        this.pending.add(`${cx},${cy}`);
        this.painter.postMessage({ type: 'chunk', cx, cy, sun } satisfies ToWorker);
      }
    } else {
      // painting here: only where the map data (and a margin for buildings reaching in) has arrived
      const st = this.stream;
      const ready = want.filter(([cx, cy]) => {
        if (!st) return true;
        const r = [cx * CHUNK - 24, cy * CHUNK - 24, (cx + 1) * CHUNK + 24, (cy + 1) * CHUNK + 24] as const;
        if (st.rectReady(...r)) return true;
        st.ensureRect(...r).catch(() => {});
        return false;
      });
      for (const [cx, cy] of ready.slice(0, all ? ready.length : 1)) {
        const imgs = renderChunk(this.world, this.sprites, this.buildings, cx, cy, sun);
        const old = this.chunks.get(`${cx},${cy}`);
        if (old) this.reshade(cx, cy, sun, imgs.ground, old);
        else this.addChunk(cx, cy, sun, imgs.ground, imgs.over, chunkLights(this.world, this.buildings, cx, cy));
      }
    }
    if (!this.ready && !this.pending.size && !want.some((q) => q[2] < 1000)) { this.ready = true; this.onReady(); }

    for (const [key, ch] of this.chunks) {
      const [cx, cy] = key.split(',').map(Number);
      if (cx < cx0 - 2 || cx > cx1 + 2 || cy < cy0 - 2 || cy > cy1 + 2) {
        this.tweens.killTweensOf(ch.ground);
        ch.ground.destroy(); ch.over.destroy();
        ch.keys.forEach((k) => this.textures.exists(k) && this.textures.remove(k));
        this.chunks.delete(key);
        this.dayNight.removeChunk(key);
      }
    }
  }

  private chunkArrived(cx: number, cy: number, sun: number, ground: ImageBitmap, over: ImageBitmap, lights: ChunkLights): void {
    const k = `${cx},${cy}`;
    this.pending.delete(k);
    const old = this.chunks.get(k);
    if (old && old.sun === sun) { ground.close(); over.close(); return; }
    const toCanvas = (b: ImageBitmap) => {
      const c = document.createElement('canvas');
      c.width = b.width; c.height = b.height;
      c.getContext('2d')!.drawImage(b, 0, 0);
      b.close();
      return c;
    };
    if (old) { over.close(); this.reshade(cx, cy, sun, toCanvas(ground), old); return; }
    this.addChunk(cx, cy, sun, toCanvas(ground), toCanvas(over), lights);
  }

  /** The sun has moved: fade the newly shadowed ground in over the old one. */
  private reshade(cx: number, cy: number, sun: number, groundC: HTMLCanvasElement, ch: LoadedChunk): void {
    const gk = `cg-${cx}-${cy}-${sun}-${this.time.now | 0}`;
    this.textures.addCanvas(gk, groundC);
    const fresh = this.add.image(cx * CHUNK_PX, cy * CHUNK_PX, gk).setOrigin(0).setDepth(0.001).setAlpha(0);
    const oldImg = ch.ground, oldKey = ch.keys[0];
    ch.ground = fresh; ch.keys[0] = gk; ch.sun = sun;
    this.tweens.add({
      targets: fresh, alpha: 1, duration: 2500,
      onComplete: () => {
        if (fresh.active) fresh.setDepth(0);
        oldImg.destroy();
        if (this.textures.exists(oldKey)) this.textures.remove(oldKey);
      },
    });
  }

  private addChunk(cx: number, cy: number, sun: number, groundC: HTMLCanvasElement, overC: HTMLCanvasElement, lights: ChunkLights): void {
    const gk = `cg-${cx}-${cy}`, ok = `co-${cx}-${cy}`;
    this.textures.addCanvas(gk, groundC);
    this.textures.addCanvas(ok, overC);
    const ground = this.add.image(cx * CHUNK_PX, cy * CHUNK_PX, gk).setOrigin(0).setDepth(0);
    const over = this.add.image(cx * CHUNK_PX, cy * CHUNK_PX, ok).setOrigin(0);
    this.overLayer.add(over);
    this.chunks.set(`${cx},${cy}`, { ground, over, keys: [gk, ok], sun });
    this.dayNight.addChunk(`${cx},${cy}`, lights);
  }
}
