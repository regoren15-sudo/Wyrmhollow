/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateWorld } from '../src/world/generator';
import type { World } from '../src/world/types';
import { canon, decodeU16, decodeU8, encodeU16, encodeU8, hashText } from '../src/world/store/codec';
import { bakeWorld } from '../src/world/store/bake';
import { MAP_FORMAT, chunkPath, uidNumber } from '../src/world/store/format';
import { FormatError, upgrade } from '../src/world/store/migrate';
import { ChunkSource, WorldStream } from '../src/world/store/stream';
import { danglingRefs, newPlayerSave, parsePlayerSave } from '../src/world/store/state';

const memory = (files: Map<string, string>, log?: string[]): ChunkSource => ({
  async read(p) {
    log?.push(p);
    const t = files.get(p);
    if (t === undefined) throw new Error('missing ' + p);
    return t;
  },
});

/** Everything of a world that the saved map is responsible for, as one comparable text. */
function content(w: World): string {
  const strip = (o: object) => { const { loaded: _l, ...rest } = o as World; return rest; };
  const layers = (['biome', 'deco', 'level', 'ramp', 'paving', 'solid', 'region'] as const).map((k) => hashText(Array.from(w[k] as Uint8Array).join(',')));
  const { biome: _b, deco: _d, elevation: _e, level: _lv, ramp: _r, paving: _p, solid: _s, region: _rg, ...objs } = strip(w);
  return canon({ layers, elevation: hashText(Array.from(w.elevation).join(',')), ...objs });
}

