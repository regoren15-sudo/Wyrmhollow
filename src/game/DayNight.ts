import Phaser from 'phaser';
import type { ChunkLights } from '../gfx/terrain';

/**
 * Time of day: tints the world (warm at dawn/dusk, blue at night) and lights up windows,
 * lamps and fires after dark. One in-game day lasts DAY_SECONDS real seconds.
 */

const DAY_SECONDS = 12 * 60;
const D_DARK = 40, D_LIGHT = 41;

interface ChunkLightObjs { objs: Phaser.GameObjects.Image[]; flames: Phaser.GameObjects.Image[]; chimneys: [number, number][] }

/** Keyframes: hour -> multiply colour (r, g, b in 0..1). */
const TINT: [number, [number, number, number]][] = [
  [0, [0.3, 0.34, 0.56]],
  [4.5, [0.32, 0.36, 0.58]],
  [5.5, [0.6, 0.52, 0.68]],   // blue hour before sunrise
  [6.5, [0.98, 0.82, 0.8]],   // pink dawn
  [8, [1, 0.97, 0.92]],       // warm morning (the grading shader adds the sunlight warmth)
  [10, [1, 0.99, 0.95]],
  [14, [1, 1, 0.97]],         // neutral midday
  [16.5, [1, 0.97, 0.9]],     // golden afternoon
  [18.3, [1, 0.88, 0.74]],    // golden hour
  [19.5, [0.8, 0.58, 0.68]],  // violet dusk
  [20.7, [0.42, 0.42, 0.64]],
  [24, [0.3, 0.34, 0.56]],
];

export class DayNight {
  /** Minutes since midnight. */
  minutes: number;
  private day = 1;
  private shade: Phaser.GameObjects.Rectangle;
  private chunks = new Map<string, ChunkLightObjs>();
  private night = 0;

  constructor(private scene: Phaser.Scene, startHour: number) {
    this.minutes = startHour * 60;
    // textures: a white pixel for window panes and a soft pixel-art halo
    if (!scene.textures.exists('px')) {
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      c.getContext('2d')!.fillStyle = '#fff';
      c.getContext('2d')!.fillRect(0, 0, 1, 1);
      scene.textures.addCanvas('px', c);
      const g = document.createElement('canvas');
      const R = 32;
      g.width = g.height = R * 2;
      const ctx = g.getContext('2d')!;
      const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
      for (let y = 0; y < R * 2; y++)
        for (let x = 0; x < R * 2; x++) {
          const d = Math.hypot(x + 0.5 - R, y + 0.5 - R) / R;
          if (d > 1) continue;
          // stepped rings with a dithered edge: stays crisp when zoomed
          const v = 1 - d;
          const level = Math.floor(v * 4 + bayer[(y & 3) * 4 + (x & 3)] / 16);
          if (level <= 0) continue;
          ctx.fillStyle = `rgba(255, 196, 110, ${Math.min(1, level * 0.22)})`;
          ctx.fillRect(x, y, 1, 1);
        }
      scene.textures.addCanvas('halo', g);
    }
    this.shade = scene.add.rectangle(0, 0, 10, 10, 0xffffff).setOrigin(0).setScrollFactor(0).setDepth(D_DARK);
    this.shade.setBlendMode(Phaser.BlendModes.MULTIPLY);
    this.resize();
    scene.scale.on('resize', () => this.resize());
  }

  /** Scroll-factor-0 objects still zoom around the screen centre, so size and place the overlay to match. */
  private resize(): void {
    const cam = this.scene.cameras.main;
    const w = cam.width / cam.zoom, h = cam.height / cam.zoom;
    this.shade.setPosition(cam.width / 2 - w / 2 - 2, cam.height / 2 - h / 2 - 2);
    this.shade.setSize(w + 4, h + 4);
  }

