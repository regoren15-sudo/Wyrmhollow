/**
 * Render patches of the ground drawn in code (src/gfx/hd/ground.ts, 32 px art) to PNG as references for the
 * image generator (scripts/comfy_variants.py --kind zem img2img from them): right scale, palette and
 * light, the generator only adds detail and makes the patch seamless.
 *
 *   npx vite-node scripts/vzory-terenu.ts      -> mapa/zdroje/vzory/zem-<material>-<k>.png (128 x 128 = 4 x 4 tiles)
 *
 * Each material is a 16 x 16 tile field of one kind of ground; patches are cut from its middle,
 * away from the field's edges.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { groundPix, paintGround } from '../src/gfx/hd/ground';
import { Pix } from '../src/gfx/pixel';
import { setArt } from '../src/gfx/scale';
import { Biome, Paving, World } from '../src/world/types';
import { png } from './png';

const A = 2, SIZE = 16, N = SIZE * SIZE, PATCH = 128;
setArt(A);

const MATERIALS: Record<string, number> = { trava: Paving.None, hlina: Paving.Yard, cesta: Paving.Road, dlazba: Paving.Plaza };

const OVER = 32; // overlap used to close the seams

/**
 * A seamless PATCH x PATCH piece of the ground: the band just past the right (bottom) edge continues into
 * the left (top) edge, joined along a wavy cut, whole pixels only (no blending, so the palette stays). Column 0
 * then follows column PATCH-1 exactly as on the real ground, and the cut wanders so it never reads as a line.
 */
function seamless(src: Pix, ox: number, oy: number, k: number): Pix {
  const S = PATCH + OVER, at = (x: number, y: number) => ((oy + y) * src.w + ox + x) * 4;
  const big = new Pix(S, S);
  for (let y = 0; y < S; y++) big.data.set(src.data.subarray(at(0, y), at(S, y)), y * S * 4);
  // the cut repeats every PATCH pixels, so both passes agree where they meet across the wrap
  const f = (2 * Math.PI) / PATCH;
  const cut = (i: number, phase: number) => OVER / 2 + Math.round(5 * Math.sin(i * f * 2 + phase) + 3 * Math.sin(i * f * 5 + phase * 2.3));
  // left edge: x < cut takes the pixel from PATCH + x (what lies just right of the patch)
  const h = new Pix(PATCH, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < PATCH; x++) {
    const from = x < cut(y, k) ? PATCH + x : x;
    h.data.set(big.data.subarray((y * S + from) * 4, (y * S + from) * 4 + 4), (y * PATCH + x) * 4);
  }
  // top edge, the same downwards
  const p = new Pix(PATCH, PATCH);
  for (let y = 0; y < PATCH; y++) for (let x = 0; x < PATCH; x++) {
    const from = y < cut(x, k + 1.7) ? PATCH + y : y;
    p.data.set(h.data.subarray((from * PATCH + x) * 4, (from * PATCH + x) * 4 + 4), (y * PATCH + x) * 4);
  }
  return p;
}

const out = new URL('../mapa/zdroje/vzory/', import.meta.url);
mkdirSync(out, { recursive: true });
for (const [name, paving] of Object.entries(MATERIALS)) {
  for (let k = 0; k < 3; k++) {
    const w: World = {
      seed: 40 + k * 7, size: SIZE, biome: new Uint8Array(N).fill(Biome.Grass), deco: new Uint8Array(N), elevation: new Float32Array(N).fill(0.45),
      level: new Uint8Array(N), ramp: new Uint8Array(N), paving: new Uint8Array(N).fill(paving), solid: new Uint8Array(N),
      region: new Uint8Array(N).fill(255), pois: [], structures: [], roads: [], stakes: [], regions: [], start: { x: 1, y: 1 },
    };
    // the road gets its ruts and gravel beds only when drawn as a line: one wide road across the field
    const ways = name === 'cesta' ? [{ pts: [[-2, 6 + k * 0.4], [SIZE + 2, 6.6 - k * 0.3]] as [number, number][], w: 10, kind: 'road' as const }] : [];
    if (name === 'cesta') w.paving.fill(Paving.None);
    const ground = groundPix(paintGround(w, 0, 0, SIZE - 1, SIZE - 1, A, [], { ways }));
    // three patches from different places of the middle of the field, made seamless
    const ox = 96 + k * 64, oy = 128 - (k % 2) * 32;
    const p = seamless(ground, ox, oy, k);
    const file = `zem-${name}-${k}.png`;
    writeFileSync(new URL(file, out), png(p));
    console.log(`${file}: ${PATCH}x${PATCH} (pole ${ground.w}x${ground.h})`);
  }
}
