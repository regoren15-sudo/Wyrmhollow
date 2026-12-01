// Dev tool: `npx vite` → /nastroje/ukazka32.html — a corner of a village at 32 px per tile with
// proportions A, the layered sample character and free movement. ?time=10 sets the hour, ?nograde.
import Phaser from 'phaser';
import { initLang, sampleText } from '../src/i18n';
import { PROPORTIONS_A, Style, design, place, propModel, setProportions } from '../src/world/arch';
import { fenceModels } from '../src/world/poi';
import { mulberry32 } from '../src/world/rng';
import { Biome, Deco, Paving, Structure, World } from '../src/world/types';
import { PERSON, WPos, moveBody, tileOf } from '../src/world/space';
import { backEdge, groundShadowCached, renderModel } from '../src/gfx/render3d';
import { SUN_PHASES, sunPhase } from '../src/gfx/terrain';
import { paintGround } from '../src/gfx/hd/ground';
import { LEAVES, broadleaf } from '../src/gfx/nature';
import { Pix } from '../src/gfx/pixel';
import { fromPx, setArt, toPx } from '../src/gfx/scale';
import { dirOf } from '../src/gfx/sheets';
import { LayeredActor } from '../src/game/LayeredActor';
import { GradeFX, gradeAt } from '../src/game/GradeFX';

const params = new URLSearchParams(location.search);
initLang(params.get('lang'));
const A = 2; // art pixels per logical unit: 32 px tiles
setArt(A);
setProportions(PROPORTIONS_A);
const T = 16 * A;
const HOUR = Number(params.get('time') ?? 10);

// ------------------------------------------------------------------ the little world
const SIZE = 48, N = SIZE * SIZE;
const w: World = {
  seed: 32, size: SIZE, biome: new Uint8Array(N).fill(Biome.Grass), deco: new Uint8Array(N), elevation: new Float32Array(N).fill(0.45), level: new Uint8Array(N),
  ramp: new Uint8Array(N), paving: new Uint8Array(N), solid: new Uint8Array(N), region: new Uint8Array(N).fill(255), pois: [], structures: [], roads: [], stakes: [], regions: [], start: { x: 22, y: 22 },
};
const I = (x: number, y: number) => y * SIZE + x;
// a cart road across, gently winding, two tiles wide
for (let x = 0; x < SIZE; x++) { const y = 21 + Math.round(Math.sin(x * 0.18) * 1.3); w.paving[I(x, y)] = w.paving[I(x, y + 1)] = Paving.Road; }
const roadY = (x: number) => 21 + Math.round(Math.sin(x * 0.18) * 1.3);
const style: Style = { base: 'farm', region: 'oakvale', snow: false };
let uid = 0;
const add = (s: Structure) => { s.uid = `u${uid++}`; w.structures.push(s); return s; };

