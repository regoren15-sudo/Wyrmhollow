import { Noise2D } from '../world/noise';
import { hash2 } from '../world/rng';
import { Biome, Deco, World, biomeAt, decoAt, isWaterBiome } from '../world/types';
import { OUTLINE, Pix, RGB } from './pixel';
import { PAL, SpriteSet } from './sprites';

export const TILE = 16;
export const CHUNK = 16; // tiles per chunk side
export const CHUNK_PX = TILE * CHUNK;

const isWet = (b: number) => isWaterBiome(b) || b === Biome.Ford;
const softLand = (b: number) => !isWet(b) && b !== Biome.Mountain;

const noiseCache = new Map<number, Noise2D>();
function texNoise(seed: number): Noise2D {
  let nz = noiseCache.get(seed);
  if (!nz) { nz = new Noise2D(seed ^ 0x5bd1e995); noiseCache.set(seed, nz); }
  return nz;
}

function landColor(b: number, gx: number, gy: number, seed: number): RGB {
  const nz = texNoise(seed);
  const n = (nz.noise(gx * 0.05, gy * 0.05) * 1.3 + nz.noise(gx * 0.14 + 50, gy * 0.14) * 0.6) * 1.6;
  const odd = (gx + gy) & 1;
  const h = hash2(gx, gy, seed, 3);
  switch (b) {
    case Biome.Grass:
      if (n > 1.0 || (n > 0.65 && !odd)) return PAL.g2;
      if (n < -1.25 || (n < -0.95 && odd)) return [60, 134, 66];
      return PAL.g1;
    case Biome.Forest:
      if (n > 1.0 || (n > 0.65 && !odd)) return [72, 150, 68];
      if (n < -1.1 || (n < -0.8 && odd)) return [40, 104, 56];
      return [54, 128, 62];
    case Biome.Hills:
      if (h < 0.04) return PAL.r2;
      if (n > 0.9 || (n > 0.55 && !odd)) return [168, 164, 110];
      if (n < -1.1 || (n < -0.8 && odd)) return [118, 116, 84];
      return [146, 142, 98];
    case Biome.Swamp: {
      const m = Math.sin(gx * 0.11 + gy * 0.07) + Math.cos(gy * 0.13 - gx * 0.09 + Math.sin(gx * 0.05));
      if (m < -1.2) return h < 0.08 ? [120, 160, 150] : [52, 80, 88];
      if (m < -1.05) return [40, 60, 54];
      if (n > 0.9 || (n > 0.6 && !odd)) return [92, 116, 70];
      return n < -0.9 && odd ? [58, 80, 62] : [74, 98, 64];
    }
    case Biome.Desert: {
      const dune = Math.sin(gx * 0.22 + gy * 0.55 + Math.sin(gx * 0.05) * 3);
      if (dune > 0.88) return [204, 168, 100];
      if (dune > 0.7 && odd) return [214, 180, 110];
      return h < 0.03 ? [244, 222, 160] : [228, 196, 126];
    }
    case Biome.Sand:
      return h < 0.1 ? PAL.sb : PAL.sa;
    case Biome.Snow:
      if (n > 0.9 || (n > 0.6 && !odd)) return PAL.sn2;
      return h < 0.01 ? [255, 255, 255] : PAL.sn1;
    case Biome.Mountain: {
      const r = Math.sin(gx * 0.3 + Math.sin(gy * 0.2) * 2) + Math.cos(gy * 0.27);
      if (h < 0.03) return PAL.r0;
      if (r > 0.9 || (r > 0.5 && odd)) return PAL.r2;
      return PAL.r1;
    }
  }
  return PAL.g1;
}

function waterColor(b: number, gx: number, gy: number): RGB {
  const n = Math.sin(gx * 0.09 + gy * 0.05) + Math.cos(gy * 0.11 - gx * 0.03);
  const odd = (gx + gy) & 1;
  if (b === Biome.Deep) return n < -0.6 || (n < -0.2 && odd) ? [24, 44, 100] : PAL.w0;
  if (n < -1.1 || (n < -0.8 && odd)) return PAL.w0;
  return PAL.w1;
}

