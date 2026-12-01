// Art test: `npx vite` → /nastroje/dum32.html — one cottage drawn as hand-composed PNG sprites
// (scripts/dum.ts) in three art directions, side by side on three identical plots with their yard,
// path, firewood and plants, and the player to walk among them. ?zoom=1 shows all three, ?canvas, ?lang.
import Phaser from 'phaser';
import { dumText, initLang } from '../src/i18n';
import { PROPORTIONS_A, setProportions } from '../src/world/arch';
import { mulberry32 } from '../src/world/rng';
import { Biome, Paving, World } from '../src/world/types';
import { PERSON, WPos, moveBody } from '../src/world/space';
import { GroundHint, Way, groundPix, paintGround } from '../src/gfx/hd/ground';
import { SUN, Sprite, birch, bush, cabbage, fern, oak, woodpile } from '../src/gfx/hd/flora';
import { VILLAGE } from '../src/gfx/hd/village';
import { SHADOW } from '../src/gfx/hd/palette';
import { Pix } from '../src/gfx/pixel';
import { fromPx, setArt, toPx } from '../src/gfx/scale';
import { dirOf } from '../src/gfx/sheets';
import { LayeredActor } from '../src/game/LayeredActor';

const params = new URLSearchParams(location.search);
initLang(params.get('lang'));
const A = 2;
setArt(A);
setProportions(PROPORTIONS_A);
const T = 16 * A;

// ------------------------------------------------------------------ three identical plots
/** ?gen=10,11,12: imported houses on all three plots, for comparing several generated sprites. */
const GENS = params.get('gen')?.split(',').slice(0, 3) ?? null;
const PLOT = 14, SIZE = 44, VIEW_H = 17, N = SIZE * SIZE, FRONT = 10;
const w: World = {
  seed: 32, size: SIZE, biome: new Uint8Array(N).fill(Biome.Grass), deco: new Uint8Array(N), elevation: new Float32Array(N).fill(0.45), level: new Uint8Array(N),
  ramp: new Uint8Array(N), paving: new Uint8Array(N), solid: new Uint8Array(N), region: new Uint8Array(N).fill(255), pois: [], structures: [], roads: [], stakes: [], regions: [], start: { x: 8, y: 12 },
};
const I = (x: number, y: number) => y * SIZE + x;
interface Plant { sp: Sprite; x: number; y: number }
const plants: Plant[] = [];
const hints: GroundHint[] = [];
const ways: Way[] = [{ pts: [[-1, 13.8], [12, 13.6], [24, 13.9], [36, 13.6], [45, 13.8]], w: 1.5, kind: 'road' }];
const once = <K extends string>(f: (k: K) => Sprite) => { const m = new Map<K, Sprite>(); return (k: K) => { let s = m.get(k); if (!s) { s = f(k); m.set(k, s); } return s; }; };
const village = once((k: string) => VILLAGE[k](A));
const tree = once((k: string) => (k === 'oak' ? oak(mulberry32(21), A, 0.8) : k === 'birch' ? birch(mulberry32(22), A, 0.9) : k === 'bush' ? bush(mulberry32(23), A, 1, [176, 76, 62]) : k === 'fern' ? fern(mulberry32(24), A) : k === 'wood' ? woodpile(mulberry32(25), A) : cabbage(mulberry32(26), A)));
const put = (sp: Sprite, x: number, y: number, solid = true) => { plants.push({ sp, x, y }); if (solid) w.solid[I(Math.floor(x), Math.floor(y - 0.2))] = 1; };
// the house: walls 132×70 px from the front-left corner at (ox + 4, FRONT); the door 85 px in from the left
const houseAt = (k: number) => k * PLOT + 1 + 4;
for (let k = 0; k < 3; k++) {
  const ox = k * PLOT + 1, hx = houseAt(k), ext = GENS ? true : k === 1;
  // the imported house (plot 2) is bigger and brings its own barrel and firewood: its base, its door
  if (ext) { for (let y = FRONT - 3; y < FRONT; y++) for (let x = hx - 2; x < hx + 7; x++) w.solid[I(x, y)] = 1; }
  else for (let y = FRONT - 3; y < FRONT; y++) for (let x = hx; x < hx + 5; x++) w.solid[I(x, y)] = 1;
  const doorX = ext ? hx + 67 / T : hx + 85 / T;
  ways.push({ pts: [[doorX, FRONT + 0.15], [doorX + 0.2, FRONT + 1.6], [doorX + 1.2, 13.4]], w: 0.9, kind: 'path' });
  // firewood under the eave of the right wall, the block where it is split, the barrow by the garden
  if (!ext) { put(tree('wood'), hx + 5.5, FRONT - 0.2); put(village('chopping'), hx + 6.6, FRONT + 1.3); put(village('logpile'), hx + 8.2, FRONT - 0.6); put(village('bucket'), hx + 1.4, FRONT + 0.5, false); }
  else { put(village('chopping'), hx + 7.6, FRONT + 1.3); put(village('logpile'), hx + 9.2, FRONT + 0.2); } put(village('barrow'), ox + 4.2, FRONT + 2.9);
  // a kitchen garden at the front corner, herbs and cabbages in rows
  for (let y = FRONT + 1; y <= FRONT + 2; y++) for (let x = ox; x <= ox + 2; x++) w.paving[I(x, y)] = Paving.Garden;
  for (let y = FRONT + 1; y <= FRONT + 2; y++) for (let x = ox; x <= ox + 2; x++) for (const dx of [0.3, 0.8]) put(tree('cab'), x + dx, y + 0.45, false);
  // a fruit tree behind, a birch at the back corner, bushes and ferns along the back
  if (!ext) { put(tree('oak'), ox + 1.6, FRONT - 2.4); put(tree('birch'), hx + 6.8, FRONT - 3.6); } else { put(tree('oak'), ox + 0.6, FRONT - 3.4); put(tree('birch'), hx + 8.6, FRONT - 3.2); }
  if (!ext) { put(tree('bush'), ox + 0.6, FRONT - 0.2); put(tree('fern'), hx + 5.3, FRONT - 3.2, false); } put(tree('bush'), ox + 11.6, FRONT + 0.8);
  hints.push({ x: hx + 0.4, y: FRONT, r: 0.9, kind: 'weeds' }, { x: hx + 4.6, y: FRONT, r: 0.8, kind: 'weeds' }, { x: hx + 6.6, y: FRONT + 1.4, r: 0.9, kind: 'straw' },
    { x: doorX, y: FRONT + 0.4, r: 0.6, kind: 'mud' }, { x: ox + 1.6, y: FRONT - 2.2, r: 1.4, kind: 'leaves' }, { x: hx + 6.8, y: FRONT - 3.4, r: 1, kind: 'leaves' });
}

