/// <reference types="node" />
/**
 * World tool: generate the world with the procedural generator and save it as the permanent map.
 *
 *   npm run bake -- [--seed 42] [--out public/world] [--force]
 *
 * The saved map is authored content: once it exists, re-baking over it would throw away every
 * hand edit, so it is refused unless --force is given (the editor will later regenerate only chosen,
 * unlocked areas). Ids and revisions continue from the existing manifest.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { generateWorld } from '../src/world/generator';
import { bakeWorld } from '../src/world/store/bake';
import { parseManifest } from '../src/world/store/stream';
import { overviewPix } from '../src/gfx/terrain';
import { png } from './png';

const args = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const seed = Number(opt('seed', '42'));
const out = opt('out', 'public/world');
const force = args.includes('--force');

const manifestPath = join(out, 'manifest.json');
const prev = existsSync(manifestPath) ? parseManifest(readFileSync(manifestPath, 'utf8')) : undefined;
if (prev && !force) {
  console.error(`${manifestPath} already exists: the saved map is the source of truth now. Use --force to regenerate it all.`);
  process.exit(1);
}

const t0 = Date.now();
const world = generateWorld(seed);
console.log(`generated seed ${seed}: ${world.size}×${world.size}, ${world.structures.length} structures, ${world.pois.length} places (${Date.now() - t0} ms)`);
const baked = bakeWorld(world, { id: 'wyrmhollow', name: 'Wyrmhollow', seed }, prev);

rmSync(join(out, 'chunks'), { recursive: true, force: true });
let bytes = 0;
for (const [path, text] of baked.files) {
  const f = join(out, path);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, text);
  bytes += text.length;
}
writeFileSync(join(out, 'overview.png'), png(overviewPix(world)));
console.log(`saved ${baked.files.size} files, ${(bytes / 1048576).toFixed(1)} MB, revision ${baked.manifest.revision} → ${out}`);