function bankColor(b: number): RGB {
  if (b === Biome.Mountain || b === Biome.Hills) return PAL.r0;
  if (b === Biome.Sand || b === Biome.Desert) return PAL.sb;
  if (b === Biome.Snow) return [150, 166, 196];
  return PAL.d0;
}

export interface ChunkImages {
  ground: HTMLCanvasElement;
  over: HTMLCanvasElement;
}

/** Render one chunk into a ground layer (below actors) and an overlay layer (tree tops etc., above actors). */
export function renderChunk(w: World, sprites: SpriteSet, cx: number, cy: number): ChunkImages {
  const seed = w.seed;
  const ox = cx * CHUNK_PX, oy = cy * CHUNK_PX;
  const p = new Pix(CHUNK_PX, CHUNK_PX);
  const tx0 = cx * CHUNK, ty0 = cy * CHUNK;

  // ---- base pixels with organic (jittered) borders between land biomes
  for (let y = 0; y < CHUNK_PX; y++) {
    const gy = oy + y;
    for (let x = 0; x < CHUNK_PX; x++) {
      const gx = ox + x;
      let b = biomeAt(w, gx >> 4, gy >> 4);
      const jx = Math.round(Math.sin(gy * 0.37 + gx * 0.11) * 2.2 + (hash2(gx >> 1, gy >> 1, seed, 7) - 0.5) * 2);
      const jy = Math.round(Math.cos(gx * 0.33 - gy * 0.07) * 2.2 + (hash2(gy >> 1, gx >> 1, seed, 8) - 0.5) * 2);
      const nb = biomeAt(w, (gx + jx) >> 4, (gy + jy) >> 4);
      if (softLand(b) && softLand(nb)) b = nb;
      else if ((b === Biome.Deep || b === Biome.Water) && (nb === Biome.Deep || nb === Biome.Water)) b = nb;
      p.set(x, y, isWet(b) ? waterColor(b, gx, gy) : landColor(b, gx, gy, seed));
    }
  }

  // ---- per-tile details
  for (let ty = ty0; ty < ty0 + CHUNK; ty++) {
    for (let tx = tx0; tx < tx0 + CHUNK; tx++) {
      const b = biomeAt(w, tx, ty);
      const X = (tx - tx0) * TILE, Y = (ty - ty0) * TILE;
      const H = (s: number) => hash2(tx, ty, seed, s);

      if (isWet(b)) {
        if (b !== Biome.Ford) {
          for (let k = 0; k < 2; k++) {
            const a = Math.floor(H(20 + k) * 10) + 2, c = Math.floor(H(30 + k) * 11) + 3;
            for (let i = 0; i < 4; i++) p.set(X + a + i, Y + c, PAL.w2);
            p.set(X + a + 1, Y + c - 1, PAL.w2);
          }
          if (H(40) < 0.3) p.set(X + 2 + Math.floor(H(41) * 12), Y + 2 + Math.floor(H(42) * 12), PAL.w3);
        } else {
          for (let k = 0; k < 3; k++) {
            const sx = X + 1 + k * 5 + Math.floor(H(50 + k) * 2), sy = Y + 3 + Math.floor(H(60 + k) * 8);
            for (let yy = 0; yy < 4; yy++)
              for (let xx = 0; xx < 5; xx++) {
                if ((xx === 0 || xx === 4) && (yy === 0 || yy === 3)) continue;
                p.set(sx + xx, sy + yy, yy === 3 ? OUTLINE : yy === 0 ? PAL.r3 : PAL.r2);
              }
            for (let xx = 0; xx < 5; xx++) p.set(sx + xx, sy + 4, PAL.w3);
          }
        }
        // shorelines
        const up = biomeAt(w, tx, ty - 1), dn = biomeAt(w, tx, ty + 1), lf = biomeAt(w, tx - 1, ty), rt = biomeAt(w, tx + 1, ty);
        if (!isWet(up)) {
          for (let i = 0; i < 16; i++) {
            p.set(X + i, Y, OUTLINE);
            for (let k = 1; k <= 3; k++) p.set(X + i, Y + k, bankColor(up));
            if (i % 2 === 0) p.set(X + i, Y + 4, PAL.w3);
            if ((i + 1) % 3 === 0) p.set(X + i, Y + 5, PAL.w2);
          }
        }
        if (!isWet(dn))
          for (let i = 0; i < 16; i++) {
            p.set(X + i, Y + 15, i % 3 ? PAL.w3 : PAL.w2);
            if (i % 2) p.set(X + i, Y + 14, PAL.w2);
          }
        if (!isWet(lf))
          for (let i = 0; i < 16; i++) {
            p.set(X, Y + i, OUTLINE);
            p.set(X + 1, Y + i, i % 3 ? PAL.w3 : PAL.w2);
            if (i % 2) p.set(X + 2, Y + i, PAL.w2);
          }
        if (!isWet(rt))
          for (let i = 0; i < 16; i++) {
            p.set(X + 15, Y + i, OUTLINE);
            p.set(X + 14, Y + i, i % 3 ? PAL.w3 : PAL.w2);
            if (i % 2) p.set(X + 13, Y + i, PAL.w2);
          }
        continue;
      }

      if (b === Biome.Mountain) {
        const dn = biomeAt(w, tx, ty + 1);
        if (dn !== Biome.Mountain && !isWet(dn)) {
          for (let yy = 9; yy < 16; yy++)
            for (let xx = 0; xx < 16; xx++) {
              const k = (xx + (yy / 3 | 0) + tx * 16) % 4;
              p.set(X + xx, Y + yy, k === 0 ? PAL.r0 : k === 1 ? PAL.r2 : PAL.r1);
            }
          for (let xx = 0; xx < 16; xx++) { p.set(X + xx, Y + 9, PAL.r3); p.set(X + xx, Y + 15, OUTLINE); }
        }
        continue;
      }
      // cliff shadow onto the tile below a mountain
      if (biomeAt(w, tx, ty - 1) === Biome.Mountain)
        for (let xx = 0; xx < 16; xx++) {
          p.set(X + xx, Y, shadeOf(p, X + xx, Y));
          if (xx % 2) p.set(X + xx, Y + 1, shadeOf(p, X + xx, Y + 1));
        }

      // grass tufts & flowers
      if (b === Biome.Grass || b === Biome.Forest || b === Biome.Hills) {
        const dark: RGB = b === Biome.Hills ? [110, 120, 70] : PAL.g0;
        const lite: RGB = b === Biome.Hills ? [190, 190, 120] : PAL.g3;
        for (let k = 0; k < 3; k++) {
          if (H(70 + k) > (b === Biome.Hills ? 0.3 : 0.55)) continue;
          const a = Math.floor(H(80 + k) * 12) + 2, c = Math.floor(H(90 + k) * 11) + 3;
          p.set(X + a, Y + c, dark); p.set(X + a + 2, Y + c, dark); p.set(X + a + 1, Y + c + 1, dark);
          p.set(X + a, Y + c - 1, lite); p.set(X + a + 2, Y + c - 1, lite);
        }
        if (b === Biome.Grass && H(100) < 0.2 && decoAt(w, tx, ty) === Deco.None) {
          const a = Math.floor(H(101) * 10) + 3, c = Math.floor(H(102) * 10) + 3;
          const cols: RGB[] = [[250, 220, 90], [240, 110, 140], [250, 250, 250], [150, 140, 240]];
          const fc = cols[Math.floor(H(103) * 4)];
          for (const [u, v] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) p.set(X + a + u, Y + c + v, fc);
          p.set(X + a, Y + c, fc[0] === 250 && fc[1] === 220 ? [230, 120, 40] : [250, 200, 60]);
        }
      }
      if (decoAt(w, tx, ty) === Deco.Reeds)
        for (let k = 0; k < 4; k++) {
          const a = X + 2 + Math.floor(H(110 + k) * 12), c = Y + 6 + Math.floor(H(120 + k) * 8);
          for (let yy = 0; yy < 5; yy++) p.set(a, c - yy, yy === 4 ? [150, 110, 60] : [58, 100, 50]);
          p.set(a + 1, c, [40, 70, 40]);
        }
    }
  }

  const ground = p.toCanvas();
  const over = document.createElement('canvas');
  over.width = over.height = CHUNK_PX;
  const g = ground.getContext('2d')!, o = over.getContext('2d')!;
  g.imageSmoothingEnabled = false; o.imageSmoothingEnabled = false;

  // ---- objects (including ones anchored just outside the chunk that reach into it)
  type Obj = { img: HTMLCanvasElement; x: number; y: number; top: number; shadow: boolean };
  const objs: Obj[] = [];
  for (let ty = ty0 - 1; ty < ty0 + CHUNK + 3; ty++)
    for (let tx = tx0 - 2; tx < tx0 + CHUNK + 2; tx++) {
      const d = decoAt(w, tx, ty);
      if (d === Deco.None || d === Deco.Reeds) continue;
      const variants = sprites.deco.get(d);
      if (!variants) continue;
      const img = variants[Math.floor(hash2(tx, ty, seed, 200) * variants.length)];
      const jx = Math.floor(hash2(tx, ty, seed, 201) * 7) - 3;
      const jy = d === Deco.Peak ? 0 : Math.floor(hash2(tx, ty, seed, 202) * 4) - 2;
      const bottom = ty * TILE + TILE + (d === Deco.Peak ? 2 : d === Deco.Rock || d === Deco.Bush ? -1 : 0);
      objs.push({
        img,
        x: tx * TILE + 8 - (img.width >> 1) + jx - ox,
        y: bottom + jy - img.height - oy,
        top: ty * TILE - oy,
        shadow: d !== Deco.Peak,
      });
    }
  objs.sort((a, b) => a.y + a.img.height - (b.y + b.img.height) || a.x - b.x);
  for (const ob of objs)
    if (ob.shadow) g.drawImage(sprites.shadow, ob.x + (ob.img.width >> 1) - 7, ob.y + ob.img.height - 4);
  for (const ob of objs) {
    const top = Math.max(0, Math.min(CHUNK_PX, ob.top));
    if (top < CHUNK_PX) {
      g.save(); g.beginPath(); g.rect(0, top, CHUNK_PX, CHUNK_PX - top); g.clip();
      g.drawImage(ob.img, ob.x, ob.y); g.restore();
    }
    if (top > 0) {
      o.save(); o.beginPath(); o.rect(0, 0, CHUNK_PX, top); o.clip();
      o.drawImage(ob.img, ob.x, ob.y); o.restore();
    }
  }
  return { ground, over };
}

