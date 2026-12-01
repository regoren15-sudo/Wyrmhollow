import { NameGen } from './names';
import { FenceEnd, Kind as ArchKind, Model, Style, TRADE_LOOK, design, place, propModel, snapAngle } from './arch';
import { P2, arcDist, inside as insideOutline, perimeter, radialOutline, resample } from './curves';
import { Noise2D } from './noise';
import { hash2, mulberry32 } from './rng';
import { Biome, Deco, Paving, Poi, PoiKind, Region, STAKE_FALLEN, STAKE_LEAN, STAKE_TALL, StakeKind, Structure, StructureKind, Trade, VillageTrait, World, canStep8, isBlockingDeco, isWalkable as isWalkableTile, isWaterBiome } from './types';

const pick = <T,>(r: () => number, a: T[]): T => a[Math.floor(r() * a.length)];

/**
 * Places points of interest (settlements, castles, ruins, caves...) and links the settlements with roads.
 * Runs inside world generation, so it must stay deterministic: only the seeded rng / hashes are used.
 */

type Pt = { x: number; y: number };

const SETTLED: PoiKind[] = ['capital', 'village', 'port', 'castle'];

/** What a household does, shown by its yard: a few props in order of importance and maybe a shed or washing line. */
type Job = { props: StructureKind[]; big?: StructureKind };
const QUIET: Job = { props: [] };
const JOBS: Record<VillageTrait, Job[]> = {
  farming: [
    { props: ['hay', 'wheelbarrow', 'tools'], big: 'shed' }, { props: ['beehive', 'beehive', 'flowers'] }, { props: ['coop', 'barrel'] },
    { props: ['woodpile', 'chopblock'], big: 'shed' }, { props: ['barrel'], big: 'laundry' }, { props: ['bench', 'flowers'] }, QUIET, QUIET,
  ],
  fishing: [
    { props: ['nets', 'barrel', 'crate'] }, { props: ['barrel', 'crate', 'tools'], big: 'shed' }, { props: ['woodpile'], big: 'laundry' },
    { props: ['bench', 'flowers'] }, QUIET, QUIET,
  ],
  lumber: [
    { props: ['woodpile', 'chopblock', 'tools'], big: 'shed' }, { props: ['woodpile', 'woodpile', 'wheelbarrow'] }, { props: ['barrel'], big: 'laundry' },
    { props: ['bench'] }, QUIET, QUIET,
  ],
  mining: [
    { props: ['ore', 'wheelbarrow', 'tools'] }, { props: ['crate', 'barrel', 'crate'], big: 'shed' }, { props: ['woodpile'], big: 'laundry' }, QUIET, QUIET,
  ],
  market: [
    { props: ['crate', 'barrel', 'crate'], big: 'shed' }, { props: ['flowers', 'beehive', 'bench'] }, { props: ['barrel', 'flowers'], big: 'laundry' },
    { props: ['bench', 'flowers'] }, QUIET, QUIET,
  ],
};
/** Workplaces get the clutter of their trade. */
const WORKPLACE: Partial<Record<StructureKind, Job>> = {
  inn: { props: ['barrel', 'barrel', 'crate', 'bench'] },
  smithy: { props: ['woodpile', 'barrel', 'tools'] },
  shop: { props: ['crate', 'barrel', 'crate'] },
  barn: { props: ['hay', 'hay', 'wheelbarrow'], big: 'cart' },
  stable: { props: ['hay', 'barrel', 'tools'] },
  chapel: { props: ['flowers', 'bench'] },
};

export function buildFeatures(w: World, addRamp: (a: number, b: number) => void): void {
  const f = new Features(w, addRamp);
  f.run();
  // the smaller structures get 3D models too, so they share the buildings' projection and light,
  // turned the way their purpose and surroundings suggest
  orientProps(w, w.structures.filter((st) => !st.model));
  fenceModels(w);
}

const FENCES = new Set<string>(['fence', 'fencev', 'gate']);

/**
 * Fences as one connected system: every run looks at the tiles beyond its two ends and is built to
 * join the run or gate there (corners, T-joints, straight continuations), or to end with a post.
 * Gates turn to the line of fence they sit in. Call again after fences were added or removed.
 */
export function fenceModels(w: World, only?: Structure[]): void {
  const at = new Map<number, 'h' | 'v' | 'gate'>();
  for (const st of w.structures) {
    if (!FENCES.has(st.kind)) continue;
    for (let y = st.y; y < st.y + st.h; y++) for (let x = st.x; x < st.x + st.w; x++) {
      const k = y * w.size + x;
      if (st.kind === 'gate') at.set(k, 'gate'); else if (!at.has(k)) at.set(k, st.kind === 'fence' ? 'h' : 'v');
    }
  }
  const end = (x: number, y: number): FenceEnd => {
    if (x < 0 || y < 0 || x >= w.size || y >= w.size) return 'open';
    const t = at.get(y * w.size + x);
    return t === 'gate' ? 'gate' : t ? 'join' : 'open';
  };
  for (const st of only ?? w.structures) {
    if (!FENCES.has(st.kind)) continue;
    let m: Model | null;
    if (st.kind === 'gate') {
      const h = at.get(st.y * w.size + st.x - 1) || at.get(st.y * w.size + st.x + 1);
      const v = at.get((st.y - 1) * w.size + st.x) || at.get((st.y + 1) * w.size + st.x);
      m = propModel('gate', 1, 1, 0, st.theme, 0, [1, 1], { vertical: !h && !!v });
    } else if (st.kind === 'fence') {
      // where a run going up or down meets this one, its post is the shared corner post
      const corners: number[] = [];
      for (let k = 0; k < st.w; k++) if (at.has((st.y - 1) * w.size + st.x + k) || at.has((st.y + 1) * w.size + st.x + k)) corners.push(k);
      m = propModel('fence', st.w, st.h, 0, st.theme, 0, [st.w, st.h], { ends: [end(st.x - 1, st.y), end(st.x + st.w, st.y)], corners });
      if (m) m.seed = (m.seed ^ Math.imul(corners.reduce((h, k) => h * 31 + k + 1, 7), 40503)) >>> 0;
    } else {
      const corners: number[] = [];
      for (let k = 0; k < st.h; k++) if (at.has((st.y + k) * w.size + st.x - 1) || at.has((st.y + k) * w.size + st.x + 1)) corners.push(k);
      m = propModel('fencev', st.w, st.h, 0, st.theme, 0, [st.w, st.h], { ends: [end(st.x, st.y - 1), end(st.x, st.y + st.h)], corners });
      if (m) m.seed = (m.seed ^ Math.imul(corners.reduce((h, k) => h * 31 + k + 1, 7), 40503)) >>> 0;
    }
    // runs with other ends look different: their sprites must not share a cache entry
    if (m) { m.seed = (m.seed ^ Math.imul(endCode(st, end, at, w), 2654435761)) >>> 0; st.model = m; }
  }
}

function endCode(st: Structure, end: (x: number, y: number) => FenceEnd, at: Map<number, string>, w: World): number {
  const k = (e: FenceEnd) => (e === 'open' ? 1 : e === 'gate' ? 2 : 3);
  if (st.kind === 'gate') return 7 + (at.get(st.y * w.size + st.x - 1) || at.get(st.y * w.size + st.x + 1) ? 1 : 0);
  return st.kind === 'fence' ? k(end(st.x - 1, st.y)) * 4 + k(end(st.x + st.w, st.y)) : 16 + k(end(st.x, st.y - 1)) * 4 + k(end(st.x, st.y + st.h));
}

/** Pieces that get a turned 3D model from propModel (buildings have their own designs). */
export const TURNED_PROPS = new Set<string>(['tent', 'commandtent', 'stall', 'leanto', 'shed', 'lookout', 'watchtower', 'gatearch', 'table', 'logseat',
  'workbench', 'hiderack', 'meatrack', 'weaponrack', 'cage', 'banner']);

/**
 * Turn small structures to face what they are for: camp gear the fire, a camp gate out of the camp,
 * towers the inside of their walls, stalls the middle of the square, tents of a war camp its fire;
 * otherwise the nearest way. Wide pieces stay roughly along their footprint. Others keep the front view.
 * Gives each structure its prop model (or rebuilds it turned); returns how many were turned.
 */
export function orientProps(w: World, list: Structure[]): number {
  const fires = w.structures.filter((q) => q.kind === 'campfire' || q.kind === 'bonfire');
  let turned = 0;
  for (const st of list) {
    let angle = 0;
    if (TURNED_PROPS.has(st.kind)) {
      const cx = st.x + st.w / 2, cy = st.y + st.h / 2;
      const near = (q: { x: number; y: number }) => Math.hypot(q.x - cx, q.y - cy);
      const place = w.pois.filter((p) => near(p) <= p.radius + 6).sort((a, b) => near(a) - near(b))[0];
      const fire = fires.filter((f) => near({ x: f.x + 0.5, y: f.y + 0.5 }) < 9).sort((a, b) => near(a) - near(b))[0];
      let to: { x: number; y: number } | null = null, away = false;
      if (place?.kind === 'camp') { to = { x: place.x + 0.5, y: place.y + 0.5 }; away = st.kind === 'gatearch'; }
      else if (fire && st.kind !== 'stall' && st.kind !== 'watchtower') to = { x: fire.x + 0.5, y: fire.y + 0.5 };
      else if (place) to = { x: place.x + 0.5, y: place.y + 0.5 };
      if (!to) {
        // the nearest road, path or square
        let bd = 7;
        for (let y = Math.floor(cy) - 6; y <= cy + 6; y++) for (let x = Math.floor(cx) - 6; x <= cx + 6; x++) {
          if (x < 0 || y < 0 || x >= w.size || y >= w.size) continue;
          const pv = w.paving[y * w.size + x];
          if ((pv === Paving.Road || pv === Paving.Path || pv === Paving.Plaza) && near({ x: x + 0.5, y: y + 0.5 }) < bd) { bd = near({ x: x + 0.5, y: y + 0.5 }); to = { x: x + 0.5, y: y + 0.5 }; }
        }
      }
      if (to && near(to) > 0.6) {
        // the front (south side at angle 0) looks at the target
        let a = Math.atan2(to.y - cy, to.x - cx) - Math.PI / 2 + (away ? Math.PI : 0);
        a = Math.atan2(Math.sin(a), Math.cos(a));
        if (st.w !== st.h) {
          // a wide footprint keeps its long side across: at most 30° off the box, maybe turned round
          const base = st.w > st.h ? (Math.abs(a) <= Math.PI / 2 ? 0 : Math.PI) : (a >= 0 ? Math.PI / 2 : -Math.PI / 2);
          const off = Math.atan2(Math.sin(a - base), Math.cos(a - base));
          a = base + Math.max(-Math.PI / 6, Math.min(Math.PI / 6, off));
        }
        angle = snapAngle(a);
      }
    }
    if ((!TURNED_PROPS.has(st.kind) && st.model) || FENCES.has(st.kind)) continue;
    // pieces built along x stand in a tall footprint turned a quarter round
    const tall = st.h > st.w && Math.abs(Math.sin(angle)) > 0.5;
    const m = tall ? propModel(st.kind, st.h, st.w, st.variant % 6, st.theme, angle, [st.w, st.h]) : propModel(st.kind, st.w, st.h, st.variant % 6, st.theme, angle);
    if (m) { st.model = m; if (angle) turned++; }
  }
  return turned;
}

class Features {
  private size: number;
  private rnd: () => number;
  private names: NameGen;
  private mainland: Uint8Array;
  private endpoints = new Map<number, Pt>(); // poi id -> where roads should arrive
  // A* buffers reused between road searches (stamp marks which entries are current)
  private g!: Float32Array;
  private came!: Int32Array;
  private stamp!: Uint32Array;
  private search = 0;
  private wander!: Noise2D;
  /** building style used by put() for the settlement being built */
  private theme = 'meadow';

  constructor(private w: World, private addRamp: (a: number, b: number) => void, seed = w.seed) {
    this.size = w.size;
    this.rnd = mulberry32(seed ^ 0x51ab1e);
    this.names = new NameGen(mulberry32(seed ^ 0x7a3e));
    this.mainland = new Uint8Array(this.size * this.size);
    this.taken = new Uint8Array(this.size * this.size);
  }

  // ------------------------------------------------------------------ helpers
  private i(x: number, y: number) { return y * this.size + x; }
  private inb(x: number, y: number, m = 0) { return x >= m && y >= m && x < this.size - m && y < this.size - m; }
  private b(x: number, y: number) { return this.w.biome[this.i(x, y)]; }
  private lv(x: number, y: number) { return this.w.level[this.i(x, y)]; }

  /** Square area of solid, flat, buildable ground around (cx, cy). */
  private flat(cx: number, cy: number, r: number, allowed: Biome[]): boolean {
    if (!this.inb(cx, cy, r + 4)) return false;
    const L = this.lv(cx, cy);
    for (let y = cy - r; y <= cy + r; y++)
      for (let x = cx - r; x <= cx + r; x++) {
        const i = this.i(x, y);
        if (!this.mainland[i] || this.w.level[i] !== L || this.w.paving[i] || this.w.solid[i]) return false;
        if (!allowed.includes(this.w.biome[i])) return false;
      }
    return true;
  }

  private farFromPois(x: number, y: number, d: number, kinds?: PoiKind[]): boolean {
    return this.w.pois.every((p) => (kinds && !kinds.includes(p.kind)) || Math.hypot(p.x - x, p.y - y) >= d);
  }

  private clear(cx: number, cy: number, r: number): void {
    for (let y = cy - r; y <= cy + r; y++)
      for (let x = cx - r; x <= cx + r; x++)
        if (this.inb(x, y) && this.w.deco[this.i(x, y)] !== Deco.Peak) this.w.deco[this.i(x, y)] = Deco.None;
  }

  private put(kind: StructureKind, x: number, y: number, wdt: number, hgt: number, solid = true, variant = Math.floor(this.rnd() * 8)): Structure {
    const s: Structure = { kind, x, y, w: wdt, h: hgt, variant, theme: this.theme };
    this.w.structures.push(s);
    for (let yy = y; yy < y + hgt; yy++)
      for (let xx = x; xx < x + wdt; xx++) {
        const i = this.i(xx, yy);
        if (this.w.deco[i] !== Deco.Peak) this.w.deco[i] = Deco.None;
        if (solid) this.w.solid[i] = 1;
      }
    return s;
  }

  /** Can a w*h footprint go here (flat, free, same level)? */
  /** Tiles covered by a building's sprite box (its sprite may overhang its solid walls). */
  private taken!: Uint8Array;

  private fits(x: number, y: number, wdt: number, hgt: number, L: number): boolean {
    for (let yy = y; yy < y + hgt; yy++)
      for (let xx = x; xx < x + wdt; xx++) {
        if (!this.inb(xx, yy, 2)) return false;
        const i = this.i(xx, yy);
        const bb = this.w.biome[i];
        if (isWaterBiome(bb) || bb === Biome.Ford || bb === Biome.Mountain || this.w.solid[i] || this.taken[i] || this.w.paving[i] || this.w.level[i] !== L) return false;
      }
    return true;
  }

  private addPoi(kind: PoiKind, x: number, y: number, radius: number): Poi {
    const p: Poi = { id: this.w.pois.reduce((m, q) => Math.max(m, q.id + 1), 0), kind, name: this.names.name(kind), x, y, radius };
    this.w.pois.push(p);
    return p;
  }

  /** Candidate tiles on a jittered grid, in a seed-dependent order. */
  private candidates(step: number, salt: number): Pt[] {
    const out: { p: Pt; k: number }[] = [];
    for (let y = step; y < this.size - step; y += step)
      for (let x = step; x < this.size - step; x += step) {
        const jx = Math.floor(hash2(x, y, this.w.seed, salt) * step), jy = Math.floor(hash2(y, x, this.w.seed, salt + 1) * step);
        out.push({ p: { x: x + jx, y: y + jy }, k: hash2(x, y, this.w.seed, salt + 2) });
      }
    out.sort((a, b) => a.k - b.k);
    return out.map((o) => o.p);
  }

  // ------------------------------------------------------------------ main
  run(): void {
    const c = this.size >> 1;
    // the start village sits near the middle of the continent
    const startSpot = this.findNear(c, c, 4, [Biome.Grass, Biome.Forest]);
    if (!startSpot) return;
    this.computeMainland(startSpot);
    const start = this.village(startSpot.x, startSpot.y, 'village', true)!;
    // the hero starts on open ground on the square, never inside a building
    this.w.start = { x: start.x, y: start.y + 2 };
    for (let d = 0; d < 6; d++) {
      const c = [[0, 2], [1, 2], [-1, 2], [0, 1], [2, 0], [-2, 0], [0, 3], [2, 2], [-2, 2]].map(([dx, dy]) => ({ x: start.x + dx * (1 + d), y: start.y + dy * (1 + d) }))
        .find((q) => !this.w.solid[this.i(q.x, q.y)] && !this.taken[this.i(q.x, q.y)] && this.w.level[this.i(q.x, q.y)] === this.lv(start.x, start.y));
      if (c) { this.w.start = c; break; }
    }

    // capital: the best flat spot 50+ tiles away
    for (const p of this.candidates(6, 10)) {
      if (Math.hypot(p.x - start.x, p.y - start.y) < 90 || Math.hypot(p.x - c, p.y - c) > this.size * 0.32) continue;
      if (this.flat(p.x, p.y, 6, [Biome.Grass, Biome.Forest, Biome.Hills]) && this.capital(p.x, p.y)) break;
    }
    const villages = Math.round(this.size / 60);
    for (const p of this.candidates(5, 20)) {
      if (this.w.pois.filter((q) => q.kind === 'village').length >= villages) break;
      if (!this.farFromPois(p.x, p.y, 62)) continue;
      if (this.flat(p.x, p.y, 3, [Biome.Grass, Biome.Forest, Biome.Hills, Biome.Sand, Biome.Desert, Biome.Snow])) this.village(p.x, p.y, 'village', false);
    }
    this.ports(4);
    for (const p of this.candidates(7, 30)) {
      if (this.w.pois.filter((q) => q.kind === 'castle').length >= Math.round(this.size / 170)) break;
      if (!this.farFromPois(p.x, p.y, 55)) continue;
      if (this.lv(p.x, p.y) >= 1 && this.flat(p.x, p.y, 3, [Biome.Grass, Biome.Hills, Biome.Forest, Biome.Snow])) this.castle(p.x, p.y);
    }
    this.wild();
    this.landmarks();
    this.roads();
    this.entrances();
    this.trails();
    this.wayside();
    this.roadsideLitter();
  }

  private findNear(cx: number, cy: number, r: number, allowed: Biome[]): Pt | null {
    // mainland is not known yet: accept any flat spot, spiralling out
    this.mainland.fill(1);
    for (let d = 0; d < this.size / 2; d += 2)
      for (let a = 0; a < 48; a++) {
        const x = Math.round(cx + Math.cos((a / 48) * Math.PI * 2) * d), y = Math.round(cy + Math.sin((a / 48) * Math.PI * 2) * d);
        if (this.flat(x, y, r, allowed)) return { x, y };
      }
    return null;
  }

