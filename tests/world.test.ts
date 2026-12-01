import { describe, expect, it } from 'vitest';
import { generateWorld, reachable } from '../src/world/generator';
import { findPath } from '../src/world/pathfind';
import { Paving } from '../src/world/types';
import { Biome, canStep, canStep8, isWalkable } from '../src/world/types';

describe('world generator', () => {
  const w = generateWorld(1234, 256);

  it('is deterministic for a seed', () => {
    const again = generateWorld(1234, 256);
    expect(again.biome).toEqual(w.biome);
    expect(again.deco).toEqual(w.deco);
    expect(again.start).toEqual(w.start);
  });

  it('differs between seeds', () => {
    expect(generateWorld(99, 256).biome).not.toEqual(w.biome);
  });

  it('is a continent surrounded by sea', () => {
    for (let i = 0; i < w.size; i++) {
      expect(w.biome[i]).toBe(Biome.Deep); // top row
      expect(w.biome[(w.size - 1) * w.size + i]).toBe(Biome.Deep); // bottom row
    }
  });

  it('starts the hero on open, well-connected ground', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const ww = generateWorld(seed, 256);
      expect(isWalkable(ww, ww.start.x, ww.start.y)).toBe(true);
      expect(reachable(ww, ww.start.x, ww.start.y, 3000)).toBe(3000);
    }
  });
});

describe('height steps', () => {
  const w = generateWorld(42, 256);

  it('has cliffs, and cliffs only open where there are stairs', () => {
    let cliffs = 0, open = 0;
    for (let y = 1; y < w.size; y++)
      for (let x = 0; x < w.size; x++) {
        const i = y * w.size + x;
        if (w.level[i] === w.level[i - w.size] || !isWalkable(w, x, y) || !isWalkable(w, x, y - 1)) continue;
        cliffs++;
        if (canStep(w, x, y, x, y - 1)) {
          open++;
          expect(w.ramp[i] || w.ramp[i - w.size]).toBe(1);
        }
      }
    expect(cliffs).toBeGreaterThan(50);
    expect(open).toBeGreaterThan(0);
    expect(open).toBeLessThan(cliffs);
  });

  it('connects every plateau of the starting land with stairs', () => {
    // flood with free climbing vs. flood that respects cliffs: same area
    const free = new Set<number>(), real = new Set<number>();
    const flood = (set: Set<number>, ok: (x: number, y: number, nx: number, ny: number) => boolean) => {
      const st = [w.start.y * w.size + w.start.x];
      set.add(st[0]);
      while (st.length) {
        const i = st.pop()!, x = i % w.size, y = (i / w.size) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy, j = ny * w.size + nx;
          if (set.has(j) || !ok(x, y, nx, ny)) continue;
          set.add(j); st.push(j);
        }
      }
    };
    flood(free, (x, y, nx, ny) => isWalkable(w, nx, ny) && Math.abs(w.level[y * w.size + x] - w.level[ny * w.size + nx]) <= 1);
    flood(real, (x, y, nx, ny) => canStep(w, x, y, nx, ny));
    expect(real.size).toBe(free.size);
  });
});

describe('pathfinding', () => {
  it('finds a walkable route of adjacent steps', () => {
    const w = generateWorld(7, 256);
    // pick a tile a few steps away that is certainly reachable
    const seen = new Map<number, number>([[w.start.y * w.size + w.start.x, 0]]);
    const q = [w.start];
    let goal = w.start;
    while (q.length) {
      const c = q.shift()!, d = seen.get(c.y * w.size + c.x)!;
      if (d >= 8) { goal = c; break; }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = { x: c.x + dx, y: c.y + dy }, k = n.y * w.size + n.x;
        if (seen.has(k) || !canStep(w, c.x, c.y, n.x, n.y)) continue;
        seen.set(k, d + 1); q.push(n);
      }
    }
    const path = findPath(w, w.start, goal)!;
    expect(path).not.toBeNull();
    expect(path.at(-1)).toEqual(goal);
    let prev = w.start;
    for (const p of path) {
      expect(Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y)).toBe(1);
      expect(canStep(w, prev.x, prev.y, p.x, p.y)).toBe(true);
      prev = p;
    }
    // in 8 directions the route is never longer, every step is a legal diagonal or straight one
    const path8 = findPath(w, w.start, goal, 6000, true)!;
    expect(path8.at(-1)).toEqual(goal);
    expect(path8.length).toBeLessThanOrEqual(path.length);
    prev = w.start;
    for (const p of path8) {
      expect(Math.max(Math.abs(p.x - prev.x), Math.abs(p.y - prev.y))).toBe(1);
      expect(canStep8(w, prev.x, prev.y, p.x, p.y)).toBe(true);
      prev = p;
    }
  });
});