class HouseTest extends Phaser.Scene {
  private actor!: LayeredActor;
  private shadow!: Phaser.GameObjects.Ellipse;
  private pos: WPos = { x: houseAt(0) + 3.2, y: FRONT + 2.4 };
  private target: WPos | null = null;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private stuck = 0;
  private n = 0;

  constructor() { super('house'); }

  preload(): void {
    for (const g of GENS ?? []) this.load.image(`dum-g${g}`, new URL(`../assets/test/dum-g${g}.png`, location.href).href);
    for (const v of ['a', 'm']) this.load.image(`dum-${v}`, new URL(`../assets/test/dum-${v}.png`, location.href).href);
    this.load.image('dum-ext', new URL(`../assets/test/${params.get('ext') === '2' ? 'dum-ext2' : params.has('raw') ? 'dum-ext-raw' : 'dum-ext'}.png`, location.href).href);
  }

  async create(): Promise<void> {
    const layers = paintGround(w, 0, 0, SIZE - 1, VIEW_H - 1, A, hints, { ways });
    const shade = new Uint8Array(layers.W * layers.H);
    const mark = (x: number, y: number) => { if (x >= 0 && y >= 0 && x < layers.W && y < layers.H) shade[y * layers.W + x] = Math.max(shade[y * layers.W + x], 2); };
    // the house's shade: its walls and gable cast along the sun (the gable narrowing to the ridge)
    for (let k = 0; k < 3; k++) {
      const fx = toPx(houseAt(k)), fy = toPx(FRONT);
      for (let h = 0; h <= 128; h += 2) {
        const narrow = h > 58 ? (h - 58) / 70 : 0, x0 = fx - 10 + 76 * narrow + SUN.kx * h, x1 = fx + 142 - 76 * narrow + SUN.kx * h;
        for (let y = Math.round(fy - 70 + SUN.ky * h); y <= fy + SUN.ky * h; y++) for (let x = Math.round(x0); x <= x1; x++) mark(x, y);
      }
    }
    for (const p of plants) { const s = p.sp.shadow; if (!s) continue; const fx = Math.round(toPx(p.x)), fy = Math.round(toPx(p.y)); for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (s.data[y * s.w + x]) mark(fx + s.dx + x, fy + s.dy + y); }
    this.addPix(groundPix(layers, shade), 0, 0, 0);
    // the three houses, sorted with everything else by the line of their front wall
    const labels = dumText().labels;
    for (let k = 0; k < 3; k++) {
      const v = GENS ? `g${GENS[k]}` : ['a', 'ext', 'm'][k], fx = toPx(houseAt(k)), fy = toPx(FRONT);
      if ((v === 'ext' || v.startsWith('g')) && this.textures.exists(`dum-${v}`)) this.add.image(fx + 66 - 150, fy + 4 - 296, `dum-${v}`).setOrigin(0).setDepth(10 + (fy + 4) / 1e5); // bottom centre on the plot
      else if (this.textures.exists(`dum-${v}`)) this.add.image(fx - 35, fy - 255, `dum-${v}`).setOrigin(0).setDepth(10 + fy / 1e5);
      else {
        // the frame the external sprite must fill: canvas, wall footprint, anchor (front-left foot of the wall)
        const g = this.add.graphics().setDepth(10 + fy / 1e5);
        g.lineStyle(1, 0xf4e6c0, 0.9).strokeRect(fx - 35, fy - 255, 202, 264).lineStyle(1, 0xd09050, 1).strokeRect(fx, fy - 70, 132, 70);
        g.lineStyle(2, 0xff5040, 1).lineBetween(fx - 4, fy, fx + 4, fy).lineBetween(fx, fy - 4, fx, fy + 4);
        this.add.text(fx + 66, fy - 140, dumText().missing, { fontFamily: 'monospace', fontSize: '8px', color: '#f4e6c0', backgroundColor: '#14101ccc', wordWrap: { width: 190 }, align: 'center', padding: { x: 3, y: 2 } }).setOrigin(0.5).setDepth(60).setResolution(3);
      }
      this.add.text(toPx(k * PLOT + 1 + PLOT / 2 - 0.5), toPx(15.6), GENS ? `gen ${GENS[k]}` : labels[k], { fontFamily: 'monospace', fontSize: '12px', color: '#f4e6c0', backgroundColor: '#14101ccc', padding: { x: 4, y: 2 } }).setOrigin(0.5).setDepth(60).setResolution(2);
    }
    for (const p of plants) { const fx = Math.round(toPx(p.x)), fy = Math.round(toPx(p.y)); this.addPix(p.sp.pix, fx - p.sp.ax, fy - p.sp.ay, 10 + fy / 1e5); }
    this.shadow = this.add.ellipse(0, 0, 11 * A, 4 * A, Phaser.Display.Color.GetColor(...SHADOW), 0.45).setDepth(5);
    this.actor = await LayeredActor.load(this, new URL('../assets/postavy/poutnik/', location.href).href);
    this.keys = this.input.keyboard!.addKeys('UP,DOWN,LEFT,RIGHT,W,A,S,D,SHIFT') as Record<string, Phaser.Input.Keyboard.Key>;
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => { this.target = { x: fromPx(p.worldX), y: fromPx(p.worldY) }; this.stuck = 0; });
    this.cameras.main.setBounds(0, 0, SIZE * T, VIEW_H * T);
    this.fit();
    this.scale.on('resize', () => this.fit());
    (window as unknown as { __sample: unknown }).__sample = { scene: this, actor: this.actor, pos: () => this.pos };
  }

  private addPix(p: Pix, x: number, y: number, depth: number): void {
    const key = `p${this.n++}`;
    this.textures.addCanvas(key, p.toCanvas());
    this.add.image(Math.round(x), Math.round(y), key).setOrigin(0).setDepth(depth);
  }

  private fit(): void {
    const { width, height } = this.scale.gameSize;
    const z = Number(params.get('zoom')) || Math.max(1, Math.round(Math.min(width, height) / (T * 12)));
    this.cameras.main.setZoom(z);
    const hud = document.getElementById('hud');
    if (hud) hud.innerHTML = `<b>${dumText().title}</b><br>${dumText().help}`;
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
    const len = Math.hypot(vx, vy), speed = (k.SHIFT.isDown ? 5.8 : 3.2) * (dt / 1000);
    let moved = 0;
    if (len) {
      const next = moveBody(w, this.pos, (vx / len) * speed, (vy / len) * speed, PERSON);
      moved = Math.hypot(next.x - this.pos.x, next.y - this.pos.y);
      this.stuck = moved < speed * 0.2 ? this.stuck + dt : 0;
      this.pos = next;
    }
    this.actor.x = Math.round(toPx(this.pos.x));
    this.actor.y = Math.round(toPx(this.pos.y));
    this.shadow.setPosition(this.actor.x + 2 * A, this.actor.y);
    this.actor.update(dt, len ? dirOf(vx, vy) : this.actor.dir, moved > 0 ? moved / (dt / 1000) / 3.2 : 0);
    const cam = this.cameras.main, z = cam.zoom;
    cam.setScroll(Math.round(this.actor.x * z) / z - cam.width / 2, Math.round((this.actor.y - 22) * z) / z - cam.height / 2);
  }
}

new Phaser.Game({
  type: params.has('canvas') ? Phaser.CANVAS : Phaser.AUTO,
  parent: 'game', pixelArt: true, roundPixels: true, backgroundColor: '#1c1826',
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  scene: [HouseTest],
});
