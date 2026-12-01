import Phaser from 'phaser';
import { fromPx, toPx } from '../gfx/scale';
import { AnimalKind, animalVariants, buildAnimalSheet } from '../gfx/animals';
import { Look, buildCharSheet } from '../gfx/hero';
import type { RGB } from '../gfx/pixel';
import { findPath, Pt } from '../world/pathfind';
import { mulberry32 } from '../world/rng';
import { Paving, Poi, areaLoaded, VillageTrait, World, canStep, doorOf, isWalkable } from '../world/types';
import type { DayNight } from './DayNight';

/**
 * Villagers and farm animals. They appear when you come near a settlement and walk between
 * their homes, the square and their workplace; at night most of them go home.
 */

const STEP_MS = 260;
type Dir = 'down' | 'up' | 'right' | 'left';
const ROW: Record<Dir, number> = { down: 0, up: 1, right: 2, left: 3 };

interface Npc {
  s: Phaser.GameObjects.Sprite;
  sh: Phaser.GameObjects.Image;
  key: string;
  tile: Pt;
  path: Pt[];
  moving: boolean;
  wait: number;
  home: Pt;
  inside: boolean;
  facing: Dir;
}

interface Animal {
  s: Phaser.GameObjects.Sprite;
  sh: Phaser.GameObjects.Image;
  tile: Pt;
  area: Set<number>;
  wait: number;
  moving: boolean;
  speed: number;
}

interface Town {
  poi: Poi;
  doors: Pt[];
  square: Pt[];
  work: Pt[];
  npcs: Npc[];
  animals: Animal[];
}

const SKIN: RGB[] = [[244, 196, 150], [226, 172, 130], [196, 140, 100], [150, 100, 70], [250, 214, 180]];
const HAIR: RGB[] = [[124, 74, 38], [60, 40, 30], [200, 160, 90], [230, 200, 130], [150, 60, 40], [40, 34, 34], [180, 176, 170]];
const pick = <T,>(r: () => number, a: T[]): T => a[Math.floor(r() * a.length)];

function lookFor(trait: VillageTrait | 'town' | 'garrison', r: () => number): Look {
  const base = { skin: pick(r, SKIN), hair: pick(r, HAIR), boots: pick(r, [[60, 44, 40], [80, 56, 40], [40, 36, 40]] as RGB[]), longHair: r() < 0.45 };
  switch (trait) {
    case 'fishing':
      return { ...base, top: pick(r, [[60, 110, 150], [40, 70, 110], [200, 200, 190], [70, 130, 130]] as RGB[]), pants: [170, 146, 104],
        hat: r() < 0.5 ? 'souwester' : r() < 0.5 ? 'beanie' : 'none', hatColor: r() < 0.6 ? [236, 196, 50] : [50, 70, 110] };
    case 'mining':
      return { ...base, top: pick(r, [[110, 96, 86], [96, 90, 100], [130, 100, 70]] as RGB[]), pants: [70, 62, 60], boots: [40, 34, 34],
        hat: r() < 0.75 ? 'helmet' : 'none', hatColor: [226, 186, 60], longHair: false };
    case 'farming':
      return { ...base, top: pick(r, [[110, 150, 80], [236, 230, 214], [190, 80, 60], [200, 170, 110]] as RGB[]), pants: pick(r, [[70, 100, 160], [120, 90, 60]] as RGB[]),
        hat: r() < 0.7 ? 'straw' : 'none', hatColor: [226, 196, 110] };
    case 'lumber':
      return { ...base, top: pick(r, [[180, 50, 46], [150, 40, 40], [70, 110, 70]] as RGB[]), pants: [80, 70, 60],
        hat: r() < 0.6 ? 'beanie' : 'none', hatColor: pick(r, [[60, 100, 60], [120, 70, 40], [170, 50, 50]] as RGB[]) };
    case 'market':
      return { ...base, top: pick(r, [[130, 70, 160], [220, 140, 50], [50, 130, 140], [190, 60, 90]] as RGB[]), pants: pick(r, [[70, 60, 90], [110, 80, 60]] as RGB[]),
        belt: [240, 200, 80], hat: r() < 0.4 ? 'cap' : 'none', hatColor: pick(r, [[160, 50, 60], [60, 80, 140]] as RGB[]) };
    case 'garrison': {
      // soldiers in the castle colours; a few squires and stable hands
      if (r() < 0.2) return { ...base, top: pick(r, [[150, 110, 70], [110, 90, 70]] as RGB[]), pants: [80, 70, 60], hat: 'none' };
      const archer = r() < 0.3;
      return archer
        ? { ...base, top: [80, 110, 70], pants: [70, 60, 50], belt: [120, 80, 48], hat: 'beanie', hatColor: [60, 90, 56], longHair: false }
        : { ...base, top: [170, 176, 190], pants: [70, 70, 90], belt: [190, 40, 50], hat: 'guard', hatColor: [150, 154, 170], longHair: false, cape: r() < 0.5 ? [190, 40, 50] : undefined };
    }
    default: {
      const guard = r() < 0.25;
      return guard
        ? { ...base, top: [170, 176, 190], pants: [70, 70, 90], belt: [190, 40, 50], hat: 'guard', hatColor: [150, 154, 170], longHair: false, cape: [190, 40, 50] }
        : { ...base, top: pick(r, [[90, 120, 170], [170, 80, 70], [110, 150, 90], [200, 180, 140], [130, 90, 150]] as RGB[]), pants: pick(r, [[60, 70, 110], [90, 70, 50]] as RGB[]) };
    }
  }
}

