/**
 * Turning a world held in memory into saved map files ("baking"). The generator makes the world,
 * this writes it down; from then on the files are the truth and the game only reads them.
 */
import type { Stake, World } from '../types';
import { canon, encodeU16, encodeU8, hashText, quantU16 } from './codec';
import {
  ChunkFile, DATA_CHUNK, Kingdom, LAYERS, MAP_FORMAT, MapManifest, PlacesFile, UidKind, chunkKey, chunkPath, makeUid,
} from './format';

export interface MapInfo {
  id: string;
  name: string;
  seed: number;
}

export interface BakedMap {
  manifest: MapManifest;
  /** File path (relative to the map folder) → exact text to write. */
  files: Map<string, string>;
}

/**
 * Give every region, place, road and structure a stable id if it has none yet. Existing ids are kept,
 * new ones continue the counters, so content added later never collides with saved references.
 */
export function assignUids(w: World, ids: Record<UidKind, number>): void {
  const next = (k: UidKind) => makeUid(k, ids[k]++);
  for (const r of w.regions) r.uid ??= next('region');
  for (const p of w.pois) p.uid ??= next('place');
  for (const r of w.roads) r.uid ??= next('road');
  for (const s of w.structures) s.uid ??= next('structure');
}

export function freshIds(): Record<UidKind, number> {
  return { kingdom: 0, region: 0, place: 0, structure: 0, road: 0, npc: 0, lock: 0 };
}

/** Store elevation exactly as the files will hold it, so the baked world and the loaded one match. */
export function quantiseElevation(w: World): void {
  for (let i = 0; i < w.elevation.length; i++) w.elevation[i] = quantU16(w.elevation[i]);
}

export function bakeWorld(w: World, info: MapInfo, prev?: MapManifest, locks: MapManifest['locks'] = prev?.locks ?? []): BakedMap {
  const ids = prev ? { ...prev.ids } : freshIds();
  assignUids(w, ids);
  quantiseElevation(w);
  const N = DATA_CHUNK, cols = Math.ceil(w.size / N);
  const files = new Map<string, string>();

  // structures and posts go to the chunk holding their anchor tile
  const byChunk = new Map<string, { st: World['structures']; stakes: [number, ...Stake][] }>();
  const bucket = (x: number, y: number) => {
    const k = chunkKey(Math.floor(x / N), Math.floor(y / N));
    let b = byChunk.get(k);
    if (!b) byChunk.set(k, (b = { st: [], stakes: [] }));
    return b;
  };
  for (const s of w.structures) bucket(s.x, s.y).st.push(s);
  w.stakes.forEach((s, k) => bucket(Math.floor(s[0]), Math.floor(s[1])).stakes.push([k, ...s]));

  const chunks: MapManifest['chunks'] = {};
  for (let cy = 0; cy < cols; cy++)
    for (let cx = 0; cx < cols; cx++) {
      const layers = {} as ChunkFile['layers'];
      for (const name of LAYERS) {
        if (name === 'elevation') {
          const a = new Float32Array(N * N);
          for (let y = 0; y < N; y++) a.set(w.elevation.subarray((cy * N + y) * w.size + cx * N, (cy * N + y) * w.size + cx * N + N), y * N);
          layers[name] = encodeU16(a);
        } else {
          const src = w[name] as Uint8Array, a = new Uint8Array(N * N);
          for (let y = 0; y < N; y++) a.set(src.subarray((cy * N + y) * w.size + cx * N, (cy * N + y) * w.size + cx * N + N), y * N);
          layers[name] = encodeU8(a);
        }
      }
      const b = byChunk.get(chunkKey(cx, cy));
      const file: ChunkFile = {
        kind: 'wyrmhollow-chunk', format: MAP_FORMAT, cx, cy, size: N, layers,
        structures: (b?.st ?? []) as ChunkFile['structures'], stakes: b?.stakes ?? [], npcs: [],
      };
      const text = canon(file);
      chunks[chunkKey(cx, cy)] = { hash: hashText(text), rev: 0 };
      files.set(chunkPath(cx, cy), text);
    }

  // one kingdom for now; the format already allows several
  const kingdoms: Kingdom[] = [{ uid: makeUid('kingdom', 0), name: info.name, regions: w.regions.map((r) => r.uid!) }];
  ids.kingdom = Math.max(ids.kingdom, 1);
  const places: PlacesFile = {
    kind: 'wyrmhollow-places', format: MAP_FORMAT, kingdoms,
    regions: w.regions as PlacesFile['regions'], pois: w.pois as PlacesFile['pois'], roads: w.roads as PlacesFile['roads'], start: w.start,
  };
  const placesText = canon(places);
  files.set('places.json', placesText);
  const ph = hashText(placesText);

  // the revision only moves when some content really changed; unchanged chunks keep their revision
  const same = (k: string) => prev?.chunks[k]?.hash === chunks[k].hash;
  const changed = !prev || prev.places.hash !== ph || canon(prev.locks) !== canon(locks) || Object.keys(chunks).some((k) => !same(k)) || Object.keys(prev.chunks).some((k) => !chunks[k]);
  const revision = changed ? (prev?.revision ?? 0) + 1 : prev!.revision;
  for (const k of Object.keys(chunks)) chunks[k].rev = same(k) ? prev!.chunks[k].rev : revision;

  const manifest: MapManifest = {
    kind: 'wyrmhollow-map', format: MAP_FORMAT, id: info.id, name: info.name, revision,
    origin: { tool: 'generator', seed: info.seed, size: w.size },
    chunkSize: N, bounds: { cx0: 0, cy0: 0, cols, rows: cols }, ids,
    places: { hash: ph, rev: prev?.places.hash === ph ? prev.places.rev : revision },
    chunks, locks,
  };
  files.set('manifest.json', JSON.stringify(sortedManifest(manifest), null, 1));
  return { manifest, files };
}

/** The manifest is the one file people read: keep it indented, chunk index last. */
function sortedManifest(m: MapManifest): MapManifest {
  const { chunks, ...rest } = m;
  return { ...(JSON.parse(canon(rest)) as MapManifest), chunks: JSON.parse(canon(chunks)) };
}
