/**
 * One palette for the 32 px art: environment, buildings, decoration and figures draw from the same
 * ramps, so everything sits in one light and one mood. Muted and earthy (a cold, damp medieval
 * country), shadows drift towards blue-violet, lights towards warm ochre. Ramps run dark → light.
 *
 * Every finished sprite is snapped to this palette (`snap`), which keeps colours that come out of
 * shading maths or blending from drifting off the art direction.
 */
import { Pix, RGB } from '../pixel';

export const INK: RGB = [20, 16, 28];

export const R = {
  ink: [INK, [32, 27, 38], [44, 38, 50]] as RGB[],
  grass: [[38, 52, 38], [50, 67, 42], [65, 85, 46], [81, 101, 50], [96, 115, 55], [115, 131, 62], [139, 149, 74], [166, 168, 92]] as RGB[],
  dry: [[92, 100, 58], [112, 117, 64], [134, 135, 73], [158, 153, 88], [182, 173, 110]] as RGB[],
  dirt: [[52, 41, 38], [70, 56, 46], [91, 73, 56], [112, 91, 68], [134, 110, 82], [156, 132, 99], [178, 156, 121]] as RGB[],
  /** Trodden earth of ways: dirt worn grey with dust (dirt and stone mixed 3:2), lighter than the grass around. */
  trodden: [[46, 40, 42], [64, 55, 53], [83, 72, 65], [104, 91, 79], [127, 111, 94], [150, 133, 111], [173, 158, 132]] as RGB[],
  stone: [[38, 38, 47], [54, 54, 63], [72, 71, 78], [93, 91, 95], [116, 112, 112], [140, 135, 129], [166, 160, 148], [192, 186, 171]] as RGB[],
  wood: [[36, 27, 29], [53, 38, 35], [72, 51, 41], [93, 66, 48], [116, 84, 58], [140, 104, 72], [164, 128, 92]] as RGB[],
  thatch: [[58, 46, 37], [80, 64, 44], [104, 84, 54], [128, 105, 64], [152, 127, 78], [176, 151, 98], [198, 176, 122]] as RGB[],
  tile: [[52, 32, 36], [74, 41, 40], [98, 54, 46], [122, 69, 53], [145, 88, 64], [167, 112, 82]] as RGB[],
  slate: [[34, 36, 48], [46, 50, 62], [60, 65, 76], [77, 83, 92], [98, 104, 110], [124, 128, 130]] as RGB[],
  plaster: [[92, 84, 82], [116, 107, 99], [142, 132, 118], [166, 156, 137], [188, 178, 156], [207, 198, 175]] as RGB[],
  oak: [[28, 40, 36], [38, 54, 40], [51, 70, 44], [67, 88, 47], [86, 106, 52], [108, 124, 58], [134, 142, 68], [162, 162, 84]] as RGB[],
  birch: [[42, 56, 40], [60, 76, 44], [80, 97, 49], [104, 118, 56], [130, 138, 66], [158, 158, 82]] as RGB[],
  autumn: [[64, 36, 32], [92, 50, 36], [124, 70, 40], [156, 96, 48], [184, 126, 60], [208, 158, 80]] as RGB[],
  pine: [[20, 32, 35], [27, 44, 42], [36, 58, 50], [48, 74, 58], [63, 92, 67], [82, 112, 78]] as RGB[],
  bark: [[30, 25, 29], [45, 36, 37], [62, 50, 47], [82, 67, 58], [104, 86, 71], [128, 108, 88]] as RGB[],
  birchBark: [[52, 48, 54], [96, 92, 92], [148, 144, 136], [186, 182, 168], [214, 210, 194]] as RGB[],
  water: [[24, 40, 46], [32, 58, 62], [44, 76, 76], [60, 98, 90], [82, 122, 108], [118, 154, 132], [168, 194, 170]] as RGB[],
  iron: [[34, 34, 42], [54, 54, 64], [78, 78, 88], [108, 108, 116]] as RGB[],
  glass: [[26, 30, 44], [40, 50, 66], [62, 78, 94], [110, 132, 140]] as RGB[],
  glow: [[176, 112, 52], [214, 158, 72], [238, 202, 116]] as RGB[],
  cloth: [[60, 38, 40], [90, 50, 46], [122, 66, 52], [150, 90, 64]] as RGB[],
  blue: [[38, 46, 70], [56, 68, 98], [80, 96, 130], [112, 128, 160]] as RGB[],
  flower: [[224, 216, 196], [214, 184, 86], [146, 112, 160], [176, 76, 62], [104, 128, 176], [228, 168, 150]] as RGB[],
  skin: [[96, 62, 52], [140, 94, 72], [180, 130, 100], [208, 164, 128]] as RGB[],
};

const ALL: RGB[] = Object.values(R).flat();

const cache = new Map<number, number>();
function nearest(r: number, g: number, b: number): number {
  const key = (r << 16) | (g << 8) | b;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let best = 0, bd = Infinity;
  for (let k = 0; k < ALL.length; k++) {
    const c = ALL[k], rm = (r + c[0]) / 2;
    const dr = r - c[0], dg = g - c[1], db = b - c[2];
    // "redmean": cheap perceptual weighting
    const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
    if (d < bd) { bd = d; best = k; }
  }
  cache.set(key, best);
  return best;
}

/** Snap every opaque pixel to the nearest palette colour (in place). */
export function snap(p: Pix): Pix {
  const d = p.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const c = ALL[nearest(d[i], d[i + 1], d[i + 2])];
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
  }
  return p;
}

/** Ramp step, clamped. */
export const step = (r: RGB[], i: number): RGB => r[Math.max(0, Math.min(r.length - 1, Math.round(i)))];

/** One shadow colour for everything: ground, walls and figures darken towards it by the same amount. */
export const SHADOW: RGB = [30, 34, 56];
export const SHADOW_A = 0.42;
export function darken(c: RGB, a = SHADOW_A): RGB {
  return [c[0] * (1 - a) + SHADOW[0] * a, c[1] * (1 - a) + SHADOW[1] * a, c[2] * (1 - a) + SHADOW[2] * a];
}

const rampCache = new Map<string, RGB[]>();
/**
 * An 8-step ramp (index 4 = the given colour's place) taken from the palette ramp closest to a colour,
 * so shading a material only ever steps along one of the palette's own ramps. Below the ramp's dark
 * end it continues into the common shadow colour.
 */
export function palRamp(base: RGB): RGB[] {
  const key = base.join(',');
  const hit = rampCache.get(key);
  if (hit) return hit;
  let best: RGB[] = R.stone, bk = 0, bd = Infinity;
  for (const [name, r] of Object.entries(R)) {
    if (name === 'ink' || name === 'flower') continue;
    r.forEach((c, k) => {
      const d = (base[0] - c[0]) ** 2 * 2 + (base[1] - c[1]) ** 2 * 4 + (base[2] - c[2]) ** 2 * 3;
      if (d < bd) { bd = d; best = r; bk = k; }
    });
  }
  const out: RGB[] = [];
  for (let j = 0; j < 8; j++) {
    const k = bk + j - 4;
    out.push(k < 0 ? darken(best[0], Math.min(0.75, -k * 0.3)) : best[Math.min(best.length - 1, k)]);
  }
  rampCache.set(key, out);
  return out;
}