export class Villagers {
  private towns = new Map<number, Town>();
  dayNight: DayNight | null = null;

  constructor(private scene: Phaser.Scene, private world: World, private hero: () => { x: number; y: number }) {}

  // ---------------------------------------------------------------- textures
  private charTexture(key: string, look: Look): void {
    if (this.scene.textures.exists(key)) return;
    const tex = this.scene.textures.addCanvas(key, buildCharSheet(look))!;
    for (let i = 0; i < 12; i++) tex.add(i, 0, i * 16, 0, 16, 16);
    for (const d of Object.keys(ROW) as Dir[]) {
      const r = ROW[d] * 3;
      this.scene.anims.create({ key: `${key}-${d}`, frames: [r + 1, r, r + 2, r].map((f) => ({ key, frame: f })), frameRate: 8, repeat: -1 });
    }
  }

  private animalTexture(kind: AnimalKind, variant: number): string {
    const key = `ani-${kind}-${variant}`;
    if (this.scene.textures.exists(key)) return key;
    const c = buildAnimalSheet(kind, variant);
    const tex = this.scene.textures.addCanvas(key, c)!;
    const fw = c.width / 2;
    tex.add(0, 0, 0, 0, fw, c.height);
    tex.add(1, 0, fw, 0, fw, c.height);
    this.scene.anims.create({ key: `${key}-walk`, frames: [0, 1].map((f) => ({ key, frame: f })), frameRate: 5, repeat: -1 });
    return key;
  }

  // ---------------------------------------------------------------- towns
  private survey(poi: Poi): Town {
    const w = this.world;
    const R = poi.radius + 4;
    const near = (x: number, y: number) => Math.abs(x - poi.x) <= R && Math.abs(y - poi.y) <= R;
    const doors: Pt[] = [], square: Pt[] = [], work: Pt[] = [];
    const homes = new Set(['house', 'inn', 'smithy', 'shop', 'chapel', 'barn', 'stable', 'sawmill', 'guardhouse']);
    for (const st of w.structures) {
      if (!near(st.x, st.y)) continue;
      if (homes.has(st.kind) && !st.ruined) {
        const d = doorOf(st);
        if (isWalkable(w, d.x, d.y)) doors.push(d);
      }
      if (['fishrack', 'nets', 'logpile', 'ore', 'minecart', 'stall', 'sawmill', 'scarecrow', 'mine', 'target', 'weaponrack', 'tent', 'wagon', 'campfire', 'banner'].includes(st.kind)) {
        for (const [dx, dy] of [[0, st.h], [-1, 0], [st.w, 0], [0, -1]]) {
          const p = { x: st.x + dx, y: st.y + dy };
          if (isWalkable(w, p.x, p.y)) { work.push(p); break; }
        }
      }
    }
    for (let y = poi.y - R; y <= poi.y + R; y++)
      for (let x = poi.x - R; x <= poi.x + R; x++) {
        const v = w.paving[y * w.size + x];
        if (v === Paving.Plaza && isWalkable(w, x, y)) square.push({ x, y });
        if ((v === Paving.Dock || v === Paving.Field || v === Paving.Rail || (v === Paving.Yard && (x + y) % 3 === 0)) && isWalkable(w, x, y)) work.push({ x, y });
      }
    return { poi, doors, square, work, npcs: [], animals: [] };
  }

