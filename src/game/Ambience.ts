import Phaser from 'phaser';

/**
 * The air of a place (docs/interaktivni-objekty.md §8): what makes a still picture breathe.
 *  - cloud shadows drifting over everything with the wind;
 *  - smoke from chimneys, puffs that rise, drift and thin out;
 *  - fires (a forge hearth): a flickering warm glow and embers;
 *  - the hour's light: a sheet of the ambient colour multiplied over the world darkens it at dusk and night;
 *    warm glows added over it light the ground round the forge and the windows, and the lit panes themselves
 *    are an emission layer above the dark, never darkened. (A per-frame light-map render texture was tried:
 *    in Phaser 3.90 its draws landed offset under a zoomed camera, and Canvas cannot multiply it.)
 * Everything is in world pixels and deterministic enough for a picture; nothing of it is saved.
 * Works in WebGL and in Canvas (multiply and add blending exist in both).
 */
export interface AmbienceOpts { worldW: number; worldH: number; hour: number; art: number; wind?: number; seed?: number }

interface Puff { im: Phaser.GameObjects.Image; vx: number; vy: number; age: number; life: number; grow: number }
interface Fire { x: number; y: number; r: number; glow: Phaser.GameObjects.Image; light?: Phaser.GameObjects.Image; t: number }
interface Ember { r: Phaser.GameObjects.Rectangle; vx: number; vy: number; life: number }

/** Ambient light of the hour: white by day, warm at dusk, deep blue at night. */
export function ambientAt(hour: number): [number, number, number] {
  const keys: [number, [number, number, number]][] = [
    [0, [62, 72, 118]], [4.5, [70, 78, 122]], [6, [196, 168, 170]], [7.5, [255, 250, 246]], [17.5, [255, 250, 244]],
    [19, [236, 176, 150]], [20.3, [118, 104, 140]], [21.5, [66, 74, 120]], [24, [62, 72, 118]],
  ];
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1][0] <= hour) i++;
  const [h0, a] = keys[i], [h1, b] = keys[Math.min(i + 1, keys.length - 1)], t = h1 > h0 ? (hour - h0) / (h1 - h0) : 0;
  return [0, 1, 2].map((c) => Math.round(a[c] + (b[c] - a[c]) * t)) as [number, number, number];
}

export class Ambience {
  private puffs: Puff[] = [];
  private chimneys: { x: number; y: number; next: number }[] = [];
  private fires: Fire[] = [];
  private embers: Ember[] = [];
  /** How many window lights there are (for a check). */
  lamps = 0;
  private clouds?: Phaser.GameObjects.TileSprite;
  private rnd: () => number;
  private canvasPlain = false;
  readonly dark: boolean;
  readonly ambient: [number, number, number];

  constructor(private scene: Phaser.Scene, private o: AmbienceOpts) {
    let s = (o.seed ?? 7) >>> 0;
    this.rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    this.ambient = ambientAt(o.hour);
    this.dark = Math.min(...this.ambient) < 235;
    this.makeTextures();
    // Phaser's Canvas renderer may decide at boot (an image test that has not loaded yet) that the browser has
    // no 'multiply' and draws it as plain paint, an opaque sheet; every current browser has it, so ask directly
    if (!this.webgl) {
      const modes = (scene.renderer as unknown as { blendModes: string[] }).blendModes, ctx = document.createElement('canvas').getContext('2d')!;
      ctx.globalCompositeOperation = 'multiply';
      if (ctx.globalCompositeOperation === 'multiply') modes[Phaser.BlendModes.MULTIPLY] = 'multiply';
      if (modes[Phaser.BlendModes.MULTIPLY] !== 'multiply') this.canvasPlain = true;
    }
    // cloud shadows: a soft tileable field, multiplied over the world, drifting with the wind
    if (!this.canvasPlain) this.clouds = scene.add.tileSprite(0, 0, o.worldW, o.worldH, 'amb-clouds').setOrigin(0).setDepth(34)
      .setBlendMode(Phaser.BlendModes.MULTIPLY).setAlpha(this.dark ? 0.35 : 0.9).setTileScale(o.art, o.art);
    if (this.dark) {
      // the hour's darkness: one sheet multiplied over the world; lights are warm glows added over it
      // (the same in WebGL and Canvas: textures, not tints, which Canvas has not)
      const [r, g, b] = this.ambient, sheet = scene.add.rectangle(0, 0, o.worldW, o.worldH).setOrigin(0).setDepth(45);
      // without multiply at all: a translucent dusk instead
      if (this.canvasPlain) sheet.setFillStyle(0x101830, 1 - Math.min(r, g, b) / 255 * 0.9);
      else sheet.setFillStyle(Phaser.Display.Color.GetColor(r, g, b)).setBlendMode(Phaser.BlendModes.MULTIPLY);
    }
  }

