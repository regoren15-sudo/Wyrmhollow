import Phaser from 'phaser';
import { ART, fromPx, tilePx, toPx } from '../gfx/scale';
import { buildCritters, cloudShadow } from '../gfx/critters';
import type { DayNight } from './DayNight';
import { sunPhase } from '../gfx/terrain';
import { Biome, Deco, World, biomeAt, decoAt, isWaterBiome, isWalkable, canStep } from '../world/types';

/**
 * Purely cosmetic life in the world: water sparkles, shore foam, jumping fish, butterflies,
 * dragonflies, rabbits, birds, falling leaves, snow, drifting cloud shadows and footstep dust.
 * Everything spawns around the camera and disappears when it leaves the view.
 */

const D_GROUND_FX = 1, D_SHADOW = 2, D_ACTOR = 10, D_AIR = 22, D_CLOUD = 25, D_WEATHER = 26, D_BIRD = 30;

interface Flyer { s: Phaser.GameObjects.Sprite; vx: number; vy: number; t: number; turn: number }
interface Leaf { s: Phaser.GameObjects.Sprite; vx: number; vy: number; age: number; life: number; phase: number }
interface Rabbit { s: Phaser.GameObjects.Sprite; tx: number; ty: number; hops: number; busy: boolean; next: number }
interface Deer { s: Phaser.GameObjects.Sprite; sh: Phaser.GameObjects.Image; tx: number; ty: number; busy: boolean; next: number; flee: number }
interface Bird { s: Phaser.GameObjects.Sprite; sh: Phaser.GameObjects.Image; vx: number; vy: number }
interface Cloud { img: Phaser.GameObjects.Image }
interface Flake { s: Phaser.GameObjects.Image; vx: number; vy: number }

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pickOne = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

export class Ambient {
  private flyers: Flyer[] = [];
  private leaves: Leaf[] = [];
  private rabbits: Rabbit[] = [];
  private deer: Deer[] = [];
  private rays: Phaser.GameObjects.Image[] = [];
  private nextRay = 0;
  private nextDeer = 3000;
  private birds: Bird[] = [];
  private clouds: Cloud[] = [];
  private flakes: Flake[] = [];
  private oneShots = 0;
  private nextBirds = 4000;
  private nextFish = 2000;
  private readonly wind = { x: 7, y: 2.5 };
  dayNight: DayNight | null = null;
  private smokeCount = 0;
  private fireflies: { s: Phaser.GameObjects.Image; vx: number; vy: number; t: number }[] = [];