describe('saved world (persistent map)', () => {
  const gen = generateWorld(4242, 256);
  const baked = bakeWorld(gen, { id: 'test', name: 'Test', seed: 4242 });

  it('layer codecs round-trip exactly', () => {
    const a = Uint8Array.from({ length: 5000 }, (_, i) => (i < 300 ? 7 : (i * 31) % 5 === 0 ? 200 : 3));
    expect(decodeU8(encodeU8(a), a.length)).toEqual(a);
    const e = Float32Array.from({ length: 999 }, (_, i) => (i % 65536) / 65535);
    expect(decodeU16(encodeU16(e), e.length)).toEqual(e);
    expect(() => decodeU8(encodeU8(a), a.length + 1)).toThrow();
  });

  it('gives every place, road, region and structure a unique stable id', () => {
    const all = [...gen.pois, ...gen.roads, ...gen.regions, ...gen.structures].map((o) => o.uid);
    expect(all.every((u) => typeof u === 'string')).toBe(true);
    expect(new Set(all).size).toBe(all.length);
  });

  it('loads back exactly what was saved, whole', async () => {
    const s = await WorldStream.open(memory(baked.files));
    await s.ensureRect(0, 0, 255, 255);
    expect(content(s.world)).toBe(content(gen));
    expect(s.world.structures.map((x) => x.uid)).toEqual(gen.structures.map((x) => x.uid));
    expect(s.world.stakes).toEqual(gen.stakes);
  });

  it('saving the loaded world again gives byte-identical files and the same revision', async () => {
    const s = await WorldStream.open(memory(baked.files));
    await s.ensureRect(0, 0, 255, 255);
    const again = bakeWorld(s.world, { id: 'test', name: 'Test', seed: 4242 }, baked.manifest);
    expect(again.manifest.revision).toBe(baked.manifest.revision);
    for (const [p, t] of baked.files) expect(again.files.get(p), p).toBe(t);
  });

  it('one area loads the same every time, in any order, and only what is needed', async () => {
    const snapshot = async (order: [number, number][]) => {
      const log: string[] = [];
      const s = await WorldStream.open(memory(baked.files, log));
      for (const [cx, cy] of order) await s.ensureChunk(cx, cy);
      await s.ensureChunk(1, 1); // twice: must not duplicate anything
      const w = s.world, N = 64, out: string[] = [];
      for (let y = 64; y < 128; y++) for (let x = 64; x < 128; x++) { const i = y * w.size + x; out.push(`${w.biome[i]}${w.deco[i]}${w.level[i]}${w.ramp[i]}${w.paving[i]}${w.solid[i]}${w.region[i]}${w.elevation[i]}`); }
      const here = w.structures.filter((st) => Math.floor(st.x / N) === 1 && Math.floor(st.y / N) === 1);
      return { text: hashText(out.join('|')) + canon(here), files: log };
    };
    const a = await snapshot([[1, 1]]);
    const b = await snapshot([[2, 1], [0, 0], [1, 1], [1, 2]]);
    const c = await snapshot([[1, 1]]);
    expect(b.text).toBe(a.text);
    expect(c.text).toBe(a.text);
    expect(a.files).toEqual(['manifest.json', 'places.json', chunkPath(1, 1)]);
    // and it matches the generated world there
    const ref = generateWorld(4242, 256);
    bakeWorld(ref, { id: 'test', name: 'Test', seed: 4242 });
    const s = await WorldStream.open(memory(baked.files));
    await s.ensureChunk(1, 1);
    for (let y = 64; y < 128; y++) for (let x = 64; x < 128; x++) {
      const i = y * 256 + x;
      expect(s.world.biome[i]).toBe(ref.biome[i]);
      expect(s.world.solid[i]).toBe(ref.solid[i]);
      expect(s.world.elevation[i]).toBe(ref.elevation[i]);
    }
  });

  it('refuses damaged files and maps newer than the game', async () => {
    const files = new Map(baked.files);
    files.set(chunkPath(2, 2), files.get(chunkPath(2, 2))!.replace('"rle8:', '"rle8:A'));
    const s = await WorldStream.open(memory(files));
    await expect(s.ensureChunk(2, 2)).rejects.toThrow(FormatError);
    const newer = new Map(baked.files);
    newer.set('manifest.json', newer.get('manifest.json')!.replace(`"format": ${MAP_FORMAT}`, `"format": ${MAP_FORMAT + 1}`));
    await expect(WorldStream.open(memory(newer))).rejects.toThrow(/newer/);
  });

  it('upgrades old documents step by step', () => {
    const steps = { 1: (d: { format: number }) => ({ ...d, format: 2, a: 1 }), 2: (d: { format: number }) => ({ ...d, format: 3, b: 2 }) };
    expect(upgrade({ format: 1 }, steps, 3, 'x')).toEqual({ format: 3, a: 1, b: 2 });
    expect(() => upgrade({ format: 1 }, {}, 2, 'x')).toThrow(/no migration/);
  });

  it('keeps ids when content is added or removed: new ids continue, deleted ids are never reused', async () => {
    const s = await WorldStream.open(memory(baked.files));
    await s.ensureRect(0, 0, 255, 255);
    const w = s.world;
    const removed = w.structures.splice(3, 1)[0];
    w.structures.push({ kind: 'barrel', x: 10, y: 10, w: 1, h: 1, variant: 0 });
    const next = bakeWorld(w, { id: 'test', name: 'Test', seed: 4242 }, baked.manifest);
    const added = w.structures.at(-1)!;
    expect(uidNumber(added.uid!)).toBe(baked.manifest.ids.structure);
    expect(w.structures.some((x) => x.uid === removed.uid)).toBe(false);
    expect(next.manifest.revision).toBe(baked.manifest.revision + 1);
    // only the touched chunks move to the new revision
    const moved = Object.entries(next.manifest.chunks).filter(([, e]) => e.rev === next.manifest.revision).map(([k]) => k);
    expect(moved.length).toBeLessThanOrEqual(2);
  });

  it('keeps player progress apart from the map, tied to it by ids', () => {
    const save = newPlayerSave('test', 1, 'hrac-1', { x: 5, y: 6 });
    save.discovered.push(gen.pois[0].uid!, 'pl-zzzz');
    const back = parsePlayerSave(JSON.stringify(save), 'test');
    expect(back).toEqual(save);
    expect(() => parsePlayerSave(JSON.stringify(save), 'jiny-svet')).toThrow();
    const known = new Set(gen.pois.map((p) => p.uid));
    expect(danglingRefs(back.discovered, (u) => known.has(u))).toEqual(['pl-zzzz']);
  });
});

describe('the committed map (public/world)', () => {
  it('is complete and every file matches the manifest', async () => {
    const src: ChunkSource = { read: async (p) => readFileSync(`public/world/${p}`, 'utf8') };
    const s = await WorldStream.open(src);
    const { cols } = s.manifest.bounds;
    await s.ensureRect(0, 0, cols * s.manifest.chunkSize - 1, cols * s.manifest.chunkSize - 1);
    expect(s.world.loaded!.flags.every((f) => f === 1)).toBe(true);
    const uids = s.world.structures.map((x) => x.uid);
    expect(new Set(uids).size).toBe(uids.length);
    const st = s.world.start;
    expect(s.world.solid[st.y * s.world.size + st.x]).toBe(0);
  }, 60000);
});
