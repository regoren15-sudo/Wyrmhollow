/// <reference types="node" />
/**
 * Map maintenance: lay out the farm country of every settlement of a saved map again with the
 * current farm generator (farmsteads, field blocks, kitchen gardens, pastures, orchards, mill fields,
 * connected fences and gates). Everything else keeps its id; locked objects and locked areas are
 * built round. Writes only the changed files and a new revision.
 *
 *   npm run farms -- [public/world] [mapa/pracovni]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addRamp } from '../src/world/generator';
import { fenceModels, rebuildFarmland } from '../src/world/poi';
import { bakeWorld } from '../src/world/store/bake';
import { WorldStream } from '../src/world/store/stream';
import { overviewPix } from '../src/gfx/terrain';
import { png } from './png';

const dirs = process.argv.slice(2).filter((a) => a !== '--');
for (const dir of dirs.length ? dirs : ['public/world', 'mapa/pracovni']) {
  if (!existsSync(join(dir, 'manifest.json'))) continue;
  const s = await WorldStream.open({ read: async (p) => readFileSync(join(dir, p), 'utf8') });
  const n = s.manifest.bounds.cols * s.manifest.chunkSize;
  await s.ensureRect(0, 0, n - 1, n - 1);
  const w = s.world;
  delete w.loaded;
  const locked = (x: number, y: number) => s.manifest.locks.some((l) => x >= l.x && y >= l.y && x < l.x + l.w && y < l.y + l.h);
  const places = w.pois.filter((p) => p.kind === 'village' || p.kind === 'port' || p.kind === 'capital');
  for (const p of places) rebuildFarmland(w, p, s.manifest.origin.seed ^ (p.id * 7919), (a, b) => addRamp(w, a, b), locked);
  fenceModels(w);
  const baked = bakeWorld(w, { id: s.manifest.id, name: s.manifest.name, seed: s.manifest.origin.seed }, s.manifest);
  let written = 0;
  for (const [k, e] of Object.entries(baked.manifest.chunks)) {
    if (s.manifest.chunks[k]?.hash === e.hash) continue;
    const [cx, cy] = k.split(',');
    writeFileSync(join(dir, `chunks/${cx}_${cy}.json`), baked.files.get(`chunks/${cx}_${cy}.json`)!);
    written++;
  }
  if (baked.manifest.places.hash !== s.manifest.places.hash) writeFileSync(join(dir, 'places.json'), baked.files.get('places.json')!);
  writeFileSync(join(dir, 'overview.png'), png(overviewPix(w)));
  writeFileSync(join(dir, 'manifest.json'), baked.files.get('manifest.json')!);
  console.log(`${dir}: ${places.length} settlements, ${written} chunks, revision ${s.manifest.revision} → ${baked.manifest.revision}`);
}