  constructor(private scene: Phaser.Scene, private world: World, private hero: () => { x: number; y: number }) {
    for (const set of buildCritters()) {
      const fw = set.frames[0].w, fh = set.frames[0].h;
      const c = document.createElement('canvas');
      c.width = fw * set.frames.length; c.height = fh;
      const ctx = c.getContext('2d')!;
      set.frames.forEach((f, i) => ctx.drawImage(f.toCanvas(), i * fw, 0));
      const tex = scene.textures.addCanvas(set.key, c)!;
      set.frames.forEach((_, i) => tex.add(i, 0, i * fw, 0, fw, fh));
      scene.anims.create({ key: set.key, frames: set.frames.map((_, i) => ({ key: set.key, frame: i })), frameRate: 8, repeat: -1 });
    }
    for (let i = 0; i < 3; i++) scene.textures.addCanvas(`cloud${i}`, cloudShadow(i * 7919 + 17).toCanvas());
    // smoke puff and firefly
    const puff = document.createElement('canvas');
    puff.width = 7; puff.height = 6;
    const pc = puff.getContext('2d')!;
    for (const [x, y, c] of [[2, 0, '#d8d4dc'], [3, 0, '#d8d4dc'], [4, 0, '#c8c4cc'], [1, 1, '#e4e0e8'], [2, 1, '#e8e4ec'], [3, 1, '#d8d4dc'], [4, 1, '#c8c4cc'], [5, 1, '#b8b4bc'], [0, 2, '#d8d4dc'], [1, 2, '#e8e4ec'], [2, 2, '#e4e0e8'], [3, 2, '#d8d4dc'], [4, 2, '#c8c4cc'], [5, 2, '#b8b4bc'], [6, 2, '#a8a4ac'], [1, 3, '#d8d4dc'], [2, 3, '#d0ccd4'], [3, 3, '#c8c4cc'], [4, 3, '#b8b4bc'], [5, 3, '#a8a4ac'], [2, 4, '#b8b4bc'], [3, 4, '#b0acb4'], [4, 4, '#a8a4ac']] as [number, number, string][]) { pc.fillStyle = c; pc.fillRect(x, y, 1, 1); }
    scene.textures.addCanvas('puff', puff);
    const ff = document.createElement('canvas');
    ff.width = ff.height = 3;
    const fc = ff.getContext('2d')!;
    fc.fillStyle = '#6a8a20'; fc.fillRect(0, 1, 3, 1); fc.fillRect(1, 0, 1, 3);
    fc.fillStyle = '#f4ff90'; fc.fillRect(1, 1, 1, 1);
    scene.textures.addCanvas('firefly', ff);
    // a shaft of sunlight: a slanted band with stepped, dithered falloff (stays crisp when zoomed)
    const ray = document.createElement('canvas');
    ray.width = 74; ray.height = 170;
    const rc = ray.getContext('2d')!;
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (let y = 0; y < ray.height; y++)
      for (let x = 0; x < ray.width; x++) {
        const cx = 8 + y * 0.32, half = 7 + y * 0.04;
        const across = 1 - Math.abs(x - cx) / half;
        if (across <= 0) continue;
        const along = Math.min(1, y / 24) * Math.pow(1 - y / ray.height, 0.7);
        const v = across * along;
        const level = Math.floor(v * 3 + bayer[(y & 3) * 4 + (x & 3)] / 16);
        if (level <= 0) continue;
        rc.fillStyle = `rgba(255, 244, 200, ${level * 0.33})`;
        rc.fillRect(x, y, 1, 1);
      }
    scene.textures.addCanvas('ray', ray);
    const v = scene.cameras.main.worldView;
    for (let i = 0; i < 4; i++) {
      const img = scene.add.image(rnd(v.x - 100, v.right + 100), rnd(v.y - 60, v.bottom + 60), `cloud${i % 3}`)
        .setDepth(D_CLOUD).setAlpha(0.2).setScale(Math.random() < 0.4 ? 2 : 1);
      this.clouds.push({ img });
    }
  }

  private view() { return this.scene.cameras.main.worldView; }
  private biomeAtPx(x: number, y: number) { return biomeAt(this.world, Math.floor(fromPx(x)), Math.floor(fromPx(y))); }
  private randomTileInView(margin = 0) {
    const v = this.view();
    return { tx: Math.floor(fromPx(rnd(v.x - margin, v.right + margin))), ty: Math.floor(fromPx(rnd(v.y - margin, v.bottom + margin))) };
  }
  private outside(x: number, y: number, margin: number) {
    const v = this.view();
    return x < v.x - margin || x > v.right + margin || y < v.y - margin || y > v.bottom + margin;
  }