/** A building from the generator, standing with its door tile at (dx, dy). Solid walls from its model. */
function building(kind: 'house' | 'smithy' | 'inn', seed: number, cx: number, cy: number, angle: number, size = 1): Structure {
  const m = place(design(mulberry32(seed), kind, style, { size }), angle);
  const x = cx - Math.floor(m.tw / 2), y = cy - m.th;
  const st = add({ kind, x, y, w: m.tw, h: m.th, variant: 0, theme: 'farm|oakvale', model: m, door: { x: x + m.door[0], y: y + m.door[1] } });
  m.mask.forEach((row, ty) => [...row].forEach((c, tx) => { if (c === '#') w.solid[I(x + tx, y + ty)] = 1; }));
  const d = st.door!;
  w.solid[I(d.x, d.y)] = 0;
  // a trodden path from the door to the road
  const toward = Math.sign(roadY(d.x) - d.y);
  for (let yy = d.y; yy !== roadY(d.x) + (toward > 0 ? 0 : 1); yy += toward || 1) if (!w.solid[I(d.x, yy)]) w.paving[I(d.x, yy)] = w.paving[I(d.x, yy)] || Paving.Path;
  w.paving[I(d.x, d.y)] = Paving.Yard;
  return st;
}
function prop(kind: Structure['kind'], x: number, y: number, ww = 1, hh = 1, variant = 0): Structure {
  const st = add({ kind, x, y, w: ww, h: hh, variant, theme: 'farm' });
  st.model = propModel(kind, ww, hh, variant, 'farm') ?? undefined;
  for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + ww; xx++) w.solid[I(xx, yy)] = 1;
  return st;
}
building('house', 11, 9, 18, 0, 1);
building('house', 23, 19, 17, Math.PI / 12, 2);
building('house', 7, 31, 18, 0, 0);
building('smithy', 5, 36, 30, Math.PI, 1);
prop('well', 24, 25);
prop('barrel', 31, 28); prop('barrel', 32, 28, 1, 1, 1); prop('crate', 31, 29, 1, 1, 1); prop('table', 28, 27);
// a pasture with a gate on the road side
const ring = (x0: number, y0: number, x1: number, y1: number, gx: number) => {
  for (const yy of [y0, y1]) {
    let s0 = x0;
    for (let x = x0; x <= x1 + 1; x++) if (x > x1 || (yy === y0 && x === gx)) { if (x > s0) add({ kind: 'fence', x: s0, y: yy, w: x - s0, h: 1, variant: 0 }); s0 = x + 1; }
  }
  add({ kind: 'fencev', x: x0, y: y0 + 1, w: 1, h: y1 - y0 - 1, variant: 0 });
  add({ kind: 'fencev', x: x1, y: y0 + 1, w: 1, h: y1 - y0 - 1, variant: 0 });
  add({ kind: 'gate', x: gx, y: y0, w: 1, h: 1, variant: 0 });
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if ((y === y0 || y === y1 || x === x0 || x === x1) && !(x === gx && y === y0)) w.solid[I(x, y)] = 1;
  for (let y = y0 + 1; y < y1; y++) for (let x = x0 + 1; x < x1; x++) w.paving[I(x, y)] = Paving.Pasture;
};
ring(5, 26, 14, 33, 9);
w.paving[I(9, 25)] = Paving.Path; w.paving[I(9, 24)] = Paving.Path;
fenceModels(w);
// trees round the edges and a few in the village
const trees: [number, number][] = [[2, 4], [5, 3], [14, 5], [30, 4], [40, 6], [44, 10], [2, 14], [42, 16], [3, 38], [18, 37], [26, 40], [40, 38], [44, 30], [20, 29], [38, 13]];
for (const [x, y] of trees) w.deco[I(x, y)] = Deco.Tree;

// ------------------------------------------------------------------ drawing
const sun = SUN_PHASES[sunPhase(HOUR)];
const toCanvas = (p: Pix) => p.toCanvas();

class Sample extends Phaser.Scene {
  private actor!: LayeredActor;
  private pos: WPos = { x: 22.5, y: 23.2 };
  private target: WPos | null = null;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private grade: GradeFX | null = null;
  private stuck = 0;
  private hood = true;

  constructor() { super('sample'); }