  private spawnTown(poi: Poi): void {
    const t = this.survey(poi);
    this.towns.set(poi.id, t);
    const r = mulberry32(this.world.seed * 31 + poi.id * 977);
    const trait: VillageTrait | 'town' | 'garrison' = poi.kind === 'castle' ? 'garrison' : poi.kind === 'capital' ? 'town' : poi.trait ?? 'farming';
    const n = poi.kind === 'castle' ? 9 : Math.min(poi.kind === 'capital' ? 14 : 9, 3 + Math.ceil(t.doors.length / 2));
    const spots = [...t.square, ...t.work, ...t.doors];
    for (let i = 0; i < n && spots.length; i++) {
      const key = `npc-${poi.id}-${i}`;
      this.charTexture(key, lookFor(trait, r));
      const home = t.doors.length ? t.doors[i % t.doors.length] : spots[0];
      const start = spots[Math.floor(r() * spots.length)];
      const s = this.scene.add.sprite(toPx(start.x + 0.5), toPx(start.y + 0.5), key, 0);
      s.setAlpha(0);
      this.scene.tweens.add({ targets: s, alpha: 1, duration: 600 });
      const sh = this.scene.add.image(s.x, s.y + 7, 'footshadow').setDepth(5);
      t.npcs.push({ s, sh, key, tile: { ...start }, path: [], moving: false, wait: r() * 3000, home, inside: false, facing: 'down' });
    }
    this.spawnAnimals(t, r);
  }

  private spawnAnimals(t: Town, r: () => number): void {
    const w = this.world, R = t.poi.radius + 10;
    const seen = new Set<number>();
    for (let y = t.poi.y - R; y <= t.poi.y + R; y++)
      for (let x = t.poi.x - R; x <= t.poi.x + R; x++) {
        const i = y * w.size + x;
        if (seen.has(i) || w.paving[i] !== Paving.Pasture) continue;
        // one pasture = one connected patch
        const area = new Set<number>([i]);
        const st = [i];
        while (st.length) {
          const c = st.pop()!;
          for (const d of [1, -1, w.size, -w.size]) if (!area.has(c + d) && w.paving[c + d] === Paving.Pasture) { area.add(c + d); st.push(c + d); }
        }
        area.forEach((a) => seen.add(a));
        const kind = pick(r, ['cow', 'sheep', 'sheep', 'pig', 'horse'] as AnimalKind[]);
        const tiles = [...area];
        for (let k = 0; k < Math.min(4, 1 + Math.floor(tiles.length / 7)); k++) {
          const tile = tiles[Math.floor(r() * tiles.length)];
          this.addAnimal(t, kind, Math.floor(r() * animalVariants(kind)), { x: tile % w.size, y: Math.floor(tile / w.size) }, area, 700);
        }
      }
    // chickens peck around farm and market houses
    if (t.poi.trait === 'farming' || t.poi.trait === 'market' || (t.poi.trait === 'fishing' && r() < 0.5)) {
      for (let k = 0; k < Math.min(6, t.doors.length); k++) {
        const d = t.doors[Math.floor(r() * t.doors.length)];
        const area = new Set<number>();
        for (let y = d.y - 2; y <= d.y + 3; y++) for (let x = d.x - 3; x <= d.x + 3; x++) if (isWalkable(w, x, y)) area.add(y * w.size + x);
        this.addAnimal(t, 'chicken', Math.floor(r() * 2), d, area, 220);
      }
    }
  }

  private addAnimal(t: Town, kind: AnimalKind, variant: number, tile: Pt, area: Set<number>, speed: number): void {
    const key = this.animalTexture(kind, variant);
    const s = this.scene.add.sprite(toPx(tile.x + 0.5), toPx(tile.y + 0.625), key, 0).setOrigin(0.5, 0.85).setFlipX(Math.random() < 0.5);
    const sh = this.scene.add.image(s.x, s.y + 1, 'footshadow').setDepth(5).setScale(kind === 'chicken' ? 0.6 : 1.2, 1);
    t.animals.push({ s, sh, tile: { ...tile }, area, wait: Math.random() * 3000, moving: false, speed });
  }

  private despawnTown(id: number): void {
    const t = this.towns.get(id);
    if (!t) return;
    // stop running tweens first: their callbacks would touch destroyed sprites
    for (const o of [...t.npcs.map((n) => n.s), ...t.animals.map((a) => a.s)]) { this.scene.tweens.killTweensOf(o); o.destroy(); }
    for (const o of [...t.npcs.map((n) => n.sh), ...t.animals.map((a) => a.sh)]) o.destroy();
    this.towns.delete(id);
  }

