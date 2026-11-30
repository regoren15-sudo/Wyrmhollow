import { NameGen } from './names';
import { Noise2D } from './noise';
import { hash2, mulberry32 } from './rng';
import { Biome, Deco, Paving, Poi, PoiKind, Structure, StructureKind, World, isWaterBiome } from './types';

/**
 * Places points of interest (settlements, castles, ruins, caves...) and links the settlements with roads.
 * Runs inside world generation, so it must stay deterministic: only the seeded rng / hashes are used.
 */

type Pt = { x: number; y: number };

const SETTLED: PoiKind[] = ['capital', 'village', 'port', 'castle'];

export function buildFeatures(w: World, addRamp: (a: number, b: number) => void): void {
  const f = new Features(w, addRamp);
  f.run();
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

  constructor(private w: World, private addRamp: (a: number, b: number) => void) {
    this.size = w.size;
    this.rnd = mulberry32(w.seed ^ 0x51ab1e);
    this.names = new NameGen(mulberry32(w.seed ^ 0x7a3e));
    this.mainland = new Uint8Array(this.size * this.size);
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
    const s: Structure = { kind, x, y, w: wdt, h: hgt, variant };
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
  private fits(x: number, y: number, wdt: number, hgt: number, L: number): boolean {
    for (let yy = y; yy < y + hgt; yy++)
      for (let xx = x; xx < x + wdt; xx++) {
        if (!this.inb(xx, yy, 2)) return false;
        const i = this.i(xx, yy);
        const bb = this.w.biome[i];
        if (isWaterBiome(bb) || bb === Biome.Ford || bb === Biome.Mountain || this.w.solid[i] || this.w.paving[i] || this.w.level[i] !== L) return false;
      }
    return true;
  }

  private addPoi(kind: PoiKind, x: number, y: number, radius: number): Poi {
    const p: Poi = { id: this.w.pois.length, kind, name: this.names.name(kind), x, y, radius };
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
    const startSpot = this.findNear(c, c, 5, [Biome.Grass, Biome.Forest]);
    if (!startSpot) return;
    this.computeMainland(startSpot);
    const start = this.village(startSpot.x, startSpot.y, 'village', true)!;
    this.w.start = { x: start.x, y: start.y + 2 };

    // capital: the best flat spot 50+ tiles away
    for (const p of this.candidates(6, 10)) {
      if (Math.hypot(p.x - start.x, p.y - start.y) < 50 || Math.hypot(p.x - c, p.y - c) > this.size * 0.3) continue;
      if (this.flat(p.x, p.y, 9, [Biome.Grass, Biome.Forest, Biome.Hills])) { this.capital(p.x, p.y); break; }
    }
    const villages = Math.round(this.size / 48);
    for (const p of this.candidates(5, 20)) {
      if (this.w.pois.filter((q) => q.kind === 'village').length >= villages) break;
      if (!this.farFromPois(p.x, p.y, 36)) continue;
      if (this.flat(p.x, p.y, 6, [Biome.Grass, Biome.Forest, Biome.Hills, Biome.Sand, Biome.Desert, Biome.Snow])) this.village(p.x, p.y, 'village', false);
    }
    this.ports(3);
    for (const p of this.candidates(7, 30)) {
      if (this.w.pois.filter((q) => q.kind === 'castle').length >= Math.round(this.size / 150)) break;
      if (!this.farFromPois(p.x, p.y, 45)) continue;
      if (this.lv(p.x, p.y) >= 1 && this.flat(p.x, p.y, 4, [Biome.Grass, Biome.Hills, Biome.Forest, Biome.Snow])) this.castle(p.x, p.y);
    }
    this.wild();
    this.roads();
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
  private plaza(cx: number, cy: number, r: number): void {
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) this.w.paving[this.i(x, y)] = Paving.Plaza;
  }

  private houses(cx: number, cy: number, slots: [number, number][], count: number, L: number): number {
    const order = slots.map((s) => ({ s, k: this.rnd() })).sort((a, b) => a.k - b.k).map((o) => o.s);
    let made = 0;
    for (const [dx, dy] of order) {
      if (made >= count) break;
      const x = cx + dx, y = cy + dy;
      if (!this.fits(x, y, 2, 2, L) || !this.fits(x, y + 2, 2, 1, L)) continue; // keep the doorstep free
      this.put('house', x, y, 2, 2);
      made++;
    }
    return made;
  }

  private fields(cx: number, cy: number, r: number, L: number, n: number): void {
    const spots: [number, number][] = [[r + 1, -2], [-r - 5, -2], [-2, r + 1], [-2, -r - 4], [r + 1, 2], [-r - 5, 2]];
    let made = 0;
    for (const [dx, dy] of spots.sort(() => this.rnd() - 0.5)) {
      if (made >= n) break;
      const x = cx + dx, y = cy + dy, fw = 4, fh = 3;
      if (!this.fits(x - 1, y - 1, fw + 2, fh + 2, L)) continue;
      let ok = true;
      for (let yy = y; yy < y + fh && ok; yy++) for (let xx = x; xx < x + fw; xx++) if (this.b(xx, yy) !== Biome.Grass && this.b(xx, yy) !== Biome.Forest && this.b(xx, yy) !== Biome.Hills) ok = false;
      if (!ok) continue;
      for (let yy = y; yy < y + fh; yy++) for (let xx = x; xx < x + fw; xx++) { this.w.paving[this.i(xx, yy)] = Paving.Field; this.w.deco[this.i(xx, yy)] = Deco.None; }
      this.put('fence', x, y - 1, fw, 1, true, 0);
      made++;
    }
  }

  private village(cx: number, cy: number, kind: PoiKind, isStart: boolean): Poi | null {
    const L = this.lv(cx, cy);
    this.clear(cx, cy, 7);
    const poi = this.addPoi(kind, cx, cy, 7);
    this.plaza(cx, cy, 1);
    this.put('well', cx, cy, 1, 1);
    const slots: [number, number][] = [[-4, -4], [2, -4], [-4, 2], [2, 2], [-1, -6], [-7, -1], [5, -1], [-1, 4], [-7, -5], [5, -5], [-7, 3], [5, 3]];
    if (isStart) this.put('inn', cx + 2, cy - 4, 3, 2);
    this.houses(cx, cy, slots, isStart ? 5 : 3 + Math.floor(this.rnd() * 4), L);
    if (this.fits(cx - 2, cy + 2, 1, 1, L)) this.put('sign', cx - 2, cy + 2, 1, 1, true, 0);
    this.fields(cx, cy, 7, L, kind === 'port' ? 0 : 1 + Math.floor(this.rnd() * 2));
    if (this.rnd() < 0.35) {
      for (const [dx, dy] of [[7, -7], [-9, -7], [7, 5], [-9, 5]])
        if (this.fits(cx + dx, cy + dy, 2, 3, L)) { this.put('windmill', cx + dx, cy + dy + 1, 2, 2); break; }
    }
    this.endpoints.set(poi.id, { x: cx, y: cy + 1 });
    return poi;
  }

  private capital(cx: number, cy: number): void {
    const L = this.lv(cx, cy);
    this.clear(cx, cy, 10);
    const poi = this.addPoi('capital', cx, cy, 10);
    this.plaza(cx, cy, 2);
    this.put('well', cx, cy, 1, 1);
    this.put('castle', cx - 2, cy - 8, 4, 3);
    for (let y = cy - 5; y <= cy - 3; y++) this.w.paving[this.i(cx, y)] = Paving.Plaza;
    this.w.paving[this.i(cx - 1, cy - 5)] = Paving.Plaza; this.w.paving[this.i(cx + 1, cy - 5)] = Paving.Plaza;
    for (const [dx, dy] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) this.put('stall', cx + dx, cy + dy, 1, 1);
    this.put('inn', cx + 4, cy - 1, 3, 2);
    const slots: [number, number][] = [[-5, -4], [3, -5], [-6, -1], [-5, 3], [3, 4], [-1, 5], [6, 3], [-8, 3], [6, -4], [-8, -4], [-2, 8], [2, 8], [-9, 0], [8, 0]];
    this.houses(cx, cy, slots, 10, L);
    this.fields(cx, cy, 9, L, 2);
    this.endpoints.set(poi.id, { x: cx, y: cy + 2 });
  }

  private castle(cx: number, cy: number): void {
    this.clear(cx, cy, 5);
    const poi = this.addPoi('castle', cx, cy, 5);
    this.put('castle', cx - 2, cy - 2, 4, 3);
    for (let y = cy + 1; y <= cy + 2; y++) for (let x = cx - 1; x <= cx + 1; x++) this.w.paving[this.i(x, y)] = Paving.Plaza;
    this.endpoints.set(poi.id, { x: cx, y: cy + 2 });
  }

  private ports(n: number): void {
    let made = 0;
    for (const p of this.candidates(4, 40)) {
      if (made >= n) break;
      if (!this.farFromPois(p.x, p.y, 40)) continue;
      // need open sea right next to a flat bit of coast
      const dirs: [number, number][] = [[0, 1], [1, 0], [-1, 0], [0, -1]];
      for (const [dx, dy] of dirs) {
        const cx = p.x - dx * 6, cy = p.y - dy * 6; // village centre inland
        if (!this.flat(cx, cy, 4, [Biome.Grass, Biome.Sand, Biome.Forest, Biome.Hills])) continue;
        // walk from the village towards the sea
        let sx = cx, sy = cy, shore: Pt | null = null;
        for (let k = 0; k < 10; k++) {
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
        const poi = this.village(cx, cy, 'port', false)!;
        poi.radius = 9;
        // road from the plaza to the shore, then a wooden dock
        let x = cx, y = cy + (dy === 0 ? 1 : 0);
        while (x !== shore.x || y !== shore.y) {
          if (x !== shore.x) x += Math.sign(shore.x - x); else y += Math.sign(shore.y - y);
          const i = this.i(x, y);
          if (!this.w.solid[i] && this.w.paving[i] === Paving.None) { this.w.paving[i] = Paving.Road; this.w.deco[i] = Deco.None; }
        }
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
    for (const p of this.candidates(4, 50)) {
      const x = p.x, y = p.y;
      if (!this.inb(x, y, 8) || !this.mainland[this.i(x, y)]) continue;
      const bb = this.b(x, y);
      // caves: a walkable spot right below a mountain wall
      if (count('cave') < 7 * s && this.b(x, y - 1) === Biome.Mountain && bb !== Biome.Mountain && !isWaterBiome(bb) && this.farFromPois(x, y, 28)
          && this.flat(x, y + 1, 1, [Biome.Grass, Biome.Hills, Biome.Forest, Biome.Snow, Biome.Desert, Biome.Sand])) {
        this.clear(x, y, 1);
        for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [0, -2]]) if (this.inb(x + dx, y + dy)) this.w.deco[this.i(x + dx, y + dy)] = Deco.None;
        this.w.structures.push({ kind: 'cave', x, y: y - 1, w: 1, h: 1, variant: 0 });
        this.addPoi('cave', x, y, 3);
        continue;
      }
      if (count('darktower') < 1 && bb === Biome.Swamp && this.farFromPois(x, y, 40) && this.flat(x, y, 2, [Biome.Swamp])) {
        this.clear(x, y, 3);
        this.put('darktower', x, y, 1, 1);
        this.addPoi('darktower', x, y + 1, 4);
        continue;
      }
      if (count('tower') < 4 * s && (bb === Biome.Hills || bb === Biome.Grass) && this.lv(x, y) >= 1 && this.farFromPois(x, y, 35) && this.flat(x, y, 2, [Biome.Hills, Biome.Grass, Biome.Forest])) {
        this.clear(x, y, 2);
        this.put('tower', x, y, 1, 1);
        this.addPoi('tower', x, y + 1, 3);
        continue;
      }
      if (count('ruins') < 6 * s && (bb === Biome.Forest || bb === Biome.Grass || bb === Biome.Desert || bb === Biome.Hills) && this.farFromPois(x, y, 30) && this.flat(x, y, 2, [Biome.Forest, Biome.Grass, Biome.Desert, Biome.Hills, Biome.Sand])) {
        this.clear(x, y, 3);
        this.put('ruins', x - 1, y - 1, 3, 2);
        this.addPoi('ruins', x, y + 1, 4);
        continue;
      }
      if (count('camp') < 4 * s && bb === Biome.Forest && this.farFromPois(x, y, 35) && this.flat(x, y, 2, [Biome.Forest, Biome.Grass])) {
        this.clear(x, y, 3);
        this.put('campfire', x, y, 1, 1);
        this.put('tent', x - 2, y - 1, 1, 1);
        this.put('tent', x + 2, y - 1, 1, 1);
        if (this.rnd() < 0.6) this.put('tent', x, y - 2, 1, 1);
        this.addPoi('camp', x, y + 1, 4);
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

  // ------------------------------------------------------------------ roads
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
    if (pv === Paving.Field || pv === Paving.Dock) return -1;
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

  private roadPath(from: Pt, to: Pt): Pt[] | null {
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
    while (heap.length && visits++ < 400000) {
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
    for (let k = 0; k < path.length; k++) {
      const { x, y } = path[k];
      const i = this.i(x, y);
      const bb = this.w.biome[i];
      if (this.w.paving[i] === Paving.None || this.w.paving[i] === Paving.Road) {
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
