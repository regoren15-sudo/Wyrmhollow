/// <reference types="node" />
/**
 * Map maintenance: give the small structures of a saved map their turned 3D models (tents, camp gear,
 * gates, towers, stalls...), oriented by orientProps. Ids, positions and collisions stay as they are;
 * locked and hand-edited objects are left alone. Writes only the changed chunk files and a new revision.
 *
 *   npm run orient -- [public/world] [mapa/pracovni]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { orientProps, TURNED_PROPS } from '../src/world/poi';
import { bakeWorld } from '../src/world/store/bake';
import { WorldStream } from '../src/world/store/stream';

const dirs = process.argv.slice(2).filter((a) => a !== '--');
for (const dir of dirs.length ? dirs : ['public/world', 'mapa/pracovni']) {
  if (!existsSync(join(dir, 'manifest.json'))) continue;
  const s = await WorldStream.open({ read: async (p) => readFileSync(join(dir, p), 'utf8') });
  const n = s.manifest.bounds.cols * s.manifest.chunkSize;
  await s.ensureRect(0, 0, n - 1, n - 1);
  const w = s.world;
  delete w.loaded;
  const list = w.structures.filter((st) => TURNED_PROPS.has(st.kind) && !st.locked && !st.gen);
  const turned = orientProps(w, list);
  const baked = bakeWorld(w, { id: s.manifest.id, name: s.manifest.name, seed: s.manifest.origin.seed }, s.manifest);
  let written = 0;
  for (const [k, e] of Object.entries(baked.manifest.chunks)) {
    if (s.manifest.chunks[k]?.hash === e.hash) continue;
    const [cx, cy] = k.split(',');
    writeFileSync(join(dir, `chunks/${cx}_${cy}.json`), baked.files.get(`chunks/${cx}_${cy}.json`)!);
    written++;
  }
  writeFileSync(join(dir, 'manifest.json'), baked.files.get('manifest.json')!);
  console.log(`${dir}: ${list.length} pieces, ${turned} turned, ${written} chunks, revision ${s.manifest.revision} → ${baked.manifest.revision}`);
}