  private once(key: string, x: number, y: number, depth: number, frameRate = 10, angle = 0) {
    if (this.oneShots > 160) return;
    this.oneShots++;
    const s = this.scene.add.sprite(x, y, key, 0).setDepth(depth).setAngle(angle);
    s.play({ key, repeat: 0, frameRate });
    s.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => { s.destroy(); this.oneShots--; });
    return s;
  }

  update(time: number, dtMs: number): void {
    const dt = Math.min(dtMs, 100) / 1000;
    this.water(time);
    this.updateFlyers(time, dt);
    this.updateLeaves(dt);
    this.updateRabbits(time);
    this.updateDeer(time);
    this.updateRays(time);
    this.updateBirds(time, dt);
    this.updateClouds(dt);
    this.updateSnow(dt);
    this.updateSmoke();
    this.updateFireflies(dt);
  }

  // ---------------------------------------------------------------- chimney smoke & fireflies
  private updateSmoke(): void {
    if (!this.dayNight || this.smokeCount > 60) return;
    const v = this.view();
    const chimneys = this.dayNight.chimneysIn(new Phaser.Geom.Rectangle(v.x - 16, v.y - 16, v.width + 32, v.height + 64));
    if (!chimneys.length) return;
    // more fires are lit in the evening and at night
    const rate = 0.025 + this.dayNight.darkness * 0.03;
    for (const [x, y] of chimneys) {
      if (Math.random() > rate) continue;
      this.smokeCount++;
      const s = this.scene.add.image(x + rnd(-1, 1), y, 'puff').setDepth(D_AIR).setAlpha(0.85).setScale(0.7);
      this.scene.tweens.add({
        targets: s, y: y - rnd(18, 28), x: x + this.wind.x * rnd(1.6, 2.6), alpha: 0, scale: rnd(1.6, 2.2),
        duration: rnd(1800, 2800), ease: 'Sine.easeOut',
        onComplete: () => { s.destroy(); this.smokeCount--; },
      });
    }
  }

  private updateFireflies(dt: number): void {
    const night = this.dayNight?.darkness ?? 0;
    const want = night > 0.5 ? 14 : 0;
    if (this.fireflies.length < want && Math.random() < 0.15) {
      const { tx, ty } = this.randomTileInView(-16);
      const b = biomeAt(this.world, tx, ty);
      if (b === Biome.Forest || b === Biome.Grass || b === Biome.Swamp) {
        const s = this.scene.add.image(toPx(tx + 0.5), toPx(ty + 0.25), 'firefly').setDepth(42).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
        this.fireflies.push({ s, vx: rnd(-6, 6), vy: rnd(-4, 4), t: rnd(0, 6) });
      }
    }
    for (let i = this.fireflies.length - 1; i >= 0; i--) {
      const f = this.fireflies[i];
      f.t += dt;
      if (Math.random() < 0.02) { f.vx = rnd(-8, 8); f.vy = rnd(-5, 5); }
      f.s.x += f.vx * dt; f.s.y += f.vy * dt;
      const blink = Math.max(0, Math.sin(f.t * 2.2)) * Math.min(1, night * 1.5);
      f.s.setAlpha(this.fireflies.length > want ? f.s.alpha - dt : blink);
      if (this.outside(f.s.x, f.s.y, 40) || (this.fireflies.length > want && f.s.alpha <= 0)) { this.scene.tweens.killTweensOf(f.s); f.s.destroy(); this.fireflies.splice(i, 1); }
    }
  }

  // ---------------------------------------------------------------- water
  private water(time: number): void {
    const v = this.view();
    const area = (v.width * v.height) / (tilePx() * tilePx());
    for (let i = 0; i < Math.ceil(area / 120); i++) {
      const { tx, ty } = this.randomTileInView();
      const b = biomeAt(this.world, tx, ty);
      if (!isWaterBiome(b)) continue;
      const land = (dx: number, dy: number) => {
        const n = biomeAt(this.world, tx + dx, ty + dy);
        return !isWaterBiome(n) && n !== Biome.Ford;
      };
      const x = toPx(tx), y = toPx(ty);
      if (land(0, -1) && Math.random() < 0.5) this.once('foam', x + 8, y + 6, D_GROUND_FX, 6);
      else if (land(0, 1) && Math.random() < 0.5) this.once('foam', x + 8, y + 14, D_GROUND_FX, 6);
      else if (land(-1, 0) && Math.random() < 0.5) this.once('foam', x + 3, y + 8, D_GROUND_FX, 6, 90);
      else if (land(1, 0) && Math.random() < 0.5) this.once('foam', x + 13, y + 8, D_GROUND_FX, 6, 90);
      else if (Math.random() < 0.35) this.once('sparkle', x + rnd(3, 13), y + rnd(3, 13), D_GROUND_FX, rnd(7, 11));
    }
    if (time > this.nextFish) {
      this.nextFish = time + rnd(2500, 6000);
      for (let k = 0; k < 10; k++) {
        const { tx, ty } = this.randomTileInView(-32);
        const b = biomeAt(this.world, tx, ty);
        if ((b === Biome.Water || b === Biome.Deep || b === Biome.River) && [[0, 1], [1, 0], [-1, 0], [0, -1]].every(([dx, dy]) => isWaterBiome(biomeAt(this.world, tx + dx, ty + dy)))) {
          const x = toPx(tx + 0.5), y = toPx(ty + 0.5);
          const f = this.once('fish', x, y - 2, D_GROUND_FX + 1, 9);
          if (Math.random() < 0.5) f?.setFlipX(true);
          this.scene.time.delayedCall(80, () => this.once('splash', x - 4, y + 2, D_GROUND_FX, 8));
          this.scene.time.delayedCall(520, () => this.once('splash', x + 4, y + 2, D_GROUND_FX, 8));
          break;
        }
      }
    }
  }

  // ---------------------------------------------------------------- butterflies & dragonflies
  private updateFlyers(time: number, dt: number): void {
    // spawn
    const want = 6;
    if (this.flyers.length < want && Math.random() < 0.08 && (this.dayNight?.darkness ?? 0) < 0.4) {
      const { tx, ty } = this.randomTileInView(-16);
      const b = biomeAt(this.world, tx, ty);
      let key: string | null = null;
      if (b === Biome.Grass || b === Biome.Hills || (b === Biome.Forest && Math.random() < 0.4))
        key = pickOne(['fly-250-250-250', 'fly-250-220-70', 'fly-240-140-60', 'fly-120-170-250']);
      else if (b === Biome.Swamp || b === Biome.River || (b === Biome.Water && this.nearLand(tx, ty))) key = 'dragonfly';
      if (key) {
        const s = this.scene.add.sprite(toPx(tx + 0.5), toPx(ty + 0.5), key, 0).setDepth(D_AIR);
        s.play({ key, frameRate: key === 'dragonfly' ? 16 : rnd(7, 10), startFrame: Math.floor(Math.random() * 2) });
        s.setAlpha(0);
        this.scene.tweens.add({ targets: s, alpha: 1, duration: 400 });
        this.flyers.push({ s, vx: rnd(-12, 12), vy: rnd(-8, 8), t: rnd(0, 6), turn: time + rnd(300, 1500) });
      }
    }
    for (let i = this.flyers.length - 1; i >= 0; i--) {
      const f = this.flyers[i];
      const dragon = f.s.texture.key === 'dragonfly';
      if (time > f.turn) {
        // butterflies wander lazily; dragonflies dart and hover
        f.turn = time + (dragon ? rnd(400, 1400) : rnd(500, 1600));
        const sp = dragon ? (Math.random() < 0.4 ? 0 : rnd(25, 45)) : rnd(8, 18);
        const a = Math.random() * Math.PI * 2;
        f.vx = Math.cos(a) * sp; f.vy = Math.sin(a) * sp;
      }
      f.t += dt;
      f.s.x += f.vx * dt;
      f.s.y += f.vy * dt + (dragon ? 0 : Math.sin(f.t * 9) * 0.25);
      if (dragon) f.s.setFlipX(f.vx < 0);
      if (this.outside(f.s.x, f.s.y, 48)) { this.scene.tweens.killTweensOf(f.s); f.s.destroy(); this.flyers.splice(i, 1); }
    }
  }

  private nearLand(tx: number, ty: number) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!isWaterBiome(biomeAt(this.world, tx + dx, ty + dy))) return true;
    return false;
  }

  // ---------------------------------------------------------------- falling leaves
  private updateLeaves(dt: number): void {
    if (this.leaves.length < 24)
      for (let k = 0; k < 3; k++) {
        const { tx, ty } = this.randomTileInView(-8);
        const d = decoAt(this.world, tx, ty);
        let key: string | null = null;
        if (d === Deco.AutumnTree) key = 'leaf-autumn';
        else if (d === Deco.Birch) key = 'leaf-birch';
        else if (d === Deco.Tree || d === Deco.BigOak || d === Deco.Willow) key = Math.random() < 0.3 ? 'leaf-green' : null;
        if (!key || Math.random() > 0.15) continue;
        const s = this.scene.add.sprite(toPx(tx + rnd(2, 14) / 16), toPx(ty - rnd(4, 14) / 16), key, 0).setDepth(D_AIR);
        this.leaves.push({ s, vx: this.wind.x * 0.6 + rnd(-3, 3), vy: rnd(7, 12), age: 0, life: rnd(2.2, 3.4), phase: rnd(0, 6) });
      }
    for (let i = this.leaves.length - 1; i >= 0; i--) {
      const l = this.leaves[i];
      l.age += dt;
      l.s.x += (l.vx + Math.sin(l.age * 3 + l.phase) * 9) * dt;
      l.s.y += l.vy * dt;
      l.s.setFrame(Math.floor(l.age * 4 + l.phase) % 2);
      l.s.setAlpha(Math.min(1, (l.life - l.age) * 2));
      if (l.age > l.life) { this.scene.tweens.killTweensOf(l.s); l.s.destroy(); this.leaves.splice(i, 1); }
    }
  }

  // ---------------------------------------------------------------- rabbits
  private updateRabbits(time: number): void {
    const h = this.hero();
    const hx = fromPx(h.x), hy = fromPx(h.y);
    if (this.rabbits.length < 3 && Math.random() < 0.02) {
      const { tx, ty } = this.randomTileInView(-24);
      const b = biomeAt(this.world, tx, ty);
      const dist = Math.hypot(tx - hx, ty - hy);
      if (dist > 5 && isWalkable(this.world, tx, ty) && (b === Biome.Grass || b === Biome.Forest || b === Biome.Hills || b === Biome.Snow)) {
        const key = b === Biome.Snow ? 'rabbit-white' : b === Biome.Hills ? 'rabbit-grey' : 'rabbit-brown';
        const s = this.scene.add.sprite(toPx(tx + 0.5), toPx(ty + 0.625), key, 0).setDepth(D_ACTOR).setFlipX(Math.random() < 0.5).setAlpha(0);
        this.scene.tweens.add({ targets: s, alpha: 1, duration: 500 });
        this.rabbits.push({ s, tx, ty, hops: 0, busy: false, next: time + rnd(500, 3000) });
      }
    }
    for (let i = this.rabbits.length - 1; i >= 0; i--) {
      const r = this.rabbits[i];
      if (this.outside(r.s.x, r.s.y, 96)) { this.scene.tweens.killTweensOf(r.s); r.s.destroy(); this.rabbits.splice(i, 1); continue; }
      if (r.busy) continue;
      const dist = Math.hypot(r.tx - hx, r.ty - hy);
      if (dist < 3.5) r.hops = Math.floor(rnd(4, 7)); // startled: run away
      if (r.hops > 0) {
        const away = Math.abs(r.tx - hx) > Math.abs(r.ty - hy) ? [[Math.sign(r.tx - hx) || 1, 0], [0, Math.random() < 0.5 ? 1 : -1]] : [[0, Math.sign(r.ty - hy) || 1], [Math.random() < 0.5 ? 1 : -1, 0]];
        const step = away.find(([dx, dy]) => canStep(this.world, r.tx, r.ty, r.tx + dx, r.ty + dy));
        if (!step) { r.hops = 0; continue; }
        this.hop(r, step[0], step[1], 170);
        r.hops--;
      } else if (time > r.next) {
        r.next = time + rnd(900, 3500);
        if (Math.random() < 0.35) {
          const [dx, dy] = pickOne([[1, 0], [-1, 0], [0, 1], [0, -1]]);
          if (canStep(this.world, r.tx, r.ty, r.tx + dx, r.ty + dy)) this.hop(r, dx, dy, 260);
        } else {
          r.s.setFrame(1); // ear twitch
          this.scene.time.delayedCall(220, () => r.s.active && r.s.setFrame(0));
        }
      }
    }
  }

  // ---------------------------------------------------------------- sun rays
  /** By day, faint shafts of sunlight slant down between the trees of a wood, then fade again. */
  private updateRays(time: number): void {
    const hour = (this.dayNight?.minutes ?? 600) / 60;
    const day = (this.dayNight?.darkness ?? 0) < 0.15 && hour > 7 && hour < 18.5;
    if (!day || time < this.nextRay || this.rays.length >= 4) return;
    this.nextRay = time + rnd(1500, 4000);
    for (let attempt = 0; attempt < 8; attempt++) {
      const { tx, ty } = this.randomTileInView(-24);
      if (biomeAt(this.world, tx, ty) !== Biome.Forest) continue;
      const d = decoAt(this.world, tx, ty);
      if (d === Deco.None || d === Deco.Fern || d === Deco.TallGrass) continue;
      const morning = sunPhase(hour) <= 1;
      const img = this.scene.add.image(toPx(tx + 0.5), toPx(ty) - 50 * ART, 'ray').setDepth(21).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0).setFlipX(morning);
      const peak = rnd(0.32, 0.46);
      this.rays.push(img);
      this.scene.tweens.add({
        targets: img, alpha: peak, duration: rnd(2500, 4000), yoyo: true, hold: rnd(2000, 5000),
        onComplete: () => { const k = this.rays.indexOf(img); if (k >= 0) this.rays.splice(k, 1); img.destroy(); },
      });
      break;
    }
  }

  // ---------------------------------------------------------------- deer
  /** A few deer graze in open country, wander a little and bolt when the hero comes close. */
  private updateDeer(time: number): void {
    const h = this.hero();
    const hx = fromPx(h.x), hy = fromPx(h.y);
    for (let attempt = 0; attempt < 6 && !this.deer.length && time > this.nextDeer; attempt++) {
      if (attempt === 5) this.nextDeer = time + rnd(4000, 9000);
      const { tx, ty } = this.randomTileInView(-16);
      const b = biomeAt(this.world, tx, ty);
      let quiet = true;
      for (let dy = -4; dy <= 4 && quiet; dy++) for (let dx = -4; dx <= 4; dx++) if (this.world.paving[(ty + dy) * this.world.size + tx + dx]) { quiet = false; break; }
      if (quiet && Math.hypot(tx - hx, ty - hy) > 6 && isWalkable(this.world, tx, ty) && (b === Biome.Grass || b === Biome.Forest || b === Biome.Hills)) {
        const n = 1 + Math.floor(Math.random() * 3);
        for (let k = 0; k < n; k++) {
          const ox = tx + (k ? Math.floor(rnd(-2, 3)) : 0), oy = ty + (k ? Math.floor(rnd(-1, 2)) : 0);
          if (!isWalkable(this.world, ox, oy)) continue;
          const key = k === 0 && Math.random() < 0.7 ? 'deer-stag' : 'deer-doe';
          const s = this.scene.add.sprite(toPx(ox + 0.5), toPx(oy + 0.5), key, Math.random() < 0.5 ? 1 : 0).setOrigin(0.5, 0.8).setDepth(D_ACTOR).setFlipX(Math.random() < 0.5).setAlpha(0);
          const sh = this.scene.add.image(s.x, s.y + 1, 'footshadow').setDepth(5).setScale(1.6, 1).setAlpha(0);
          this.scene.tweens.add({ targets: [s, sh], alpha: 1, duration: 700 });
          this.deer.push({ s, sh, tx: ox, ty: oy, busy: false, next: time + rnd(800, 4000), flee: 0 });
        }
        this.nextDeer = time + rnd(15000, 30000); // after this herd leaves, a while before the next
      }
    }
    for (let i = this.deer.length - 1; i >= 0; i--) {
      const d = this.deer[i];
      const gone = () => { this.scene.tweens.killTweensOf(d.s); this.scene.tweens.killTweensOf(d.sh); d.s.destroy(); d.sh.destroy(); this.deer.splice(i, 1); };
      if (!d.s.active || this.outside(d.s.x, d.s.y, 120)) { gone(); continue; }
      if (d.busy) continue;
      // startled: the whole herd runs off
      if (!d.flee && Math.hypot(d.tx - hx, d.ty - hy) < 4) for (const o of this.deer) o.flee = o.flee || 8;
      if (d.flee) {
        const ax = Math.sign(d.tx - hx) || 1, ay = Math.sign(d.ty - hy) || 1;
        const steps: [number, number][] = Math.abs(d.tx - hx) > Math.abs(d.ty - hy) ? [[ax, 0], [0, ay], [0, -ay]] : [[0, ay], [ax, 0], [-ax, 0]];
        const st = steps.find(([dx, dy]) => canStep(this.world, d.tx, d.ty, d.tx + dx, d.ty + dy));
        d.flee--;
        if (!st || d.flee <= 0) {
          d.busy = true;
          this.scene.tweens.add({ targets: [d.s, d.sh], alpha: 0, duration: 400, onComplete: () => { const k = this.deer.indexOf(d); if (k >= 0) { d.s.destroy(); d.sh.destroy(); this.deer.splice(k, 1); } } });
          continue;
        }
        this.walkDeer(d, st[0], st[1], 150);
      } else if (time > d.next) {
        d.next = time + rnd(1500, 5000);
        const roll = Math.random();
        if (roll < 0.3) {
          const [dx, dy] = pickOne([[1, 0], [-1, 0], [0, 1], [0, -1]]);
          if (canStep(this.world, d.tx, d.ty, d.tx + dx, d.ty + dy)) this.walkDeer(d, dx, dy, 700);
        } else d.s.setFrame(roll < 0.7 ? 1 : 0); // graze, or lift the head and look around
      }
    }
  }

  private walkDeer(d: Deer, dx: number, dy: number, ms: number): void {
    d.busy = true;
    d.tx += dx; d.ty += dy;
    if (dx) d.s.setFlipX(dx < 0);
    let f = 0;
    this.scene.tweens.add({
      targets: d.s, x: toPx(d.tx + 0.5), y: toPx(d.ty + 0.5), duration: ms,
      onUpdate: (tw) => { if (!d.s.active) return; const nf = tw.progress < 0.5 ? 2 : 3; if (nf !== f) { f = nf; d.s.setFrame(nf); } d.sh.setPosition(d.s.x, d.s.y + 1); },
      onComplete: () => { d.busy = false; if (d.s.active) { d.s.setFrame(0); d.sh.setPosition(d.s.x, d.s.y + 1); } },
    });
  }

  private hop(r: Rabbit, dx: number, dy: number, ms: number): void {
    r.busy = true;
    r.tx += dx; r.ty += dy;
    if (dx) r.s.setFlipX(dx < 0);
    r.s.setFrame(2);
    this.scene.tweens.add({
      targets: r.s, x: toPx(r.tx + 0.5), y: toPx(r.ty + 0.625), duration: ms,
      onUpdate: (tw) => { if (r.s.active) r.s.setFrame(tw.progress < 0.5 ? 2 : 3); },
      onComplete: () => { r.busy = false; if (r.s.active) r.s.setFrame(0); },
    });
  }

  // ---------------------------------------------------------------- birds
  private updateBirds(time: number, dt: number): void {
    if (time > this.nextBirds) {
      this.nextBirds = time + rnd(7000, 15000);
      const v = this.view();
      const fromLeft = Math.random() < 0.5;
      const vx = (fromLeft ? 1 : -1) * rnd(45, 65), vy = rnd(-10, 10);
      const n = Math.floor(rnd(3, 6));
      const x0 = fromLeft ? v.x - 40 : v.right + 40, y0 = rnd(v.y + 20, v.bottom - 40);
      for (let k = 0; k < n; k++) {
        const ox = -Math.sign(vx) * (k ? Math.ceil(k / 2) * 9 : 0), oy = (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 6;
        const s = this.scene.add.sprite(x0 + ox, y0 + oy, 'bird', 0).setDepth(D_BIRD);
        s.play({ key: 'bird', frameRate: rnd(7, 9), startFrame: k % 3 });
        const sh = this.scene.add.image(s.x + 10, s.y + 46, 'birdshadow').setDepth(D_SHADOW).setAlpha(0.22);
        this.birds.push({ s, sh, vx, vy });
      }
    }
    for (let i = this.birds.length - 1; i >= 0; i--) {
      const b = this.birds[i];
      b.s.x += b.vx * dt; b.s.y += b.vy * dt;
      b.sh.setPosition(b.s.x + 10, b.s.y + 46);
      if (this.outside(b.s.x, b.s.y, 80)) { b.s.destroy(); b.sh.destroy(); this.birds.splice(i, 1); }
    }
  }

  // ---------------------------------------------------------------- clouds
  private updateClouds(dt: number): void {
    const v = this.view();
    for (const c of this.clouds) {
      c.img.x += this.wind.x * dt;
      c.img.y += this.wind.y * dt;
      const w = c.img.displayWidth, h = c.img.displayHeight;
      if (c.img.x - w / 2 > v.right + 40 || c.img.y - h / 2 > v.bottom + 40 || c.img.x + w / 2 < v.x - 260 || c.img.y + h / 2 < v.y - 200) {
        // re-enter from the upwind side
        if (Math.random() < 0.6) c.img.setPosition(v.x - w / 2 - rnd(10, 120), rnd(v.y - h / 2, v.bottom));
        else c.img.setPosition(rnd(v.x - w / 2, v.right), v.y - h / 2 - rnd(10, 60));
      }
    }
  }

  // ---------------------------------------------------------------- snow
  private updateSnow(dt: number): void {
    const h = this.hero();
    const snowy = this.biomeAtPx(h.x, h.y) === Biome.Snow || this.biomeAtPx(h.x, h.y - 64) === Biome.Snow || this.biomeAtPx(h.x, h.y + 64) === Biome.Snow;
    const v = this.view();
    const want = snowy ? Math.round((v.width * v.height) / 2600) : 0;
    while (this.flakes.length < want) {
      const big = Math.random() < 0.25;
      const s = this.scene.add.image(rnd(v.x, v.right), rnd(v.y, v.bottom), big ? 'snowbig' : 'snow').setDepth(D_WEATHER).setAlpha(0);
      this.scene.tweens.add({ targets: s, alpha: big ? 0.9 : 0.8, duration: 800 });
      this.flakes.push({ s, vx: this.wind.x * 1.5 + rnd(-4, 4), vy: big ? rnd(16, 22) : rnd(10, 16) });
    }
    for (let i = this.flakes.length - 1; i >= 0; i--) {
      const f = this.flakes[i];
      f.s.x += (f.vx + Math.sin((f.s.y + i * 13) * 0.05) * 6) * dt;
      f.s.y += f.vy * dt;
      if (this.flakes.length > want) {
        f.s.alpha -= dt;
        if (f.s.alpha <= 0) { this.scene.tweens.killTweensOf(f.s); f.s.destroy(); this.flakes.splice(i, 1); continue; }
      }
      if (f.s.y > v.bottom + 4) f.s.setPosition(rnd(v.x - 20, v.right), v.y - 4);
      if (f.s.x > v.right + 4) f.s.x = v.x - 4;
      if (f.s.x < v.x - 24) f.s.x = v.right;
    }
  }

  // ---------------------------------------------------------------- footsteps
  footstep(x: number, y: number): void {
    const b = this.biomeAtPx(x, y);
    if (b === Biome.Ford) { this.once('splash', x, y + 5, D_GROUND_FX, 10); return; }
    if (b === Biome.Sand || b === Biome.Desert || b === Biome.Hills || b === Biome.Snow) {
      const s = this.once('dust', x + rnd(-2, 2), y + 6, D_GROUND_FX + 1, 10);
      if (b === Biome.Snow) s?.setTint(0xffffff);
    }
  }
}
