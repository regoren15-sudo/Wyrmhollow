/**
 * Render the drawn-in-code trees (src/gfx/hd/flora.ts, 32 px art) to PNG as references for the image
 * generator (scripts/comfy_variants.py --kind strom img2img from them): right perspective, light,
 * palette and size, the generator only adds detail.
 *
 *   npx vite-node scripts/vzory-stromu.ts            -> mapa/zdroje/vzory/strom-<druh>-<k>.png
 *
 * Each picture is square (the generator works on square art), transparent, with the foot of the trunk
 * at the bottom centre, 4 px above the edge.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { birch, boulder, bush, cabbage, deadTree, fallenLog, fern, oak, reeds, spruce, Sprite, stump, woodpile } from '../src/gfx/hd/flora';
import { VILLAGE } from '../src/gfx/hd/village';
import { R } from '../src/gfx/hd/palette';
import { Pix } from '../src/gfx/pixel';
import { mulberry32 } from '../src/world/rng';
import { png } from './png';

const A = 2;
const KINDS: Record<string, (k: number) => Sprite> = {
  dub: (k) => oak(mulberry32(100 + k), A, 0.95 + (k % 3) * 0.1),
  briza: (k) => birch(mulberry32(300 + k), A, 0.9 + (k % 2) * 0.15),
  smrk: (k) => spruce(mulberry32(400 + k), A, 0.85 + (k % 3) * 0.12),
  // ground cover (the same seeds as the sample scene, nastroje/ukazka32.ts)
  ker: (k) => bush(mulberry32(600 + k), A, 0.9 + (k % 2) * 0.2, k % 3 === 0 ? R.flower[3] : undefined),
  kapradi: (k) => fern(mulberry32(700 + k), A),
  rakos: (k) => reeds(mulberry32(800 + k), A),
  kamen: (k) => boulder(mulberry32(900 + k), A, 0.7 + (k % 3) * 0.25),
  parez: (k) => stump(mulberry32(950 + k), A),
  kmen: (k) => fallenLog(mulberry32(1400 + k), A),
  suchy: (k) => deadTree(mulberry32(500 + k), A),
  mladi: (k) => oak(mulberry32(1100 + k), A, 0.5),
  drevo: (k) => woodpile(mulberry32(980 + k), A),
  zeli: (k) => cabbage(mulberry32(990 + k), A),
  // small wooden things of the village (src/gfx/hd/village.ts)
  spalek: () => VILLAGE.chopping(A),
  kozlik: () => VILLAGE.sawhorse(A),
  hranice: () => VILLAGE.logpile(A),
  trakar: () => VILLAGE.barrow(A),
};

const out = new URL('../mapa/zdroje/vzory/', import.meta.url);
mkdirSync(out, { recursive: true });
for (const [name, make] of Object.entries(KINDS)) {
  for (let k = 0; k < 3; k++) {
    const s = make(k);
    // square canvas: room for the sprite with the foot at the bottom centre
    const half = Math.max(s.ax, s.pix.w - s.ax), S = Math.ceil(Math.max(2 * half, s.ay + 1) / 8) * 8 + 8;
    const c = new Pix(S, S), ox = S / 2 - s.ax, oy = S - 4 - s.ay;
    for (let y = 0; y < s.pix.h; y++) for (let x = 0; x < s.pix.w; x++) {
      const i = (y * s.pix.w + x) * 4;
      if (s.pix.data[i + 3] > 0) c.data.set(s.pix.data.subarray(i, i + 4), (((y + oy) * S) + x + ox) * 4);
    }
    const file = `${['dub', 'briza', 'smrk'].includes(name) ? 'strom' : 'porost'}-${name}-${k}.png`;
    writeFileSync(new URL(file, out), png(c));
    console.log(`${file}: ${S}x${S}, strom ${s.pix.w}x${s.pix.h}, pata (${s.ax}, ${s.ay})`);
  }
}