  /** "Den 3 · 21:40" style label pieces. */
  clock(): { day: number; hh: string; mm: string; isNight: boolean } {
    const m = Math.floor(this.minutes) % 1440;
    return { day: this.day, hh: String(Math.floor(m / 60)).padStart(2, '0'), mm: String(m % 60).padStart(2, '0'), isNight: this.night > 0.5 };
  }

  /** 0 = full daylight, 1 = deep night. */
  get darkness(): number { return this.night; }

  addChunk(key: string, lights: ChunkLights): void {
    this.removeChunk(key);
    const objs: Phaser.GameObjects.Image[] = [];
    for (const [x, y, w, h] of lights.windows) {
      objs.push(this.scene.add.image(x, y, 'px').setOrigin(0).setDisplaySize(w, h).setTint(0xffc76a).setDepth(D_LIGHT).setBlendMode(Phaser.BlendModes.ADD));
      objs.push(this.scene.add.image(x + w / 2, y + h / 2, 'halo').setScale(Math.max(w, h) / 22).setDepth(D_LIGHT).setBlendMode(Phaser.BlendModes.ADD));
    }
    const flames: Phaser.GameObjects.Image[] = [];
    for (const [x, y, r, flame] of lights.glows) {
      const o = this.scene.add.image(x, y, 'halo').setScale(r / 32).setDepth(D_LIGHT).setBlendMode(Phaser.BlendModes.ADD);
      (flame ? flames : objs).push(o);
    }
    for (const o of [...objs, ...flames]) o.setAlpha(0).setVisible(false);
    this.chunks.set(key, { objs, flames, chimneys: lights.chimneys });
    this.applyLights();
  }

  removeChunk(key: string): void {
    const c = this.chunks.get(key);
    if (!c) return;
    c.objs.forEach((o) => o.destroy());
    c.flames.forEach((o) => o.destroy());
    this.chunks.delete(key);
  }

  /** Chimney tops inside the given rectangle (for smoke). */
  chimneysIn(r: Phaser.Geom.Rectangle): [number, number][] {
    const out: [number, number][] = [];
    for (const c of this.chunks.values()) for (const p of c.chimneys) if (r.contains(p[0], p[1])) out.push(p);
    return out;
  }

  update(dtMs: number): void {
    this.resize();
    this.minutes += (dtMs / 1000) * (1440 / DAY_SECONDS);
    if (this.minutes >= 1440) { this.minutes -= 1440; this.day++; }
    const h = this.minutes / 60;
    let k = 0;
    while (k < TINT.length - 2 && TINT[k + 1][0] <= h) k++;
    const [h0, c0] = TINT[k], [h1, c1] = TINT[k + 1];
    const t = Math.min(1, Math.max(0, (h - h0) / (h1 - h0)));
    const c = [0, 1, 2].map((i) => c0[i] + (c1[i] - c0[i]) * t);
    this.shade.setFillStyle(Phaser.Display.Color.GetColor(c[0] * 255, c[1] * 255, c[2] * 255));
    const prev = this.night;
    this.night = Math.max(0, Math.min(1, (0.86 - (c[0] + c[1] + c[2]) / 3) / 0.4));
    if (Math.abs(prev - this.night) > 0.01 || (prev === 0) !== (this.night === 0)) this.applyLights();
    // flames: a soft, living glow that flickers, faint even in daylight
    this.t += dtMs / 1000;
    for (const c of this.chunks.values())
      for (let i = 0; i < c.flames.length; i++) {
        const o = c.flames[i];
        const flick = 0.86 + Math.sin(this.t * 9 + i * 1.7) * 0.07 + Math.sin(this.t * 23 + i * 3.1) * 0.05;
        o.setVisible(true).setAlpha(Math.max(0.16, this.night * 0.85) * flick);
      }
  }
  private t = 0;

  private applyLights(): void {
    const a = this.night;
    for (const c of this.chunks.values())
      for (const o of c.objs) {
        // halos stay subtle so the pixel art underneath keeps its edges
        o.setVisible(a > 0.02);
        o.setAlpha(o.texture.key === 'px' ? a * 0.85 : a * 0.75);
      }
  }
}