function shadeOf(p: Pix, x: number, y: number): RGB {
  const i = (y * p.w + x) * 4;
  return [p.data[i] * 0.72, p.data[i + 1] * 0.72, p.data[i + 2] * 0.78];
}

/** Small overview image of the whole world (1 px per tile) for the minimap. */
export function renderOverview(w: World): HTMLCanvasElement {
  const p = new Pix(w.size, w.size);
  const C: Record<number, RGB> = {
    [Biome.Deep]: [30, 54, 116], [Biome.Water]: [44, 90, 172], [Biome.River]: [74, 136, 214], [Biome.Ford]: [74, 136, 214],
    [Biome.Sand]: [226, 200, 136], [Biome.Grass]: [96, 176, 78], [Biome.Forest]: [44, 120, 60], [Biome.Swamp]: [78, 100, 66],
    [Biome.Desert]: [228, 196, 126], [Biome.Hills]: [150, 146, 100], [Biome.Snow]: [236, 242, 250], [Biome.Mountain]: [104, 94, 106],
  };
  for (let y = 0; y < w.size; y++)
    for (let x = 0; x < w.size; x++) {
      const i = y * w.size + x;
      let c = C[w.biome[i]];
      if (w.deco[i] === Deco.Peak) c = [80, 72, 86];
      p.set(x, y, c);
    }
  return p.toCanvas();
}