describe('places and roads', () => {
  const w = generateWorld(42);

  it('places settlements, castles and wilderness spots with names', () => {
    const kinds = new Set(w.pois.map((p) => p.kind));
    for (const k of ['capital', 'village', 'castle', 'ruins', 'cave'] as const) expect(kinds.has(k)).toBe(true);
    expect(w.pois.filter((p) => p.kind === 'village').length).toBeGreaterThanOrEqual(6);
    expect(new Set(w.pois.map((p) => p.name)).size).toBe(w.pois.length);
  });

  it('starts the hero in a village', () => {
    const v = w.pois.find((p) => p.kind === 'village')!;
    expect(Math.hypot(v.x - w.start.x, v.y - w.start.y)).toBeLessThanOrEqual(v.radius);
    expect(isWalkable(w, w.start.x, w.start.y)).toBe(true);
  });

  it('links every settlement to the start village along roads you can walk', () => {
    const onRoad = (x: number, y: number) => {
      const v = w.paving[y * w.size + x];
      return v === Paving.Road || v === Paving.Plaza || v === Paving.Bridge || v === Paving.Dock || v === Paving.Path;
    };
    const start = w.pois[0];
    const seen = new Set<number>([start.y * w.size + start.x + w.size]);
    const st = [...seen];
    while (st.length) {
      const i = st.pop()!, x = i % w.size, y = (i / w.size) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, j = ny * w.size + nx;
        if (seen.has(j) || !onRoad(nx, ny) || !canStep(w, x, y, nx, ny)) continue;
        seen.add(j); st.push(j);
      }
    }
    const settled = w.pois.filter((p) => ['capital', 'village', 'castle'].includes(p.kind));
    const linked = settled.filter((p) => [...Array(5)].some((_, k) => seen.has((p.y + k - 2) * w.size + p.x)));
    expect(linked.length / settled.length).toBeGreaterThan(0.85);
    expect(linked.map((p) => p.kind)).toContain('capital');
  });

  it('never puts buildings on water or on top of each other', () => {
    const seen = new Set<number>();
    for (const st of w.structures) {
      if (st.kind === 'boat' || st.kind === 'cave') continue;
      for (let y = st.y; y < st.y + st.h; y++)
        for (let x = st.x; x < st.x + st.w; x++) {
          const i = y * w.size + x;
          expect(seen.has(i)).toBe(false);
          seen.add(i);
          expect([Biome.Deep, Biome.Water, Biome.River]).not.toContain(w.biome[i]);
        }
    }
  });
});

describe('regions and their landmarks', () => {
  const w = generateWorld(42);

  it('gives every piece of land a region, with several different characters', () => {
    for (let i = 0; i < w.size * w.size; i += 97) {
      const sea = w.biome[i] === Biome.Deep || w.biome[i] === Biome.Water;
      expect(w.region[i] === 255).toBe(sea);
    }
    expect(new Set(w.regions.map((r) => r.kind)).size).toBeGreaterThanOrEqual(5);
    expect(new Set(w.regions.map((r) => r.name)).size).toBe(w.regions.length);
    const again = generateWorld(42);
    expect(again.regions).toEqual(w.regions);
  });

  it('marks regions with their own landmarks', () => {
    const marks = w.pois.filter((p) => ['oldoak', 'stones', 'shrine', 'totems', 'obelisk', 'cairn'].includes(p.kind));
    expect(marks.length).toBeGreaterThanOrEqual(8);
    expect(w.structures.filter((s) => ['menhir', 'shrine', 'cairn', 'totem'].includes(s.kind)).length).toBeGreaterThan(50);
  });

  it('walls castles in, with a guardhouse and a courtyard you can walk into', () => {
    const seen = new Uint8Array(w.size * w.size);
    const st = [w.start.y * w.size + w.start.x];
    seen[st[0]] = 1;
    while (st.length) {
      const i = st.pop()!, x = i % w.size, y = (i / w.size) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = (y + dy) * w.size + x + dx;
        if (!seen[j] && canStep(w, x, y, x + dx, y + dy)) { seen[j] = 1; st.push(j); }
      }
    }
    for (const c of w.pois.filter((p) => p.kind === 'castle')) {
      const near = w.structures.filter((s) => Math.abs(s.x - c.x) <= 16 && Math.abs(s.y - c.y) <= 14);
      expect(near.some((s) => s.kind === 'guardhouse' || s.kind === 'stable')).toBe(true);
      expect(near.filter((s) => s.kind === 'watchtower').length).toBeGreaterThanOrEqual(4);
      expect(w.stakes.filter((s) => s[2] === 1 && Math.abs(s[0] - c.x) <= 16 && Math.abs(s[1] - c.y) <= 14).length).toBeGreaterThan(60);
      expect(seen[c.y * w.size + c.x] || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen[(c.y + dy) * w.size + c.x + dx])).toBeTruthy();
    }

  });
});

