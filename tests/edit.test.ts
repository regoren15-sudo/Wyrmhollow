import { describe, expect, it } from 'vitest';
import { generateWorld } from '../src/world/generator';
import { bakeWorld } from '../src/world/store/bake';
import { Draft, History, getObject } from '../src/world/edit/changes';
import { moved, replaceObjects } from '../src/world/edit/ops';
import { recipeOf, rebuilt, turned } from '../src/world/edit/recipes';
import { objectProblems } from '../src/world/edit/checks';
import { GENERATORS, runGenerator } from '../src/world/edit/generators';
import type { Structure, World } from '../src/world/types';
import { hashText } from '../src/world/store/codec';
import { UidKind, makeUid } from '../src/world/store/format';

const noLocks = (_x: number, _y: number) => false;
let uidN = 100000;
const uid = (k: UidKind) => makeUid(k, uidN++);
const snap = (w: World) => hashText([w.solid, w.deco, w.paving].map((a) => Array.from(a).join(',')).join('|')) + JSON.stringify(w.structures.map((s) => [s.uid, s.x, s.y, s.w, s.h, s.model?.angle, s.door]));

describe('world editor core', () => {
  const w = generateWorld(777, 256);
  bakeWorld(w, { id: 't', name: 'T', seed: 777 }); // ids
  const houses = w.structures.filter((s) => s.kind === 'house' && s.model);

  it('moves an object with its collision and undoes it exactly', () => {
    const before = snap(w);
    const h = new History(w);
    const st = houses[0];
    let done = false;
    for (const [dx, dy] of [[3, 0], [-3, 0], [0, 3], [0, -3], [5, 5], [-5, -5], [6, 0], [0, 6]]) {
      const d = new Draft(w, 'move');
      if (!replaceObjects(d, [[st, moved(st, dx, dy)]], noLocks).length) {
        h.push(d.c);
        const now = getObject(w, st.uid!)!;
        expect(now.x).toBe(st.x + dx);
        st.model!.mask.forEach((row, ty) => [...row].forEach((c, tx) => {
          const x = now.x + tx, y = now.y + ty;
          if (c === '#' && !(now.door!.x === x && now.door!.y === y)) expect(w.solid[y * w.size + x]).toBe(1);
        }));
        done = true;
        break;
      }
    }
    expect(done).toBe(true);
    h.undo();
    expect(snap(w)).toBe(before);
    h.redo();
    expect(snap(w)).not.toBe(before);
    h.undo();
    expect(snap(w)).toBe(before);
  });

  it('refuses to move a building onto another one', () => {
    const [a, b] = houses;
    const d = new Draft(w, 'move');
    const c = replaceObjects(d, [[a, moved(a, b.x - a.x, b.y - a.y)]], noLocks);
    expect(c.some((k) => k.why === 'occupied')).toBe(true);
    expect(d.empty).toBe(true);
  });

  it('protects locked objects and locked areas', () => {
    const st = houses[2];
    const d0 = new Draft(w, 'lock');
    d0.put({ ...st, locked: true });
    const locked = getObject(w, st.uid!)!;
    const d = new Draft(w, 'move');
    expect(replaceObjects(d, [[locked, moved(locked, 2, 0)]], noLocks).some((c) => c.why === 'locked')).toBe(true);
    expect(d.empty).toBe(true);
    d0.discard();
    // a locked area refuses new objects inside it
    const free = getObject(w, st.uid!)!;
    const d2 = new Draft(w, 'move');
    const inArea = (x: number, y: number) => x >= free.x + 2 && x <= free.x + 12 && y >= free.y - 4 && y <= free.y + 8;
    const c = replaceObjects(d2, [[free, moved(free, 3, 0)]], inArea);
    expect(c.length).toBeGreaterThan(0);
    d2.discard();
  });

  it('turns and rebuilds from a recipe, keeping the id', () => {
    const st = houses[1];
    const t = turned(st, st.model!.angle + Math.PI / 2)!;
    expect(t.uid).toBe(st.uid);
    expect(t.model!.angle).toBeCloseTo(st.model!.angle + Math.PI / 2);
    const rc = recipeOf(st, 99)!;
    const r1 = rebuilt(st, rc, 0)!, r2 = rebuilt(st, rc, 0)!;
    expect(JSON.stringify(r1.model)).toBe(JSON.stringify(r2.model)); // same recipe, same building
    expect(r1.gen).toEqual(rc);
    expect(r1.door!.y).toBeGreaterThanOrEqual(r1.y);
  });

  it('generators preview, roll variants deterministically and respect locks', () => {
    const before = snap(w);
    const veg = GENERATORS.find((g) => g.id === 'vegetation')!;
    const area = { x0: 60, y0: 60, x1: 120, y1: 120 };
    const p = Object.fromEntries(veg.params.map((q) => [q.id, q.default]));
    const run = (seed: number, locked = noLocks) => { const r = runGenerator(veg, { w, locked, area, selection: [], seed, uid }, p); const s = snap(w); r.draft.discard(); return { s, r }; };
    const a1 = run(1), a2 = run(1), b = run(2);
    expect(a1.s).toBe(a2.s);
    expect(a1.s).not.toBe(b.s);
    expect(snap(w)).toBe(before); // a discarded preview leaves no trace
    const locked = run(1, (x: number) => x < 90);
    expect(locked.r.result.locked).toBeGreaterThan(0);
    for (const t of locked.r.draft.c.tiles.values()) expect(t.i % w.size).toBeGreaterThanOrEqual(90);
  });

  it('rebuilds buildings in an area without breaking their doors, and skips locked ones', () => {
    const g = GENERATORS.find((q) => q.id === 'rebuild')!;
    const p = Object.fromEntries(g.params.map((q) => [q.id, q.default]));
    const sel = houses.slice(2, 8).map((s) => getObject(w, s.uid!)!);
    const lockedUid = sel[0].uid!;
    const d0 = new Draft(w, 'lock');
    d0.put({ ...sel[0], locked: true });
    const okBefore = new Set(sel.filter((s) => !objectProblems(w, s).length).map((s) => s.uid));
    const { draft, result } = runGenerator(g, { w, locked: noLocks, area: null, selection: [getObject(w, lockedUid)!, ...sel.slice(1)], seed: 5, uid }, p);
    expect(result.changed).toBeGreaterThan(0);
    expect(result.locked).toBe(1);
    expect(draft.c.objects.has(lockedUid)).toBe(false);
    for (const [uid, o] of draft.c.objects) if (o.after) {
      const st = getObject(w, uid)!;
      expect(st.gen).toBeTruthy();
      if (okBefore.has(uid)) expect(objectProblems(w, st)).toEqual([]);
    }
    draft.discard();
    d0.discard();
  });
});