  async create(): Promise<void> {
    const cam = this.cameras.main;
    // ground with the shadows of everything standing on it
    const ground = paintGround(w, 0, 0, SIZE - 1, SIZE - 1, A);
    const shade = (x: number, y: number, k: number) => {
      if (x < 0 || y < 0 || x >= ground.w || y >= ground.h) return;
      const i = (y * ground.w + x) * 4, d = ground.data;
      d[i] *= k; d[i + 1] *= k; d[i + 2] *= k * 1.04;
    };
    const LEVEL = [1, 0.9, 0.82, 0.7, 0.6];
    for (const st of w.structures) {
      if (!st.model) continue;
      const sh = groundShadowCached(st.model, sun.kx, sun.ky, sun.soft);
      const bx = (st.x * 16 + sh.x0) * A, by = (st.y * 16 + sh.y0) * A;
      for (let y = 0; y < sh.h; y++) for (let x = 0; x < sh.w; x++) { const v = sh.data[y * sh.w + x]; if (v) for (let j = 0; j < A; j++) for (let i = 0; i < A; i++) shade(bx + x * A + i, by + y * A + j, LEVEL[v]); }
    }
    // trees: fine-detail sprites, with an oval shadow thrown to the lower right
    const treeImgs = Array.from({ length: 6 }, (_, k) => broadleaf(mulberry32(900 + k), LEAVES[k % LEAVES.length], { w: 60 + (k % 3) * 8, h: 92 + (k % 3) * 14, fine: true }));
    for (const [tx, ty] of trees) {
      const img = treeImgs[(tx * 7 + ty * 3) % treeImgs.length];
      const cx = toPx(tx + 0.5), base = toPx(ty + 1) - 4;
      for (let y = -6; y <= 6; y++) for (let x = -img.w * 0.45; x <= img.w * 0.55; x++) if ((x / (img.w * 0.5)) ** 2 + (y / 7) ** 2 < 1) shade(Math.round(cx + x + 8), Math.round(base + y - 2), 0.78);
      this.addPix(img, cx - img.w / 2, base - img.h, 10 + base / 1e5);
    }
    this.textures.addCanvas('ground', toCanvas(ground));
    this.add.image(0, 0, 'ground').setOrigin(0).setDepth(0);

    // buildings split along the back of their footprint (behind the walls: under the figure; the rest over it),
    // everything smaller sorted by its foot like the figures
    for (const st of w.structures) {
      if (!st.model) continue;
      const r = renderModel(st.model, A);
      const left = Math.round(toPx(st.x + st.w / 2) - r.pix.w / 2), top = toPx(st.y + st.h) - r.pix.h;
      if (['house', 'smithy', 'inn'].includes(st.kind)) {
        const boxX = toPx(st.x), boxY = toPx(st.y);
        const a = Math.floor((left - boxX) / A), edge1 = backEdge(st.model, a, a + Math.ceil(r.pix.w / A) + 1);
        const under = new Pix(r.pix.w, r.pix.h), over = new Pix(r.pix.w, r.pix.h);
        for (let x = 0; x < r.pix.w; x++) {
          const k = Math.floor((left + x - boxX) / A) - a, ey = boxY + edge1[Math.max(0, Math.min(edge1.length - 1, k))] * A - top;
          for (let y = 0; y < r.pix.h; y++) {
            const i = (y * r.pix.w + x) * 4;
            if (!r.pix.data[i + 3]) continue;
            const dst = y >= ey ? under : over;
            dst.data.set(r.pix.data.subarray(i, i + 4), i);
          }
        }
        this.addPix(under, left, top, 1);
        this.addPix(over, left, top, 30);
      } else this.addPix(r.pix, left, top, 10 + (toPx(st.y + st.h) - T / 2) / 1e5);
    }

    // the figure
    this.actor = await LayeredActor.load(this, new URL('../assets/postavy/poutnik/', location.href).href);
    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('UP,DOWN,LEFT,RIGHT,W,A,S,D,SHIFT') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-ONE', () => { this.hood = !this.hood; this.actor.wear([...this.actor.wearing.filter((n) => n !== 'hood' && n !== 'helmet'), this.hood ? 'hood' : 'helmet']); });
    kb.on('keydown-TWO', () => this.actor.toggle('shield'));
    kb.on('keydown-THREE', () => this.actor.toggle('sword'));
    kb.on('keydown-FOUR', () => this.actor.toggle('cloak'));
    kb.on('keydown-FIVE', () => this.actor.toggle('armor'));
    kb.on('keydown-G', () => { if (this.grade) { cam.resetPostPipeline(); this.grade = null; } else this.addGrade(); });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => { this.target = { x: fromPx(p.worldX), y: fromPx(p.worldY) }; this.stuck = 0; });
    if (!params.has('nograde')) this.addGrade();
    this.fit();
    this.scale.on('resize', () => this.fit());
    (window as unknown as { __sample: unknown }).__sample = { scene: this, actor: this.actor, pos: () => this.pos, walkTo: (x: number, y: number) => { this.target = { x, y }; } };
  }

  private addGrade(): void {
    if (this.renderer.type !== Phaser.WEBGL) return;
    try {
      (this.renderer as Phaser.Renderer.WebGL.WebGLRenderer).pipelines.addPostPipeline('WyrmGrade', GradeFX);
      this.cameras.main.setPostPipeline('WyrmGrade');
      this.grade = this.cameras.main.getPostPipeline('WyrmGrade') as GradeFX;
      this.grade.grade = gradeAt(HOUR);
    } catch { this.grade = null; }
  }

  private addPix(p: Pix, x: number, y: number, depth: number): void {
    const key = `p${this.textures.getTextureKeys().length}`;
    this.textures.addCanvas(key, p.toCanvas());
    this.add.image(Math.round(x), Math.round(y), key).setOrigin(0).setDepth(depth);
  }

  private fit(): void {
    const { width, height } = this.scale.gameSize;
    // about 12 tiles across the shorter side (32 px tiles are twice the detail of the game's 16 px), whole-number zoom
    const z = Math.max(1, Math.round(Math.min(width, height) / (T * 12)));
    this.cameras.main.setZoom(z);
    const hud = document.getElementById('hud');
    if (hud) hud.innerHTML = `<b>${sampleText().title}</b> · ${sampleText().info(z, `${HOUR}:00`)}<br>${sampleText().help}`;
  }

  update(_t: number, dt: number): void {
    if (!this.actor) return;
    const k = this.keys;
    let vx = (k.RIGHT.isDown || k.D.isDown ? 1 : 0) - (k.LEFT.isDown || k.A.isDown ? 1 : 0);
    let vy = (k.DOWN.isDown || k.S.isDown ? 1 : 0) - (k.UP.isDown || k.W.isDown ? 1 : 0);
    if (vx || vy) this.target = null;
    else if (this.target) {
      const dx = this.target.x - this.pos.x, dy = this.target.y - this.pos.y, d = Math.hypot(dx, dy);
      if (d < 0.08 || this.stuck > 300) this.target = null; else { vx = dx / d; vy = dy / d; }
    }
    const len = Math.hypot(vx, vy);
    const run = k.SHIFT.isDown;
    const speed = (run ? 5.8 : 3.2) * (dt / 1000); // tiles per frame
    let moved = 0;
    if (len) {
      const next = moveBody(w, this.pos, (vx / len) * speed, (vy / len) * speed, PERSON);
      moved = Math.hypot(next.x - this.pos.x, next.y - this.pos.y);
      this.stuck = moved < speed * 0.2 ? this.stuck + dt : 0;
      this.pos = next;
    }
    this.actor.x = Math.round(toPx(this.pos.x));
    this.actor.y = Math.round(toPx(this.pos.y));
    this.actor.update(dt, len ? dirOf(vx, vy) : this.actor.dir, moved > 0 ? (moved / (dt / 1000)) / 3.2 : 0);
    // the camera follows on the screen-pixel grid
    const cam = this.cameras.main, z = cam.zoom;
    cam.setScroll(Math.round(this.actor.x * z) / z - cam.width / 2, Math.round((this.actor.y - 22) * z) / z - cam.height / 2);
    void tileOf;
  }
}

new Phaser.Game({
  type: params.has('canvas') ? Phaser.CANVAS : Phaser.AUTO,
  parent: 'game',
  pixelArt: true,
  roundPixels: true,
  backgroundColor: '#1c1826',
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  scene: [Sample],
});