  /** Land reachable from the start (rivers count as crossable: roads will bridge them). */
  private computeMainland(from: Pt): void {
    this.mainland.fill(0);
    const st = [this.i(from.x, from.y)];
    this.mainland[st[0]] = 1;
    while (st.length) {
      const i = st.pop()!;
      const x = i % this.size, y = (i / this.size) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (!this.inb(xx, yy)) continue;
        const j = this.i(xx, yy);
        if (this.mainland[j]) continue;
        const bb = this.w.biome[j];
        if (bb === Biome.Deep || bb === Biome.Water || bb === Biome.Mountain) continue;
        if (Math.abs(this.w.level[j] - this.w.level[i]) > 1) continue;
        this.mainland[j] = 1;
        st.push(j);
      }
    }
  }

  // ------------------------------------------------------------------ settlements
  /** Round village square (the renderer softens its outline further). */
  private plaza(cx: number, cy: number, r: number): void {
    for (let y = cy - r; y <= cy + r; y++)
      for (let x = cx - r; x <= cx + r; x++)
        if ((x - cx) ** 2 + (y - cy) ** 2 <= (r + 0.5) ** 2 && this.fits(x, y, 1, 1, this.lv(cx, cy))) {
          this.w.paving[this.i(x, y)] = Paving.Plaza;
          this.w.deco[this.i(x, y)] = Deco.None;
        }
  }

  /** Free, same-level ground for a footprint plus a ring of `m` free tiles around it. */
  private room(x: number, y: number, wdt: number, hgt: number, L: number, m: number): boolean {
    for (let yy = y - m; yy < y + hgt + m; yy++)
      for (let xx = x - m; xx < x + wdt + m; xx++) {
        if (!this.inb(xx, yy, 3)) return false;
        const i = this.i(xx, yy);
        const inside = xx >= x && xx < x + wdt && yy >= y && yy < y + hgt;
        if (this.w.solid[i] || this.taken[i]) return false;
        if (inside && !this.fits(xx, yy, 1, 1, L)) return false;
        if (!inside && (this.w.level[i] !== L || isWaterBiome(this.w.biome[i]))) return false;
      }
    return true;
  }

  private archStyle(): Style {
    const [base, region = ''] = this.theme.split('|');
    return { base, region, snow: base === 'snow' };
  }

  /** Design a building model for this settlement's style. */
  private model(kind: StructureKind, wdt: number, hgt: number, trade?: Trade, simple = false): Model {
    const ak = (['house', 'inn', 'shop', 'smithy', 'barn', 'stable', 'chapel', 'guardhouse', 'sawmill', 'castle'].includes(kind) ? kind : 'house') as ArchKind;
    const look = trade ? TRADE_LOOK[trade] : undefined;
    const size = wdt * hgt <= 6 ? 0 : wdt * hgt <= 12 ? 1 : 2;
    return design(this.rnd, ak, this.archStyle(), { size, simple, goods: look?.goods, awning: look ? look.awning : (kind === 'shop' ? [204, 56, 52] : null), sign: look?.sign, wall: look?.wall });
  }

  /**
   * Turn a building to face a direction (world angle its front should look towards). Not every
   * angle is equally likely: many buildings line up with the grid of the village, many follow the
   * lane or square exactly, a few are turned a little or a lot more on their own.
   */
  private facing(m: Model, towards: number, jitter = 0.45): Model {
    const STEP = Math.PI / 12, QUART = Math.PI / 2;
    let a = towards;
    const roll = this.rnd();
    const nearQuart = Math.round(a / QUART) * QUART;
    if (roll < 0.42 && Math.abs(Math.atan2(Math.sin(a - nearQuart), Math.cos(a - nearQuart))) < 0.62) a = nearQuart; // squared up
    else if (roll > 1 - jitter * 0.35) a += (this.rnd() < 0.5 ? -1 : 1) * STEP * (this.rnd() < 0.35 ? 2 : 1); // its own way
    return place(m, snapAngle(a - Math.PI / 2));
  }

  /** Which way is downhill here? Buildings put their back to a rise. Null on flat ground. */
  private downhill(x: number, y: number, r = 4): number | null {
    const L = this.lv(x, y);
    let sx = 0, sy = 0, n = 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (!this.inb(x + dx, y + dy) || dx * dx + dy * dy > r * r) continue;
      if (this.lv(x + dx, y + dy) > L) { sx -= dx; sy -= dy; n++; }
    }
    return n >= 3 ? Math.atan2(sy, sx) : null;
  }

  /**
   * Place a building somewhere around (cx, cy), turned to face that centre: a free spot with a
   * margin and a free doorstep. Returns the door tile.
   */
  private building(kind: StructureKind, cx: number, cy: number, wdt: number, hgt: number, L: number, dMin: number, dMax: number, dir?: number, spread = Math.PI, trade?: Trade): Pt | null {
    const m = this.model(kind, wdt, hgt, trade);
    for (let tries = 0; tries < 150; tries++) {
      const a = dir === undefined ? this.rnd() * Math.PI * 2 : dir + (this.rnd() * 2 - 1) * spread, d = dMin + this.rnd() * (dMax - dMin);
      const px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d * 0.85;
      // face the square, unless a slope behind says otherwise
      const down = this.downhill(Math.round(px), Math.round(py));
      this.facing(m, down ?? Math.atan2(cy - py, cx - px));
      const door = this.placeAt(kind, Math.round(px - m.tw / 2), Math.round(py - m.th / 2), m, L, trade);
      if (door) return door;
    }
    return null;
  }

  /** Put a turned building exactly here if the ground, its margin and its doorstep allow it. */
  private placeAt(kind: StructureKind, bx: number, by: number, m: Model, L: number, trade?: Trade): Pt | null {
    const wdt = m.tw, hgt = m.th;
    if (!this.room(bx, by, wdt, hgt, L, 1)) return null;
    const door = { x: bx + m.door[0], y: by + m.door[1] };
    const ok = (x: number, y: number) => {
      if (!this.inb(x, y, 2)) return false;
      const pv = this.w.paving[this.i(x, y)];
      return this.fits(x, y, 1, 1, L) || ((pv === Paving.Plaza || pv === Paving.Road || pv === Paving.Path || pv === Paving.Yard) && !this.w.solid[this.i(x, y)] && !this.taken[this.i(x, y)] && this.w.level[this.i(x, y)] === L);
    };
    const inBox = door.x >= bx && door.x < bx + wdt && door.y >= by && door.y < by + hgt;
    if (!(inBox || ok(door.x, door.y))) return null;
    // one more free tile beyond the doorstep, away from the building
    const cxB = bx + wdt / 2, cyB = by + hgt / 2;
    const sx = Math.sign(Math.round(door.x + 0.5 - cxB)), sy = Math.sign(Math.round(door.y + 0.5 - cyB));
    if (!ok(door.x + (Math.abs(door.x + 0.5 - cxB) > Math.abs(door.y + 0.5 - cyB) ? sx : 0), door.y + (Math.abs(door.x + 0.5 - cxB) > Math.abs(door.y + 0.5 - cyB) ? 0 : sy))) return null;
    const st = this.put(kind, bx, by, wdt, hgt, false);
    st.model = m; st.door = door;
    for (let yy = by; yy < by + hgt; yy++) for (let xx = bx; xx < bx + wdt; xx++) this.taken[this.i(xx, yy)] = 1;
    if (trade) st.trade = trade;
    // the walls are solid where the model stands; the rest of its box stays reserved for its sprite
    m.mask.forEach((row, ty) => { for (let tx = 0; tx < row.length; tx++) if (row[tx] === '#') this.w.solid[this.i(bx + tx, by + ty)] = 1; });
    if (inBox) this.w.solid[this.i(door.x, door.y)] = 0; // the doorstep stays walkable
    this.taken[this.i(door.x, door.y)] = 1; // ...and nothing else may be put on it
    this.doors.push(door);
    if (['house', 'inn', 'smithy', 'shop', 'barn', 'stable', 'chapel'].includes(kind)) this.homes.push({ st, door });
    // many houses keep a fenced kitchen garden beside them
    if (kind === 'house' && this.rnd() < 0.35) this.kitchenGarden(st, door, L);
    // a small graveyard beside the chapel
    if (kind === 'chapel') {
      const side = this.rnd() < 0.5 ? -1 : 1;
      const gx0 = side < 0 ? bx - 5 : bx + wdt + 1;
      for (let yy = by; yy < by + hgt; yy += 2) for (let xx = gx0; xx < gx0 + 4; xx += 2) if (this.fits(xx, yy, 1, 1, L) && this.rnd() < 0.85) this.put('tombstone', xx, yy, 1, 1);
    }
    return door;
  }

  // ------------------------------------------------------------------ lanes
  /**
   * Side lanes leaving the square: grassy cart tracks that wander a little. Returns their tiles
   * (in order, starting at the square) so houses can line up along them.
   */
  private lanes(cx: number, cy: number, r: number, L: number, n: number, dir?: number): Pt[][] {
    const out: Pt[][] = [];
    const usedA: number[] = [];
    const trace = (a: number, len: number): Pt[] => {
      let fx = cx + Math.cos(a) * (r + 0.5), fy = cy + Math.sin(a) * (r + 0.5);
      let ang = a;
      const pts: Pt[] = [];
      let last: Pt | null = null;
      for (let k = 0; k < len * 2 && pts.length < len; k++) {
        fx += Math.cos(ang) * 0.7; fy += Math.sin(ang) * 0.7;
        ang += (hash2(Math.round(fx), Math.round(fy), this.w.seed, 77) - 0.5) * 0.35;
        const t = { x: Math.round(fx), y: Math.round(fy) };
        if (last && t.x === last.x && t.y === last.y) continue;
        const steps: Pt[] = [];
        if (last && t.x !== last.x && t.y !== last.y) steps.push({ x: t.x, y: last.y }); // keep it 4-connected
        steps.push(t);
        for (const q of steps) {
          const pv = this.w.paving[this.i(q.x, q.y)];
          const free = this.fits(q.x, q.y, 1, 1, L) || ((pv === Paving.Plaza || pv === Paving.Road) && !this.w.solid[this.i(q.x, q.y)]);
          if (!this.inb(q.x, q.y, 4) || !free || this.w.level[this.i(q.x, q.y)] !== L) return pts;
          pts.push(q);
        }
        last = t;
      }
      return pts;
    };
    const cand: { a: number; pts: Pt[] }[] = [];
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2 + (this.rnd() - 0.5) * 0.2;
      if (dir !== undefined && Math.cos(a - dir) > 0.6) continue; // not straight into the water
      const pts = trace(a, 9 + Math.floor(this.rnd() * 7));
      cand.push({ a, pts });
    }
    cand.sort((p, q) => q.pts.length - p.pts.length + (this.rnd() - 0.5) * 3);
    for (const c of cand) {
      if (out.length >= n || c.pts.length < 6) continue;
      if (usedA.some((u) => Math.abs(Math.atan2(Math.sin(c.a - u), Math.cos(c.a - u))) < 1.1)) continue;
      const pts = trace(c.a, c.pts.length); // re-trace: earlier lanes may have taken tiles
      if (pts.length < 6) continue;
      usedA.push(c.a);
      for (const q of pts) { const i = this.i(q.x, q.y); if (!this.w.paving[i]) this.w.paving[i] = Paving.Road; if (this.w.deco[i] !== Deco.Peak) this.w.deco[i] = Deco.None; }
      this.w.roads.push({ kind: 'track', pts: [[cx, cy], ...pts.map((q) => [q.x, q.y] as [number, number])] });
      out.push(pts);
    }
    return out;
  }

  /**
   * Line houses up along a lane on both sides, each turned to face the lane wherever it bends, so
   * the street shows fronts, sides and backs. Returns how many were placed.
   */
  private rowAngle: [number | null, number | null] = [null, null];
  private houseRow(lane: Pt[], L: number, want: number, small: boolean): number {
    let made = 0;
    this.rowAngle = [null, null];
    let k = 2;
    while (k < lane.length - 1 && made < want) {
      const p = lane[k];
      const a = lane[Math.max(0, k - 2)], b = lane[Math.min(lane.length - 1, k + 2)];
      const tl = Math.hypot(b.x - a.x, b.y - a.y) || 1, tx = (b.x - a.x) / tl, ty = (b.y - a.y) / tl;
      let step = 1;
      for (const side of this.rnd() < 0.5 ? [1, -1] : [-1, 1]) {
        if (made >= want || (side === -1 && this.rnd() < 0.35)) continue;
        const nx = -ty * side, ny = tx * side; // from the lane out to the house
        let m = this.facing(this.model('house', small ? 3 : 4, this.rnd() < 0.5 ? 2 : 3, undefined, small), Math.atan2(-ny, -nx), 0.5);
        // neighbours along a street keep to much the same line
        const prev = side > 0 ? this.rowAngle[0] : this.rowAngle[1];
        if (prev !== null && Math.abs(Math.atan2(Math.sin(m.angle - prev), Math.cos(m.angle - prev))) < 0.5 && this.rnd() < 0.7) m = place(m, prev);
        const dist = Math.abs(nx) * m.tw / 2 + Math.abs(ny) * m.th / 2 + 1.2;
        const cx = p.x + 0.5 + nx * dist, cy = p.y + 0.5 + ny * dist;
        if (this.placeAt('house', Math.round(cx - m.tw / 2), Math.round(cy - m.th / 2), m, L)) { this.rowAngle[side > 0 ? 0 : 1] = m.angle; made++; step = Math.max(step, Math.round(Math.abs(tx) * m.tw + Math.abs(ty) * m.th) + 1); }
      }
      k += step + Math.floor(this.rnd() * 2);
    }
    return made;
  }

  private doors: Pt[] = [];
  /** Buildings of the settlement being laid out, for their yards. */
  private homes: { st: Structure; door: Pt }[] = [];

  private shuffle<T>(a: T[]): T[] {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /**
   * Give every house its own surroundings: a trodden yard in front, things against the walls
   * (woodpiles, barrels, tools, beehives...), sometimes a shed or a washing line, a fence along
   * one side and a fruit tree behind.
   */
  private homesteads(L: number, trait: VillageTrait): void {
    for (const { st, door } of this.homes) {
      const bx = st.x, by = st.y, w = st.w, h = st.h;
      const keep = new Set<number>();
      for (const [dx, dy] of [[0, 0], [0, 1], [0, 2], [-1, 0], [1, 0], [-1, 1], [1, 1]]) keep.add(this.i(door.x + dx, door.y + dy));
      const ok = (x: number, y: number) => this.inb(x, y, 3) && !keep.has(this.i(x, y)) && this.fits(x, y, 1, 1, L);
      // never close a gap between two buildings
      const open = (x: number, y: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => this.w.solid[this.i(x + dx, y + dy)]).length <= 1;
      const isHouse = st.kind === 'house';
      // now and then a house stands empty and is falling apart, overgrown, with junk in the yard
      if (isHouse && this.rnd() < 0.1) {
        st.ruined = true;
        for (const [dx, dy] of [[-1, h - 1], [w, h - 1], [-1, 0], [w, 0], [0, -1], [w - 1, -1], [1, h], [w - 2, h]]) {
          const x = bx + dx, y = by + dy;
          if (ok(x, y) && open(x, y) && this.rnd() < 0.6) this.w.deco[this.i(x, y)] = this.rnd() < 0.5 ? Deco.TallGrass : Deco.Bush;
        }
        const jx = this.rnd() < 0.5 ? bx - 2 : bx + w + 1;
        if (ok(jx, by + h - 1) && open(jx, by + h - 1)) this.put(this.rnd() < 0.5 ? 'debris' : 'brokencart', jx, by + h - 1, 1, 1);
        continue;
      }
      // every household does something: its yard shows what (and some are simply quiet homes)
      const job = isHouse ? pick(this.rnd, JOBS[trait]) : WORKPLACE[st.kind] ?? { props: [] };
      if (job.big) {
        const k = job.big;
        for (const [x, y] of this.shuffle([[bx - 3, by + h - 1], [bx + w + 1, by + h - 1], [bx, by - 2], [bx + w - 2, by - 2]])) {
          if (ok(x, y) && ok(x + 1, y) && open(x, y) && open(x + 1, y)) { this.put(k, x, y, 2, 1); break; }
        }
      }
      // things against the walls: the working side of the house first
      const ring: Pt[] = [];
      for (let y = by + h - 1; y >= by; y--) ring.push({ x: bx - 1, y }, { x: bx + w, y });
      for (let x = bx; x < bx + w; x++) ring.push({ x, y: by - 1 });
      let n = 0;
      for (const c of ring) {
        if (n >= job.props.length) break;
        if (ok(c.x, c.y) && open(c.x, c.y) && this.rnd() < 0.8) { this.put(job.props[n], c.x, c.y, 1, 1); n++; }
      }
      // farming households keep hens in a little fenced yard
      if (isHouse && trait === 'farming' && this.rnd() < 0.3) this.smallYard(st, door, L);
      // fruit tree or a bush behind (quiet homes more often)
      if (this.rnd() < (job.props.length ? 0.35 : 0.7)) {
        const x = bx + Math.floor(this.rnd() * w), y = by - 2;
        if (ok(x, y) && open(x, y) && ok(x, y + 1)) this.w.deco[this.i(x, y)] = this.rnd() < 0.6 ? Deco.Tree : Deco.Bush;
      }
      // trodden yard in front (and in the inner corner of an L)
      const yard = (x: number, y: number) => {
        const i = this.i(x, y);
        if (!this.inb(x, y, 2) || this.w.solid[i] || this.w.paving[i] || this.w.level[i] !== L || isWaterBiome(this.w.biome[i]) || this.w.biome[i] === Biome.Mountain) return;
        this.w.paving[i] = Paving.Yard;
        if (this.w.deco[i] !== Deco.Peak) this.w.deco[i] = Deco.None;
      };
      for (let x = bx - 1; x <= bx + w; x++) {
        yard(x, by + h);
        if (this.rnd() < 0.6 && x > bx - 1 && x < bx + w) yard(x, by + h + 1);
      }
      for (let y = by; y < by + h; y++) for (let x = bx; x < bx + w; x++) if (!this.w.solid[this.i(x, y)]) yard(x, y);
      yard(door.x, door.y);
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, 1]]) if (this.rnd() < 0.6) yard(door.x + dx, door.y + dy);
    }
    this.homes = [];
  }

  /** Footpaths from every door to the square, a road or another path. */
  private footpaths(L: number): void {
    const R = 22;
    for (const d of this.doors) {
      const key = (x: number, y: number) => (y - d.y + R) * (2 * R + 1) + (x - d.x + R);
      const came = new Map<number, number>();
      const q: Pt[] = [d];
      came.set(key(d.x, d.y), -1);
      let goal: Pt | null = null;
      while (q.length && !goal) {
        const c = q.shift()!;
        for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
          const nx = c.x + dx, ny = c.y + dy;
          if (Math.abs(nx - d.x) > R || Math.abs(ny - d.y) > R || !this.inb(nx, ny, 2) || came.has(key(nx, ny))) continue;
          const i = this.i(nx, ny);
          const pv = this.w.paving[i];
          if (pv === Paving.Plaza || pv === Paving.Path || pv === Paving.Road) { came.set(key(nx, ny), key(c.x, c.y)); goal = { x: nx, y: ny }; break; }
          if (this.w.solid[i] || (pv && pv !== Paving.Yard) || this.w.level[i] !== L || isWaterBiome(this.w.biome[i]) || this.w.biome[i] === Biome.Mountain) continue;
          came.set(key(nx, ny), key(c.x, c.y));
          q.push({ x: nx, y: ny });
        }
      }
      if (!goal) continue;
      const line: [number, number][] = [[goal.x, goal.y]];
      for (let k = came.get(key(goal.x, goal.y))!; k !== -1 && k !== undefined; k = came.get(k)!) {
        const x = (k % (2 * R + 1)) - R + d.x, y = Math.floor(k / (2 * R + 1)) - R + d.y;
        const i = this.i(x, y);
        if (!this.w.paving[i] || this.w.paving[i] === Paving.Yard) { this.w.paving[i] = Paving.Path; this.w.deco[i] = Deco.None; }
        line.push([x, y]);
      }
      if (line.length > 1) this.w.roads.push({ kind: 'path', pts: line });
    }
    this.doors = [];
  }

  // ------------------------------------------------------------------ farmland
  /** Tiles where farm work may go: flat, free, open ground of one level (fields clear trees and rocks). */
  private arable(x: number, y: number, w: number, h: number, L: number, m = 1): boolean {
    if (!this.room(x, y, w, h, L, m)) return false;
    for (let yy = y - m; yy < y + h + m; yy++) for (let xx = x - m; xx < x + w + m; xx++) {
      const i = this.i(xx, yy), b = this.w.biome[i];
      if (b !== Biome.Grass && b !== Biome.Forest && b !== Biome.Hills) return false;
      if (this.w.ramp[i]) return false;
      const inside = xx >= x && xx < x + w && yy >= y && yy < y + h;
      if (!inside && this.w.paving[i] && this.w.paving[i] !== Paving.Path && this.w.paving[i] !== Paving.Road) return false;
    }
    return true;
  }

  /** Clear growth and stones from a rectangle (fields, yards and their edges are kept tidy). */
  private tidy(x: number, y: number, w: number, h: number): void {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (this.inb(xx, yy) && this.w.deco[this.i(xx, yy)] !== Deco.Peak) this.w.deco[this.i(xx, yy)] = Deco.None;
  }

  /**
   * A block of fields: the rectangle is divided, like real strip and block fields, into rectangles of
   * different sizes separated by narrow grass balks; each field gets its own crop when drawn.
   */
  private fieldBlock(x: number, y: number, w: number, h: number): { x: number; y: number; w: number; h: number }[] {
    const out: { x: number; y: number; w: number; h: number }[] = [];
    const gaps: [number, number, number, number][] = [];
    const split = (rx: number, ry: number, rw: number, rh: number, depth: number) => {
      const long = rw >= rh ? rw : rh;
      if (depth > 0 && long >= 8 && (long >= 11 || this.rnd() < 0.7)) {
        const cut = 3 + Math.floor(this.rnd() * (long - 7)); // both parts at least 3 wide, 1 tile balk between
        if (rw >= rh) { split(rx, ry, cut, rh, depth - 1); split(rx + cut + 1, ry, rw - cut - 1, rh, depth - 1); }
        else { split(rx, ry, rw, cut, depth - 1); split(rx, ry + cut + 1, rw, rh - cut - 1, depth - 1); }
        // the strip between two fields: a trodden path now and then, otherwise a grass balk
        if (this.rnd() < 0.5) gaps.push(rw >= rh ? [rx + cut, ry, rx + cut, ry + rh - 1] : [rx, ry + cut, rx + rw - 1, ry + cut]);
        return;
      }
      out.push({ x: rx, y: ry, w: rw, h: rh });
    };
    split(x, y, w, h, 3);
    this.tidy(x - 1, y - 1, w + 2, h + 2);
    for (const f of out) for (let yy = f.y; yy < f.y + f.h; yy++) for (let xx = f.x; xx < f.x + f.w; xx++) this.w.paving[this.i(xx, yy)] = Paving.Field;
    for (const [ax, ay, bx, by] of gaps) {
      for (let yy = ay; yy <= by; yy++) for (let xx = ax; xx <= bx; xx++) this.w.paving[this.i(xx, yy)] = Paving.Path;
      this.w.roads.push({ kind: 'path', pts: [[ax, ay], [bx, by]] });
    }
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.taken[this.i(xx, yy)] = 1;
    return out;
  }

  /**
   * A closed fence round a rectangle (the fence stands on its border tiles) with a gate in the side
   * that faces `toward`. Returns the tile just outside the gate.
   */
  private fenceRing(x0: number, y0: number, x1: number, y1: number, toward: Pt): Pt {
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const dx = toward.x - cx, dy = (toward.y - cy) * 1.2;
    const side = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'e' : 'w') : dy > 0 ? 's' : 'n';
    // the gate sits off-centre, never in a corner
    const along = side === 'n' || side === 's' ? [x0 + 1, x1 - 1] : [y0 + 1, y1 - 1];
    const g = along[0] + Math.floor(this.rnd() * (along[1] - along[0] + 1));
    const gate = side === 'n' ? { x: g, y: y0 } : side === 's' ? { x: g, y: y1 } : side === 'w' ? { x: x0, y: g } : { x: x1, y: g };
    const run = (kind: 'fence' | 'fencev', a: number, b: number, fixed: number) => {
      // a straight run, interrupted by the gate if it lies on it
      let s0 = a;
      for (let t = a; t <= b + 1; t++) {
        const isGate = t <= b && (kind === 'fence' ? gate.y === fixed && gate.x === t : gate.x === fixed && gate.y === t);
        if (isGate || t > b) {
          if (t > s0) kind === 'fence' ? this.put('fence', s0, fixed, t - s0, 1, true, 0) : this.put('fencev', fixed, s0, 1, t - s0, true, 0);
          s0 = t + 1;
        }
      }
    };
    run('fence', x0, x1, y0); run('fence', x0, x1, y1);
    run('fencev', y0 + 1, y1 - 1, x0); run('fencev', y0 + 1, y1 - 1, x1);
    this.put('gate', gate.x, gate.y, 1, 1, false, 0);
    if (!this.w.paving[this.i(gate.x, gate.y)]) this.w.paving[this.i(gate.x, gate.y)] = Paving.Yard; // trodden through the gate
    // the fence line is taken; the inside is kept by its paving (pasture, garden, yard) or by the caller
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) if (yy === y0 || yy === y1 || xx === x0 || xx === x1) this.taken[this.i(xx, yy)] = 1;
    const out = side === 'n' ? { x: gate.x, y: y0 - 1 } : side === 's' ? { x: gate.x, y: y1 + 1 } : side === 'w' ? { x: x0 - 1, y: gate.y } : { x: x1 + 1, y: gate.y };
    const inn = { x: 2 * gate.x - out.x, y: 2 * gate.y - out.y };
    // the way through the gate stays clear on both sides: nothing grows there, nothing is put there
    for (const t of [out, inn]) {
      const i = this.i(t.x, t.y);
      if (this.w.deco[i] !== Deco.Peak) this.w.deco[i] = Deco.None;
      this.taken[i] = 1;
    }
    this.doors.push(out); // a path leads to every gate
    return out;
  }

  /** The level of farm ground at a spot: the village's own or a neighbouring terrace (-1: neither). */
  private terrace(p: Pt, L: number): number {
    if (!this.inb(p.x, p.y, 3)) return -1;
    const FL = this.lv(p.x, p.y);
    return Math.abs(FL - L) <= 1 ? FL : -1;
  }

  /** A free tile inside an enclosure (its own ground may be paved) where a thing can stand. */
  private clearSpot(x: number, y: number): boolean {
    const i = this.i(x, y);
    if (this.taken[i] || this.w.solid[i]) return false;
    this.taken[i] = 1;
    return true;
  }

  /** Spots on a ring round the village, in an order that spreads the farms out. */
  private ringSpots(cx: number, cy: number, dMin: number, dMax: number, n = 70): Pt[] {
    const out: Pt[] = [];
    const a0 = this.rnd() * Math.PI * 2;
    for (let k = 0; k < n; k++) {
      const a = a0 + k * 2.399963, d = dMin + ((k * 0.618) % 1) * (dMax - dMin);
      out.push({ x: Math.round(cx + Math.cos(a) * d), y: Math.round(cy + Math.sin(a) * d * 0.85) });
    }
    return out;
  }

  /** A farmstead: a barn with its yard, a block of fields behind it, hay and tools at hand. */
  private farmstead(cx: number, cy: number, L: number, dMin: number, dMax: number): boolean {
    for (const p of this.ringSpots(cx, cy, dMin, dMax)) {
      const a = Math.atan2(p.y - cy, p.x - cx);
      const W = 8 + Math.floor(this.rnd() * 7), H = 6 + Math.floor(this.rnd() * 5);
      // the fields lie behind the barn, away from the village
      const ux = Math.cos(a), uy = Math.sin(a);
      const bx = Math.round(p.x + ux * (W / 2 + 4) - W / 2), by = Math.round(p.y + uy * (H / 2 + 4) - H / 2);
      const FL = this.terrace(p, L);
      if (FL < 0 || !this.arable(bx, by, W, H, FL)) continue;
      const m = this.facing(this.model('barn', 4, 3), Math.atan2(cy - p.y, cx - p.x), 0.3);
      const door = this.placeAt('barn', Math.round(p.x - m.tw / 2), Math.round(p.y - m.th / 2), m, FL);
      if (!door) continue;
      this.fieldBlock(bx, by, W, H);
      this.fieldDetails(bx, by, W, H, FL);
      return true;
    }
    return false;
  }

  /** Hay, a scarecrow, a cart or a lean-to at the edge of a field block, never inside the fields. */
  private fieldDetails(x: number, y: number, w: number, h: number, L: number): void {
    const edge: Pt[] = [];
    for (let xx = x - 1; xx <= x + w; xx++) edge.push({ x: xx, y: y - 1 }, { x: xx, y: y + h });
    for (let yy = y; yy < y + h; yy++) edge.push({ x: x - 1, y: yy }, { x: x + w, y: yy });
    const kinds = this.shuffle<StructureKind>(['hay', 'hay', 'wheelbarrow', 'sacks', 'crate', 'tools']).slice(0, 2 + Math.floor(this.rnd() * 2));
    for (const k of kinds) for (let t = 0; t < 8; t++) {
      const e = edge[Math.floor(this.rnd() * edge.length)];
      if (this.fits(e.x, e.y, 1, 1, L)) { this.put(k, e.x, e.y, 1, 1); this.taken[this.i(e.x, e.y)] = 1; break; }
    }
    // a lean-to at a corner, a scarecrow standing in one of the fields
    if (this.rnd() < 0.4) {
      const lx = this.rnd() < 0.5 ? x - 3 : x + w + 1, ly = y + h - 1;
      if (this.fits(lx, ly, 2, 1, L) && this.room(lx, ly, 2, 1, L, 1)) { this.put('leanto', lx, ly, 2, 1); this.taken[this.i(lx, ly)] = this.taken[this.i(lx + 1, ly)] = 1; }
    }
    if (this.rnd() < 0.5) {
      const sx = x + 1 + Math.floor(this.rnd() * Math.max(1, w - 2)), sy = y + 1 + Math.floor(this.rnd() * Math.max(1, h - 2));
      if (this.w.paving[this.i(sx, sy)] === Paving.Field) this.put('scarecrow', sx, sy, 1, 1);
    }
  }

  /** A fenced pasture with a gate towards the village; the herd comes with it. */
  private pastureLot(cx: number, cy: number, L: number, dMin: number, dMax: number): boolean {
    for (const p of this.ringSpots(cx, cy, dMin, dMax)) {
      const w = 6 + Math.floor(this.rnd() * 4), h = 5 + Math.floor(this.rnd() * 3);
      const x = p.x - (w >> 1), y = p.y - (h >> 1);
      const FL = this.terrace(p, L);
      if (FL < 0 || !this.arable(x, y, w, h, FL)) continue;
      this.tidy(x - 1, y - 1, w + 2, h + 2);
      for (let yy = y + 1; yy < y + h - 1; yy++) for (let xx = x + 1; xx < x + w - 1; xx++) this.w.paving[this.i(xx, yy)] = Paving.Pasture;
      this.fenceRing(x, y, x + w - 1, y + h - 1, { x: cx, y: cy });
      // hay for the animals inside, in a corner away from the gate
      if (this.rnd() < 0.7) for (const [hx, hy] of [[x + 1, y + 1], [x + w - 2, y + h - 2], [x + w - 2, y + 1], [x + 1, y + h - 2]]) if (this.clearSpot(hx, hy)) { this.put('hay', hx, hy, 1, 1); break; }
      return true;
    }
    return false;
  }

  /** An orchard: fruit trees in straight rows, beehives at its edge, sometimes fenced. */
  private orchard(cx: number, cy: number, L: number, dMin: number, dMax: number): boolean {
    for (const p of this.ringSpots(cx, cy, dMin, dMax)) {
      const w = 7 + 2 * Math.floor(this.rnd() * 3), h = 6 + 2 * Math.floor(this.rnd() * 2);
      const x = p.x - (w >> 1), y = p.y - (h >> 1);
      const FL = this.terrace(p, L);
      if (FL < 0 || !this.arable(x, y, w, h, FL)) continue;
      const fenced = this.rnd() < 0.5;
      this.tidy(x, y, w, h);
      const inset = fenced ? 2 : 1;
      // trees two tiles apart; mown grass between (pasture ground: sheep may graze here)
      for (let yy = y + inset; yy < y + h - inset + 1; yy += 2) for (let xx = x + inset; xx < x + w - inset + 1; xx += 2) this.w.deco[this.i(xx, yy)] = Deco.FruitTree;
      if (fenced) this.fenceRing(x, y, x + w - 1, y + h - 1, { x: cx, y: cy });
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.taken[this.i(xx, yy)] = 1;
      for (let k = 0; k < 2; k++) {
        const bx = x + w + (fenced ? 0 : 0), by = y + 1 + k * 2;
        if (this.fits(bx, by, 1, 1, FL)) { this.put('beehive', bx, by, 1, 1); this.taken[this.i(bx, by)] = 1; }
      }
      return true;
    }
    return false;
  }

  /** The windmill on open ground with grain fields round it and sacks at its door. */
  private millFields(cx: number, cy: number, L: number): boolean {
    for (const p of this.ringSpots(cx, cy, 15, 24)) {
      const ML = this.terrace(p, L);
      if (ML < 0) continue;
      L = ML;
      if (!this.room(p.x, p.y, 2, 2, L, 1)) continue;
      // fields on one or two sides of the mill
      const sides = this.shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]]).slice(0, 2);
      const blocks: [number, number, number, number][] = [];
      for (const [sx, sy] of sides) {
        const W = sx ? 6 + Math.floor(this.rnd() * 4) : 7 + Math.floor(this.rnd() * 5), H = sx ? 6 + Math.floor(this.rnd() * 4) : 5 + Math.floor(this.rnd() * 3);
        const bx = sx > 0 ? p.x + 4 : sx < 0 ? p.x - 2 - W : p.x + 1 - (W >> 1), by = sy > 0 ? p.y + 4 : sy < 0 ? p.y - 2 - H : p.y + 1 - (H >> 1);
        if (this.arable(bx, by, W, H, L)) blocks.push([bx, by, W, H]);
      }
      if (!blocks.length) continue;
      this.put('windmill', p.x, p.y, 2, 2);
      for (let yy = p.y - 1; yy <= p.y + 2; yy++) for (let xx = p.x - 1; xx <= p.x + 2; xx++) this.taken[this.i(xx, yy)] = 1;
      for (const [bx, by, W, H] of blocks) { this.fieldBlock(bx, by, W, H); this.fieldDetails(bx, by, W, H, L); }
      const door = { x: p.x + 1, y: p.y + 2 };
      if (this.fits(door.x - 1, door.y, 1, 1, L)) this.put('sacks', door.x - 1, door.y, 1, 1);
      this.doors.push(door);
      return true;
    }
    return false;
  }

  /** A small farmyard beside a house: a fenced run with a coop, straw and a trough. */
  private smallYard(house: Structure, door: Pt, L: number): boolean {
    for (const side of this.shuffle([-1, 1])) {
      const w = 4 + Math.floor(this.rnd() * 2), h = 4;
      const x = side < 0 ? house.x - w - 1 : house.x + house.w + 1, y = house.y + house.h - h;
      if (!this.arable(x, y, w, h, L, 0) || (door.x >= x - 1 && door.x <= x + w && door.y >= y - 1 && door.y <= y + h)) continue;
      this.tidy(x, y, w, h);
      for (let yy = y + 1; yy < y + h - 1; yy++) for (let xx = x + 1; xx < x + w - 1; xx++) this.w.paving[this.i(xx, yy)] = Paving.Yard;
      this.fenceRing(x, y, x + w - 1, y + h - 1, door);
      const corners = [[x + 1, y + 1], [x + w - 2, y + 1], [x + 1, y + h - 2], [x + w - 2, y + h - 2]].filter(([cx2, cy2]) => this.clearSpot(cx2, cy2));
      if (corners[0]) this.put('coop', corners[0][0], corners[0][1], 1, 1);
      if (corners[1] && this.rnd() < 0.6) this.put('hay', corners[1][0], corners[1][1], 1, 1);
      return true;
    }
    return false;
  }

  /** A fenced kitchen garden beside a house, its gate on the side of the house door. */
  private kitchenGarden(house: Structure, door: Pt, L: number): boolean {
    for (const side of this.shuffle([-1, 1])) {
      const w = 5 + Math.floor(this.rnd() * 2), h = 4 + Math.floor(this.rnd() * 2);
      const x = side < 0 ? house.x - w - 1 : house.x + house.w + 1, y = house.y + house.h - h + 1;
      if (!this.arable(x, y, w, h, L, 0) || (door.x >= x - 1 && door.x <= x + w && door.y >= y - 1 && door.y <= y + h)) continue;
      this.tidy(x, y, w, h);
      for (let yy = y + 1; yy < y + h - 1; yy++) for (let xx = x + 1; xx < x + w - 1; xx++) this.w.paving[this.i(xx, yy)] = Paving.Garden;
      this.fenceRing(x, y, x + w - 1, y + h - 1, door);
      return true;
    }
    return false;
  }

  /** The farm country of a settlement: what it lives from decides how much and what kind. */
  private farmland(cx: number, cy: number, L: number, trait: VillageTrait, big = false): void {
    const plan: (() => boolean)[] = [];
    const farms = big ? 2 : trait === 'farming' ? 2 + (this.rnd() < 0.5 ? 1 : 0) : trait === 'market' ? 1 : trait === 'lumber' ? (this.rnd() < 0.5 ? 1 : 0) : 0;
    for (let k = 0; k < farms; k++) plan.push(() => this.farmstead(cx, cy, L, 14, 26));
    if (trait === 'farming' || big) plan.push(() => this.pastureLot(cx, cy, L, 12, 22));
    if (trait === 'farming' && this.rnd() < 0.6) plan.push(() => this.pastureLot(cx, cy, L, 14, 24));
    if ((trait === 'farming' || trait === 'market' || big) && this.rnd() < 0.7) plan.push(() => this.orchard(cx, cy, L, 12, 22));
    if ((trait === 'farming' && this.rnd() < 0.75) || ((trait === 'market' || big) && this.rnd() < 0.35)) plan.push(() => this.millFields(cx, cy, L));
    for (const f of plan) f();
  }

  private squareProps(cx: number, cy: number, r: number, L: number, n: number): void {
    let made = 0;
    const kinds: StructureKind[] = ['bench', 'banner', 'lamp', 'board', 'flowers', 'banner', 'bench', 'lamp', 'flowers'];
    for (let tries = 0; tries < 60 && made < n + 2; tries++) {
      const a = this.rnd() * Math.PI * 2;
      const x = Math.round(cx + Math.cos(a) * (r + 1)), y = Math.round(cy + Math.sin(a) * (r + 1));
      if (!this.room(x, y, 1, 1, L, 0) || this.w.paving[this.i(x, y)]) continue;
      // never stand where a lane leaves the square
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => this.w.paving[this.i(x + dx, y + dy)] === Paving.Road && this.w.paving[this.i(x - dx, y - dy)] === Paving.Plaza)) continue;
      this.put(kinds[made % kinds.length], x, y, 1, 1);
      made++;
    }
  }


  /** Count tiles matching a test in a square around (cx, cy); also returns their average direction. */
  private around(cx: number, cy: number, r: number, test: (b: Biome) => boolean): { n: number; dir: number } {
    let n = 0, sx = 0, sy = 0;
    for (let y = cy - r; y <= cy + r; y++)
      for (let x = cx - r; x <= cx + r; x++) {
        if (!this.inb(x, y) || !test(this.b(x, y))) continue;
        n++; sx += x - cx; sy += y - cy;
      }
    return { n, dir: Math.atan2(sy, sx) };
  }

  private traitCount: Record<VillageTrait, number> = { fishing: 0, mining: 0, farming: 0, lumber: 0, market: 0 };

  /** What a village lives from: judged by its surroundings, nudged towards variety. */
  private traitFor(cx: number, cy: number): VillageTrait {
    const water = this.around(cx, cy, 10, (b) => b === Biome.Water || b === Biome.Deep || b === Biome.River).n;
    const rock = this.around(cx, cy, 18, (b) => b === Biome.Mountain).n;
    const hills = this.around(cx, cy, 12, (b) => b === Biome.Hills).n;
    const forest = this.around(cx, cy, 9, (b) => b === Biome.Forest).n;
    const score: Record<VillageTrait, number> = {
      fishing: water >= 10 ? 1 + water / 40 : 0,
      mining: rock >= 2 || hills > 50 ? 0.9 + rock / 30 + hills / 200 : 0,
      lumber: forest > 90 ? 0.8 + forest / 300 : 0,
      market: 0.75,
      farming: 0.85,
    };
    let best: VillageTrait = 'farming', bs = -1;
    for (const k of Object.keys(score) as VillageTrait[]) {
      const v = score[k] * (0.75 + this.rnd() * 0.5) / (1 + this.traitCount[k] * 0.7);
      if (v > bs) { bs = v; best = k; }
    }
    return best;
  }

  private regionOf(x: number, y: number): Region | null {
    const r = this.w.region[this.i(x, y)];
    return r === 255 ? null : this.w.regions[r];
  }

  /** Building style: what the village lives from, in the materials of its region ("farm|birchwood"). */
  private styleFor(trait: VillageTrait, x: number, y: number): string {
    const bb = this.b(x, y);
    const reg = this.regionOf(x, y)?.kind ?? '';
    let base: string;
    if (bb === Biome.Snow) base = 'snow';
    else if (bb === Biome.Desert || bb === Biome.Sand) base = trait === 'fishing' ? 'coast' : 'desert';
    else base = { fishing: 'coast', mining: 'mining', farming: 'farm', lumber: 'forest', market: 'town' }[trait];
    return `${base}|${reg}`;
  }

  /** Walk from (cx, cy) towards angle `a` until water: returns the last land tile. */
  private shoreToward(cx: number, cy: number, a: number, L: number): Pt | null {
    for (let k = 3; k < 16; k++) {
      const x = Math.round(cx + Math.cos(a) * k), y = Math.round(cy + Math.sin(a) * k);
      if (!this.inb(x, y, 3)) return null;
      const bb = this.b(x, y);
      if (bb === Biome.Water || bb === Biome.Deep || bb === Biome.River) {
        const px = Math.round(cx + Math.cos(a) * (k - 1)), py = Math.round(cy + Math.sin(a) * (k - 1));
        return this.lv(px, py) === L ? { x: px, y: py } : null;
      }
    }
    return null;
  }

  private dock(shore: Pt, a: number): boolean {
    // pick the straight direction closest to the water direction
    const dirs: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const [dx, dy] = dirs.sort((p, q) => Math.abs(Math.atan2(p[1], p[0]) - a) - Math.abs(Math.atan2(q[1], q[0]) - a))[0];
    let len = 0;
    for (let k = 1; k <= 5; k++) {
      const bb = this.b(shore.x + dx * k, shore.y + dy * k);
      if (bb !== Biome.Water && bb !== Biome.Deep && bb !== Biome.River) break;
      len = k;
    }
    if (len < 2) return false;
    for (let k = 1; k <= len; k++) this.w.paving[this.i(shore.x + dx * k, shore.y + dy * k)] = Paving.Dock;
    const bx = shore.x + dx * len + (dy !== 0 ? 1 : 0), by = shore.y + dy * len + (dx !== 0 ? 1 : 0);
    if (isWaterBiome(this.b(bx, by))) this.w.structures.push({ kind: 'boat', x: bx, y: by, w: 1, h: 1, variant: Math.floor(this.rnd() * 6) });
    return true;
  }

  /** Fenced pasture with gates left open for the road. */
  /** A mine in the nearest rock face, with rails to the village. */
  private mineWorks(cx: number, cy: number, L: number): void {
    let best: Pt | null = null, bd = Infinity;
    for (let y = cy - 18; y <= cy + 18; y++)
      for (let x = cx - 18; x <= cx + 18; x++) {
        if (!this.inb(x, y, 4) || this.b(x, y) !== Biome.Mountain) continue;
        const below = this.i(x, y + 1);
        if (this.w.biome[below] === Biome.Mountain || isWaterBiome(this.w.biome[below]) || this.w.solid[below] || this.w.level[below] !== L) continue;
        const d = Math.hypot(x - cx, y - cy);
        if (d < bd && d > 6) { bd = d; best = { x, y }; }
      }
    let entrance: Pt;
    if (best) {
      for (const [dx, dy] of [[-1, 0], [0, 0], [1, 0], [-1, -1], [0, -1], [1, -1], [0, -2]]) if (this.inb(best.x + dx, best.y + dy)) this.w.deco[this.i(best.x + dx, best.y + dy)] = Deco.None;
      this.w.structures.push({ kind: 'mine', x: best.x, y: best.y, w: 1, h: 1, variant: 0, theme: this.theme });
      entrance = { x: best.x, y: best.y + 1 };
    } else {
      // no rock face nearby: a timbered shaft head on the hill instead
      const spot = this.building('mine', cx, cy, 1, 1, L, 7, 11);
      if (!spot) return;
      entrance = spot;
    }
    // rails from the entrance towards the square
    let x = entrance.x, y = entrance.y, carts = 0;
    for (let k = 0; k < 40 && Math.hypot(x - cx, y - cy) > 3; k++) {
      const i = this.i(x, y);
      if (this.w.solid[i] || isWaterBiome(this.w.biome[i]) || this.w.level[i] !== L) break;
      if (!this.w.paving[i]) { this.w.paving[i] = Paving.Rail; this.w.deco[i] = Deco.None; }
      if (k >= 2 && !carts && !this.taken[i]) { carts++; this.w.structures.push({ kind: 'minecart', x, y, w: 1, h: 1, variant: Math.floor(this.rnd() * 4) }); this.taken[i] = 1; }
      if (Math.abs(x - cx) > Math.abs(y - cy)) x += Math.sign(cx - x); else y += Math.sign(cy - y);
    }
    for (let n = 0, tries = 0; n < 3 && tries < 20; tries++) {
      const ox = entrance.x + Math.floor(this.rnd() * 7) - 3, oy = entrance.y + 1 + Math.floor(this.rnd() * 3);
      if (this.fits(ox, oy, 1, 1, L)) { this.put('ore', ox, oy, 1, 1); n++; }
    }
  }

  private village(cx: number, cy: number, kind: PoiKind, isStart: boolean, want?: VillageTrait): Poi | null {
    const L = this.lv(cx, cy);
    const trait: VillageTrait = kind === 'port' ? 'fishing' : want ?? (isStart ? 'farming' : this.traitFor(cx, cy));
    this.theme = this.styleFor(trait, cx, cy);
    this.clear(cx, cy, 3);
    const poi = this.addPoi(kind, cx, cy, 13);
    poi.trait = trait;
    this.traitCount[trait]++;
    const square = trait === 'market' ? 4 : 3;
    this.clear(cx, cy, square + 1);
    this.plaza(cx, cy, square);
    // the heart of the village: a well (or a statue in market towns), an old linden at the edge
    this.put(trait === 'market' ? 'statue' : 'well', cx, cy, 1, 1);
    for (const [dx, dy] of this.shuffle([[square + 1, -square], [-square - 1, -square], [square + 1, square - 1], [-square - 1, square - 1]])) {
      if (this.fits(cx + dx, cy + dy, 1, 1, L) && this.fits(cx + dx, cy + dy + 1, 1, 1, L)) { this.w.deco[this.i(cx + dx, cy + dy)] = Deco.BigOak; break; }
    }
    const water = this.around(cx, cy, 12, (b) => b === Biome.Water || b === Biome.Deep || b === Biome.River);
    // public buildings face the square
    const big: [StructureKind, number, number][] = [];
    if (isStart || trait === 'market' || this.rnd() < 0.45) big.push(['inn', 5, 3]);
    if (trait === 'mining' || this.rnd() < 0.3) big.push(['smithy', 4, 3]);
    if (trait === 'market') big.push(['shop', 4, 3], ['shop', 4, 3]);
    else if (this.rnd() < 0.3) big.push(['shop', 4, 3]);
    if (this.rnd() < 0.35) big.push(['chapel', 3, 4]);
    const dir = trait === 'fishing' && water.n ? water.dir : undefined;
    const spread = trait === 'fishing' ? 1.6 : Math.PI;
    for (const [k, bw, bh] of big) this.building(k, cx, cy, bw, bh, L, square + 2, square + 6);
    // lanes out of the square, houses lined up along them
    const nLanes = { farming: 4, lumber: 3, market: 4, fishing: 3, mining: 2 }[trait];
    const small = trait === 'fishing' || trait === 'mining';
    let houses = (isStart ? 7 : 5) + Math.floor(this.rnd() * 4) + (trait === 'market' ? 2 : 0);
    for (const lane of this.lanes(cx, cy, square, L, nLanes, trait === 'fishing' ? undefined : undefined)) houses -= this.houseRow(lane, L, Math.ceil(houses / 2), small);
    const [dMin, dMax] = { fishing: [4, 11], mining: [4, 8], farming: [6, 15], lumber: [5, 11], market: [6, 12] }[trait];
    for (let k = 0; k < houses; k++) {
      const wide = this.rnd();
      this.building('house', cx, cy, small ? (wide < 0.6 ? 3 : 4) : wide < 0.35 ? 3 : wide < 0.8 ? 4 : 5, this.rnd() < 0.5 ? 2 : 3, L, dMin, dMax + 5, dir, spread);
    }
    // working buildings out towards the fields
    const work: [StructureKind, number, number][] = [];
    if (trait === 'farming') work.push(['barn', 5, 3], ['stable', 4, 3]);
    if (trait === 'farming' && this.rnd() < 0.5) work.push(['barn', 5, 3]);
    if (trait === 'lumber') work.push(['sawmill', 4, 3]);
    if (trait === 'market' && this.rnd() < 0.6) work.push(['stable', 4, 3]);
    for (const [k, bw, bh] of work) this.building(k, cx, cy, bw, bh, L, dMax - 2, dMax + 4);

    // trade-specific yards
    if (trait === 'fishing' && water.n) {
      let docks = 0;
      for (const da of [0, 0.5, -0.5, 1, -1]) {
        const shore = this.shoreToward(cx, cy, water.dir + da, L);
        if (shore && this.dock(shore, water.dir + da) && ++docks >= 2) break;
      }
      for (let n = 0, tries = 0; n < 4 && tries < 40; tries++) {
        const a = water.dir + (this.rnd() * 2 - 1) * 1.2, d = 3 + this.rnd() * 8;
        const x = Math.round(cx + Math.cos(a) * d), y = Math.round(cy + Math.sin(a) * d);
        const k: StructureKind = n % 2 ? 'nets' : 'fishrack', ww = k === 'fishrack' ? 2 : 1;
        if (this.room(x, y, ww, 1, L, 0)) { this.put(k, x, y, ww, 1); n++; }
      }
    }
    if (trait === 'mining') this.mineWorks(cx, cy, L);
    if (trait === 'lumber') {
      for (let n = 0, tries = 0; n < 4 && tries < 40; tries++) {
        const a = this.rnd() * Math.PI * 2, d = 5 + this.rnd() * 7;
        const x = Math.round(cx + Math.cos(a) * d), y = Math.round(cy + Math.sin(a) * d);
        if (this.room(x, y, 2, 1, L, 0)) { this.put('logpile', x, y, 2, 1); n++; }
      }
      // stumps where the woodcutters have been working
      for (let y = cy - 18; y <= cy + 18; y++)
        for (let x = cx - 18; x <= cx + 18; x++) {
          if (!this.inb(x, y) || Math.hypot(x - cx, y - cy) < 9) continue;
          const i = this.i(x, y);
          if ((this.w.deco[i] === Deco.Tree || this.w.deco[i] === Deco.Pine || this.w.deco[i] === Deco.Birch) && this.rnd() < 0.45) this.w.deco[i] = Deco.Stump;
        }
    }
    if (trait === 'market') {
      for (let n = 0, tries = 0; n < 8 && tries < 60; tries++) {
        const a = this.rnd() * Math.PI * 2, d = square - 0.4 + this.rnd() * 0.8;
        const x = Math.round(cx + Math.cos(a) * d), y = Math.round(cy + Math.sin(a) * d);
        const i = this.i(x, y);
        if (this.w.paving[i] === Paving.Plaza && !this.w.solid[i] && !this.taken[i] && (x !== cx || y !== cy + 1)) { this.put('stall', x, y, 1, 1); n++; }
      }
      for (let n = 0, tries = 0; n < 2 && tries < 20; tries++) {
        const a = this.rnd() * Math.PI * 2, x = Math.round(cx + Math.cos(a) * (square + 2)), y = Math.round(cy + Math.sin(a) * (square + 2));
        if (this.room(x, y, 1, 1, L, 0)) { this.put('cart', x, y, 1, 1); n++; }
      }
    }

    this.squareProps(cx, cy, square, L, 5);
    // market day: a stall or two on every square, with crates beside them
    if (trait !== 'market') for (let n = 0, tries = 0; n < 2 && tries < 30; tries++) {
      const a = this.rnd() * Math.PI * 2, d = square - 0.6;
      const x = Math.round(cx + Math.cos(a) * d), y = Math.round(cy + Math.sin(a) * d);
      const i = this.i(x, y);
      if (this.w.paving[i] === Paving.Plaza && !this.w.solid[i] && !this.taken[i] && Math.abs(x - cx) + Math.abs(y - cy) > 1) {
        this.put('stall', x, y, 1, 1); n++;
        const cx2 = x + (x < cx ? -1 : 1);
        if (this.w.paving[this.i(cx2, y)] === Paving.Plaza && !this.w.solid[this.i(cx2, y)] && !this.taken[this.i(cx2, y)] && this.rnd() < 0.6) this.put(this.rnd() < 0.5 ? 'crate' : 'barrel', cx2, y, 1, 1);
      }
    }
    // the farm country round the village, then each household's yard, then paths to every door and gate
    this.farmland(cx, cy, L, trait);
    this.homesteads(L, trait);
    this.footpaths(L);
    this.endpoints.set(poi.id, { x: cx, y: cy + 1 });
    return poi;
  }

  private capital(cx: number, cy: number): boolean {
    const L = this.lv(cx, cy);
    // the castle sits north of the town square
    const kx = cx - 6, ky = cy - 22;
    if (!this.room(kx - 6, ky - 2, 24, 17, L, 0)) return false;
    this.theme = `town|${this.regionOf(cx, cy)?.kind ?? ''}`;
    this.clear(cx, cy, 5);
    const poi = this.addPoi('capital', cx, cy + 6, 24);
    const castleGate = this.fortress(kx, ky, L);
    // the castle avenue runs from the gate down through the square and on out of town
    for (let y = castleGate.y - 1; y <= cy + 22; y++) for (let x = cx - 1; x <= cx; x++) if (this.fits(x, y, 1, 1, L)) { this.w.paving[this.i(x, y)] = Paving.Plaza; this.w.deco[this.i(x, y)] = Deco.None; }
    this.plaza(cx, cy, 4);
    this.put('fountain', cx - 1, cy, 2, 1);
    // two cobbled market streets cross the avenue; shops line their north side, doors on the street
    const streets = [cy + 9, cy + 18];
    for (const sy of streets) for (let x = cx - 18; x <= cx + 18; x++) for (const y of [sy - 1, sy, sy + 1, sy + 2]) {
      if (!this.inb(x, y)) continue;
      if (this.w.deco[this.i(x, y)] !== Deco.Peak) this.w.deco[this.i(x, y)] = Deco.None; // keep the street clear of trees
      if ((y === sy || y === sy + 1) && this.fits(x, y, 1, 1, L)) this.w.paving[this.i(x, y)] = Paving.Plaza;
    }
    // a town has few trees: clear the core so the streets read
    for (let y = cy - 8; y <= cy + 22; y++) for (let x = cx - 18; x <= cx + 18; x++)
      if (this.inb(x, y) && hash2(x, y, this.w.seed, 91) < 0.85 && this.w.deco[this.i(x, y)] !== Deco.Peak) this.w.deco[this.i(x, y)] = Deco.None;
    // the square: the guild hall, the bank, the temple and the grand tavern face it
    const civic: [Trade, StructureKind, number, number][] = [['guild', 'shop', 6, 3], ['bank', 'shop', 5, 3], ['tavern', 'inn', 5, 3], ['temple', 'chapel', 3, 4]];
    const shops: Trade[] = this.shuffle(['general', 'armorer', 'weapons', 'alchemist', 'bakery', 'butcher', 'tailor', 'jeweler', 'books', 'herbalist', 'fletcher', 'general', 'bakery'] as Trade[]);
    /** A business facing the street (south), its door at the bottom of the lot, a little irregular. */
    const place = (trade: Trade, kind: StructureKind, w: number, h: number, bx: number, by: number) => {
      const m = this.facing(this.model(kind, w, h, trade), Math.PI / 2, 0.3);
      // keep the bottom of the turned building on the lot's bottom row
      return !!this.placeAt(kind, bx + Math.round((w - m.tw) / 2), by + h - m.th, m, L, trade);
    };
    // civic buildings round the square (north-west, north-east, west, east)
    const spots: [number, number][] = [[cx - 12, cy - 4], [cx + 6, cy - 4], [cx - 11, cy + 2], [cx + 7, cy + 1]];
    civic.forEach(([t, k, w, h], i) => { const [x, y] = spots[i]; for (let dx = 0; dx < 3 && !place(t, k, w, h, x + (i % 2 ? dx : -dx), y); dx++); });
    // shops along both streets, west and east of the avenue
    for (const sy of streets)
      for (const dir of [-1, 1]) {
        let x = dir < 0 ? cx - 4 : cx + 3;
        while (Math.abs(x - cx) < 18 && shops.length) {
          const w = 3 + Math.floor(this.rnd() * 2), h = 3;
          const bx = dir < 0 ? x - w + 1 : x;
          if (place(shops[0], 'shop', w, h, bx, sy - h - 1)) { shops.shift(); x += dir * (w + 1); }
          else x += dir;
        }
      }
    // a smithy and stables out by the gate road, then townhouses all around
    this.building('smithy', cx, cy, 4, 3, L, 9, 16);
    for (let k = 0; k < 16; k++) this.building('house', cx, cy, this.rnd() < 0.5 ? 4 : 3, this.rnd() < 0.5 ? 3 : 2, L, 8, 20);
    // market day on the square: stalls, a notice board, banners and lamps
    for (const [dx, dy] of [[-3, -2], [3, -2], [-3, 2], [3, 2], [-2, 3], [2, 3], [-4, 0], [3, 0]]) {
      const x = cx + dx, y = cy + dy;
      if (this.w.paving[this.i(x, y)] === Paving.Plaza && !this.w.solid[this.i(x, y)] && !this.taken[this.i(x, y)]) this.put('stall', x, y, 1, 1);
    }
    for (const sy of streets) for (const x of [cx - 3, cx + 2]) if (this.fits(x, sy - 1, 1, 1, L)) this.put('lamp', x, sy - 1, 1, 1);
    if (this.fits(cx + 2, cy - 5, 1, 1, L)) this.put('board', cx + 2, cy - 5, 1, 1);
    this.squareProps(cx, cy, 4, L, 6);
    this.farmland(cx, cy, L, 'farming', true);
    this.homesteads(L, 'market');
    this.footpaths(L);
    this.endpoints.set(poi.id, { x: cx, y: cy + 22 });
    return true;
  }


  private castle(cx: number, cy: number): void {
    const L = this.lv(cx, cy);
    const kx = cx - 6, ky = cy - 6;
    // the keep and most of the bailey must sit on one flat step; the wall follows the ground
    if (!this.room(kx - 6, ky - 2, 24, 17, L, 0)) return;
    this.theme = `town|${this.regionOf(cx, cy)?.kind ?? ''}`;
    const poi = this.addPoi('castle', cx, cy + 3, 15);
    const gout = this.fortress(kx, ky, L);
    this.endpoints.set(poi.id, gout);
  }

  /**
   * Castle (12x8 at kx, ky) inside a great oval curtain wall: stone blocks set along a real curve,
   * round towers spaced around it, a gate in the south flanked by two towers, a paved way up to
   * the keep, and market stalls lining the inside of the wall. An army camp waits outside.
   * Returns the tile just outside the gate.
   */
  private fortress(kx: number, ky: number, L: number): Pt {
    const ccx = kx + 6, ccy = ky + 6.5, rx = 13, ry = 9.5;
    for (let y = Math.floor(ccy - ry) - 4; y <= ccy + ry + 4; y++)
      for (let x = Math.floor(ccx - rx) - 4; x <= ccx + rx + 4; x++)
        if (this.inb(x, y) && this.w.deco[this.i(x, y)] !== Deco.Peak && ((x + 0.5 - ccx) / (rx + 3)) ** 2 + ((y + 0.5 - ccy) / (ry + 3)) ** 2 <= 1) this.w.deco[this.i(x, y)] = Deco.None;
    // the castle itself: wings, keep, towers and gatehouse from the parametric model
    const cm = place(design(this.rnd, 'castle', this.archStyle()), 0);
    const castleSt = this.put('castle', kx + Math.floor((12 - cm.tw) / 2), ky + 8 - cm.th, cm.tw, cm.th);
    castleSt.model = cm;
    castleSt.door = { x: castleSt.x + cm.door[0], y: castleSt.y + cm.door[1] };
    for (let yy = castleSt.y; yy < castleSt.y + cm.th; yy++) for (let xx = castleSt.x; xx < castleSt.x + cm.tw; xx++) this.taken[this.i(xx, yy)] = 1;
    const at = (kind: StructureKind, x: number, y: number, w = 1, h = 1, theme?: string) => {
      if (!this.fits(x, y, w, h, L)) return false;
      const st = this.put(kind, x, y, w, h);
      if (theme) st.theme = theme;
      return true;
    };
    const outline = radialOutline(ccx, ccy, rx, ry, 0, (a) => 1 + 0.025 * Math.sin(3 * a + 1));
    const P = perimeter(outline);
    const samples = resample(outline, 5 / 16);
    let gi = 0;
    samples.forEach(({ p }, i) => { if (p[1] > samples[gi].p[1]) gi = i; });
    const gateS = samples[gi].s, gateP = samples[gi].p;
    const gateHalf = 1.7;
    // towers: two flanking the gate, the rest evenly round the wall
    const towerS = [gateS - gateHalf - 0.6, gateS + gateHalf + 0.6];
    for (let k = 1; k <= 6; k++) towerS.push(gateS + (P * k) / 7);
    for (const t of towerS) {
      const q = samples.reduce((b, c) => (arcDist(c.s, ((t % P) + P) % P, P) < arcDist(b.s, ((t % P) + P) % P, P) ? c : b));
      at('watchtower', Math.floor(q.p[0]), Math.floor(q.p[1]));
    }
    const before = this.w.stakes.length;
    samples.forEach(({ p, s: arc }) => {
      if (arcDist(arc, gateS, P) < gateHalf) return;
      if (towerS.some((t) => arcDist(arc, ((t % P) + P) % P, P) < 0.75)) return;
      const tx = Math.floor(p[0]), ty = Math.floor(p[1]);
      if (!this.inb(tx, ty, 3)) return;
      const i = this.i(tx, ty), bb = this.w.biome[i];
      if (isWaterBiome(bb) || bb === Biome.Mountain || this.w.level[i] !== L || this.w.solid[i]) return;
      if (this.w.paving[i] && this.w.paving[i] !== Paving.Plaza) return;
      this.w.paving[i] = Paving.None;
      this.w.stakes.push([p[0], p[1], StakeKind.Stone, Math.floor(hash2(Math.round(p[0] * 16), Math.round(p[1] * 16), this.w.seed, 150) * 64), 0]);
    });
    for (let k = before; k < this.w.stakes.length; k++) {
      const i = this.i(Math.floor(this.w.stakes[k][0]), Math.floor(this.w.stakes[k][1]));
      this.w.solid[i] = 1;
    }
    const inner = (x: number, y: number, k: number) => ((x + 0.5 - ccx) / (rx * k)) ** 2 + ((y + 0.5 - ccy) / (ry * k)) ** 2 <= 1;
    // the way from the gate up to the keep, and a cobbled forecourt before it
    const gx = Math.floor(gateP[0]);
    for (let y = ky + 8; y <= Math.floor(gateP[1]) + 1; y++) for (let x = gx - 1; x <= gx; x++) if (this.fits(x, y, 1, 1, L)) this.w.paving[this.i(x, y)] = Paving.Plaza;
    for (let y = ky + 8; y <= ky + 9; y++) for (let x = kx + 1; x <= kx + 10; x++) if (this.fits(x, y, 1, 1, L)) this.w.paving[this.i(x, y)] = Paving.Plaza;
    at('banner', kx + 3, ky + 8); at('banner', kx + 8, ky + 8);
    // the bailey: guardhouse, stables, well, smithy corner, supplies
    const scatter = (kind: StructureKind, w: number, h: number, theme?: string) => {
      for (let t = 0; t < 150; t++) {
        const x = Math.round(ccx + (this.rnd() * 2 - 1) * rx * 0.8), y = Math.round(ccy + (this.rnd() * 2 - 1) * ry * 0.8);
        if (!inner(x, y, 0.8) || !inner(x + w - 1, y + h - 1, 0.8)) continue;
        if (Math.abs(x + w / 2 - gateP[0]) < 2 + w / 2 && y > ky + 7) continue;
        if (at(kind, x, y, w, h, theme)) return true;
      }
      return false;
    };
    scatter('guardhouse', 3, 2); scatter('stable', 4, 3); scatter('well', 1, 1); scatter('weaponrack', 1, 1); scatter('weaponrack', 1, 1);
    scatter('wagon', 2, 1); scatter('hay', 1, 1); scatter('woodpile', 1, 1); scatter('target', 1, 1); scatter('fountain', 2, 1);
    // market stalls along the inside of the wall, with goods and barrels between them
    let last = -99;
    const ring = resample(radialOutline(ccx, ccy, rx - 1.6, ry - 1.5, 0, () => 1), 0.5);
    for (const { p, s: arc } of ring) {
      const ang = Math.atan2(p[1] - ccy, p[0] - ccx);
      if (Math.sin(ang) < -0.35) continue; // not behind the keep
      if (arc - last < 2.2) continue;
      const x = Math.floor(p[0]), y = Math.floor(p[1]);
      if (Math.abs(x + 0.5 - gateP[0]) < 2.5 && y > ccy) continue; // keep the gate clear
      if (at('stall', x, y)) {
        last = arc;
        const side = this.rnd();
        if (side < 0.5) at(this.rnd() < 0.5 ? 'barrel' : 'crate', x + (x < ccx ? 1 : -1), y);
      }
    }
    // trodden ground inside where people walk
    for (let y = Math.floor(ccy - ry); y <= ccy + ry; y++) for (let x = Math.floor(ccx - rx); x <= ccx + rx; x++)
      if (inner(x, y, 0.88) && this.fits(x, y, 1, 1, L) && hash2(x, y, this.w.seed, 151) < 0.35) this.w.paving[this.i(x, y)] = Paving.Yard;
    const gout = { x: gx, y: Math.floor(gateP[1]) + 2 };
    // an open approach in front of the gate
    for (let y = gout.y - 1; y <= gout.y + 6; y++) for (let x = gx - 5; x <= gx + 5; x++) if (this.inb(x, y) && this.w.deco[this.i(x, y)] !== Deco.Peak) this.w.deco[this.i(x, y)] = Deco.None;
    // supply wagons waiting outside the gate
    at('wagon', gx - 5, gout.y, 2, 1); at('crate', gx - 3, gout.y); at('barrel', gx - 3, gout.y + 1);
    at('wagon', gx + 3, gout.y, 2, 1); at('hay', gx + 2, gout.y + 1);
    // army camp on whichever side has room
    const X0 = Math.floor(ccx - rx) - 1, X1 = Math.ceil(ccx + rx) + 1;
    const free = (x0: number) => { let n = 0; for (let y = ky; y < ky + 11; y++) for (let x = x0; x < x0 + 8; x++) if (this.inb(x, y, 3) && this.fits(x, y, 1, 1, L)) n++; return n; };
    const left = X0 - 9, right = X1 + 1;
    const fl = free(left), fr = free(right);
    if (Math.max(fl, fr) >= 55) {
      const ox = fl >= fr ? left : right, oy = ky;
      for (let y = oy; y < oy + 11; y++) for (let x = ox; x < ox + 8; x++) if (this.inb(x, y) && this.w.deco[this.i(x, y)] !== Deco.Peak) this.w.deco[this.i(x, y)] = Deco.None;
      for (const [dx, dy] of [[1, 0], [4, 0], [1, 3], [4, 3]]) at('tent', ox + dx, oy + dy, 2, 1, 'military');
      at('campfire', ox + 3, oy + 6);
      at('weaponrack', ox + 6, oy + 1); at('banner', ox + 7, oy + 4); at('woodpile', ox + 6, oy + 6); at('barrel', ox + 1, oy + 6);
      for (const dx of [1, 3, 5]) at('target', ox + dx, oy + 9);
    }
    return gout;
  }


  private ports(n: number): void {
    let made = 0;
    for (const p of this.candidates(4, 40)) {
      if (made >= n) break;
      if (!this.farFromPois(p.x, p.y, 40)) continue;
      // need open sea right next to a flat bit of coast
      const dirs: [number, number][] = [[0, 1], [1, 0], [-1, 0], [0, -1]];
      for (const [dx, dy] of dirs) {
        const cx = p.x - dx * 7, cy = p.y - dy * 7; // village centre inland
        if (!this.flat(cx, cy, 3, [Biome.Grass, Biome.Sand, Biome.Forest, Biome.Hills])) continue;
        // walk from the village towards the sea
        let sx = cx, sy = cy, shore: Pt | null = null;
        for (let k = 0; k < 12; k++) {
          sx += dx; sy += dy;
          if (!this.inb(sx, sy, 3)) break;
          const bb = this.b(sx, sy);
          if (bb === Biome.Water || bb === Biome.Deep) { shore = { x: sx - dx, y: sy - dy }; break; }
          if (bb === Biome.Mountain || this.lv(sx, sy) !== this.lv(cx, cy)) break;
        }
        if (!shore) continue;
        let len = 0;
        for (let k = 1; k <= 4; k++) {
          const x = shore.x + dx * k, y = shore.y + dy * k;
          const bb = this.b(x, y);
          if (bb !== Biome.Water && bb !== Biome.Deep) break;
          len = k;
        }
        if (len < 3) continue;
        this.village(cx, cy, 'port', false);
        // road from the plaza to the shore, then a wooden dock
        let x = cx, y = cy + (dy === 0 ? 1 : 0);
        const line: [number, number][] = [[x, y]];
        while (x !== shore.x || y !== shore.y) {
          if (x !== shore.x) x += Math.sign(shore.x - x); else y += Math.sign(shore.y - y);
          const i = this.i(x, y);
          if (!this.w.solid[i] && this.w.paving[i] === Paving.None) { this.w.paving[i] = Paving.Road; this.w.deco[i] = Deco.None; }
          line.push([x, y]);
        }
        this.w.roads.push({ kind: 'track', pts: line });
        for (let k = 1; k <= len; k++) this.w.paving[this.i(shore.x + dx * k, shore.y + dy * k)] = Paving.Dock;
        const bx = shore.x + dx * len + (dy !== 0 ? 1 : 0), by = shore.y + dy * len + (dx !== 0 ? 1 : 0);
        this.w.structures.push({ kind: 'boat', x: bx, y: by, w: 1, h: 1, variant: Math.floor(this.rnd() * 4) });
        made++;
        break;
      }
    }
  }

  // ------------------------------------------------------------------ wilderness
  private wild(): void {
    const count = (k: PoiKind) => this.w.pois.filter((p) => p.kind === k).length;
    const s = this.size / 512;
    const open: Biome[] = [Biome.Grass, Biome.Hills, Biome.Forest, Biome.Snow, Biome.Desert, Biome.Sand];
    for (const p of this.candidates(4, 50)) {
      const x = p.x, y = p.y;
      if (!this.inb(x, y, 10) || !this.mainland[this.i(x, y)]) continue;
      const bb = this.b(x, y);
      const L = this.lv(x, y);
      const underRock = this.b(x, y - 1) === Biome.Mountain && bb !== Biome.Mountain && !isWaterBiome(bb);
      const wantMine = hash2(x, y, this.w.seed, 61) < 0.45 && count('mine') < 6 * s;
      // caves: a walkable spot right below a mountain wall; bones and sometimes a chest at the mouth
      if (!wantMine && count('cave') < 8 * s && underRock && this.farFromPois(x, y, 26) && this.flat(x, y + 1, 1, open)) {
        this.clear(x, y, 2);
        for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [0, -2]]) if (this.inb(x + dx, y + dy)) this.w.deco[this.i(x + dx, y + dy)] = Deco.None;
        this.w.structures.push({ kind: 'cave', x, y: y - 1, w: 1, h: 1, variant: 0 });
        for (const [dx, dy] of [[-2, 1], [2, 2], [-1, 3]]) if (this.fits(x + dx, y + dy, 1, 1, L) && this.rnd() < 0.6) this.w.deco[this.i(x + dx, y + dy)] = this.rnd() < 0.5 ? Deco.Bones : Deco.SmallRock;
        if (this.rnd() < 0.5 && this.fits(x + 2, y, 1, 1, L)) this.put('chest', x + 2, y, 1, 1);
        else if (this.fits(x - 2, y + 1, 1, 1, L)) this.put('campfire', x - 2, y + 1, 1, 1);
        this.addPoi('cave', x, y, 3);
        continue;
      }
      // abandoned mines: a timbered tunnel in the rock, rusty rails, a tipped cart, ore and junk
      if (count('mine') < 6 * s && underRock && this.farFromPois(x, y, 30) && this.flat(x, y + 2, 2, open)) {
        this.clear(x, y + 2, 3);
        for (const [dx, dy] of [[-1, 0], [0, 0], [1, 0], [-1, -1], [0, -1], [1, -1], [0, -2]]) if (this.inb(x + dx, y - 1 + dy)) this.w.deco[this.i(x + dx, y - 1 + dy)] = Deco.None;
        this.w.structures.push({ kind: 'mine', x, y: y - 1, w: 1, h: 1, variant: 0 });
        for (let k = 0; k < 5; k++) if (this.fits(x, y + k, 1, 1, L) && (k < 3 || this.rnd() < 0.6)) { this.w.paving[this.i(x, y + k)] = Paving.Rail; this.w.deco[this.i(x, y + k)] = Deco.None; }
        const junk: StructureKind[] = ['minecart', 'ore', 'ore', 'crate', 'tools', 'barrel', 'woodpile'];
        for (let n = 0, t = 0; n < 5 && t < 30; t++) {
          const ox = x + Math.floor(this.rnd() * 7) - 3, oy = y + Math.floor(this.rnd() * 4);
          if (ox !== x && this.fits(ox, oy, 1, 1, L)) { this.put(junk[n % junk.length], ox, oy, 1, 1); n++; }
        }
        if (this.rnd() < 0.6 && this.fits(x + 3, y + 1, 1, 1, L)) this.put('chest', x + 3, y + 1, 1, 1);
        this.addPoi('mine', x, y + 1, 4);
        continue;
      }
      if (count('darktower') < 1 && bb === Biome.Swamp && this.farFromPois(x, y, 40) && this.flat(x, y, 2, [Biome.Swamp])) {
        this.clear(x, y, 3);
        this.put('darktower', x, y, 1, 1);
        for (const [dx, dy] of [[-2, 1], [2, 1], [-1, 2]]) if (this.fits(x + dx, y + dy, 1, 1, L)) this.put('tombstone', x + dx, y + dy, 1, 1);
        this.addPoi('darktower', x, y + 1, 4);
        continue;
      }
      if (count('tower') < 4 * s && (bb === Biome.Hills || bb === Biome.Grass) && L >= 1 && this.farFromPois(x, y, 35) && this.flat(x, y, 2, [Biome.Hills, Biome.Grass, Biome.Forest])) {
        this.clear(x, y, 2);
        this.put('tower', x, y, 1, 1);
        if (this.fits(x + 1, y + 1, 1, 1, L)) this.put('crate', x + 1, y + 1, 1, 1);
        this.addPoi('tower', x, y + 1, 3);
        continue;
      }
      // ruins: broken walls, fallen columns, an overgrown floor, rubble - and often something left behind
      if (count('ruins') < 8 * s && (bb === Biome.Forest || bb === Biome.Grass || bb === Biome.Desert || bb === Biome.Hills) && this.farFromPois(x, y, 28)
          && this.flat(x, y, 4, [Biome.Forest, Biome.Grass, Biome.Desert, Biome.Hills, Biome.Sand])) {
        const sand = bb === Biome.Desert;
        this.clear(x, y, 4);
        for (let yy = y - 2; yy <= y + 2; yy++) for (let xx = x - 3; xx <= x + 3; xx++) if (this.rnd() < 0.55 && this.fits(xx, yy, 1, 1, L)) this.w.paving[this.i(xx, yy)] = Paving.Plaza;
        const placeAt = (k: StructureKind, ox: number, oy: number, w = 1, h = 1) => {
          for (let yy = oy; yy < oy + h; yy++) for (let xx = ox; xx < ox + w; xx++) this.w.paving[this.i(xx, yy)] = Paving.None;
          if (!this.fits(ox, oy, w, h, L)) return false;
          const st = this.put(k, ox, oy, w, h);
          if (sand) st.theme = 'sand';
          return true;
        };
        placeAt('ruins', x - 1, y - 3, 3, 2);
        if (this.rnd() < 0.7) placeAt('ruins', x + 3, y - 1, 3, 2);
        if (this.rnd() < 0.5) placeAt('ruins', x - 5, y, 3, 2);
        for (let k = 0; k < 6; k++) placeAt('pillar', x - 3 + Math.floor(this.rnd() * 7), y - 2 + Math.floor(this.rnd() * 5));
        for (let k = 0; k < 8; k++) {
          const rx = x - 5 + Math.floor(this.rnd() * 11), ry = y - 4 + Math.floor(this.rnd() * 9);
          if (this.fits(rx, ry, 1, 1, L)) this.w.deco[this.i(rx, ry)] = this.rnd() < 0.6 ? Deco.SmallRock : Deco.Rock;
        }
        if (this.rnd() < 0.65) placeAt('chest', x, y - 1);
        if (this.rnd() < 0.4) for (let k = 0; k < 3; k++) placeAt('tombstone', x - 4 + k * 2, y + 3);
        this.addPoi('ruins', x, y + 1, 6);
        continue;
      }
      // bandit camps: every one laid out differently (see banditCamp)
      if (count('camp') < 6 * s && (bb === Biome.Forest || bb === Biome.Hills || bb === Biome.Grass) && this.farFromPois(x, y, 32)
          && this.flat(x, y, 2, [Biome.Forest, Biome.Grass, Biome.Hills]) && this.banditCamp(x, y)) continue;
      // ancient temples: an altar with runes inside a ring of columns, a weathered statue behind
      if (count('temple') < 4 * s && (bb === Biome.Forest || bb === Biome.Grass || bb === Biome.Hills || bb === Biome.Desert || bb === Biome.Snow) && L >= 1
          && this.farFromPois(x, y, 40) && this.flat(x, y, 4, [Biome.Forest, Biome.Grass, Biome.Hills, Biome.Desert, Biome.Snow, Biome.Sand])) {
        const sand = bb === Biome.Desert;
        this.clear(x, y, 5);
        for (let yy = y - 3; yy <= y + 3; yy++) for (let xx = x - 3; xx <= x + 3; xx++) if ((xx - x) ** 2 + (yy - y) ** 2 <= 9.5 && this.rnd() < 0.85) this.w.paving[this.i(xx, yy)] = Paving.Plaza;
        const at = (k: StructureKind, ox: number, oy: number, w = 1) => {
          for (let xx = ox; xx < ox + w; xx++) this.w.paving[this.i(xx, oy)] = Paving.None;
          if (this.fits(ox, oy, w, 1, L)) { const st = this.put(k, ox, oy, w, 1); if (sand) st.theme = 'sand'; }
        };
        at('altar', x - 1, y, 2);
        at('statue', x, y - 2);
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
          if (Math.abs(Math.sin(a) - 1) < 0.2) continue; // leave the south side open
          at('pillar', Math.round(x + Math.cos(a) * 4), Math.round(y + Math.sin(a) * 3.2));
        }
        this.addPoi('temple', x, y + 2, 5);
        continue;
      }
      if (count('lighthouse') < 2 * s && (bb === Biome.Sand || bb === Biome.Grass) && this.farFromPois(x, y, 40)) {
        const sea = [[0, 1], [1, 0], [-1, 0], [0, -1]].some(([dx, dy]) => this.b(x + dx * 2, y + dy * 2) === Biome.Deep || this.b(x + dx * 2, y + dy * 2) === Biome.Water);
        if (sea && this.flat(x, y, 0, [Biome.Sand, Biome.Grass])) {
          this.clear(x, y, 1);
          this.put('lighthouse', x, y, 1, 1);
          this.addPoi('lighthouse', x, y + 1, 3);
        }
      }
    }
  }

  /** Life leaves marks along the roads: an abandoned cart, a pile of junk, a fallen trunk pushed to the side. */
  private roadsideLitter(): void {
    let n = 0;
    const max = Math.round(this.size / 18);
    for (const p of this.candidates(3, 120)) {
      if (n >= max) break;
      const { x, y } = p;
      if (!this.inb(x, y, 4) || this.w.paving[this.i(x, y)] !== Paving.Road || !this.farFromPois(x, y, 14)) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const sx = x + dx, sy = y + dy, L = this.lv(sx, sy);
        if (!this.fits(sx, sy, 1, 1, L) || [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([ax, ay]) => this.w.solid[this.i(sx + ax, sy + ay)]).length) continue;
        const roll = this.rnd();
        if (roll < 0.4) this.w.deco[this.i(sx, sy)] = Deco.Log;
        else this.put(roll < 0.7 ? 'brokencart' : 'debris', sx, sy, 1, 1);
        n++;
        break;
      }
    }
  }

  /** Where a road enters a village: a signpost, and now and then a wayside shrine or a lamp. */
  private entrances(): void {
    for (const poi of this.w.pois) {
      if (poi.kind !== 'village' && poi.kind !== 'port' && poi.kind !== 'capital') continue;
      const R = poi.kind === 'capital' ? 22 : 13;
      const done: Pt[] = [];
      for (let y = poi.y - R - 2; y <= poi.y + R + 2; y++)
        for (let x = poi.x - R - 2; x <= poi.x + R + 2; x++) {
          if (done.length >= 3 || !this.inb(x, y, 3)) continue;
          const d = Math.hypot(x - poi.x, y - poi.y);
          if (d < R || d > R + 1.5 || this.w.paving[this.i(x, y)] !== Paving.Road) continue;
          if (done.some((q) => Math.hypot(q.x - x, q.y - y) < 8)) continue;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const sx = x + dx, sy = y + dy, L = this.lv(sx, sy);
            if (!this.fits(sx, sy, 1, 1, L)) continue;
            this.put('sign', sx, sy, 1, 1, true, 0);
            const ex = x - dx, ey = y - dy;
            if (this.rnd() < 0.5 && this.fits(ex, ey, 1, 1, this.lv(ex, ey))) this.put(this.rnd() < 0.5 ? 'shrine' : 'lamp', ex, ey, 1, 1);
            done.push({ x, y });
            break;
          }
        }
    }
  }

  /**
   * After the roads: trails branch off towards some of the wild places (with a signpost where
   * they leave the road); the rest stay hidden. Lone chests wait in remote corners.
   */
  private trails(): void {
    const WILD: PoiKind[] = ['ruins', 'cave', 'mine', 'camp', 'temple', 'tower', 'stones', 'oldoak', 'shrine', 'totems', 'obelisk', 'cairn'];
    for (const poi of this.w.pois) {
      const entry = this.campEntry.get(poi.id);
      if (!WILD.includes(poi.kind) || (!entry && hash2(poi.x, poi.y, this.w.seed, 88) < 0.4)) continue;
      // nearest road within reach
      let best: Pt | null = null, bd = Infinity;
      for (let y = poi.y - 30; y <= poi.y + 30; y += 1)
        for (let x = poi.x - 30; x <= poi.x + 30; x += 1) {
          if (!this.inb(x, y, 2) || this.w.paving[this.i(x, y)] !== Paving.Road) continue;
          const d = Math.hypot(x - poi.x, y - poi.y);
          if (d < bd) { bd = d; best = { x, y }; }
        }
      if (!best || bd < 6) continue;
      let start: Pt = entry ?? { x: poi.x, y: poi.y };
      if (!isWalkableTile(this.w, start.x, start.y)) {
        const alt = [[0, 1], [1, 0], [-1, 0], [0, 2], [1, 1], [-1, 1]].map(([dx, dy]) => ({ x: poi.x + dx, y: poi.y + dy })).find((q) => isWalkableTile(this.w, q.x, q.y));
        if (!alt) continue;
        start = alt;
      }
      const path = this.roadPath(start, best, 30000);
      if (!path || path.length < 4 || path.length > 70) continue;
      const line: [number, number][] = [];
      for (let k = 0; k < path.length; k++) {
        const q = path[k], i = this.i(q.x, q.y);
        if (this.w.paving[i] === Paving.Road || this.w.paving[i] === Paving.Bridge) { line.push([q.x, q.y]); break; }
        if (this.w.paving[i] === Paving.None || this.w.paving[i] === Paving.Yard) {
          const bb = this.w.biome[i];
          this.w.paving[i] = isWaterBiome(bb) || bb === Biome.Ford ? Paving.Bridge : Paving.Path;
          if (this.w.deco[i] !== Deco.Peak) this.w.deco[i] = Deco.None;
        }
        if (k > 0) { const pr = path[k - 1], j = this.i(pr.x, pr.y); if (Math.abs(this.w.level[i] - this.w.level[j]) === 1) this.addRamp(i, j); }
        line.push([q.x, q.y]);
      }
      if (line.length > 2) this.w.roads.push({ kind: 'path', pts: line });
      // a signpost where the trail leaves the road
      const end = line[line.length - 2];
      if (end) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const sx = end[0] + dx, sy = end[1] + dy;
        if (this.fits(sx, sy, 1, 1, this.lv(sx, sy)) && !this.w.solid[this.i(sx, sy)]) { this.put('sign', sx, sy, 1, 1, true, 0); break; }
      }
    }
    // treasure off the beaten track
    const s = this.size / 512;
    let chests = 0;
    for (const p of this.candidates(6, 90)) {
      if (chests >= 24 * s) break;
      const { x, y } = p;
      if (!this.inb(x, y, 6) || !this.mainland[this.i(x, y)]) continue;
      const bb = this.b(x, y);
      if (![Biome.Forest, Biome.Hills, Biome.Swamp, Biome.Snow, Biome.Desert].includes(bb)) continue;
      if (!this.fits(x, y, 1, 1, this.lv(x, y)) || isBlockingDeco(this.w.deco[this.i(x, y)]) || !this.farFromPois(x, y, 14)) continue;
      let nearRoad = false;
      for (let yy = y - 8; yy <= y + 8 && !nearRoad; yy++) for (let xx = x - 8; xx <= x + 8; xx++) if (this.inb(xx, yy) && this.w.paving[this.i(xx, yy)]) { nearRoad = true; break; }
      if (nearRoad) continue;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => isWalkableTile(this.w, x + dx, y + dy)).length < 2) continue;
      this.put('chest', x, y, 1, 1);
      chests++;
    }
  }


  // ------------------------------------------------------------------ bandit camps
  private campEntry = new Map<number, Pt>();

  /**
   * A bandit camp. The outline is a real curve or polygon (circle, oval, stretched, organic blob,
   * horseshoe, polygon...), stakes stand along it every 3 pixels, cliffs, water and rock walls
   * close it where they happen to be, and the inside is laid out around the outline: a fire that
   * need not be central, a command tent away from the gate, tents along the wall, a lookout,
   * stores and trade clutter fitting the band's purpose. Every placement keeps the gate, the fire
   * and anything you can use reachable. Returns false if the spot does not suit a camp.
   */
  private banditCamp(x0: number, y0: number): boolean {
    const L = this.lv(x0, y0);
    const R0 = this.rnd();
    const ARCH = ['circle', 'oval', 'stretched', 'organic', 'horseshoe', 'polygon', 'damaged', 'makeshift'] as const;
    type Arch = (typeof ARCH)[number] | 'barrier';
    let arch: Arch = ARCH[Math.floor(this.rnd() * ARCH.length)];
    const size = arch === 'makeshift' ? 3 : 3.8 + R0 * 3.4; // radius in tiles
    const rot = this.rnd() * Math.PI;
    const ph = [this.rnd() * 6.3, this.rnd() * 6.3, this.rnd() * 6.3];
    const offX = (this.rnd() - 0.5) * 1.4, offY = (this.rnd() - 0.5) * 1.0;
    const cx = x0 + 0.5 + offX, cy = y0 + 0.5 + offY;
    let outline: P2[];
    switch (arch) {
      case 'oval': outline = radialOutline(cx, cy, size * 1.3, size * 0.8, rot, (a) => 1 + 0.04 * Math.sin(3 * a + ph[0])); break;
      case 'stretched': outline = radialOutline(cx, cy, size * 1.65, size * 0.68, rot, (a) => 1 + 0.12 * Math.sin(2 * a + ph[0]) + 0.08 * Math.sin(5 * a + ph[1])); break;
      case 'organic': outline = radialOutline(cx, cy, size * 1.1, size * 0.95, rot, (a) => 1 + 0.2 * Math.sin(a + ph[0]) + 0.14 * Math.sin(2 * a + ph[1]) + 0.08 * Math.sin(4 * a + ph[2])); break;
      case 'polygon': {
        const k = 5 + Math.floor(this.rnd() * 4), corners: P2[] = [];
        for (let i = 0; i < k; i++) {
          const a = (i / k) * Math.PI * 2 + (this.rnd() - 0.5) * (Math.PI / k) + rot;
          const r = size * (0.85 + this.rnd() * 0.3);
          corners.push([cx + Math.cos(a) * r * 1.1, cy + Math.sin(a) * r * 0.9]);
        }
        outline = corners;
        break;
      }
      default: outline = radialOutline(cx, cy, size, size * (arch === 'makeshift' ? 0.85 : 0.97), rot, (a) => 1 + 0.03 * Math.sin(4 * a + ph[0]));
    }
    const P = perimeter(outline);
    const stepW = 3 / 16;
    const samples = resample(outline, stepW);
    // what can carry a stake, and what closes the camp by itself (cliff, water, rock)?
    let natural = 0, blocked = 0;
    const wallOk: boolean[] = samples.map(({ p }) => {
      const tx = Math.floor(p[0]), ty = Math.floor(p[1]);
      if (!this.inb(tx, ty, 3)) { blocked++; return false; }
      const i = this.i(tx, ty), bb = this.w.biome[i];
      if (isWaterBiome(bb) || bb === Biome.Mountain || bb === Biome.Ford || this.w.level[i] !== L || this.w.deco[i] === Deco.Peak) { natural++; return false; }
      if (this.w.solid[i] || this.w.paving[i]) { blocked++; return false; }
      return true;
    });
    if (blocked > samples.length * 0.12) return false;
    const baseShape = arch;
    if (natural > samples.length * 0.2 && arch !== 'makeshift') arch = 'barrier';
    if (natural > samples.length * 0.6) return false;
    // interior tiles
    const minX = Math.floor(Math.min(...outline.map((q) => q[0]))) - 2, maxX = Math.ceil(Math.max(...outline.map((q) => q[0]))) + 2;
    const minY = Math.floor(Math.min(...outline.map((q) => q[1]))) - 2, maxY = Math.ceil(Math.max(...outline.map((q) => q[1]))) + 2;
    if (!this.inb(minX, minY, 3) || !this.inb(maxX, maxY, 3)) return false;
    const interior: Pt[] = [];
    for (let ty = minY; ty <= maxY; ty++)
      for (let tx = minX; tx <= maxX; tx++)
        if (insideOutline(outline, tx + 0.5, ty + 0.5) && this.fits(tx, ty, 1, 1, L)) interior.push({ x: tx, y: ty });
    if (interior.length < (arch === 'makeshift' ? 12 : 26)) return false;

    // the gate faces the nearest road if there is one, otherwise any open side
    let gateDir = this.rnd() * Math.PI * 2;
    let bestRoad = Infinity;
    for (let ty = y0 - 26; ty <= y0 + 26; ty += 2)
      for (let tx = x0 - 26; tx <= x0 + 26; tx += 2)
        if (this.inb(tx, ty) && this.w.paving[this.i(tx, ty)] === Paving.Road) { const d = Math.hypot(tx - cx, ty - cy); if (d < bestRoad) { bestRoad = d; gateDir = Math.atan2(ty - cy, tx - cx); } }
    // the stake nearest to that direction that can actually stand is the middle of the gate
    let gi = 0, gd = Infinity;
    samples.forEach(({ p }, i) => {
      if (!wallOk[i]) return;
      const d = Math.abs(Math.atan2(Math.sin(Math.atan2(p[1] - cy, p[0] - cx) - gateDir), Math.cos(Math.atan2(p[1] - cy, p[0] - cx) - gateDir)));
      if (d < gd) { gd = d; gi = i; }
    });
    const gateS = samples[gi].s, gateP = samples[gi].p;
    const gateHalf = arch === 'horseshoe' ? P * 0.16 : 1.25;
    // gaps in a damaged stockade
    const gaps: [number, number][] = [];
    if (arch === 'damaged') for (let k = 0; k < 1 + Math.floor(this.rnd() * 3); k++) gaps.push([this.rnd() * P, 0.6 + this.rnd() * 1.6]);
    // a makeshift camp only has a short windbreak behind it
    const windbreak = arch === 'makeshift' ? [((gateS + P / 2) % P), P * (0.12 + this.rnd() * 0.1)] : null;

    // stakes
    const camp = this.w.pois.length;
    const before = this.w.stakes.length;
    samples.forEach(({ p, s: arc }, i) => {
      if (!wallOk[i]) return;
      if (arcDist(arc, gateS, P) < gateHalf) return;
      if (windbreak && arcDist(arc, windbreak[0], P) > windbreak[1]) return;
      const gap = gaps.find(([g, w]) => arcDist(arc, g, P) < w);
      const v = Math.floor(hash2(Math.round(p[0] * 16), Math.round(p[1] * 16), this.w.seed, 140) * 64);
      let flags = hash2(i, camp, this.w.seed, 141) < 0.08 ? STAKE_TALL : 0;
      if (gap) {
        // broken: a few stakes lie in the grass, others lean
        if (hash2(i, camp, this.w.seed, 142) < 0.25) this.w.stakes.push([p[0] + 0.15, p[1] + 0.3, StakeKind.Wood, v, STAKE_FALLEN]);
        return;
      }
      if (gaps.some(([g, w]) => arcDist(arc, g, P) < w + 0.4) || hash2(i, camp, this.w.seed, 143) < 0.04) flags |= STAKE_LEAN;
      this.w.stakes.push([p[0], p[1], StakeKind.Wood, v, flags]);
    });
    // collision follows the stakes themselves
    const wallTiles: number[] = [];
    for (let k = before; k < this.w.stakes.length; k++) {
      const st = this.w.stakes[k];
      if (st[4] & STAKE_FALLEN) continue;
      const i = this.i(Math.floor(st[0]), Math.floor(st[1]));
      if (!this.w.solid[i]) { this.w.solid[i] = 1; wallTiles.push(i); }
      if (this.w.deco[i] !== Deco.Peak) this.w.deco[i] = Deco.None;
    }
    // clear growth inside, and the trees and rocks just outside the stockade
    for (let ty = minY - 1; ty <= maxY + 1; ty++)
      for (let tx = minX - 1; tx <= maxX + 1; tx++) {
        const i = this.i(tx, ty);
        if (this.w.deco[i] === Deco.Peak) continue;
        const inn = insideOutline(outline, tx + 0.5, ty + 0.5);
        if (inn || isBlockingDeco(this.w.deco[i])) this.w.deco[i] = inn && hash2(tx, ty, this.w.seed, 144) < 0.06 ? Deco.TallGrass : Deco.None;
      }

    // gate: an inside tile and an outside tile in line with the gate
    const ux = (gateP[0] - cx) / Math.hypot(gateP[0] - cx, gateP[1] - cy), uy = (gateP[1] - cy) / Math.hypot(gateP[0] - cx, gateP[1] - cy);
    const gin = { x: Math.floor(gateP[0] - ux * 1.5), y: Math.floor(gateP[1] - uy * 1.5) };
    const gout = { x: Math.floor(gateP[0] + ux * 1.8), y: Math.floor(gateP[1] + uy * 1.8) };
    for (const t of [gin, gout, { x: Math.floor(gateP[0]), y: Math.floor(gateP[1]) }]) { const i = this.i(t.x, t.y); if (this.w.solid[i] && wallTiles.includes(i)) this.w.solid[i] = 0; }
    // gate posts and torches never stand in the doorway
    const interiorSet = new Set(interior.map((q) => this.i(q.x, q.y)));

    // reachability inside the camp's box, from outside the gate
    const reach = (): Set<number> => {
      const seen = new Set<number>([this.i(gout.x, gout.y)]);
      const st = [gout];
      while (st.length) {
        const c = st.pop()!;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const nx = c.x + dx, ny = c.y + dy;
          if (nx < minX - 3 || nx > maxX + 3 || ny < minY - 3 || ny > maxY + 3) continue;
          const k = this.i(nx, ny);
          if (seen.has(k) || !canStep8(this.w, c.x, c.y, nx, ny)) continue;
          seen.add(k); st.push({ x: nx, y: ny });
        }
      }
      return seen;
    };
    // the way in must work; if a stake shadow blocks it, open the line from the gate to the middle
    if (!reach().has(this.i(gin.x, gin.y))) {
      for (let t = 0; t <= 3; t += 0.25) {
        const i = this.i(Math.floor(gateP[0] + ux * (t - 1.5)), Math.floor(gateP[1] + uy * (t - 1.5)));
        if (wallTiles.includes(i)) this.w.solid[i] = 0;
      }
    }
    if (!reach().has(this.i(gin.x, gin.y))) { this.undoCamp(before, wallTiles); return false; }
    const pathTiles: number[] = [];
    // a trodden path leads away from the gate, through any undergrowth, until it meets open ground
    for (let d = 2; d <= 12; d++) {
      const t = { x: Math.floor(gateP[0] + ux * d), y: Math.floor(gateP[1] + uy * d) };
      if (!this.inb(t.x, t.y, 3)) break;
      const i = this.i(t.x, t.y);
      if (this.w.level[i] !== L || isWaterBiome(this.w.biome[i]) || this.w.solid[i] || this.w.biome[i] === Biome.Mountain) break;
      if (this.w.paving[i]) break;
      let open = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const j = this.i(t.x + dx, t.y + dy); if (!isBlockingDeco(this.w.deco[j]) && !this.w.solid[j]) open++; }
      if (isBlockingDeco(this.w.deco[i])) this.w.deco[i] = Deco.None;
      // also clear the side tile so the path can be walked diagonally
      for (const [dx, dy] of [[Math.sign(uy) || 1, 0], [0, Math.sign(ux) || 1]]) { const j = this.i(t.x + dx, t.y + dy); if (isBlockingDeco(this.w.deco[j])) this.w.deco[j] = Deco.None; }
      if (d > 3) { this.w.paving[i] = Paving.Path; pathTiles.push(i); }
      if (d > 6 && open >= 4) break;
    }
    // from inside, you must be able to walk well away from the camp, or it is no camp at all
    {
      const seen = new Set<number>([this.i(gin.x, gin.y)]);
      const st = [gin];
      let out = false;
      while (st.length && !out) {
        const c = st.pop()!;
        if (Math.hypot(c.x + 0.5 - cx, c.y + 0.5 - cy) > size * 1.7 + 6) out = true;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const nx = c.x + dx, ny = c.y + dy, k = this.i(nx, ny);
          if (seen.has(k) || Math.hypot(nx + 0.5 - cx, ny + 0.5 - cy) > size * 1.7 + 9 || !canStep8(this.w, c.x, c.y, nx, ny)) continue;
          seen.add(k); st.push({ x: nx, y: ny });
        }
      }
      if (!out) { this.undoCamp(before, wallTiles); for (const i of pathTiles) this.w.paving[i] = Paving.None; return false; }
    }
    // stakes standing on a tile that had to be opened for the gate are taken down
    for (let k = this.w.stakes.length - 1; k >= before; k--) {
      const st = this.w.stakes[k];
      if (!(st[4] & STAKE_FALLEN) && !this.w.solid[this.i(Math.floor(st[0]), Math.floor(st[1]))]) this.w.stakes.splice(k, 1);
    }

    // ---- interior layout
    const access: Pt[] = [gin];
    const free = (t: Pt) => interiorSet.has(this.i(t.x, t.y)) && !this.w.solid[this.i(t.x, t.y)];
    const wallDist = (t: Pt) => {
      let d = Infinity;
      for (let k = before; k < this.w.stakes.length; k += 2) d = Math.min(d, Math.hypot(this.w.stakes[k][0] - t.x - 0.5, this.w.stakes[k][1] - t.y - 0.5));
      return d;
    };
    const edgeDist = (t: Pt) => {
      let d = Infinity;
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (!interiorSet.has(this.i(t.x + dx, t.y + dy))) d = Math.min(d, Math.hypot(dx, dy));
      return d;
    };
    const wd = new Map(interior.map((t) => [this.i(t.x, t.y), arch === 'makeshift' ? Math.min(3, edgeDist(t)) : Math.min(wallDist(t), edgeDist(t) + 0.3)]));
    // a corridor from the gate towards the fire stays clear
    const reserved = new Set<number>();
    const placed: Structure[] = [];
    const tryPut = (kind: StructureKind, tx: number, ty: number, w: number, h: number, theme?: string, front = false): Structure | null => {
      for (let yy = ty; yy < ty + h; yy++) for (let xx = tx; xx < tx + w; xx++) if (!free({ x: xx, y: yy }) || reserved.has(this.i(xx, yy))) return null;
      // wide sprites (tents, shelters, the tower) need elbow room so they do not overlap their neighbours
      if (['tent', 'commandtent', 'leanto', 'lookout', 'hiderack', 'laundry', 'wagon'].includes(kind)) {
        for (let yy = ty - 1; yy <= ty + h - 1; yy++) for (const xx of [tx - 1, tx + w]) {
          const i = this.i(xx, yy);
          if (this.w.solid[i] && !wallTiles.includes(i)) return null;
        }
        for (let xx = tx; xx < tx + w; xx++) if (this.w.solid[this.i(xx, ty - 1)] && !wallTiles.includes(this.i(xx, ty - 1))) return null;
      }
      const frontT = { x: tx + Math.floor(w / 2), y: ty + h };
      if (front && (!free(frontT) || reserved.has(this.i(frontT.x, frontT.y)) === false && false)) return null;
      const st = this.put(kind, tx, ty, w, h);
      if (theme) st.theme = theme;
      const r = reach();
      const ok = access.every((a) => r.has(this.i(a.x, a.y))) && (!front || r.has(this.i(frontT.x, frontT.y)));
      if (!ok) {
        this.w.structures.pop();
        for (let yy = ty; yy < ty + h; yy++) for (let xx = tx; xx < tx + w; xx++) this.w.solid[this.i(xx, yy)] = 0;
        return null;
      }
      if (front) access.push(frontT);
      placed.push(st);
      return st;
    };
    const pickSpot = (score: (t: Pt) => number, tries: number, fn: (t: Pt) => boolean): boolean => {
      const c = interior.map((t) => ({ t, s: score(t) + this.rnd() * 0.8 })).sort((p, q) => q.s - p.s);
      for (let k = 0; k < Math.min(tries, c.length); k++) if (fn(c[k].t)) return true;
      return false;
    };
    // the fire: somewhere open, rarely dead centre
    let fire: Pt = gin;
    const edgy = (t: Pt) => [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(([dx, dy]) => !interiorSet.has(this.i(t.x + dx, t.y + dy)));
    const r0 = reach();
    pickSpot((t) => Math.min(3, wd.get(this.i(t.x, t.y))!) + (Math.hypot(t.x - gin.x, t.y - gin.y) > 2 ? 0.5 : -2) - (edgy(t) ? 3 : 0) - (r0.has(this.i(t.x, t.y)) ? 0 : 20), 20, (t) => {
      if (!r0.has(this.i(t.x, t.y))) return false;
      if (!tryPut('bonfire', t.x, t.y, 1, 1)) return false;
      fire = t;
      // the fire must stay reachable from at least the sides you can actually get to now
      const r = reach();
      for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) { const a = { x: t.x + dx, y: t.y + dy }; if (r.has(this.i(a.x, a.y))) access.push(a); }
      return true;
    });
    // keep the line from the gate to the fire open
    for (let k = 0; k <= 12; k++) {
      const f = k / 12;
      reserved.add(this.i(Math.round(gin.x + (fire.x - gin.x) * f), Math.round(gin.y + (fire.y - gin.y) * f)));
    }
    const purpose = (['raiders', 'smugglers', 'hunters', 'warband'] as const)[Math.floor(this.rnd() * 4)];
    const big = interior.length > 60;
    // command tent: far from the gate, back to the wall
    if (arch !== 'makeshift' && interior.length > 40)
      pickSpot((t) => Math.hypot(t.x - gin.x, t.y - gin.y) * 0.4 - Math.abs(wd.get(this.i(t.x, t.y))! - 2.2), 30, (t) => !!tryPut('commandtent', t.x - 1, t.y - 1, 3, 2, 'bandit', true));
    // lookout tower: by the wall, near the gate for a warband, anywhere along it otherwise
    if (arch !== 'makeshift' && (big || purpose === 'warband' || this.rnd() < 0.6))
      pickSpot((t) => -Math.abs(wd.get(this.i(t.x, t.y))! - 1.1) * 2 - (purpose === 'warband' ? Math.hypot(t.x - gin.x, t.y - gin.y) * 0.3 : 0), 30, (t) => !!tryPut('lookout', t.x, t.y, 2, 1));
    // tents of different sizes, mostly along the wall
    const nTents = Math.max(2, Math.min(7, Math.round(interior.length / 16)));
    for (let k = 0; k < nTents; k++) {
      const w = this.rnd() < 0.4 ? 2 : 1;
      pickSpot((t) => -Math.abs(wd.get(this.i(t.x, t.y))! - 1.6) - (Math.hypot(t.x - fire.x, t.y - fire.y) < 2 ? 3 : 0), 25, (t) => !!tryPut('tent', t.x, t.y, w, 1, 'bandit', true));
    }
    // seats round the fire (not on the way in)
    for (const [dx, dy] of this.shuffle([[-2, 0], [2, 0], [0, 2], [-1, -2], [1, 2], [2, -1]] as [number, number][]).slice(0, 2 + Math.floor(this.rnd() * 2)))
      tryPut(this.rnd() < 0.8 ? 'logseat' : 'table', fire.x + dx, fire.y + dy, 1, 1);
    // stores and the band's trade
    const LOOT: Record<typeof purpose, StructureKind[]> = {
      raiders: ['weaponrack', 'cage', 'chest', 'crate', 'barrel', 'sacks', 'woodpile'],
      smugglers: ['crate', 'crate', 'sacks', 'barrel', 'barrel', 'chest', 'chest', 'wagon'],
      hunters: ['hiderack', 'meatrack', 'cage', 'woodpile', 'sacks', 'barrel', 'chest'],
      warband: ['weaponrack', 'weaponrack', 'target', 'banner', 'leanto', 'crate', 'chest'],
    };
    const extra: StructureKind[] = ['woodpile', 'laundry', 'workbench', 'leanto', 'barrel', 'sacks', 'hiderack'];
    const items = [...LOOT[purpose], ...this.shuffle(extra).slice(0, 1 + Math.floor(interior.length / 30))];
    for (const kind of items) {
      const w = kind === 'wagon' || kind === 'leanto' || kind === 'hiderack' || kind === 'laundry' ? 2 : 1;
      const front = kind === 'chest' || kind === 'cage' || kind === 'workbench';
      pickSpot((t) => -Math.abs(wd.get(this.i(t.x, t.y))! - 1.2) * (kind === 'banner' ? 0 : 1), 25, (t) => !!tryPut(kind, t.x, t.y, w, 1, kind === 'banner' ? 'bandit' : undefined, front));
    }
    // the gate itself: an arch when it faces north or south, posts and torches otherwise
    const southish = Math.abs(uy) > 0.7;
    const gt = { x: Math.floor(gateP[0]), y: Math.floor(gateP[1]) };
    const across = (k: number) => (southish ? { x: gt.x + k, y: gt.y } : { x: gt.x, y: gt.y + k });
    const archFree = [-1, 0, 1].every((k) => { const t = across(k); return !this.w.solid[this.i(t.x, t.y)] || wallTiles.includes(this.i(t.x, t.y)); })
      && !this.w.structures.some((q) => [-1, 0, 1].some((k) => { const t = across(k); return q.x <= t.x && q.x + q.w > t.x && q.y <= t.y && q.y + q.h > t.y; }));
    if (arch !== 'makeshift' && arch !== 'horseshoe' && archFree) {
      // the arch spans the opening; its footprint lies across the way in
      const g = southish ? this.put('gatearch', gt.x - 1, gt.y, 3, 1, false, 0) : this.put('gatearch', gt.x, gt.y - 1, 1, 3, false, 0);
      g.theme = 'bandit';
      for (let yy = g.y; yy < g.y + g.h; yy++) for (let xx = g.x; xx < g.x + g.w; xx++) this.taken[this.i(xx, yy)] = 1;
    }
    for (const side of [-1, 1]) {
      const t = { x: Math.round(gateP[0] + ux * 1.2 - uy * side * 1.6 - 0.5), y: Math.round(gateP[1] + uy * 1.2 + ux * side * 1.6 - 0.5) };
      if (this.fits(t.x, t.y, 1, 1, L) && !this.w.solid[this.i(t.x, t.y)]) this.put('torch', t.x, t.y, 1, 1);
    }
    // a banner beside the way in (to the side of it, whichever way the gate faces), never in it
    if (this.rnd() < 0.7) {
      const side = this.rnd() < 0.5 ? -1 : 1;
      const t = { x: Math.round(gout.x - uy * side * 2), y: Math.round(gout.y + ux * side * 2) };
      if (this.fits(t.x, t.y, 1, 1, L) && !this.taken[this.i(t.x, t.y)]) { const b = this.put('banner', t.x, t.y, 1, 1); b.theme = 'bandit'; }
    }
    // a warning on the way in
    for (const d of [2.5, 3.5]) { const t = { x: Math.floor(gateP[0] + ux * d + (this.rnd() - 0.5) * 2), y: Math.floor(gateP[1] + uy * d) }; if (this.fits(t.x, t.y, 1, 1, L)) this.w.deco[this.i(t.x, t.y)] = Deco.Bones; }

    // trodden earth inside, patchy: grass survives near the wall and in odd corners
    for (const t of interior) {
      const i = this.i(t.x, t.y);
      if (this.w.solid[i] || this.w.paving[i]) continue;
      const nearWall = wd.get(i)! < 1.3;
      if (hash2(t.x, t.y, this.w.seed, 145) < (nearWall ? 0.45 : 0.85)) this.w.paving[i] = Paving.Yard;
    }
    for (const t of [gin, gout, { x: Math.floor(gateP[0]), y: Math.floor(gateP[1]) }]) { const i = this.i(t.x, t.y); if (!this.w.solid[i] && !this.w.paving[i]) this.w.paving[i] = Paving.Yard; }

    const poi = this.addPoi('camp', fire.x, fire.y, Math.max(5, Math.round(size + 1)));
    poi.style = arch === 'barrier' ? `barrier(${baseShape})/${purpose}` : `${arch}/${purpose}`;
    this.campEntry.set(poi.id, gout);
    return true;
  }

  private undoCamp(before: number, wallTiles: number[]): void {
    this.w.stakes.length = before;
    for (const i of wallTiles) this.w.solid[i] = 0;
  }

  // ------------------------------------------------------------------ regional landmarks
  /** One famous place per region, typical for its kind (stone circle, ancient oak, cairn...). */
  private landmarks(): void {
    const spots = new Map<number, Pt[]>();
    for (const p of this.candidates(3, 60)) {
      if (!this.inb(p.x, p.y, 8) || !this.mainland[this.i(p.x, p.y)]) continue;
      const r = this.w.region[this.i(p.x, p.y)];
      if (r === 255) continue;
      if (!spots.has(r)) spots.set(r, []);
      spots.get(r)!.push(p);
    }
    const ground: Record<string, Biome[]> = {
      oakvale: [Biome.Grass, Biome.Forest], birchwood: [Biome.Grass, Biome.Forest], goldwood: [Biome.Grass, Biome.Forest],
      pinewood: [Biome.Forest, Biome.Grass], heath: [Biome.Grass, Biome.Hills], fen: [Biome.Swamp, Biome.Grass, Biome.Forest],
      dunes: [Biome.Desert, Biome.Sand], frost: [Biome.Snow, Biome.Hills], highland: [Biome.Hills, Biome.Grass, Biome.Snow],
    };
    for (const reg of this.w.regions) {
      if (reg.area < 1500) continue;
      for (const p of spots.get(reg.id) ?? []) {
        if (!this.farFromPois(p.x, p.y, 26) || !this.flat(p.x, p.y, 3, ground[reg.kind])) continue;
        const kind = this.landmark(reg, p.x, p.y);
        if (kind) { this.addPoi(kind, p.x, p.y + 2, 4); break; }
      }
    }
  }

  private landmark(reg: Region, x: number, y: number): PoiKind | null {
    const L = this.lv(x, y);
    const ring = (kind: StructureKind, r: number, n: number, theme?: string) => {
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const tx = Math.round(x + Math.cos(a) * r), ty = Math.round(y + Math.sin(a) * r * 0.8);
        if (this.fits(tx, ty, 1, 1, L)) { const st = this.put(kind, tx, ty, 1, 1); if (theme) st.theme = theme; }
      }
    };
    this.clear(x, y, 4);
    switch (reg.kind) {
      case 'oakvale':
        this.put('oldoak', x, y, 2, 1);
        return 'oldoak';
      case 'birchwood': case 'heath':
        ring('menhir', 3, reg.kind === 'heath' ? 9 : 7);
        this.put('menhir', x, y, 1, 1, true, 3);
        return 'stones';
      case 'goldwood':
        this.put('shrine', x, y, 1, 1);
        ring('lamp', 2, 4);
        return 'shrine';
      case 'pinewood': case 'fen':
        ring('totem', 3, 6);
        this.put('campfire', x, y, 1, 1);
        return 'totems';
      case 'dunes':
        this.put('obelisk', x, y, 1, 1, true, 0);
        for (const [dx, dy] of [[-3, 1], [3, 1], [-2, -2], [2, -2]]) if (this.fits(x + dx, y + dy, 1, 1, L)) this.put('obelisk', x + dx, y + dy, 1, 1, true, 1);
        return 'obelisk';
      case 'frost': case 'highland':
        this.put('cairn', x, y, 2, 1);
        ring('cairn', 3, 4);
        return 'cairn';
    }
    return null;
  }

  /** Small things that make each region recognisable on the way: shrines by roads, menhirs, cairns, totems. */
  private wayside(): void {
    const per: Record<string, StructureKind[]> = {
      oakvale: ['shrine'], goldwood: ['shrine'], birchwood: ['menhir'], heath: ['menhir', 'cairn'],
      pinewood: ['totem'], fen: ['totem'], dunes: ['obelisk'], frost: ['cairn'], highland: ['cairn'],
    };
    const placed = new Uint16Array(this.w.regions.length);
    for (const p of this.candidates(5, 70)) {
      const { x, y } = p;
      if (!this.inb(x, y, 4) || !this.mainland[this.i(x, y)]) continue;
      const r = this.w.region[this.i(x, y)];
      if (r === 255) continue;
      const reg = this.w.regions[r];
      if (placed[r] >= Math.min(16, 3 + reg.area / 2200)) continue;
      const kinds = per[reg.kind];
      const kind = kinds[Math.floor(hash2(x, y, this.w.seed, 71) * kinds.length)];
      // shrines stand beside roads; the rest out in the open
      let sx = x, sy = y;
      if (kind === 'shrine') {
        let found = false;
        for (let d = 0; d < 6 && !found; d++)
          for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]]) {
            const tx = x + dx, ty = y + dy;
            if (this.fits(tx, ty, 1, 1, this.lv(tx, ty)) && [[1, 0], [-1, 0], [0, 1]].some(([ax, ay]) => this.w.paving[this.i(tx + ax, ty + ay)] === Paving.Road)) { sx = tx; sy = ty; found = true; break; }
          }
        if (!found) continue;
      }
      const L = this.lv(sx, sy);
      if (!this.fits(sx, sy, 1, 1, L) || !this.farFromPois(sx, sy, 10) || isBlockingDeco(this.w.deco[this.i(sx, sy)])) continue;
      // keep a walkable ring so nothing gets boxed in
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => this.w.solid[this.i(sx + dx, sy + dy)])) continue;
      const st = this.put(kind, sx, sy, 1, 1, true, kind === 'obelisk' ? 1 : Math.floor(this.rnd() * 8));
      if (kind === 'menhir' && reg.kind === 'dunes') st.theme = 'sand';
      placed[r]++;
    }
  }

  // ------------------------------------------------------------------ roads
  // ------------------------------------------------------------------ farmland again (maintenance)
  refarm(poi: Poi, blocked: (x: number, y: number) => boolean): void {
    const R = poi.kind === 'capital' ? 40 : 34, near = (x: number, y: number) => Math.abs(x - poi.x) <= R && Math.abs(y - poi.y) <= R;
    const FARM = new Set<number>([Paving.Field, Paving.Garden, Paving.Pasture]);
    const oldFarm = (x: number, y: number) => this.inb(x, y) && FARM.has(this.w.paving[this.i(x, y)]);
    const nextToFarm = (st: Structure) => { for (let y = st.y - 1; y <= st.y + st.h; y++) for (let x = st.x - 1; x <= st.x + st.w; x++) if (oldFarm(x, y)) return true; return false; };
    const gone = new Set<Structure>();
    for (const st of this.w.structures) {
      if (st.locked || st.gen || !near(st.x, st.y) || blocked(st.x, st.y)) continue;
      if (st.kind === 'fence' || st.kind === 'fencev' || st.kind === 'gate' || st.kind === 'scarecrow' || st.kind === 'windmill') gone.add(st);
      else if ((st.kind === 'hay' || st.kind === 'wheelbarrow') && nextToFarm(st)) gone.add(st);
    }
    for (const st of gone) for (let y = st.y; y < st.y + st.h; y++) for (let x = st.x; x < st.x + st.w; x++) this.w.solid[this.i(x, y)] = 0;
    this.w.structures = this.w.structures.filter((st) => !gone.has(st));
    for (let y = poi.y - R; y <= poi.y + R; y++) for (let x = poi.x - R; x <= poi.x + R; x++) if (oldFarm(x, y) && !blocked(x, y)) this.w.paving[this.i(x, y)] = Paving.None;
    // what stands keeps its ground: every building's box and doorstep, locked areas
    this.mainland.fill(1);
    for (const st of this.w.structures) {
      for (let y = st.y; y < st.y + st.h; y++) for (let x = st.x; x < st.x + st.w; x++) if (this.inb(x, y)) this.taken[this.i(x, y)] = 1;
      if (st.door && this.inb(st.door.x, st.door.y)) this.taken[this.i(st.door.x, st.door.y)] = 1;
    }
    for (let y = poi.y - R - 10; y <= poi.y + R + 10; y++) for (let x = poi.x - R - 10; x <= poi.x + R + 10; x++) if (this.inb(x, y) && blocked(x, y)) this.taken[this.i(x, y)] = 1;
    const L = this.lv(poi.x, poi.y);
    const house = this.w.structures.find((st) => st.kind === 'house' && near(st.x, st.y));
    this.theme = house?.theme ?? this.styleFor(poi.trait ?? 'farming', poi.x, poi.y);
    const ns = this.w.structures.length;
    this.doors = [];
    this.farmland(poi.x, poi.y, L, poi.kind === 'capital' ? 'farming' : poi.trait ?? 'farming', poi.kind === 'capital');
    for (const st of this.w.structures.slice(0, ns)) {
      if (st.kind !== 'house' || !st.door || !near(st.x, st.y) || st.ruined) continue;
      if (this.rnd() < 0.35) this.kitchenGarden(st, st.door, this.lv(st.door.x, st.door.y));
      else if (poi.trait === 'farming' && this.rnd() < 0.3) this.smallYard(st, st.door, this.lv(st.door.x, st.door.y));
    }
    this.homes = this.homes.filter((h) => h.st.kind === 'barn'); // new barns get their yards
    this.homesteads(L, poi.trait ?? 'farming');
    this.footpaths(L);
    orientProps(this.w, this.w.structures.slice(ns).filter((st) => !st.model));
  }

  // ------------------------------------------------------------------ editor tools
  site(kind: SiteKind, a: { x0: number; y0: number; x1: number; y1: number }, o: SiteOpts): Poi | null {
    this.mainland.fill(1);
    // existing buildings keep their sprite boxes; locked areas take nothing new
    for (const st of this.w.structures) for (let y = st.y; y < st.y + st.h; y++) for (let x = st.x; x < st.x + st.w; x++) if (this.inb(x, y)) this.taken[this.i(x, y)] = 1;
    for (let y = Math.max(0, a.y0 - 40); y <= Math.min(this.size - 1, a.y1 + 40); y++)
      for (let x = Math.max(0, a.x0 - 40); x <= Math.min(this.size - 1, a.x1 + 40); x++) if (o.blocked(x, y)) { this.taken[this.i(x, y)] = 1; this.mainland[this.i(x, y)] = 0; }
    const LAND = [Biome.Grass, Biome.Forest, Biome.Hills, Biome.Sand, Biome.Desert, Biome.Snow];
    const r = kind === 'capital' ? 6 : kind === 'camp' ? 2 : 3;
    const allowed = kind === 'capital' ? [Biome.Grass, Biome.Forest, Biome.Hills] : kind === 'camp' ? [...LAND, Biome.Swamp] : LAND;
    // spots from the middle of the area outwards, a little shuffled by the seed
    const cx = (a.x0 + a.x1) >> 1, cy = (a.y0 + a.y1) >> 1;
    const spots: Pt[] = [];
    for (let y = a.y0; y <= a.y1; y++) for (let x = a.x0; x <= a.x1; x++) spots.push({ x, y });
    spots.sort((p, q) => Math.hypot(p.x - cx, p.y - cy) * (0.7 + 0.6 * hash2(p.x, p.y, o.seed, 5)) - Math.hypot(q.x - cx, q.y - cy) * (0.7 + 0.6 * hash2(q.x, q.y, o.seed, 5)));
    let tries = 0;
    for (const p of spots) {
      if (tries > (kind === 'castle' || kind === 'capital' ? 600 : 80)) break;
      if (!this.flat(p.x, p.y, r, allowed)) continue;
      tries++;
      const n = this.w.pois.length, ns = this.w.structures.length;
      // a failed attempt must leave nothing behind (the generator clears ground before it knows it fits)
      const R = 48, wx0 = Math.max(0, p.x - R), wy0 = Math.max(0, p.y - R), wx1 = Math.min(this.size - 1, p.x + R), wy1 = Math.min(this.size - 1, p.y + R);
      const LAYERS = [this.w.deco, this.w.paving, this.w.solid, this.w.ramp, this.w.level, this.taken];
      const saved = LAYERS.map((arr) => { const out: Uint8Array[] = []; for (let y = wy0; y <= wy1; y++) out.push(arr.slice(y * this.size + wx0, y * this.size + wx1 + 1)); return out; });
      const lists = { st: this.w.structures.length, stakes: this.w.stakes.slice(), roads: this.w.roads.length };
      const undo = () => {
        LAYERS.forEach((arr, k) => saved[k].forEach((row, j) => arr.set(row, (wy0 + j) * this.size + wx0)));
        this.w.structures.length = lists.st; this.w.stakes = lists.stakes; this.w.roads.length = lists.roads; this.w.pois.length = n;
      };
      let poi: Poi | null = null;
      if (kind === 'village' || kind === 'port') poi = this.village(p.x, p.y, kind, false, o.trait);
      else if (kind === 'capital') poi = this.capital(p.x, p.y) ? this.w.pois[this.w.pois.length - 1] : null;
      else if (kind === 'castle') { this.castle(p.x, p.y); poi = this.w.pois.length > n ? this.w.pois[this.w.pois.length - 1] : null; }
      else poi = this.banditCamp(p.x, p.y) ? this.w.pois[this.w.pois.length - 1] ?? null : null;
      if (!poi || this.w.pois.length === n) { undo(); continue; }
      // smaller pieces get their 3D models, as in buildFeatures
      orientProps(this.w, this.w.structures.slice(ns).filter((st) => !st.model));
      fenceModels(this.w);
      if (o.connect && kind !== 'camp') this.connect(this.endpoints.get(poi.id) ?? { x: poi.x, y: poi.y + 1 }, 160);
      return poi;
    }
    return null;
  }

  connect(from: Pt, reach: number, to?: Pt): boolean {
    this.mainland.fill(1);
    let best = to ?? null, bd = Infinity;
    if (!best)
      for (let y = Math.max(0, from.y - reach); y <= Math.min(this.size - 1, from.y + reach); y++)
        for (let x = Math.max(0, from.x - reach); x <= Math.min(this.size - 1, from.x + reach); x++) {
          const pv = this.w.paving[this.i(x, y)];
          if (pv !== Paving.Road && pv !== Paving.Bridge) continue;
          const d = Math.hypot(x - from.x, y - from.y);
          // not a road of the place itself
          if (d > 18 && d < bd) { bd = d; best = { x, y }; }
        }
    if (!best) return false;
    const path = this.roadPath(from, best);
    if (!path) return false;
    this.paveRoad(path);
    return true;
  }

  private roads(): void {
    const nodes = this.w.pois.filter((p) => SETTLED.includes(p.kind) && this.endpoints.has(p.id));
    if (nodes.length < 2) return;
    // minimum spanning tree (Prim) + a few extra links so the network has loops
    const inTree = new Set([nodes[0].id]);
    const edges: [Poi, Poi][] = [];
    while (inTree.size < nodes.length) {
      let best: [Poi, Poi] | null = null, bd = Infinity;
      for (const a of nodes) if (inTree.has(a.id))
        for (const b of nodes) if (!inTree.has(b.id)) {
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < bd) { bd = d; best = [a, b]; }
        }
      if (!best) break;
      inTree.add(best[1].id);
      edges.push(best);
    }
    for (const a of nodes) {
      const near = nodes.filter((b) => b !== a).sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y));
      const b = near[1];
      if (b && Math.hypot(b.x - a.x, b.y - a.y) < 110 && hash2(a.id, b.id, this.w.seed, 61) < 0.5 && !edges.some(([p, q]) => (p === a && q === b) || (p === b && q === a))) edges.push([a, b]);
    }
    edges.sort((p, q) => Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) - Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y));
    for (const [a, b] of edges) {
      const path = this.roadPath(this.endpoints.get(a.id)!, this.endpoints.get(b.id)!);
      if (path) this.paveRoad(path);
    }
  }

  private roadCost(x: number, y: number): number {
    const i = this.i(x, y);
    if (this.w.solid[i]) return -1;
    const pv = this.w.paving[i];
    if (pv === Paving.Road || pv === Paving.Plaza || pv === Paving.Bridge) return 0.35;
    if (pv === Paving.Path) return 0.6;
    if (pv === Paving.Yard) return 0.9;
    if (pv === Paving.Field || pv === Paving.Dock || pv === Paving.Garden || pv === Paving.Pasture || pv === Paving.Rail) return -1;
    switch (this.w.biome[i]) {
      case Biome.Deep: case Biome.Water: case Biome.Mountain: return -1;
      case Biome.River: case Biome.Ford: return 7;
      case Biome.Swamp: return 4;
      case Biome.Desert: case Biome.Snow: return 2;
      case Biome.Forest: return 1.6;
      case Biome.Hills: return 1.5;
      default: return 1;
    }
  }

  private roadPath(from: Pt, to: Pt, limit = 2500000): Pt[] | null {
    const N = this.size * this.size;
    if (!this.wander) this.wander = new Noise2D(this.w.seed ^ 0x2f1);
    if (!this.g) { this.g = new Float32Array(N); this.came = new Int32Array(N); this.stamp = new Uint32Array(N); }
    const sid = ++this.search;
    const G = (n: number) => (this.stamp[n] === sid ? this.g[n] : Infinity);
    const came = { get: (n: number) => (this.stamp[n] === sid ? this.came[n] : -1) };
    const heap: [number, number][] = [];
    const push = (f: number, n: number) => {
      heap.push([f, n]);
      let k = heap.length - 1;
      while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let k = 0;
        for (;;) {
          const l = k * 2 + 1, r = l + 1;
          let m = k;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === k) break;
          [heap[m], heap[k]] = [heap[k], heap[m]]; k = m;
        }
      }
      return top;
    };
    const s = this.i(from.x, from.y), t = this.i(to.x, to.y);
    this.stamp[s] = sid; this.g[s] = 0; this.came[s] = -1;
    push(0, s);
    let visits = 0;
    while (heap.length && visits++ < limit) {
      const [, cur] = pop();
      if (cur === t) break;
      const cx = cur % this.size, cy = (cur / this.size) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (!this.inb(nx, ny, 1)) continue;
        const ni = this.i(nx, ny);
        let c = this.roadCost(nx, ny);
        if (c < 0 && ni !== t) continue;
        if (c < 0) c = 1;
        const dl = Math.abs(this.w.level[ni] - this.w.level[cur]);
        if (dl > 1) continue;
        if (dl === 1) c += 6;
        // a little low-frequency noise makes roads meander like real paths
        c += (this.wander.noise(nx * 0.08, ny * 0.08) + 1) * 0.45;
        const pc = came.get(cur);
        if (pc >= 0 && (cur - pc) !== (ni - cur)) c += 0.08;
        const ng = G(cur) + c;
        if (ng < G(ni)) {
          this.stamp[ni] = sid; this.g[ni] = ng; this.came[ni] = cur;
          push(ng + (Math.abs(nx - to.x) + Math.abs(ny - to.y)) * 0.6, ni);
        }
      }
    }
    if (came.get(t) < 0) return null;
    const out: Pt[] = [];
    for (let n = t; n !== -1; n = came.get(n)) out.push({ x: n % this.size, y: (n / this.size) | 0 });
    return out.reverse();
  }

  private paveRoad(path: Pt[]): void {
    // long roads between towns are proper roads; short links become grassy cart tracks now and then
    this.w.roads.push({ kind: path.length < 60 && this.rnd() < 0.5 ? 'track' : 'road', pts: path.map((p) => [p.x, p.y]) });
    for (let k = 0; k < path.length; k++) {
      const { x, y } = path[k];
      const i = this.i(x, y);
      const bb = this.w.biome[i];
      if (this.w.paving[i] === Paving.None || this.w.paving[i] === Paving.Road || this.w.paving[i] === Paving.Yard) {
        this.w.paving[i] = bb === Biome.River || bb === Biome.Ford || bb === Biome.Water || bb === Biome.Deep ? Paving.Bridge : Paving.Road;
      }
      if (this.w.deco[i] !== Deco.Peak) this.w.deco[i] = Deco.None;
      if (k > 0) {
        const p = path[k - 1], j = this.i(p.x, p.y);
        if (Math.abs(this.w.level[i] - this.w.level[j]) === 1) this.addRamp(i, j);
      }
    }
  }
}

