/**
 * Reading the saved map: the world skeleton first (places, regions, roads), then 64×64-tile chunks
 * only where they are needed. Chunks not loaded yet read as deep sea: nothing can walk there and
 * nothing gets drawn from them, so the game waits for data instead of inventing it.
 *
 * Pure code (fetching is the ChunkSource's job), shared by the main thread, the painting worker and,
 * later, a game server.
 */
import type { World } from '../types';
import { hashText } from './codec';
import { decodeU16, decodeU8 } from './codec';
import { CHUNK_STEPS, FormatError, MANIFEST_STEPS, PLACES_STEPS, upgrade } from './migrate';
import { ChunkFile, LAYERS, MAP_FORMAT, MapManifest, PlacesFile, chunkKey, chunkPath, uidNumber } from './format';

/** Where map files come from: fetch in the browser, the file system in tools and tests. */
export interface ChunkSource {
  /** `version` is the file's content hash when known: a cache key that changes with the content. */
  read(path: string, version?: string): Promise<string>;
}

export function fetchSource(base: string): ChunkSource {
  return {
    async read(path, version) {
      // the manifest is always asked for fresh; every other file by its content hash, so a browser or
      // CDN cache can never hand out a file from another revision of the map
      const url = new URL(path, base);
      if (version) url.searchParams.set('h', version);
      const r = await fetch(url.href, { cache: version ? 'default' : 'no-cache' });
      if (!r.ok) throw new Error(`map file ${path}: HTTP ${r.status}`);
      return r.text();
    },
  };
}

export function parseManifest(text: string): MapManifest {
  const m = upgrade<MapManifest>(JSON.parse(text), MANIFEST_STEPS, MAP_FORMAT, 'manifest');
  if (m.kind !== 'wyrmhollow-map') throw new FormatError('manifest: not a Wyrmhollow map');
  return m;
}

/** An empty world of the map's size with the whole-map content in place and no chunk loaded. */
export function skeleton(m: MapManifest, p: PlacesFile): World {
  const cols = m.bounds.cols, size = cols * m.chunkSize, n = size * size;
  if (m.bounds.cols !== m.bounds.rows || m.bounds.cx0 !== 0 || m.bounds.cy0 !== 0) throw new FormatError('this game version needs a square map starting at chunk 0,0');
  return {
    seed: m.origin.seed, size,
    biome: new Uint8Array(n), deco: new Uint8Array(n), elevation: new Float32Array(n), level: new Uint8Array(n),
    ramp: new Uint8Array(n), paving: new Uint8Array(n), solid: new Uint8Array(n), region: new Uint8Array(n).fill(255),
    pois: p.pois, structures: [], roads: p.roads, stakes: [], regions: p.regions, start: { ...p.start },
    loaded: { chunk: m.chunkSize, cols, flags: new Uint8Array(cols * cols) },
  };
}

/** Write a chunk's content into the world. Keeps structures and posts in their saved order. */
export function applyChunk(w: World, c: ChunkFile): void {
  const N = c.size, n = N * N;
  if (!w.loaded || N !== w.loaded.chunk) throw new FormatError('chunk size does not match the map');
  for (const name of LAYERS) {
    const enc = c.layers[name];
    if (name === 'elevation') {
      const a = decodeU16(enc, n);
      for (let y = 0; y < N; y++) w.elevation.set(a.subarray(y * N, y * N + N), (c.cy * N + y) * w.size + c.cx * N);
    } else {
      const a = decodeU8(enc, n), dst = w[name] as Uint8Array;
      for (let y = 0; y < N; y++) dst.set(a.subarray(y * N, y * N + N), (c.cy * N + y) * w.size + c.cx * N);
    }
  }
  if (c.structures.length) {
    w.structures.push(...c.structures);
    w.structures.sort((a, b) => uidNumber(a.uid!) - uidNumber(b.uid!));
  }
  if (c.stakes.length) {
    // the saved order number travels with each post so the merged list matches the generated one
    const all = [...stakeOrder(w), ...c.stakes.map((s) => ({ n: s[0], s: s.slice(1) as World['stakes'][number] }))];
    all.sort((a, b) => a.n - b.n);
    w.stakes = all.map((e) => e.s);
    orders.set(w, all.map((e) => e.n));
  }
  w.loaded.flags[c.cy * w.loaded.cols + c.cx] = 1;
}
const orders = new WeakMap<World, number[]>();
function stakeOrder(w: World): { n: number; s: World['stakes'][number] }[] {
  const o = orders.get(w) ?? [];
  return w.stakes.map((s, k) => ({ n: o[k], s }));
}