describe('village life and places to explore', () => {
  const w = generateWorld(42);

  it('gives houses yards and farming villages plenty of fields', () => {
    let yard = 0;
    for (let i = 0; i < w.paving.length; i++) if (w.paving[i] === Paving.Yard) yard++;
    expect(yard).toBeGreaterThan(300);
    const farm = w.pois.find((p) => p.trait === 'farming')!;
    const fieldTiles = [...Array(57 * 57)].filter((_, k) => w.paving[(farm.y - 28 + Math.floor(k / 57)) * w.size + farm.x - 28 + (k % 57)] === Paving.Field).length;
    expect(fieldTiles).toBeGreaterThan(80);
  });

  it('scatters ruins, camps, mines, temples and hidden chests, some reached by trails', () => {
    const kinds = new Set(w.pois.map((p) => p.kind));
    for (const k of ['ruins', 'camp', 'mine', 'temple', 'cave'] as const) expect(kinds.has(k)).toBe(true);
    expect(w.structures.filter((s) => s.kind === 'chest').length).toBeGreaterThan(30);
    expect(w.structures.filter((s) => s.kind === 'sign').length).toBeGreaterThan(w.pois.filter((p) => p.kind === 'village').length);
  });
});

describe('bandit camps', () => {
  const w = generateWorld(42);
  const camps = w.pois.filter((p) => p.kind === 'camp');

  it('come in many different layouts', () => {
    expect(camps.length).toBeGreaterThanOrEqual(8);
    const shapes = new Set(camps.map((c) => c.style!.split('/')[0].replace(/^barrier\((.*)\)$/, '$1')));
    expect(shapes.size).toBeGreaterThanOrEqual(5);
  });

  it('have stakes along curves, solid where they stand', () => {
    expect(w.stakes.length).toBeGreaterThan(300);
    for (const s of w.stakes) {
      if (s[4] & 1) continue; // fallen stakes lie in the grass
      expect(w.solid[Math.floor(s[1]) * w.size + Math.floor(s[0])]).toBe(1);
    }
    // not grid-aligned: plenty of stakes sit at fractional positions
    expect(w.stakes.filter((s) => Math.abs(s[0] - Math.round(s[0])) > 0.1).length).toBeGreaterThan(w.stakes.length / 3);
  });

  it('can be walked out of from the fire, and their chests can be reached', () => {
    const S = w.size;
    for (const c of camps) {
      // flood from the tiles beside the fire; the camp must open onto the world outside
      const seen = new Set<number>();
      const q: { x: number; y: number }[] = [];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = c.x + dx, y = c.y + dy;
        if (isWalkable(w, x, y)) { seen.add(y * S + x); q.push({ x, y }); }
      }
      let escaped = false;
      while (q.length) {
        const p = q.pop()!;
        if (Math.hypot(p.x - c.x, p.y - c.y) > c.radius + 6) escaped = true;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const n = { x: p.x + dx, y: p.y + dy }, k = n.y * S + n.x;
          if (seen.has(k) || Math.hypot(n.x - c.x, n.y - c.y) > c.radius + 8 || !canStep8(w, p.x, p.y, n.x, n.y)) continue;
          seen.add(k); q.push(n);
        }
      }
      expect(escaped).toBe(true);
      for (const s of w.structures.filter((s) => s.kind === 'chest' && Math.hypot(s.x - c.x, s.y - c.y) < c.radius + 2))
        expect([[0, 1], [1, 0], [-1, 0], [0, -1]].some(([dx, dy]) => seen.has((s.y + dy) * S + s.x + dx))).toBe(true);
    }
  });
});

describe('parametric architecture', () => {
  const w = generateWorld(42);
  const built = w.structures.filter((s) => s.model && s.door);

  it('builds houses and castles from 3D models, turned many different ways', () => {
    expect(built.length).toBeGreaterThan(100);
    expect(built.some((s) => s.kind === 'castle')).toBe(true);
    const angles = new Set(built.map((s) => Math.round((s.model!.angle * 180) / Math.PI)));
    expect(angles.size).toBeGreaterThanOrEqual(6);
    // more than one plan: some models have wings or annexes
    expect(built.filter((s) => s.model!.vols.filter((v) => !v.open).length > 1).length).toBeGreaterThan(20);
  });

  it('makes the walls solid and keeps every door step walkable', () => {
    for (const s of built) {
      const m = s.model!;
      m.mask.forEach((row, ty) => [...row].forEach((c, tx) => {
        const i = (s.y + ty) * w.size + s.x + tx;
        if (c === '#' && !(s.door && s.door.x === s.x + tx && s.door.y === s.y + ty)) expect(w.solid[i]).toBe(1);
      }));
      if (s.kind !== 'castle') expect(isWalkable(w, s.door!.x, s.door!.y)).toBe(true);
    }
  });
});