  private get webgl(): boolean { return this.scene.renderer.type === Phaser.WEBGL; }

  /** A light after dark: a warm glow added over the dark sheet. */
  private light(x: number, y: number, r: number, alpha: number): Phaser.GameObjects.Image | undefined {
    if (!this.dark) return undefined;
    return this.scene.add.image(x, y, 'amb-warm').setBlendMode(Phaser.BlendModes.ADD).setDepth(45.5).setAlpha(alpha).setScale(r / 64);
  }

  /** A chimney top (world px): smoke rises from it. */
  addChimney(x: number, y: number): void { this.chimneys.push({ x, y, next: this.rnd() * 1.5 }); }

  /** A fire (a forge hearth) at (x, y), r its light radius in px: a flickering glow, embers, a light at night. */
  addFire(x: number, y: number, r: number): void {
    // the warm texture, not a tint: the same in Canvas
    const glow = this.scene.add.image(x, y, 'amb-warm').setBlendMode(Phaser.BlendModes.ADD).setDepth(31).setAlpha(0.5);
    glow.setScale((r * 0.7) / 64);
    this.fires.push({ x, y, r, glow, light: this.light(x, y + 4 * this.o.art, r, 0.5), t: this.rnd() * 10 });
  }

  /** A lit window's soft light on the ground before it (world px, the window's centre): only after dark. */
  addLamp(x: number, y: number): void {
    this.lamps += this.light(x, y + 6 * this.o.art, 26 * this.o.art, 0.24) ? 1 : 0;
  }

  /** Emission: a picture that shines through the dark (lit window panes), drawn above the light map. */
  addEmission(key: string, x: number, y: number): void {
    if (this.dark) this.scene.add.image(x, y, key).setOrigin(0).setDepth(46);
  }

  update(dt: number): void {
    const s = dt / 1000, a = this.o.art, wind = this.o.wind ?? 1;
    if (this.clouds) { this.clouds.tilePositionX -= 3.2 * wind * s / a; this.clouds.tilePositionY -= 1.1 * s / a; }
    // smoke: a puff every so often from each chimney
    for (const c of this.chimneys) {
      c.next -= s;
      if (c.next > 0) continue;
      c.next = 0.45 + this.rnd() * 0.5;
      const im = this.scene.add.image(c.x + (this.rnd() - 0.5) * 2 * a, c.y, `amb-puff${Math.floor(this.rnd() * 3)}`).setDepth(33).setAlpha(0);
      this.puffs.push({ im, vx: (5 + this.rnd() * 4) * wind * a / 2, vy: -(9 + this.rnd() * 5) * a / 2, age: 0, life: 3.2 + this.rnd() * 1.6, grow: 0.25 + this.rnd() * 0.2 });
    }
    for (const p of this.puffs) {
      p.age += s;
      const t = p.age / p.life;
      p.im.x += p.vx * s * (0.4 + t); p.im.y += p.vy * s * (1 - t * 0.5);
      p.im.setScale(1 + p.grow * p.age).setAlpha(Math.min(1, t * 6) * (1 - t) * 0.5);
    }
    this.puffs = this.puffs.filter((p) => (p.age < p.life ? true : (p.im.destroy(), false)));
    // fires flicker; embers rise from them now and then
    for (const f of this.fires) {
      f.t += s;
      const fl = 0.78 + 0.12 * Math.sin(f.t * 9.1) + 0.08 * Math.sin(f.t * 23.7 + 1.3) + (this.rnd() - 0.5) * 0.08;
      f.glow.setAlpha((this.dark ? 0.75 : 0.42) * fl);
      f.light?.setAlpha(0.5 * fl).setScale((f.r / 64) * (0.96 + 0.05 * fl));
      if (this.rnd() < s * 2.2) {
        const col = [0xffd27a, 0xff9a3a, 0xffe9b0][Math.floor(this.rnd() * 3)];
        this.embers.push({ r: this.scene.add.rectangle(f.x + (this.rnd() - 0.5) * 8 * a, f.y - 2 * a, a, a, col).setDepth(32), vx: (this.rnd() - 0.3) * 10 * a, vy: -(14 + this.rnd() * 12) * a, life: 0.6 + this.rnd() * 0.7 });
      }
    }
    for (const e of this.embers) { e.life -= s; e.r.x += e.vx * s; e.r.y += e.vy * s; e.vy *= 1 - s * 0.6; e.r.setAlpha(Math.max(0, Math.min(1, e.life * 2.5)) * (0.6 + 0.4 * Math.sin(e.life * 30))); }
    this.embers = this.embers.filter((e) => (e.life > 0 ? true : (e.r.destroy(), false)));
  }