// ------------------------------------------------------------------ editor tools
export type SiteKind = 'village' | 'port' | 'capital' | 'castle' | 'camp';
export interface SiteOpts {
  seed: number;
  /** What a village lives from (undefined: chosen from its surroundings, as in the world generator). */
  trait?: VillageTrait;
  /** Lay a road from the new place to the nearest existing road. */
  connect: boolean;
  /** Tiles nothing may be built on (locked areas). */
  blocked: (x: number, y: number) => boolean;
}

/**
 * Build one settlement, castle or bandit camp inside a tile rectangle with the world generator's
 * own code (the same layouts, houses, fields, walls and camps as a generated world).
 * Returns the new place, or null when there is no fitting spot in the area.
 */
export function buildSite(w: World, kind: SiteKind, area: { x0: number; y0: number; x1: number; y1: number }, o: SiteOpts, addRamp: (a: number, b: number) => void): Poi | null {
  return new Features(w, addRamp, o.seed).site(kind, area, o);
}

/** Lay a road from a tile to the nearest existing road (within `reach` tiles). */
export function buildRoad(w: World, from: { x: number; y: number }, reach: number, seed: number, addRamp: (a: number, b: number) => void, to?: { x: number; y: number }): boolean {
  return new Features(w, addRamp, seed).connect(from, reach, to);
}

/**
 * Lay out a settlement's farm country again with the current farm generator (map maintenance and
 * editor use): old fields, gardens, pastures, their fences, scarecrows and the mill go, new farmsteads,
 * gardens, pastures, orchards and mill fields come, with paths to their gates. Locked objects and
 * tiles for which `blocked` says so are kept and built round.
 */
export function rebuildFarmland(w: World, poi: Poi, seed: number, addRamp: (a: number, b: number) => void, blocked: (x: number, y: number) => boolean = () => false): void {
  new Features(w, addRamp, seed).refarm(poi, blocked);
}