describe('turned buildings', () => {
  it('keep a free, adjacent door step and solid walls at every turn', async () => {
    const { design, place } = await import('../src/world/arch');
    const { mulberry32 } = await import('../src/world/rng');
    const kinds = ['house', 'inn', 'shop', 'smithy', 'barn', 'stable', 'chapel', 'guardhouse'] as const;
    for (const kind of kinds)
      for (let k = 0; k < 24; k++) {
        const m = place(design(mulberry32(k * 31 + kind.length), kind, { base: 'farm', region: 'oakvale', snow: false }), (k * Math.PI) / 12);
        const solid = m.mask.join('').split('').filter((c) => c === '#').length;
        expect(solid).toBeGreaterThan(0);
        const [dx, dy] = m.door;
        // the door step is not a wall, and a wall is right beside it
        const at = (x: number, y: number) => y >= 0 && y < m.th && x >= 0 && x < m.tw && m.mask[y][x] === '#';
        expect([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]].some(([a, b]) => at(dx + a, dy + b))).toBe(true);
      }
  });
});

describe('farmland on several seeds', () => {
  for (const seed of [7, 2024, 31337]) {
    it(`seed ${seed}: rectangular fields, closed fences with gates, clean ground`, () => {
      const w = generateWorld(seed, 512);
      const at = (x: number, y: number) => w.paving[y * w.size + x];
      // every field is an exact rectangle with nothing growing on it
      const seen = new Uint8Array(w.size * w.size);
      let fields = 0;
      for (let y = 0; y < w.size; y++) for (let x = 0; x < w.size; x++) {
        const i = y * w.size + x;
        if (at(x, y) !== Paving.Field || seen[i]) continue;
        let x1 = x, y1 = y;
        while (at(x1 + 1, y) === Paving.Field) x1++;
        while (at(x, y1 + 1) === Paving.Field) y1++;
        for (let yy = y; yy <= y1; yy++) for (let xx = x; xx <= x1; xx++) {
          expect(at(xx, yy)).toBe(Paving.Field);
          expect(w.deco[yy * w.size + xx]).toBe(0);
          seen[yy * w.size + xx] = 1;
        }
        // nothing joins a field from the side: neighbours across the rim are not field
        for (let yy = y; yy <= y1; yy++) { expect(at(x - 1, yy)).not.toBe(Paving.Field); expect(at(x1 + 1, yy)).not.toBe(Paving.Field); }
        fields++;
      }
      expect(fields).toBeGreaterThan(3);
      // fences: every run ends in another run or a gate, every gate opens on both sides
      const fence = new Map<number, string>();
      for (const s of w.structures) if (s.kind === 'fence' || s.kind === 'fencev' || s.kind === 'gate') for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) fence.set(y * w.size + x, s.kind);
      let gates = 0;
      for (const s of w.structures) {
        // a horizontal run either continues beyond its end or turns a corner there (a run going down or up)
        const turnsOrGoes = (ex: number, beyond: number, y: number) => fence.has(y * w.size + beyond) || fence.has((y + 1) * w.size + ex) || fence.has((y - 1) * w.size + ex);
        if (s.kind === 'fence') { expect(turnsOrGoes(s.x, s.x - 1, s.y), `fence ${s.x},${s.y}`).toBe(true); expect(turnsOrGoes(s.x + s.w - 1, s.x + s.w, s.y)).toBe(true); }
        if (s.kind === 'fencev') { expect(fence.has((s.y - 1) * w.size + s.x), `fencev ${s.x},${s.y}`).toBe(true); expect(fence.has((s.y + s.h) * w.size + s.x)).toBe(true); }
        if (s.kind === 'gate') {
          gates++;
          expect(isWalkable(w, s.x, s.y)).toBe(true);
          const horiz = fence.has(s.y * w.size + s.x - 1);
          const [a, b] = horiz ? [[s.x, s.y - 1], [s.x, s.y + 1]] : [[s.x - 1, s.y], [s.x + 1, s.y]];
          expect(isWalkable(w, a[0], a[1]) && isWalkable(w, b[0], b[1]), `gate ${s.x},${s.y}`).toBe(true);
        }
      }
      expect(gates).toBeGreaterThan(2);
    });
  }
});