export function parseChunk(text: string, expectHash?: string): ChunkFile {
  if (expectHash && hashText(text) !== expectHash) throw new FormatError('chunk file does not match the manifest (damaged or from another revision)');
  return upgrade<ChunkFile>(JSON.parse(text), CHUNK_STEPS, MAP_FORMAT, 'chunk');
}

export class WorldStream {
  readonly world: World;
  /** Called after each chunk lands in the world (to refresh caches built over world data). */
  onLoad: ((cx: number, cy: number) => void)[] = [];
  private jobs = new Map<string, Promise<void>>();

  private constructor(readonly manifest: MapManifest, readonly places: PlacesFile, private src: ChunkSource) {
    this.world = skeleton(manifest, places);
  }

  static async open(src: ChunkSource): Promise<WorldStream> {
    const manifest = parseManifest(await src.read('manifest.json'));
    const text = await src.read('places.json', manifest.places.hash);
    if (hashText(text) !== manifest.places.hash) throw new FormatError('places.json does not match the manifest');
    const places = upgrade<PlacesFile>(JSON.parse(text), PLACES_STEPS, MAP_FORMAT, 'places');
    return new WorldStream(manifest, places, src);
  }

  isLoaded(cx: number, cy: number): boolean {
    const L = this.world.loaded!;
    return cx < 0 || cy < 0 || cx >= L.cols || cy >= L.cols || L.flags[cy * L.cols + cx] === 1;
  }

  /** Load one chunk (once; concurrent calls share the work). */
  ensureChunk(cx: number, cy: number): Promise<void> {
    if (this.isLoaded(cx, cy)) return Promise.resolve();
    const k = chunkKey(cx, cy);
    let job = this.jobs.get(k);
    if (!job) {
      const entry = this.manifest.chunks[k];
      job = (entry ? this.src.read(chunkPath(cx, cy), entry.hash) : Promise.reject(new FormatError(`chunk ${k} is not in the map`)))
        .then((text) => {
          if (this.isLoaded(cx, cy)) return;
          const c = parseChunk(text, entry!.hash);
          if (c.cx !== cx || c.cy !== cy) throw new FormatError(`chunk file ${k} holds chunk ${c.cx},${c.cy}`);
          applyChunk(this.world, c);
          for (const f of this.onLoad) f(cx, cy);
        })
        .finally(() => this.jobs.delete(k));
      this.jobs.set(k, job);
    }
    return job;
  }

  private chunksOf(x0: number, y0: number, x1: number, y1: number): [number, number][] {
    const N = this.manifest.chunkSize, max = this.world.loaded!.cols - 1, out: [number, number][] = [];
    for (let cy = Math.max(0, Math.floor(y0 / N)); cy <= Math.min(max, Math.floor(y1 / N)); cy++)
      for (let cx = Math.max(0, Math.floor(x0 / N)); cx <= Math.min(max, Math.floor(x1 / N)); cx++) out.push([cx, cy]);
    return out;
  }

  /** Load every chunk touching the tile rectangle (inclusive). */
  async ensureRect(x0: number, y0: number, x1: number, y1: number): Promise<void> {
    await Promise.all(this.chunksOf(x0, y0, x1, y1).map(([cx, cy]) => this.ensureChunk(cx, cy)));
  }

  rectReady(x0: number, y0: number, x1: number, y1: number): boolean {
    return this.chunksOf(x0, y0, x1, y1).every(([cx, cy]) => this.isLoaded(cx, cy));
  }

  /** Start loading around a tile without waiting (nearest chunks first). Failures are reported once. */
  want(x: number, y: number, r: number): void {
    const list = this.chunksOf(x - r, y - r, x + r, y + r).filter(([cx, cy]) => !this.isLoaded(cx, cy));
    const N = this.manifest.chunkSize;
    list.sort((a, b) => Math.hypot((a[0] + 0.5) * N - x, (a[1] + 0.5) * N - y) - Math.hypot((b[0] + 0.5) * N - x, (b[1] + 0.5) * N - y));
    for (const [cx, cy] of list) this.ensureChunk(cx, cy).catch((e) => this.report(e));
  }

  private reported = false;
  private report(e: unknown): void {
    if (this.reported) return;
    this.reported = true;
    console.error('Wyrmhollow: map data failed to load', e);
  }
}