describe('editor generators built on the world generator', () => {
  const w = generateWorld(31337, 512);
  bakeWorld(w, { id: "t", name: "T", seed: 31337 });
  const full = (w: World) => snap(w) + hashText(Array.from(w.biome).join(',') + Array.from(w.level).join(',')) + w.stakes.length + w.pois.length + w.roads.length;
  // open land far from places
  const spot = (flat: boolean) => {
    for (let y = 40; y < 470; y += 5) for (let x = 40; x < 470; x += 5) {
      if (w.pois.some((p) => Math.hypot(p.x - x, p.y - y) < 32)) continue;
      let ok = true;
      for (let dy = -6; dy <= 6 && ok; dy++) for (let dx = -6; dx <= 6 && ok; dx++) { const i = (y + dy) * w.size + x + dx; if (![5, 6, 9].includes(w.biome[i]) || w.paving[i] || w.solid[i]) ok = false; }
      // flat ground (one level) far enough round for a castle
      const L = w.level[y * w.size + x];
      if (flat) for (let dy = -11; dy <= 11 && ok; dy++) for (let dx = -13; dx <= 13 && ok; dx++) { const i = (y + dy) * w.size + x + dx; if (w.level[i] !== L || [0, 1, 2].includes(w.biome[i])) ok = false; }
      if (ok) return { x0: x - 14, y0: y - 14, x1: x + 14, y1: y + 14 };
    }
    throw new Error('no open land');
  };
  const flatArea = spot(true), slope = spot(false);
  const run = (id: string, p: Record<string, unknown> = {}, locked = noLocks, a: typeof flatArea | null = flatArea, selection: Structure[] = []) => {
    const g = GENERATORS.find((q) => q.id === id)!;
    const params = { ...Object.fromEntries(g.params.map((q) => [q.id, q.default])), ...p } as Record<string, string | number | boolean>;
    return runGenerator(g, { w, locked, area: a, selection, seed: 3, uid }, params);
  };

  for (const [id, p] of [['site', { site: 'village' }], ['site', { site: 'camp' }], ['site', { site: 'castle' }], ['terrain', { relief: 'hills' }], ['terrain', { relief: 'lake' }], ['biome', { biome: 'swamp' }], ['river', {}], ['road', {}]] as const) {
    it(`${id} ${JSON.stringify(p)}: previews, cancels without a trace, keeps ids and locks`, () => {
      const area = id === 'site' ? flatArea : slope;
      const before = full(w);
      // a castle needs a big flat spot: give it a larger area, as one would in the editor
      const big = 'site' in p && p.site === 'castle' ? { x0: area.x0 - 14, y0: area.y0 - 14, x1: area.x1 + 14, y1: area.y1 + 14 } : area;
      const { draft, result } = run(id, p, noLocks, big);
      expect(result.changed, JSON.stringify(result)).toBeGreaterThan(0);
      expect(full(w)).not.toBe(before);
      for (const s of w.structures) expect(s.uid).toBeTruthy();
      for (const q of w.pois) expect(q.uid).toBeTruthy();
      draft.discard();
      expect(full(w)).toBe(before);
      // the whole area locked: nothing happens
      const locked = run(id, p, (x, y) => x >= area.x0 - 44 && x <= area.x1 + 44 && y >= area.y0 - 44 && y <= area.y1 + 44, big);
      expect(locked.draft.empty).toBe(true);
      locked.draft.discard();
      expect(full(w)).toBe(before);
    });
  }
});