  /** Generated once: soft cloud field, smoke puffs, the light brush (a radial falloff). */
  private makeTextures(): void {
    const tx = this.scene.textures;
    if (!tx.exists('amb-warm')) {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const g = c.getContext('2d')!, gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,170,90,1)'); gr.addColorStop(0.35, 'rgba(255,130,60,0.5)'); gr.addColorStop(1, 'rgba(255,110,40,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      tx.addCanvas('amb-warm', c);
    }
    for (let k = 0; k < 3; k++) {
      if (tx.exists(`amb-puff${k}`)) continue;
      // a pixel puff: a lumpy disc, lighter on top (lit from above left)
      const a = this.o.art, R = 3 + k, n = (2 * R + 2) * a, c = document.createElement('canvas'); c.width = c.height = n;
      const g = c.getContext('2d')!;
      for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
        const d = Math.hypot(x + 0.3 * Math.sin(y * 1.7 + k), y);
        if (d > R + 0.2) continue;
        const lit = x + y < -R * 0.5 ? 228 : x + y > R * 0.6 ? 168 : 200;
        g.fillStyle = `rgb(${lit},${lit - 4},${lit - 10})`;
        g.fillRect((x + R + 1) * a, (y + R + 1) * a, a, a);
      }
      tx.addCanvas(`amb-puff${k}`, c);
    }
    if (!tx.exists('amb-clouds')) {
      // tileable value noise, two octaves, mapped to a soft blue-grey shade where the clouds are
      const N = 160, c = document.createElement('canvas'); c.width = c.height = N;
      const g = c.getContext('2d')!, img = g.createImageData(N, N);
      const cell = (gx: number, gy: number, p: number) => { const h = Math.imul(((gx % p) + p) % p, 374761393) ^ Math.imul(((gy % p) + p) % p, 668265263) ^ (this.o.seed ?? 7); return ((Math.imul(h ^ (h >>> 13), 1274126177) >>> 0) % 1000) / 1000; };
      const noise = (x: number, y: number, p: number) => {
        const s = N / p, fx = x / s, fy = y / s, x0 = Math.floor(fx), y0 = Math.floor(fy), tx2 = fx - x0, ty2 = fy - y0;
        const sm = (t: number) => t * t * (3 - 2 * t), u = sm(tx2), v = sm(ty2);
        const a0 = cell(x0, y0, p), b0 = cell(x0 + 1, y0, p), a1 = cell(x0, y0 + 1, p), b1 = cell(x0 + 1, y0 + 1, p);
        return (a0 + (b0 - a0) * u) * (1 - v) + (a1 + (b1 - a1) * u) * v;
      };
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const v = noise(x, y, 4) * 0.68 + noise(x, y, 10) * 0.32;
        const sh = Math.max(0, Math.min(1, (v - 0.52) / 0.16)); // 0 = clear sky, 1 = under a cloud
        const i = (y * N + x) * 4;
        img.data[i] = Math.round(255 - sh * 52); img.data[i + 1] = Math.round(255 - sh * 46); img.data[i + 2] = Math.round(255 - sh * 30); img.data[i + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      tx.addCanvas('amb-clouds', c);
    }
  }
}