  // ---------------------------------------------------------------- update
  update(dtMs: number): void {
    const h = this.hero();
    const hx = fromPx(h.x), hy = fromPx(h.y);
    for (const poi of this.world.pois) {
      if (poi.kind !== 'village' && poi.kind !== 'port' && poi.kind !== 'capital' && poi.kind !== 'castle') continue;
      const d = Math.hypot(poi.x - hx, poi.y - hy);
      // (only once the town's part of the saved map is in memory, or it would look empty)
      if (d < 42 && !this.towns.has(poi.id) && areaLoaded(this.world, poi.x - poi.radius - 6, poi.y - poi.radius - 6, poi.x + poi.radius + 6, poi.y + poi.radius + 6)) this.spawnTown(poi);
      else if (d > 60 && this.towns.has(poi.id)) this.despawnTown(poi.id);
    }
    const night = (this.dayNight?.darkness ?? 0) > 0.6;
    for (const t of this.towns.values()) {
      t.npcs.forEach((n, i) => this.updateNpc(t, n, dtMs, night && i % 3 !== 0));
      for (const a of t.animals) this.updateAnimal(a, dtMs);
    }
  }

  private updateNpc(t: Town, n: Npc, dtMs: number, goHome: boolean): void {
    n.s.setDepth(10 + (n.s.y + n.s.displayHeight * (1 - n.s.originY)) / 100000); // by the feet
    n.sh.setPosition(n.s.x + 1, n.s.y + 7).setAlpha(n.s.alpha);
    if (n.inside) {
      // come back out in the morning
      if (!goHome) { n.inside = false; this.scene.tweens.add({ targets: n.s, alpha: 1, duration: 500 }); n.wait = 500; }
      return;
    }
    if (n.moving) return;
    if (n.path.length) { this.step(n); return; }
    n.wait -= dtMs;
    if (n.wait > 0) return;
    if (goHome) {
      if (n.tile.x === n.home.x && n.tile.y === n.home.y) {
        n.inside = true;
        this.scene.tweens.add({ targets: n.s, alpha: 0, duration: 400 });
        return;
      }
      n.path = findPath(this.world, n.tile, n.home, 2500) ?? [];
      n.wait = 1000;
      return;
    }
    const roll = Math.random();
    const list = roll < 0.4 ? t.square : roll < 0.75 ? t.work : t.doors;
    const goal = (list.length ? list : t.square.length ? t.square : t.doors)[Math.floor(Math.random() * Math.max(1, list.length))];
    if (goal) n.path = findPath(this.world, n.tile, goal, 2500) ?? [];
    n.wait = 1500 + Math.random() * 5000;
    if (!n.path.length && n.s.active) { n.s.anims.stop(); n.s.setFrame(ROW[n.facing] * 3); }
  }

  private step(n: Npc): void {
    const next = n.path[0];
    if (!canStep(this.world, n.tile.x, n.tile.y, next.x, next.y)) { n.path = []; return; }
    n.path.shift();
    const dir: Dir = next.x > n.tile.x ? 'right' : next.x < n.tile.x ? 'left' : next.y > n.tile.y ? 'down' : 'up';
    n.facing = dir;
    n.moving = true;
    n.s.anims.play(`${n.key}-${dir}`, true);
    this.scene.tweens.add({
      targets: n.s, x: toPx(next.x + 0.5), y: toPx(next.y + 0.5), duration: STEP_MS,
      onComplete: () => {
        n.tile = next;
        n.moving = false;
        if (!n.s.active) return;
        if (!n.path.length) { n.s.anims.stop(); n.s.setFrame(ROW[n.facing] * 3); }
      },
    });
  }

  private updateAnimal(a: Animal, dtMs: number): void {
    a.s.setDepth(10 + (a.s.y + a.s.displayHeight * (1 - a.s.originY)) / 100000); // by the feet
    a.sh.setPosition(a.s.x + 1, a.s.y + 1);
    if (a.moving) return;
    a.wait -= dtMs;
    if (a.wait > 0) return;
    a.wait = a.speed < 300 ? 300 + Math.random() * 1500 : 1500 + Math.random() * 5000;
    const w = this.world;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].sort(() => Math.random() - 0.5);
    for (const [dx, dy] of dirs) {
      const nx = a.tile.x + dx, ny = a.tile.y + dy;
      if (!a.area.has(ny * w.size + nx) || !isWalkable(w, nx, ny)) continue;
      if (dx) a.s.setFlipX(dx < 0);
      a.moving = true;
      a.s.anims.play(`${a.s.texture.key}-walk`, true);
      this.scene.tweens.add({
        targets: a.s, x: toPx(nx + 0.5 + (Math.random() * 4 - 2) / 16), y: toPx(ny + 0.625), duration: a.speed,
        onComplete: () => { a.tile = { x: nx, y: ny }; a.moving = false; if (a.s.active) { a.s.anims.stop(); a.s.setFrame(0); } },
      });
      return;
    }
    // chickens peck when they cannot move
    if (a.speed < 300) { a.s.setFrame(1); this.scene.time.delayedCall(200, () => a.s.active && a.s.setFrame(0)); }
  }
}