describe('small structures turned by purpose', () => {
  const w = generateWorld(4242, 512);
  it('camp gear faces the fire, gates face out, stalls face the square', () => {
    let checked = 0;
    const facing = (st: Structure, tx: number, ty: number) => {
      const a = st.model!.angle, cx = st.x + st.w / 2, cy = st.y + st.h / 2;
      // the front (south at angle 0) after turning
      const fx = -Math.sin(a), fy = Math.cos(a);
      const dx = tx - cx, dy = ty - cy, d = Math.hypot(dx, dy) || 1;
      return (fx * dx + fy * dy) / d;
    };
    for (const p of w.pois.filter((q) => q.kind === 'camp')) {
      for (const st of w.structures.filter((s) => Math.hypot(s.x - p.x, s.y - p.y) <= p.radius + 2)) {
        if (!st.model || st.w !== st.h || !['table', 'workbench', 'cage', 'weaponrack', 'lookout', 'hiderack', 'meatrack'].includes(st.kind)) continue;
        if (Math.hypot(st.x + 0.5 - p.x - 0.5, st.y + 0.5 - p.y - 0.5) < 1) continue;
        expect(facing(st, p.x + 0.5, p.y + 0.5), `${st.kind} at ${st.x},${st.y}`).toBeGreaterThan(0.8);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(3);
    const turned = w.structures.filter((s) => ['tent', 'stall', 'gatearch', 'lookout'].includes(s.kind) && s.model && Math.abs(s.model.angle) > 0.01);
    expect(turned.length).toBeGreaterThan(10);
  });
});
