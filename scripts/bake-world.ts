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
import { deflateSync } from 'node:zlib';
import { generateWorld } from '../src/world/generator';
import { bakeWorld } from '../src/world/store/bake';
import { parseManifest } from '../src/world/store/stream';
import { overviewPix } from '../src/gfx/terrain';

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

// ------------------------------------------------------------------ a minimal PNG writer
function png(p: { w: number; h: number; data: Uint8ClampedArray }): Buffer {
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (b: Buffer) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(p.w, 0); ihdr.writeUInt32BE(p.h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((p.w * 4 + 1) * p.h);
  for (let y = 0; y < p.h; y++) Buffer.from(p.data.buffer, y * p.w * 4, p.w * 4).copy(raw, y * (p.w * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
